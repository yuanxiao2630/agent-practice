import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rename } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import type { AgentEvent } from '@repo-agent/shared'
import { LOG_DIR, PREVIOUS_EVENT_DIR, TMP_DIR } from '../config/index.ts'
import { createLogWriter } from './append-log.ts'
import { readOptional, writeAtomic } from './files.ts'
import { traceToolOutput } from './runtime-cache.ts'

const filename = 'llm-trace.jsonl'

export function createEventLog(directory = LOG_DIR, cacheDirectory = TMP_DIR) {
    const file = join(directory, filename)
    const writer = createLogWriter(file)
    return {
        file,
        append(event: AgentEvent) {
            // 消息数组会继续更新，入队时固定快照。
            let snapshot: AgentEvent
            try {
                snapshot = structuredClone(event)
            } catch (error) {
                console.error('[logs] 事件无法复制：', error)
                return
            }
            writer.append(async () => {
                if (snapshot.type === 'tool.end') {
                    return JSON.stringify({ ...snapshot, ...await traceToolOutput(snapshot.content, cacheDirectory) })
                }
                if ('messages' in snapshot) {
                    const messages = await Promise.all(snapshot.messages.map(async (message) => message.role === 'tool'
                        ? { ...message, ...await traceToolOutput(message.content, cacheDirectory) }
                        : message))
                    return JSON.stringify({ ...snapshot, messages })
                }
                return JSON.stringify(snapshot)
            })
        },
        flush: writer.flush,
    }
}

function eventKey(line: string): string {
    try {
        const event = JSON.parse(line)
        if (typeof event?.sessionId === 'string' && typeof event.taskId === 'string' && Number.isSafeInteger(event.seq)) {
            return JSON.stringify([event.sessionId, event.taskId, event.seq])
        }
    } catch {
        // 原文件在迁移后归档，以便检查损坏的记录。
    }
    return line
}

/** 合并上一版的每会话日志。合并成功后才归档源目录，重复执行也不会复制旧事件。 */
export async function migrateEventLogs(previous = PREVIOUS_EVENT_DIR, directory = LOG_DIR): Promise<number> {
    const source = resolve(previous)
    const target = resolve(directory)
    if (target === source || target.startsWith(source + sep)) return 0
    const files = await readdir(source, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null
        throw error
    })
    if (!files) return 0

    const trace = join(target, filename)
    const existing = (await readOptional(trace))?.trimEnd() ?? ''
    const known = new Set(existing.split('\n').filter(Boolean).map(eventKey))
    const imported: string[] = []
    const jsonlFiles = files.filter((file) => file.isFile() && file.name.endsWith('.jsonl'))
    for (const file of jsonlFiles.sort((left, right) => left.name.localeCompare(right.name))) {
        const body = await readOptional(join(source, file.name))
        for (const line of body?.split('\n') ?? []) {
            if (!line.trim()) continue
            try { JSON.parse(line) } catch { continue }
            const key = eventKey(line)
            if (!known.has(key)) {
                known.add(key)
                imported.push(line)
            }
        }
    }

    await writeAtomic(trace, [existing, ...imported].filter(Boolean).map((line) => line + '\n').join(''))
    const archive = `legacy-events-${randomUUID()}`
    try {
        await rename(source, join(target, archive))
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
        const localLogs = join(dirname(source), 'logs')
        await mkdir(localLogs, { recursive: true, mode: 0o700 })
        await rename(source, join(localLogs, archive))
    }
    return imported.length
}

export const eventLog = createEventLog()
export const appendEvent = eventLog.append
export const flushEventLog = eventLog.flush
