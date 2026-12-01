import { McpManager, ToolRegistry } from '@repo-agent/agent-core'
import { mcpConfiguration } from '../src/config/index.ts'

const { amap } = mcpConfiguration()
if (!amap) throw new Error('请配置 AMAP_WEB_KEY 或在 .data/config.json 中配置 amap')

const mcp = new McpManager()
const registry = new ToolRegistry()
try {
    await mcp.start({ amap }, registry)
    const count = registry.list().length
    if (!count) throw new Error('高德 MCP 暂无可用工具')
    console.log(`高德 MCP 已连接（${count} 个工具）`)
} finally {
    await mcp.close()
}
