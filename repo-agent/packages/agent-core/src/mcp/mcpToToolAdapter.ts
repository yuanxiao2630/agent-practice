import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { Tool as McpTool } from '@modelcontextprotocol/sdk/types.js'
import type { Tool } from '../tools/types.ts'

export function mcpToToolAdapter(client: Client, descriptor: McpTool, prefix = ''): Tool {
    return {
        name: `${prefix}${descriptor.name}`,
        description: descriptor.description ?? '',
        parameters: descriptor.inputSchema,
        async execute(args, { signal }) {
            const result = await client.callTool({ name: descriptor.name, arguments: args }, undefined, { signal, timeout: 30_000 })
            if (result.isError) throw new Error(JSON.stringify(result.content))
            return result
        },
    }
}
