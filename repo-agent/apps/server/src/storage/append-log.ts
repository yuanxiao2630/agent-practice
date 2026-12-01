import { appendFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

export function createLogWriter(file: string) {
    let pending = Promise.resolve()
    return {
        append(serialize: () => string | Promise<string>) {
            pending = pending.then(async () => {
                const line = await serialize()
                await mkdir(dirname(file), { recursive: true, mode: 0o700 })
                await appendFile(file, line + '\n', { encoding: 'utf8', mode: 0o600 })
            }).catch((error) => console.error('[logs] 写入失败：', file, error))
        },
        flush: () => pending,
    }
}
