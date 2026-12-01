import fs from 'node:fs/promises'
import { resolveInsideRoot, resolveRealInside, WorkspaceAccessError, type WorkspaceRoot } from './workspacePath.ts'

/**
 * 3. 列出仓库内某个目录的条目（区分文件/文件夹，不递归）
 * @param root 用户选中的仓库根目录
 * @param dirPath 相对仓库根的目录，默认根目录
 */
export async function listWorkspaceEntries(root: WorkspaceRoot, dirPath = '.') {
  const resolved = resolveInsideRoot(root, dirPath)
  const real = await resolveRealInside(root, resolved)

  const stat = await fs.stat(real)
  if (!stat.isDirectory()) throw new WorkspaceAccessError(`不是目录：${dirPath}`)

  const entries = await fs.readdir(real, { withFileTypes: true })
  return entries.map((e) => ({
    name: e.name,
    isDirectory: e.isDirectory(),
    isFile: e.isFile(),
    isSymbolicLink: e.isSymbolicLink(),
  }))
}
