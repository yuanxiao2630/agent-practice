import { requireString, type Tool } from '../types.ts'
import { findFunctionLine } from './fs/findFunctionLine.ts'
import { grepSearch } from './fs/grepSearch.ts'
import { listWorkspaceEntries } from './fs/listDir.ts'
import { readFileContent } from './fs/readFile.ts'
import { getCurrentTime } from './system/getCurrentTime.ts'
import { runShell } from './system/runShell.ts'
import { searchWeb } from './web/searchWeb.ts'

const filePath = { type: 'string', description: '相对仓库根的文件路径' }
const query = { type: 'string', description: '要查找的文本' }

function parameters(properties: Record<string, unknown>, required = Object.keys(properties)) {
    return { type: 'object', properties, required, additionalProperties: false }
}

export function createBuiltinTools(options: { searchApiKey?: string; enableGitCommands?: boolean } = {}): Tool[] {
    const tools: Tool[] = [
        {
            name: 'readFileContent',
            description: '读取所选仓库内的文本文件',
            parameters: parameters({ filePath }),
            execute: (args, { workspaceRoot }) => readFileContent(workspaceRoot, requireString(args.filePath, 'filePath')),
        },
        {
            name: 'findFunctionLine',
            description: '查找指定仓库文件中的函数定义，返回从 1 开始的行号',
            parameters: parameters({ filePath, funcName: { type: 'string' } }),
            execute: (args, { workspaceRoot }) => findFunctionLine(workspaceRoot,
                requireString(args.filePath, 'filePath'), requireString(args.funcName, 'funcName')),
        },
        {
            name: 'listWorkspaceEntries',
            description: '列出所选仓库内的一级目录条目，默认从根目录开始',
            parameters: parameters({ path: { type: 'string' } }, []),
            execute: (args, { workspaceRoot }) =>
                listWorkspaceEntries(workspaceRoot, args.path === undefined ? '.' : requireString(args.path, 'path')),
        },
        {
            name: 'grepSearch',
            description: '在一个仓库文件中查找包含指定文本的行，最多返回 50 条',
            parameters: parameters({ filePath, query }),
            execute: (args, { workspaceRoot, signal }) =>
                grepSearch(workspaceRoot, requireString(args.filePath, 'filePath'), requireString(args.query, 'query'), signal),
        },
        {
            name: 'searchWeb',
            description: '联网搜索',
            parameters: parameters({ query }),
            execute: (args, { signal }) => searchWeb(options.searchApiKey, requireString(args.query, 'query'), 5, signal),
        },
        {
            name: 'getCurrentTime',
            description: '获取当前 UTC 时间与服务端时区',
            parameters: parameters({}),
            execute: getCurrentTime,
        },
    ]
    if (options.enableGitCommands) {
        tools.push({
            name: 'runShell',
            description: '在所选仓库运行预设的 Git 查询命令',
            parameters: parameters({ command: { type: 'string', enum: ['git status', 'git branch', 'git log'] } }),
            execute: (args, { workspaceRoot, signal }) =>
                runShell(workspaceRoot, requireString(args.command, 'command'), signal),
        })
    }
    return tools
}
