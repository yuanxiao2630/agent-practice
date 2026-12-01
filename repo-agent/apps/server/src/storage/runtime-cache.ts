import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { API_DEBUG_CAPTURE, TMP_DIR } from '../config/index.ts'
import { appLog } from './app-log.ts'
import { writeAtomic } from './files.ts'

const previewCharacters = 2048
const maxTraceContentBytes = 64 * 1024
const maxCaptureBytes = 256 * 1024

export async function traceToolOutput(content: string, directory = TMP_DIR) {
    const contentBytes = Buffer.byteLength(content)
    if (contentBytes <= maxTraceContentBytes) return { content }

    const digest = createHash('sha256').update(content).digest('hex')
    const filename = `tool-${digest}.txt`
    const preview = content.slice(0, previewCharacters)
    try {
        await mkdir(directory, { recursive: true, mode: 0o700 })
        const file = join(directory, filename)
        await access(file).catch(async (error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error
            const temporary = `${file}.${randomUUID()}.tmp`
            try {
                await writeFile(temporary, content, { flag: 'wx', mode: 0o600 })
                await rename(temporary, file)
            } finally {
                await rm(temporary, { force: true })
            }
        })
        return { content: preview, contentBytes, cachedOutput: `tmp/${filename}` }
    } catch (error) {
        appLog.warn('[logs] 无法缓存工具输出：', error)
        return { content: preview, contentBytes, cacheError: true }
    }
}

type ApiResponse = {
    method: string
    path: string
    status: number
    body: unknown
}

const captures = new Set<Promise<void>>()

export function captureApiResponse(response: ApiResponse) {
    if (!API_DEBUG_CAPTURE || !response.path.startsWith('/api/')) return
    const { body, ...meta } = response
    const at = new Date().toISOString()
    let contents: string
    try {
        const serialized = JSON.stringify(body) ?? 'null'
        contents = Buffer.byteLength(serialized) > maxCaptureBytes
            ? JSON.stringify({ ...meta, at, bodyTruncated: true, bodyPreview: serialized.slice(0, previewCharacters) })
            : JSON.stringify({ ...meta, at, body })
    } catch (error) {
        appLog.warn('[debug] 无法序列化 API 响应：', error)
        return
    }

    const file = join(TMP_DIR, `api-${Date.now()}-${randomUUID()}.json`)
    const pending = writeAtomic(file, contents + '\n').catch((error) => appLog.warn('[debug] 无法抓取 API 响应：', error))
    captures.add(pending)
    void pending.finally(() => captures.delete(pending))
}

export async function flushApiCaptures() {
    await Promise.all(captures)
}
