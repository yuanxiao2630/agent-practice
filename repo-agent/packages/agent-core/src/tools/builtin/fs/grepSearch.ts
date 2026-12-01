import fs from 'node:fs/promises'
import { resolveInsideRoot, resolveRealInside, WorkspaceAccessError } from './workspacePath.ts'

export async function grepSearch(root: string | null, filePath: string, query: string, signal?: AbortSignal) {
    const real = await resolveRealInside(root, resolveInsideRoot(root, filePath))
    const stat = await fs.stat(real)
    if (!stat.isFile() || stat.size > 1_000_000) throw new WorkspaceAccessError('仅支持 1 MB 以内的文本文件')
    const text = await fs.readFile(real, { encoding: 'utf8', signal })
    const matches: { line: number; text: string }[] = []
    for (const [index, line] of text.split('\n').entries()) {
        if (line.includes(query)) matches.push({ line: index + 1, text: line.slice(0, 500) })
        if (matches.length === 50) break
    }
    return matches
}
