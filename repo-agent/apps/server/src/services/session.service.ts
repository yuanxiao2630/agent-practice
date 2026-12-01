import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { sealToolCalls } from '@repo-agent/agent-core'
import type { AgentEventBody, ChatHistory, ChatMessage, ProfileId, Workspace } from '@repo-agent/shared'
import { MAX_ROUNDS, MODEL } from '../config/index.ts'
import { checkpointStore, pendingToolCallIds, type Checkpoint, type CheckpointStore } from '../storage/checkpoint.ts'
import { appLog } from '../storage/app-log.ts'
import { listArtifacts } from '../storage/artifact.repo.ts'
import { dialogueMessages, messageRepo, type SessionDialogue } from '../storage/message.repo.ts'
import { workspaceRepo } from '../storage/workspace.repo.ts'
import { createTaskState, TaskPhase, TaskStatus, type TaskState } from '../types/task-state.ts'
import { initialContext } from './prompt.service.ts'
import { activateWorkspace, getWorkspace, resolveWorkspace, WorkspaceError } from './workspace.service.ts'

export class SessionError extends Error {
    readonly status: number

    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

export type ActiveRun = {
    id: string
    controller: AbortController
    task: TaskState
}

let sessionId: string = `sess_${randomUUID()}`
let profileId: ProfileId = 'repo-helper'
let workspaceId: string | null = null
const messages = initialContext(profileId, null)
let active: ActiveRun | null = null
let switching = false
let lastTask: TaskState | null = null
let lastEventSeq = 0
let lastSavedAt = new Date().toISOString()
let executionConfig = { model: MODEL, maxRounds: MAX_ROUNDS }

export const getSessionId = (): string => sessionId
export const getProfileId = (): ProfileId => profileId
export const getWorkspaceId = (): string | null => workspaceId
export const getMessages = (): ChatMessage[] => messages

export function replaceMessages(context: ChatMessage[]) {
    messages.length = 0
    for (const message of context) messages.push(message)
}
export const isRunning = (): boolean => active !== null || switching
export const currentRun = (): ActiveRun | null => active
export const taskSnapshot = (): TaskState | null => active?.task ?? lastTask

async function changeSession<T>(action: () => Promise<T>): Promise<T> {
    if (isRunning()) throw new SessionError(409, '请等待当前操作完成或先中断对话')
    switching = true
    try { return await action() } finally { switching = false }
}

export function resetMessages(nextProfile = profileId): Promise<void> {
    return changeSession(() => createSession(nextProfile === 'daily-chat' ? null : getWorkspace(), nextProfile))
}

export function changeWorkspace(target: string | null): Promise<{ workspace: Workspace | null; reset: boolean; sessionId: string }> {
    return changeSession(async () => {
        if (profileId === 'daily-chat' && target !== null) {
            throw new SessionError(409, '请选择支持工作区的助手角色')
        }
        const workspace = target === null ? null : await resolveWorkspace(target)
        const reset = workspace?.path !== getWorkspace()?.path || (target === null && workspaceId !== null)
        if (reset) await createSession(workspace, profileId)
        return { workspace, reset, sessionId }
    })
}

async function createSession(workspace: Workspace | null, nextProfile: ProfileId) {
    const saved = workspace ? await workspaceRepo.register(workspace) : null
    const checkpoint: Checkpoint = {
        version: 1,
        sessionId: `sess_${randomUUID()}`,
        profileId: nextProfile,
        workspaceId: saved?.id ?? null,
        lastEventSeq: 0,
        savedAt: new Date().toISOString(),
        task: null,
        messages: initialContext(nextProfile, workspace),
        workspace: workspace?.path ?? null,
        execution: { model: MODEL, maxRounds: MAX_ROUNDS, round: 0, nextAction: 'done', pendingToolCallIds: [] },
    }
    await archiveSession()
    await checkpointStore.save(checkpoint)
    applySession(checkpoint, workspace)
}

export async function sessionList() {
    const activeSessionId = sessionId
    const activeProfile = profileId
    const [sessions, workspaces, artifacts] = await Promise.all([
        messageRepo.list(), workspaceRepo.list(), listArtifacts(activeSessionId),
    ])
    return { activeSessionId, profileId: activeProfile, sessions, workspaces, artifacts }
}

export function selectSession(id: string) {
    return changeSession(async () => {
        if (id !== sessionId) {
            const snapshot = await loadSessionSnapshot(id, checkpointStore)
            if (!snapshot) throw new SessionError(404, '找不到该会话')
            await archiveSession()
            await restoreSnapshot(snapshot, checkpointStore)
        }
        return { ...history(), profileId, workspace: getWorkspace() }
    })
}

export function history(): ChatHistory {
    const visible = dialogueMessages(messages)
    const interrupted = !active && (lastTask?.status === TaskStatus.Interrupted || visible.at(-1)?.role === 'user')
    return { sessionId, messages: visible, interrupted }
}

/** 开始一轮：返回它自己的 controller 和任务状态，调用方负责在 finally 里收尾 */
export function beginRun(goal: string, expectedSessionId?: string, model = MODEL): ActiveRun {
    if (expectedSessionId !== undefined && expectedSessionId !== sessionId) {
        throw new SessionError(409, '当前会话已切换，请重新打开会话后发送')
    }
    if (isRunning()) throw new SessionError(409, '上一个操作尚未结束')
    const taskInfo = createTaskState(goal, getWorkspace()?.path, sessionId)
    taskInfo.status = TaskStatus.Running

    const run: ActiveRun = { id: taskInfo.taskId, controller: new AbortController(), task: taskInfo }
    active = run
    lastEventSeq = 0
    executionConfig = { model, maxRounds: MAX_ROUNDS }
    return run
}

/** 先确定终态；运行锁由 releaseRun 在最终快照写完后释放。 */
export function finishRun(
    run: ActiveRun,
    status: TaskStatus,
    detail?: { error?: string; cancelReason?: string },
): void {
    run.task.status = status
    run.task.phase = TaskPhase.Done
    run.task.endedAt = new Date().toISOString()
    if (detail?.error) run.task.lastError = detail.error
    if (detail?.cancelReason) run.task.cancelReason = detail.cancelReason

    lastTask = run.task
}

export function releaseRun(run: ActiveRun): void {
    if (active?.id === run.id) active = null
}

export function checkpointSnapshot(): Checkpoint {
    const task = taskSnapshot()
    const pending = pendingToolCallIds(messages)
    const running = task?.status === TaskStatus.Running || task?.status === TaskStatus.Pending
    return {
        version: 1,
        sessionId,
        profileId,
        workspaceId,
        lastEventSeq,
        savedAt: lastSavedAt,
        task,
        messages,
        workspace: getWorkspace()?.path ?? null,
        execution: {
            ...executionConfig,
            round: task?.modelCalls ?? 0,
            nextAction: !running || task?.phase === TaskPhase.Done ? 'done' : pending.length ? 'run_tools' : 'call_model',
            pendingToolCallIds: pending,
        },
    }
}

export async function saveCheckpoint(seq?: number, store: CheckpointStore = checkpointStore): Promise<void> {
    if (seq !== undefined) lastEventSeq = seq
    lastSavedAt = new Date().toISOString()
    await store.save(checkpointSnapshot())
}

async function resolveSavedWorkspace(checkpoint: Checkpoint) {
    const workspaceIndex = checkpoint.workspaceId && !checkpoint.workspace ? await workspaceRepo.list() : []
    const path = checkpoint.workspace ?? workspaceIndex.find((entry) => entry.id === checkpoint.workspaceId)?.path
    if (!path) return null
    try {
        const workspace = await resolveWorkspace(path)
        if (workspace.path === path) return workspace
        throw new WorkspaceError('工作区路径已变更')
    } catch (error) {
        if (!(error instanceof WorkspaceError)) throw error
        appLog.warn('[workspace] 保存的目录不可用')
        return null
    }
}

function applySession(checkpoint: Checkpoint, workspace: Workspace | null) {
    activateWorkspace(workspace)
    sessionId = checkpoint.sessionId
    profileId = checkpoint.profileId ?? 'repo-helper'
    workspaceId = checkpoint.workspaceId ?? null
    replaceMessages(checkpoint.messages)
    lastTask = checkpoint.task
    lastEventSeq = checkpoint.lastEventSeq
    lastSavedAt = checkpoint.savedAt
    executionConfig = { model: checkpoint.execution.model, maxRounds: checkpoint.execution.maxRounds }
}

export function archiveSession() {
    const checkpoint = checkpointSnapshot()
    return messageRepo.save(checkpoint, checkpoint.task?.startedAt)
}

function snapshotFromDialogue(dialogue: SessionDialogue): Checkpoint {
    return {
        version: 1,
        sessionId: dialogue.id,
        profileId: dialogue.profileId,
        workspaceId: dialogue.workspaceId,
        lastEventSeq: 0,
        savedAt: dialogue.updatedAt,
        task: null,
        messages: [...initialContext(dialogue.profileId, null), ...dialogue.messages],
        workspace: null,
        execution: { model: MODEL, maxRounds: MAX_ROUNDS, round: 0, nextAction: 'done', pendingToolCallIds: [] },
    }
}

async function loadSessionSnapshot(id: string, store: CheckpointStore, fallback?: Checkpoint) {
    let checkpoint = await store.load(id).catch((error: unknown) => {
        appLog.warn('[checkpoint] 无法加载恢复快照：', error)
        return null
    })
    if (fallback?.sessionId === id && (!checkpoint || Date.parse(fallback.savedAt) >= Date.parse(checkpoint.savedAt))) {
        checkpoint = fallback
    }
    const dialogue = await messageRepo.load(id)
    if (dialogue && (!checkpoint || Date.parse(dialogue.updatedAt) > Date.parse(checkpoint.savedAt))) {
        return snapshotFromDialogue(dialogue)
    }
    return checkpoint
}

async function restoreSnapshot(checkpoint: Checkpoint, store: CheckpointStore) {
    const workspace = await resolveSavedWorkspace(checkpoint)
    if (checkpoint.workspaceId === undefined && checkpoint.workspace) {
        const path = checkpoint.workspace
        checkpoint.workspaceId = (await workspaceRepo.register(workspace ?? { path, name: basename(path) || path })).id
    }
    if (checkpoint.workspace !== (workspace?.path ?? null)) {
        checkpoint.messages[0] = initialContext(checkpoint.profileId ?? 'repo-helper', workspace)[0]
    }
    checkpoint.workspace = workspace?.path ?? null

    const task = checkpoint.task
    if (task?.status === TaskStatus.Running || task?.status === TaskStatus.Pending) {
        task.status = TaskStatus.Interrupted
        task.phase = TaskPhase.Done
        task.interruptedReason = '服务重启，上次任务未结束'
        task.endedAt = new Date().toISOString()
    }
    sealToolCalls(checkpoint.messages, '服务重启，工具结果未知；未自动重试该工具')
    checkpoint.execution.nextAction = 'done'
    checkpoint.execution.pendingToolCallIds = []

    await messageRepo.save(checkpoint, task?.startedAt)
    await store.save(checkpoint)
    applySession(checkpoint, workspace)
}

/** 恢复最新快照，缺少快照时从长期对话重建上下文。 */
export async function restoreSession(store: CheckpointStore = checkpointStore, fallback?: Checkpoint): Promise<boolean> {
    return changeSession(async () => {
        const activeId = await store.activeId().catch((error: unknown) => {
            appLog.warn('[checkpoint] 无法读取当前会话，尝试恢复历史：', error)
            return null
        })
        const id = activeId ?? fallback?.sessionId
        const selected = id ? await loadSessionSnapshot(id, store, fallback) : null
        const newest = selected ? undefined : (await messageRepo.list())[0]
        const checkpoint = selected ?? (newest && await loadSessionSnapshot(newest.id, store, fallback))
        if (!checkpoint) return false
        await restoreSnapshot(checkpoint, store)
        return true
    })
}

/** 把 agent 事件映射到任务状态，让 /api/context 能看到「现在在调模型还是在跑工具」 */
export function trackEvent(run: ActiveRun, event: AgentEventBody): void {
    const task = run.task

    switch (event.type) {
        case 'task.start':
            task.status = TaskStatus.Running
            task.phase = TaskPhase.ReadyForModel
            break
        case 'model.start':
            task.phase = TaskPhase.CallingModel
            // round 是 1-based 且包含 max_rounds 的总结调用，直接用事件里的值
            task.modelCalls = Math.max(task.modelCalls, event.round)
            break
        case 'model.delta':
            // 增量只影响页面展示，任务状态仍然是「正在调模型」
            task.phase = TaskPhase.CallingModel
            break
        case 'model.end':
            task.phase = event.toolCallCount > 0 ? TaskPhase.RunningTools : TaskPhase.Done
            break
        case 'tool.start':
            task.phase = TaskPhase.RunningTools
            task.toolCalls++
            break
        case 'tool.end':
            break
        case 'task.completed':
            task.status = TaskStatus.Completed
            task.phase = TaskPhase.Done
            break
        case 'task.failed':
            task.status = TaskStatus.Failed
            task.phase = TaskPhase.Done
            task.lastError = event.error
            break
        case 'task.cancelled':
            task.status = TaskStatus.Cancelled
            task.phase = TaskPhase.Done
            task.cancelReason = event.reason
            break
    }
}
