import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, mkdir, open, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { SessionArtifact } from '@repo-agent/shared'
import { ARTIFACTS_DIR } from '../config/index.ts'
import { storageId } from './workspace.repo.ts'

export const gpxFilename = z.string().regex(/^[A-Za-z0-9_-]{1,100}\.gpx$/)

async function sessionDirectory(sessionId: string, create = false) {
    const name = storageId.parse(sessionId)
    const directory = join(ARTIFACTS_DIR, name)
    try {
        if (create) await mkdir(directory, { recursive: true, mode: 0o700 })
        const [root, actual] = await Promise.all([realpath(ARTIFACTS_DIR), realpath(directory)])
        if (actual === join(root, name)) return actual
        if (!create) return null
        throw new Error('会话文件目录无效')
    } catch (error) {
        if (!create && (error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
    }
}

function artifactFor(sessionId: string, filename: string): SessionArtifact {
    const query = new URLSearchParams({ sessionId, filename })
    return { filename, downloadUrl: `/api/artifacts/download?${query}` }
}

export async function listArtifacts(sessionId: string): Promise<SessionArtifact[]> {
    const directory = await sessionDirectory(sessionId)
    if (!directory) return []
    const entries = await readdir(directory, { withFileTypes: true })
    return entries.filter((entry) => entry.isFile() && gpxFilename.safeParse(entry.name).success)
        .map((entry) => artifactFor(sessionId, entry.name))
        .sort((left, right) => left.filename.localeCompare(right.filename))
}

export async function readArtifact(sessionId: string, filename: string): Promise<Buffer | null> {
    const name = gpxFilename.parse(filename)
    const directory = await sessionDirectory(sessionId)
    if (!directory) return null
    try {
        const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        try {
            const stat = await file.stat()
            return stat.isFile() && stat.size <= 3_000_000 ? await file.readFile() : null
        } finally {
            await file.close()
        }
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ELOOP') return null
        throw error
    }
}

export async function saveGpx(sessionId: string, filename: string, contents: string): Promise<SessionArtifact> {
    const name = gpxFilename.parse(filename)
    const directory = await sessionDirectory(sessionId, true)
    if (!directory) throw new Error('无法创建会话文件目录')
    const temporary = join(directory, `.${randomUUID()}.tmp`)
    const stem = name.slice(0, -4)
    try {
        await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
        // 将完整文件一次性发布，重名时保留之前的导出。
        for (let count = 1; count <= 10_000; count++) {
            const suffix = count === 1 ? '' : `_${count}`
            const candidate = `${stem.slice(0, 100 - suffix.length)}${suffix}.gpx`
            try {
                await link(temporary, join(directory, candidate))
                return artifactFor(sessionId, candidate)
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
            }
        }
        throw new Error('存在过多同名文件，请修改文件名')
    } finally {
        await rm(temporary, { force: true })
    }
}
