import fs from 'node:fs/promises'
import { resolveInsideRoot, resolveRealInside, WorkspaceAccessError, type WorkspaceRoot } from './workspacePath.ts'

/**
 * 1. 读取仓库内的文本文件
 * @param root 用户选中的仓库根目录
 * @param filePath 相对仓库根的路径
 */
export async function readFileContent(root: WorkspaceRoot, filePath: string): Promise<string> {
  const resolved = resolveInsideRoot(root, filePath)
  const real = await resolveRealInside(root, resolved)

  const stat = await fs.stat(real)
  if (!stat.isFile()) throw new WorkspaceAccessError(`不是文件：${filePath}`)

  return fs.readFile(real, 'utf-8')
}
