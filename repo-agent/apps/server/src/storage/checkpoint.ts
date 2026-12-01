import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { profileIds, type ChatMessage, type ProfileId } from '@repo-agent/shared'
import { readOptional, writeAtomic } from './files.ts'
import { CHECKPOINT_DIR } from '../config/index.ts'
import { storageId } from './workspace.repo.ts'
import { TaskPhase, TaskStatus, type TaskState } from '../types/task-state.ts'

export type Checkpoint = {
    version: 1
    sessionId: string
    profileId?: ProfileId
    workspaceId?: string | null
    /** 现有事件 seq 在 task 内递增，需与 task.taskId 一起定位 JSONL。 */
    lastEventSeq: number
    savedAt: string
    task: TaskState | null
    messages: ChatMessage[]
    workspace: string | null
    execution: {
        model: string
        maxRounds: number
        round: number
        nextAction: 'call_model' | 'run_tools' | 'done'
        pendingToolCallIds: string[]
    }
}

const nonempty = z.string().min(1)
const counter = z.number().int().nonnegative()
const timestamp = z.iso.datetime()
const toolCall = z.discriminatedUnion('type', [
    z.object({ id: nonempty, type: z.literal('function'), function: z.object({ name: nonempty, arguments: z.string() }) }),
    z.object({ id: nonempty, type: z.literal('custom'), custom: z.object({ name: nonempty, input: z.string() }) }),
])
export const messageSchema = z.discriminatedUnion('role', [
    z.object({ role: z.literal('system'), content: z.string() }),
    z.object({ role: z.literal('user'), content: z.string() }),
    z.object({ role: z.literal('assistant'), content: z.string(), tool_calls: z.array(toolCall).optional() }),
    z.object({ role: z.literal('tool'), tool_call_id: nonempty, content: z.string() }),
])
const task = z.object({
    sessionId: nonempty,
    taskId: nonempty,
    goal: z.string(),
    workspace: z.string().refine(isAbsolute).optional(),
    status: z.enum(TaskStatus),
    phase: z.enum(TaskPhase),
    modelCalls: counter,
    toolCalls: counter,
    lastError: z.string().optional(),
    cancelReason: z.string().optional(),
    interruptedReason: z.string().optional(),
    startedAt: timestamp,
    endedAt: timestamp.optional(),
})
const schema = z.object({
    version: z.literal(1),
    sessionId: storageId,
    profileId: z.enum(profileIds).optional(),
    workspaceId: storageId.nullable().optional(),
    lastEventSeq: counter,
    savedAt: timestamp,
    task: task.nullable(),
    messages: z.array(messageSchema).min(1),
    workspace: z.string().refine(isAbsolute).nullable(),
    execution: z.object({
        model: nonempty,
        maxRounds: z.number().int().positive(),
        round: counter,
        nextAction: z.enum(['call_model', 'run_tools', 'done']),
        pendingToolCallIds: z.array(nonempty),
    }),
})

/** 允许最后一批工具尚无回执；历史批次必须完整，不能恢复非法上下文。 */
export function pendingToolCallIds(messages: ChatMessage[]): string[] {
    const pending = new Set<string>()
    for (const message of messages) {
        if (message.role === 'tool') {
            if (!pending.delete(message.tool_call_id)) throw new Error('checkpoint 包含无对应调用或重复的工具回执')
            continue
        }
        if (pending.size > 0) throw new Error('checkpoint 的历史工具调用缺少回执')
        if (message.role === 'assistant') {
            for (const call of message.tool_calls ?? []) {
                if (pending.has(call.id)) throw new Error('checkpoint 包含重复工具调用 ID')
                pending.add(call.id)
            }
        }
    }
    return [...pending]
}

