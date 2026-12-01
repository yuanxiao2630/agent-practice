import { stat, readdir } from 'node:fs/promises'
import { isAbsolute, basename, join } from 'node:path'
import { sealToolCalls } from '@repo-agent/agent-core'
import { LEGACY_CHECKPOINT_FILE, LEGACY_LOG_DIR, MAX_ROUNDS, MODEL } from '../config/index.ts'
import { createTaskState, TaskPhase, TaskStatus } from '../types/task-state.ts'
import { appLog } from './app-log.ts'
import { checkpointStore, messageSchema, readCheckpointFile, type Checkpoint } from './checkpoint.ts'
import { readOptional } from './files.ts'
import { messageRepo } from './message.repo.ts'
import { storageId, workspaceRepo } from './workspace.repo.ts'

export async function readLegacyCheckpoint() {
    try {
        return await readCheckpointFile(LEGACY_CHECKPOINT_FILE)
    } catch (error) {
        appLog.warn('[migration] 旧 checkpoint 无法导入：', error)
        return null
    }
}

export async function migrateLegacyLogs(activeSessionId: string, directory = LEGACY_LOG_DIR) {
    const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return []
        throw error
    })
    const imported = new Set((await messageRepo.list()).map((entry) => entry.id))
    for (const file of files.sort()) {
        if (!file.endsWith('.jsonl')) continue
        const sessionId = basename(file, '.jsonl')
        if (sessionId === activeSessionId || imported.has(sessionId) || !storageId.safeParse(sessionId).success) continue

        const source = join(directory, file)
        const content = await readOptional(source)
        if (!content) continue
        const events: Record<string, unknown>[] = content.split('\n').flatMap((row) => {
            try {
                const parsed = JSON.parse(row)
                return parsed && typeof parsed === 'object' && parsed.sessionId === sessionId ? [parsed as Record<string, unknown>] : []
            } catch { return [] }
        })
        const latest = events.slice().reverse().find((event) => Array.isArray(event.messages))
        if (!latest) continue
        const parsed = messageSchema.array().safeParse(latest.messages)
        if (!parsed.success || parsed.data[0]?.role !== 'system'
            || !parsed.data.some((message) => message.role === 'user')) continue

        const messages = parsed.data
        const start = events.find((event) => event.type === 'task.start' && event.taskId === latest.taskId)
        const first = events.find((event) => event.type === 'task.start')
        const status = latest.type === 'task.completed' ? TaskStatus.Completed
            : latest.type === 'task.cancelled' ? TaskStatus.Cancelled
                : latest.type === 'task.failed' ? TaskStatus.Failed : TaskStatus.Interrupted
        const fallback = (await stat(source)).mtime.toISOString()
        const normalizeDate = (date: unknown) =>
            typeof date === 'string' && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : fallback
        const savedAt = normalizeDate(latest.at)
        const rawPath = start?.workspace ?? first?.workspace
        const workspacePath = typeof rawPath === 'string' && isAbsolute(rawPath) ? rawPath : null
        const workspace = workspacePath ? { path: workspacePath, name: basename(workspacePath) || workspacePath } : null
        const saved = workspace ? await workspaceRepo.register(workspace) : null
        const task = createTaskState(typeof start?.goal === 'string' ? start.goal : '', workspacePath ?? undefined, sessionId)
        if (typeof latest.taskId === 'string' && latest.taskId) task.taskId = latest.taskId
        task.startedAt = normalizeDate(start?.at)
        task.endedAt = savedAt
        task.status = status
        task.phase = TaskPhase.Done
        task.modelCalls = typeof latest.rounds === 'number' && Number.isSafeInteger(latest.rounds) && latest.rounds >= 0 ? latest.rounds : 0
        sealToolCalls(messages, '已从旧会话导入，工具结果未知')
        try {
            const snapshot: Checkpoint = {
                version: 1, sessionId, workspaceId: saved?.id ?? null, profileId: 'repo-helper',
                lastEventSeq: typeof latest.seq === 'number' && Number.isSafeInteger(latest.seq) && latest.seq >= 0 ? latest.seq : 0,
                savedAt, messages, task, workspace: workspace?.path ?? null,
                execution: { model: MODEL, maxRounds: MAX_ROUNDS, round: task.modelCalls, nextAction: 'done', pendingToolCallIds: [] },
            }
            await checkpointStore.saveHistorical(snapshot)
            await messageRepo.save(snapshot, normalizeDate(first?.at))
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code) throw error
            appLog.warn(`[migration] 跳过无法导入的旧会话 ${sessionId}：`, error instanceof Error ? error.message : error)
        }
    }
}
