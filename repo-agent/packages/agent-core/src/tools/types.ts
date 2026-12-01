import type { ToolDefinition } from '@repo-agent/shared'

export type ToolContext = { workspaceRoot: string | null; signal?: AbortSignal }

export type Tool = {
    name: string
    description: string
    parameters: Record<string, unknown>
    execute: (args: Record<string, unknown>, context: ToolContext) => unknown | Promise<unknown>
}

export function toolDefinitions(tools: readonly Tool[]): ToolDefinition[] {
    return tools.map(({ name, description, parameters }) => ({
        type: 'function',
        function: { name, description, parameters },
    }))
}

export function requireString(value: unknown, field: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`参数 ${field} 必须是非空字符串`)
    return value
}
