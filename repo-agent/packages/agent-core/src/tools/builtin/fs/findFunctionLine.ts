import { readFileContent } from './readFile.ts'
import { WorkspaceAccessError, type WorkspaceRoot } from './workspacePath.ts'

/**
 * 2. 根据函数名，查找函数定义所在行号（1开始）
 * 支持：function fn() {}、const fn = ()=>{}、export async function fn() {}
 * 注意：正则方案有局限，同名函数、嵌套函数、复杂类型会误匹配；精准版需要 tree-sitter
 */
export async function findFunctionLine(
  root: WorkspaceRoot,
  filePath: string,
  funcName: string,
): Promise<number | null> {
  if (typeof funcName !== 'string' || !funcName.trim()) {
    throw new WorkspaceAccessError('函数名不能为空')
  }

  const content = await readFileContent(root, filePath)
  const lines = content.split('\n')

  // 函数名来自模型输入，转义正则元字符，避免被当成表达式
  const safeName = funcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const reg = new RegExp(
    `(export\\s+)?(async\\s+)?function\\s+${safeName}\\s*\\(|const\\s+${safeName}\\s*=\\s*(async\\s+)?\\(`,
    'm',
  )

  for (let i = 0; i < lines.length; i++) {
    if (reg.test(lines[i])) {
      return i + 1 // 行号是 1-based
    }
  }
  return null
}
