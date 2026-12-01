import { join } from 'node:path'
import { z } from 'zod'
import { profileIds, type ChatMessage, type ProfileId, type SessionSummary } from '@repo-agent/shared'
import { SESSIONS_DIR } from '../config/index.ts'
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
const dialogueMessage = z.strictObject({ role: z.enum(['user', 'assistant']), content: z.string() })
type DialogueMessage = z.infer<typeof dialogueMessage>
export type SessionDialogue = SessionSummary & { messages: DialogueMessage[] }

type DialogueToSave = {
    sessionId: string
    profileId?: ProfileId
    workspaceId?: string | null
    savedAt: string
    messages: readonly ChatMessage[]
}

export function dialogueMessages(messages: readonly ChatMessage[]): DialogueMessage[] {
    return messages.flatMap((entry): DialogueMessage[] => entry.role === 'user'
        || (entry.role === 'assistant' && entry.content && !entry.tool_calls)
        ? [{ role: entry.role, content: entry.content }] : [])
}

export function createMessageRepo(dir = SESSIONS_DIR) {
    const file = join(dir, 'index.json')
    const fileFor = (id: string) => join(dir, `${storageId.parse(id)}.jsonl`)

    async function list(): Promise<SessionSummary[]> {
        const content = await readOptional(file)
        return content === null ? [] : summaryList.parse(JSON.parse(content))
    }

    async function load(id: string): Promise<SessionDialogue | null> {
        const [raw, index] = await Promise.all([readOptional(fileFor(id)), list()])
        const entry = index.find((summary) => summary.id === id)
        if (raw === null || !entry) return null
        const messages = raw.trimEnd().split('\n').filter((row) => row.trim())
            .map((row) => dialogueMessage.parse(JSON.parse(row)))
        return { ...entry, messages }
    }

    async function save(dialogue: DialogueToSave, startedAt?: string) {
        const messages = dialogueMessages(dialogue.messages)
        const first = messages.find((message) => message.role === 'user')
        if (!first) return
        const previous = await list()
        const stored = previous.find((entry) => entry.id === dialogue.sessionId)
        const summary = summarySchema.parse({
            id: dialogue.sessionId,
            title: Array.from(first.content.replace(/\s+/g, ' ').trim()).slice(0, 70).join('') || '新对话',
            workspaceId: dialogue.workspaceId ?? null,
            profileId: dialogue.profileId ?? 'repo-helper',
            createdAt: stored?.createdAt ?? startedAt ?? dialogue.savedAt,
            updatedAt: dialogue.savedAt,
        })
        await writeAtomic(fileFor(dialogue.sessionId), messages.map((item) => JSON.stringify(item)).join('\n') + '\n')
        const index = [summary, ...previous.filter((entry) => entry.id !== summary.id)]
        index.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        await writeAtomic(file, JSON.stringify(index, null, 2) + '\n')
    }

    return { list, load, save }
}

export const messageRepo = createMessageRepo()
