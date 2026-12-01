import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import type { SavedWorkspace, Workspace } from '@repo-agent/shared'
import { WORKSPACES_DIR } from '../config/index.ts'
import { readOptional, writeAtomic } from './files.ts'

export const storageId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const workspaceIndex = z.array(z.object({ id: storageId, path: z.string().refine(isAbsolute), name: z.string() }))

export function createWorkspaceRepo(dir = WORKSPACES_DIR) {
    const file = join(dir, 'index.json')

    async function list(): Promise<SavedWorkspace[]> {
        const content = await readOptional(file)
        return content === null ? [] : workspaceIndex.parse(JSON.parse(content))
    }

    async function register(workspace: Workspace): Promise<SavedWorkspace> {
        const workspaces = await list()
        const found = workspaces.find((entry) => entry.path === workspace.path)
        if (found) return found
        const saved = { ...workspace, id: `ws_${randomUUID()}` }
        const folder = join(dir, saved.id)
        await mkdir(folder, { recursive: true, mode: 0o700 })
        await writeFile(join(folder, 'memory.md'), '', { mode: 0o600, flag: 'wx' })
        await writeAtomic(file, JSON.stringify([...workspaces, saved], null, 2) + '\n')
        return saved
    }

    return {
        list,
        register,
        async readMemory(id: string) {
            return await readOptional(join(dir, storageId.parse(id), 'memory.md')) ?? ''
        },
    }
}

export const workspaceRepo = createWorkspaceRepo()