export function parseCheckpoint(value: unknown): Checkpoint {
    const checkpoint = schema.parse(value)
    if (checkpoint.messages[0].role !== 'system') throw new Error('checkpoint 缺少 system 消息')
    if (checkpoint.task && checkpoint.task.sessionId !== checkpoint.sessionId) {
        throw new Error('checkpoint 的任务与会话不匹配')
    }
    if (!checkpoint.task && checkpoint.lastEventSeq !== 0) throw new Error('checkpoint 无任务时 seq 必须为 0')
    if (checkpoint.execution.round !== (checkpoint.task?.modelCalls ?? 0)) throw new Error('checkpoint 的模型轮次不匹配')
    const pending = pendingToolCallIds(checkpoint.messages)
    if (JSON.stringify(pending) !== JSON.stringify(checkpoint.execution.pendingToolCallIds)) {
        throw new Error('checkpoint 的待执行工具与消息不匹配')
    }
    const inProgress = checkpoint.task?.status === TaskStatus.Running || checkpoint.task?.status === TaskStatus.Pending
    const nextAction = !inProgress || checkpoint.task?.phase === TaskPhase.Done ? 'done' : pending.length ? 'run_tools' : 'call_model'
    if (checkpoint.execution.nextAction !== nextAction) throw new Error('checkpoint 的下一步与任务状态不匹配')
    if (!checkpoint.task && pending.length) throw new Error('checkpoint 无任务时不能有待执行工具')
    if (checkpoint.task && !inProgress && (pending.length || checkpoint.task.phase !== TaskPhase.Done || !checkpoint.task.endedAt)) {
        throw new Error('checkpoint 的结束任务不完整')
    }
    return checkpoint
}

export async function readCheckpointFile(file: string): Promise<Checkpoint | null> {
    const contents = await readOptional(file)
    if (contents === null) return null
    try { return parseCheckpoint(JSON.parse(contents)) } catch (error) {
        throw new Error(`无法恢复 checkpoint：${file}`, { cause: error })
    }
}

const selectionSchema = z.object({ sessionId: storageId })

export function createCheckpointStore(directory = CHECKPOINT_DIR) {
    const activeFile = join(directory, '.active.json')
    const fileFor = (id: string) => join(directory, `${storageId.parse(id)}.checkpoint.json`)
    let queue = Promise.resolve()
    let latest = queue

    function enqueue(write: () => Promise<void>) {
        const next = queue.then(write)
        latest = next
        queue = next.catch(() => {})
        return next
    }

    async function readActiveId() {
        const contents = await readOptional(activeFile)
        if (contents === null) return null
        try { return selectionSchema.parse(JSON.parse(contents)).sessionId } catch (error) {
            throw new Error(`无法读取当前会话指针：${activeFile}`, { cause: error })
        }
    }

    async function load(sessionId?: string) {
        await queue
        const id = sessionId ?? await readActiveId()
        if (!id) return null
        const checkpoint = await readCheckpointFile(fileFor(id))
        if (checkpoint && checkpoint.sessionId !== id) throw new Error('检查点与会话 ID 不一致')
        return checkpoint
    }

    function save(checkpoint: Checkpoint) {
        // 固定序列化结果后再入队，避免后续消息变更影响已提交的快照。
        const data = JSON.stringify(parseCheckpoint(checkpoint), null, 2) + '\n'
        const id = checkpoint.sessionId
        const selection = JSON.stringify({ sessionId: id }) + '\n'
        return enqueue(async () => {
            await writeAtomic(fileFor(id), data)
            if (await readOptional(activeFile) !== selection) await writeAtomic(activeFile, selection)
        })
    }

    function saveHistorical(checkpoint: Checkpoint) {
        const data = JSON.stringify(parseCheckpoint(checkpoint), null, 2) + '\n'
        const file = fileFor(checkpoint.sessionId)
        return enqueue(async () => {
            if (await readOptional(file) === null) await writeAtomic(file, data)
        })
    }

    return {
        activeFile, fileFor, load, save, saveHistorical,
        async activeId() {
            await queue
            return readActiveId()
        },
        flush: () => latest,
    }
}

export type CheckpointStore = ReturnType<typeof createCheckpointStore>
export const checkpointStore = createCheckpointStore()
