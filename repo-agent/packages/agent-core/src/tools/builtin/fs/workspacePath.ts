import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * 文件工具只接受「用户选中的仓库根目录 + 相对路径」。
 * 任何绝对路径、../ 越界、软链接跳到目录外都会在这里被拒绝。
 */
export class WorkspaceAccessError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkspaceAccessError'
  }
}

/** 没选工作区时是 null；文件工具必须把这种情况当成正常业务错误返回给模型 */
export type WorkspaceRoot = string | null | undefined

function normalizeRoot(root: WorkspaceRoot): string {
  if (typeof root !== 'string' || !root.trim()) {
    throw new WorkspaceAccessError(
      '还没有选择工作区目录，不能读取本地文件。请先在页面顶部点击「＋ 选择仓库」',
    )
  }
  return path.resolve(root)
}

function isOutside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)
}

/** 把相对路径解析到仓库内；不做 IO，纯路径判断 */
export function resolveInsideRoot(root: WorkspaceRoot, input: string): string {
  const rootAbs = normalizeRoot(root)

  if (typeof input !== 'string' || !input.trim()) {
    throw new WorkspaceAccessError('文件路径不能为空')
  }
  if (path.isAbsolute(input)) {
    throw new WorkspaceAccessError(`只能使用相对仓库根的路径，不能传绝对路径：${input}`)
  }

  const resolved = path.resolve(rootAbs, input)
  if (isOutside(rootAbs, resolved)) {
    throw new WorkspaceAccessError(`路径越出了仓库目录：${input}`)
  }
  return resolved
}

/**
 * 软链接也必须落在仓库内：先 realpath 再比较。
 * 文件不存在时保留原始 ENOENT，调用方/测试仍能识别。
 */
export async function resolveRealInside(root: WorkspaceRoot, target: string): Promise<string> {
  const rootReal = await fs.realpath(normalizeRoot(root))
  const targetReal = await fs.realpath(target)

  if (isOutside(rootReal, targetReal)) {
    throw new WorkspaceAccessError(`路径通过软链接跳出了仓库目录：${target}`)
  }
  return targetReal
}
