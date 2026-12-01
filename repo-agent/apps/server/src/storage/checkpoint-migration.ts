import { readdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { PREVIOUS_CHECKPOINT_FILE, SESSIONS_DIR } from '../config/index.ts'
import { appLog } from './app-log.ts'
import { checkpointStore, parseCheckpoint, readCheckpointFile, type CheckpointStore } from './checkpoint.ts'
import { readOptional } from './files.ts'
import { createMessageRepo } from './message.repo.ts'
import { storageId } from './workspace.repo.ts'

export async function migrateArchivedCheckpoints(directory = SESSIONS_DIR, store: CheckpointStore = checkpointStore) {
    const repo = createMessageRepo(directory)
    const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return []
        throw error
    })
    let migrated = 0
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue
        const id = storageId.safeParse(basename(entry.name, '.jsonl'))
        if (!id.success) continue
        const body = await readOptional(join(directory, entry.name))
        if (!body?.trim()) continue

        let checkpoint
        try {
            const [header, ...rows] = body.trimEnd().split('\n')
            const meta = JSON.parse(header)
            if (meta?.role === 'user' || meta?.role === 'assistant') continue
            checkpoint = parseCheckpoint({ ...meta, messages: rows.map((row) => JSON.parse(row)) })
            if (checkpoint.sessionId !== id.data) throw new Error('会话 ID 与文件名不一致')
        } catch (error) {
            appLog.warn(`[migration] 无法读取旧会话文件 ${entry.name}：`, error)
            continue
        }
        // 先保留完整的旧快照，再把原会话文件改写为干净的对话。
        await store.saveHistorical(checkpoint)
        await repo.save(checkpoint, checkpoint.task?.startedAt)
        migrated++
    }
    return migrated
}

export async function readPreviousCheckpoint() {
    try {
        return await readCheckpointFile(PREVIOUS_CHECKPOINT_FILE)
    } catch (error) {
        appLog.warn('[migration] 无法读取上一版的活动检查点：', error)
        return null
    }
}

export async function removePreviousCheckpoint() {
    if (PREVIOUS_CHECKPOINT_FILE === join(SESSIONS_DIR, '.active.json')) {
        await rm(PREVIOUS_CHECKPOINT_FILE, { force: true })
    }
}
