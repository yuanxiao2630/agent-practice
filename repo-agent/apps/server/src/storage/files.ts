import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

export async function readOptional(file: string): Promise<string | null> {
    try {
        return await readFile(file, 'utf8')
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
    }
}

export async function writeAtomic(file: string, data: string) {
    const parent = dirname(file)
    await mkdir(parent, { recursive: true, mode: 0o700 })
    const temporary = `${file}.tmp`
    try {
        const handle = await open(temporary, 'w', 0o600)
        try {
            await handle.writeFile(data, 'utf8')
            await handle.sync()
        } finally { await handle.close() }
        await rename(temporary, file)
        const directory = await open(parent, 'r')
        try { await directory.sync() } finally { await directory.close() }
    } finally {
        await rm(temporary, { force: true })
    }
}
