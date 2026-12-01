import { join } from 'node:path'
import { z } from 'zod'
import { profileIds, type SessionSummary } from '@repo-agent/shared'
import { SESSIONS_DIR } from '../config/index.ts'
import { parseCheckpoint, type Checkpoint } from './checkpoint.ts'
import { readOptional, writeAtomic } from './files.ts'
import { storageId } from './workspace.repo.ts'

const summarySchema = z.object({
    id: storageId,
    title: z.string(),
    workspaceId: storageId.nullable(),
    profileId: z.enum(profileIds),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
})
const summaryList = z.array(summarySchema)

export function createMessageRepo(dir = SESSIONS_DIR) {
    const file = join(dir, 'index.json')
    const fileFor = (id: string) => join(dir, `${storageId.parse(id)}.jsonl`)

    async function list(): Promise<SessionSummary[]> {
        const content = await readOptional(file)
        return content === null ? [] : summaryList.parse(JSON.parse(content))
    }

    async function load(id: string): Promise<Checkpoint | null> {
        const raw = await readOptional(fileFor(id))
        if (raw === null) return null
        const [meta, ...messages] = raw.trimEnd().split('\n').map((row) => JSON.parse(row))
        const snapshot = parseCheckpoint({ ...meta, messages })
        if (snapshot.sessionId !== id) throw new Error('会话文件与索引 ID 不一致')
        return snapshot
    }

    async function save(snapshot: Checkpoint, createdAt?: string) {
        const { messages, ...meta } = parseCheckpoint(snapshot)
        const first = messages.find((message) => message.role === 'user')
        if (!first) return
        const previous = await list()
        const summary = summarySchema.parse({
            id: snapshot.sessionId,
            title: Array.from(first.content.replace(/\s+/g, ' ').trim()).slice(0, 70).join('') || '新对话',
            workspaceId: snapshot.workspaceId ?? null,
            profileId: snapshot.profileId ?? 'repo-helper',
            createdAt: previous.find((entry) => entry.id === snapshot.sessionId)?.createdAt ?? createdAt
                ?? snapshot.task?.startedAt ?? snapshot.savedAt,
            updatedAt: snapshot.savedAt,
        })
        await writeAtomic(fileFor(snapshot.sessionId), [meta, ...messages].map((item) => JSON.stringify(item)).join('\n') + '\n')
        const index = [summary, ...previous.filter((entry) => entry.id !== summary.id)]
        index.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        await writeAtomic(file, JSON.stringify(index, null, 2) + '\n')
    }

    return { list, load, save }
}

export const messageRepo = createMessageRepo()
