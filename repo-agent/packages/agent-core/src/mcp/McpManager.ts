import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { mcpToToolAdapter } from './mcpToToolAdapter.ts'
import type { ToolRegistry } from '../tools/ToolRegistry.ts'
import type { Tool } from '../tools/types.ts'

export type McpServerConfig = { prefix?: string } & (
    | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
    | { type: 'sse' | 'http'; url: string; headers?: Record<string, string> }
)

export class McpManager {
    private readonly clients = new Map<Client, { registry: ToolRegistry; names: string[] }>()

    async start(servers: Record<string, McpServerConfig>, registry: ToolRegistry) {
        const connections = await Promise.all(Object.entries(servers).map(async ([name, config]) => {
            const client = new Client({ name: 'repo-agent', version: '1.0.0' })
            try {
                const transport = config.type === 'stdio'
                    ? new StdioClientTransport({ command: config.command, args: config.args, env: config.env, cwd: config.cwd })
                    : config.type === 'sse'
                        ? new SSEClientTransport(new URL(config.url), { requestInit: { headers: config.headers } })
                        : new StreamableHTTPClientTransport(new URL(config.url), { requestInit: { headers: config.headers } })
                const deadline = new AbortController()
                try {
                    await Promise.race([
                        client.connect(transport, { timeout: 5_000 }),
                        delay(5_000, undefined, { signal: deadline.signal, ref: false }).then(() => {
                            throw new Error('MCP 连接超时')
                        }),
                    ])
                } finally {
                    deadline.abort()
                }
                const tools: Tool[] = []
                let cursor: string | undefined
                const visited = new Set<string>()
                do {
                    const page = await client.listTools({ cursor }, { timeout: 5_000 })
                    tools.push(...page.tools.map((tool) => mcpToToolAdapter(client, tool, config.prefix)))
                    cursor = page.nextCursor
                    if (cursor && visited.has(cursor)) throw new Error('工具列表分页游标重复')
                    if (cursor) visited.add(cursor)
                } while (cursor)
                return { name, client, tools }
            } catch (error) {
                console.warn(`[mcp] ${name} 无法连接（${error instanceof Error ? error.name : 'Error'}）`)
                await client.close().catch(() => {})
                return null
            }
        }))
        for (const connection of connections) {
            if (!connection) continue
            try {
                registry.register('mcp', connection.tools)
                this.clients.set(connection.client, { registry, names: connection.tools.map((tool) => tool.name) })
            } catch (error) {
                console.warn(`[mcp] ${connection.name} 工具注册失败：`, error)
                await connection.client.close().catch(() => {})
            }
        }
    }

    async close() {
        const clients = [...this.clients]
        this.clients.clear()
        await Promise.allSettled(clients.map(([client, { registry, names }]) => {
            registry.unregister(names)
            return client.close()
        }))
    }
}
