import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { McpManager } from './McpManager.ts'
import { ToolRegistry } from '../tools/ToolRegistry.ts'

test('MCP stdio 工具通过统一接口注册、执行和关闭', async () => {
    const mcp = new McpManager()
    const tools = new ToolRegistry()
    try {
        await mcp.start({ local: { type: 'stdio', command: process.execPath, prefix: 'local_',
            args: ['--input-type=module', '--eval', `
                import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
                import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
                const server = new McpServer({ name: 'test', version: '1' });
                server.registerTool('hello', { description: '测试工具' }, () => ({
                    content: [{ type: 'text', text: '来自本地 MCP' }],
                }));
                await server.connect(new StdioServerTransport());
            `] } }, tools)
        const [tool] = tools.enabledTools()
        assert.equal(tool?.name, 'local_hello')
        assert.deepEqual(await tool.execute({}, { workspaceRoot: null }), {
            content: [{ type: 'text', text: '来自本地 MCP' }],
        })
    } finally {
        await mcp.close()
    }
    assert.deepEqual(tools.list(), [])
})

test('MCP 支持带自定义请求头的 Streamable HTTP 和 SSE', async () => {
    const echoServer = () => {
        const server = new McpServer({ name: 'local', version: '1' })
        server.registerTool('hello', {}, () => ({ content: [{ type: 'text', text: '已调用' }] }))
        return server
    }
    let sse: SSEServerTransport | undefined
    const remote = createServer(async (req, res) => {
        try {
            if (req.headers['x-local-test'] !== 'secret') {
                res.writeHead(401).end()
            } else if (req.url === '/mcp') {
                const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
                const server = echoServer()
                res.once('close', () => void server.close())
                await server.connect(transport)
                await transport.handleRequest(req, res)
            } else if (req.url === '/sse') {
                sse = new SSEServerTransport('/messages', res)
                await echoServer().connect(sse)
            } else if (req.url?.startsWith('/messages?') && sse) {
                await sse.handlePostMessage(req, res)
            } else {
                res.writeHead(404).end()
            }
        } catch (error) {
            res.destroy(error as Error)
        }
    })
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(remote.address() as AddressInfo).port}`
    const mcp = new McpManager()
    const tools = new ToolRegistry()
    const headers = { 'x-local-test': 'secret' }
    try {
        await mcp.start({
            http: { type: 'http', url: `${base}/mcp`, prefix: 'http_', headers },
            sse: { type: 'sse', url: `${base}/sse`, prefix: 'sse_', headers },
        }, tools)
        const enabled = tools.enabledTools()
        assert.deepEqual(enabled.map((tool) => tool.name), ['http_hello', 'sse_hello'])
        for (const tool of enabled) {
            assert.deepEqual(await tool.execute({}, { workspaceRoot: null }), {
                content: [{ type: 'text', text: '已调用' }],
            })
        }
    } finally {
        await mcp.close()
        await sse?.close()
        remote.closeAllConnections()
        await new Promise<void>((resolve) => remote.close(() => resolve()))
    }
})
