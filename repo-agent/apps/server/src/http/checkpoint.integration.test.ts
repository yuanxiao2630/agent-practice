import assert from 'node:assert/strict'
import { createServer, type ServerResponse } from 'node:http'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { after, mock, test } from 'node:test'
import type { AgentEvent, ChatModelId, ChatModelList } from '@repo-agent/shared'
import type { Checkpoint } from '../storage/checkpoint.ts'

// 仅连接本地模型替身，不使用真实 API Key 或外部网络。
const dir = await mkdtemp(join(tmpdir(), 'agent-checkpoint-http-'))
const requests: any[] = []
const requestMetadata: { path: string | undefined; authorization: string | undefined }[] = []
let respond = (_body: any, res: ServerResponse): void => { res.end('{}') }
const model = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    requests.push(body)
    requestMetadata.push({ path: req.url, authorization: req.headers.authorization })
    res.setHeader('content-type', 'application/json')
    respond(body, res)
})
await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve))
process.env.DATA_DIR = dir
process.env.LOG_DIR = join(dir, 'logs')
const upstream = `http://127.0.0.1:${(model.address() as AddressInfo).port}`
const fetchLocal = globalThis.fetch
mock.method(globalThis, 'fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.hostname === 'api.openai.com' || url.hostname === 'api.deepseek.com') {
        return fetchLocal(new URL(url.pathname, upstream), init)
    }
    assert.equal(url.hostname, '127.0.0.1')
    return fetchLocal(input, init)
})
process.env.DEEPSEEK_BASE_URL = upstream
process.env.DEEPSEEK_API_KEY = 'test-only'
process.env.OPENAI_API_KEY = 'test-openai-only'
process.env.MODEL = 'mock-default'
process.env.MAX_ROUNDS = '1'
const { createApp } = await import('./app.ts')
const { checkpointStore } = await import('../storage/checkpoint.ts')
const { getMessages, isRunning, resetMessages, restoreSession, taskSnapshot } = await import('../services/session.service.ts')
const { clearWorkspace, setWorkspace } = await import('../services/workspace.service.ts')
const app = createApp()
await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`
after(async () => {
    mock.restoreAll()
    await Promise.all([
        new Promise<void>((resolve) => app.close(() => resolve())),
        new Promise<void>((resolve) => model.close(() => resolve())),
    ])
    await checkpointStore.flush().catch(() => {})
    await rm(dir, { recursive: true, force: true })
})

/** 模型现在统一走流式：用一个最小的 OpenAI SSE 替身，文本和 tool_call 都分片下发 */
function chunk(delta: Record<string, unknown>, finishReason: string | null = null) {
    return {
        id: 'mock-completion',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'mock',
        choices: [{ index: 0, delta, finish_reason: finishReason }],
    }
}

function writeStream(res: ServerResponse, chunks: unknown[]): void {
    res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
    })
    for (const item of chunks) res.write(`data: ${JSON.stringify(item)}\n\n`)
    res.end('data: [DONE]\n\n')
}

function completion(res: ServerResponse, content: string, calls?: any[]) {
    const chunks: unknown[] = []

    // 文本拆成两片，验证 delta 能按到达顺序拼回完整 content
    const mid = Math.floor(content.length / 2)
    for (const piece of [content.slice(0, mid), content.slice(mid)]) {
        if (piece) chunks.push(chunk({ content: piece }))
    }

    if (calls) {
        for (const [index, call] of calls.entries()) {
            const args: string = call.function.arguments
            const split = Math.floor(args.length / 2)
            // id / name 在第一片，arguments 跨两片，覆盖真实流式 tool_call 的形态
            chunks.push(chunk({
                tool_calls: [{
                    index,
                    id: call.id,
                    type: 'function',
                    function: { name: call.function.name, arguments: args.slice(0, split) },
                }],
            }))
            chunks.push(chunk({
                tool_calls: [{ index, function: { arguments: args.slice(split) } }],
            }))
        }
    }

    chunks.push(chunk({}, calls ? 'tool_calls' : 'stop'))
    writeStream(res, chunks)
}

/** 非流式替身：一次返回完整的 chat.completion，不含任何 delta */
function nonStreamCompletion(res: ServerResponse, content: string, calls?: any[]): void {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
        id: 'mock-completion',
        object: 'chat.completion',
        created: 1,
        model: 'mock',
        choices: [{
            index: 0,
            finish_reason: calls ? 'tool_calls' : 'stop',
            message: { role: 'assistant', content, ...(calls ? { tool_calls: calls } : {}) },
        }],
    }))
}

async function chat(message: string, stream?: boolean, modelId?: ChatModelId): Promise<AgentEvent[]> {
    const res = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message, stream, modelId }),
    })
    assert.equal(res.status, 200)
    return (await res.text()).split('\n\n')
        .filter((line) => line.startsWith('data: {'))
        .map((line) => JSON.parse(line.slice(6)) as AgentEvent)
}

test('chat checkpoint：模型回复和工具回执先入上下文，再保存；总结调用及完成状态也落盘', async (t) => {
    const workspace = join(dir, 'workspace')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(workspace)
    await writeFile(join(workspace, 'hello.txt'), 'hello checkpoint')
    await setWorkspace(workspace)
    await resetMessages()
    requests.length = 0
    const snapshots: Checkpoint[] = []
    const save = checkpointStore.save.bind(checkpointStore)
    t.mock.method(checkpointStore, 'save', async (checkpoint: Checkpoint) => {
        snapshots.push(structuredClone(checkpoint))
        await save(checkpoint)
    })
    respond = (_body, res) => {
        if (requests.length === 1) {
            completion(res, '', ['hello.txt', 'missing.txt'].map((filePath, index) => ({
                id: `call-${index}`, type: 'function', function: { name: 'readFileContent', arguments: JSON.stringify({ filePath }) },
            })))
        } else completion(res, '已总结')
    }

    const events = await chat('读取文件')
    assert.equal(events.at(-1)?.type, 'task.completed')

    // 流式增量：按 round 拼接后应与 model.end 的权威全文一致
    const deltas = events.filter((e) => e.type === 'model.delta')
    assert.ok(deltas.length > 0)
    const streamedText = deltas.map((e) => e.content).join('')
    const finalModelEnd = events.find((e) => e.type === 'model.end' && e.content)
    assert.equal(streamedText, finalModelEnd?.type === 'model.end' ? finalModelEnd.content : '')

    for (const event of events) {
        // 瞬时增量不落盘：不应为它保存 checkpoint
        if (event.type === 'model.delta') {
            assert.equal(snapshots.some((s) => s.lastEventSeq === event.seq), false)
            continue
        }
        const snapshot = snapshots.find((s) => s.lastEventSeq === event.seq)
        assert.ok(snapshot)
        if (event.type === 'model.end' && event.toolCallCount > 0) {
            assert.equal(snapshot.messages.at(-1)?.role, 'assistant')
            assert.deepEqual(snapshot.execution.pendingToolCallIds, ['call-0', 'call-1'])
        }
        if (event.type === 'tool.end') {
            const receipt = snapshot.messages.find((m) => m.role === 'tool' && m.tool_call_id === event.toolCallId)
            assert.equal(receipt?.content, event.content)
        }
    }
    assert.ok(events.some((e) => e.type === 'tool.end' && e.status === 'failed'))
    const checkpoint = await checkpointStore.load()
    assert.equal(checkpoint?.task?.status, 'completed')
    assert.equal(checkpoint?.task?.modelCalls, 2)
    assert.equal(checkpoint?.task?.toolCalls, 2)
    assert.equal(checkpoint?.execution.nextAction, 'done')
    assert.equal(checkpoint?.lastEventSeq, events.at(-1)?.seq)
    assert.equal(checkpoint?.messages.at(-1)?.content, '已总结')
    assert.equal(requests[0]?.stream, true)
    assert.equal(requests[1].tools, undefined)
    assert.equal(isRunning(), false)
    const log = await readFile(join(process.env.LOG_DIR!, 'llm-trace.jsonl'), 'utf8')
    const loggedTypes = log.trim().split('\n').map((line) => JSON.parse(line) as AgentEvent)
        .filter((event) => event.taskId === checkpoint?.task?.taskId)
        .map((event) => event.type)
    assert.deepEqual(
        loggedTypes,
        events.filter((event) => event.type !== 'model.delta').map((event) => event.type),
    )
    await restoreSession()
    assert.equal(taskSnapshot()?.status, 'completed')
    assert.equal(getMessages().at(-1)?.content, '已总结')
})

test('chat checkpoint：stream=false 时走非流式，工具调用和最终回答仍完整', async () => {
    const workspace = join(dir, 'workspace')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(workspace, { recursive: true })
    await writeFile(join(workspace, 'hello.txt'), 'hello checkpoint')
    await setWorkspace(workspace)
    await resetMessages()
    requests.length = 0
    respond = (_body, res) => {
        if (requests.length === 1) {
            nonStreamCompletion(res, '', [{
                id: 'call-ns',
                type: 'function',
                function: { name: 'readFileContent', arguments: JSON.stringify({ filePath: 'hello.txt' }) },
            }])
        } else {
            nonStreamCompletion(res, '非流式总结')
        }
    }

    const events = await chat('非流式读取文件', false)
    assert.deepEqual(requests.map((request) => request.stream), [false, false])
    assert.equal(events.some((event) => event.type === 'model.delta'), false)

    const toolEnd = events.find((event) => event.type === 'tool.end')
    assert.equal(toolEnd?.type === 'tool.end' ? toolEnd.status : null, 'done')
    if (toolEnd?.type === 'tool.end') assert.match(toolEnd.content, /hello checkpoint/)

    const end = events.at(-1)
    assert.equal(end?.type, 'task.completed')
    if (end?.type === 'task.completed') assert.equal(end.content, '非流式总结')

    const checkpoint = await checkpointStore.load()
    assert.equal(checkpoint?.task?.status, 'completed')
    assert.equal(checkpoint?.messages.at(-1)?.content, '非流式总结')
    assert.equal(isRunning(), false)
})

test('chat checkpoint：模型失败时保存 failed，运行锁释放', async () => {
    clearWorkspace()
    await resetMessages()
    respond = (_body, res) => {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'mock model failure', type: 'server_error' } }))
    }
    const events = await chat('测试失败')
    assert.equal(events.at(-1)?.type, 'task.failed')
    assert.equal((await checkpointStore.load())?.task?.status, 'failed')
    assert.equal(isRunning(), false)
})

test('chat checkpoint：取消请求保存 cancelled，上下文可以恢复', async () => {
    await resetMessages()
    let reachedModel!: () => void
    const requested = new Promise<void>((resolve) => { reachedModel = resolve })
    respond = (_body, res) => {
        res.on('close', () => res.end())
        reachedModel()
    }
    const pending = chat('等待取消')
    await requested
    const cancelled = await fetch(`${base}/api/chat/cancel`, { method: 'POST' })
    assert.equal(cancelled.status, 200)
    const events = await pending
    assert.equal(events.at(-1)?.type, 'task.cancelled')
    assert.equal((await checkpointStore.load())?.task?.status, 'cancelled')
    assert.equal(isRunning(), false)
    await restoreSession()
    assert.equal(taskSnapshot()?.status, 'cancelled')
    assert.equal(getMessages().at(-1)?.content, '等待取消')
})

test('chat checkpoint：存储故障报告错误，保留上次快照，不再调用模型', async (t) => {
    await resetMessages()
    const file = checkpointStore.fileFor((await checkpointStore.activeId())!)
    const before = await readFile(file, 'utf8')
    requests.length = 0
    t.mock.method(checkpointStore, 'save', async () => { throw new Error('模拟磁盘写满') })
    const events = await chat('无法保存时应停止')
    const last = events.at(-1)
    assert.equal(last?.type, 'task.failed')
    if (last?.type === 'task.failed') assert.match(last.error, /对话保存失败/)
    assert.equal(requests.length, 0)
    assert.equal(isRunning(), false)
    assert.equal(await readFile(file, 'utf8'), before)
})

test('workspace checkpoint：切换和取消选择都更新快照及会话', async () => {
    await resetMessages()
    const before = (await checkpointStore.load())?.sessionId
    const selected = await fetch(`${base}/api/workspace`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: join(dir, 'workspace') }),
    })
    assert.equal(selected.status, 200)
    const checkpoint = await checkpointStore.load()
    assert.notEqual(checkpoint?.sessionId, before)
    assert.equal(checkpoint?.task, null)
    assert.ok(checkpoint?.workspace?.endsWith('/workspace'))
    const cleared = await fetch(`${base}/api/workspace`, { method: 'DELETE' })
    assert.equal(cleared.status, 200)
    assert.equal((await checkpointStore.load())?.workspace, null)
})

test('会话与工作区分别持久化，恢复历史后继续原对话', async () => {
    const workspace = join(dir, 'workspace')
    const post = (path: string, body: unknown) => fetch(`${base}${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    await fetch(`${base}/api/workspace`, { method: 'DELETE' })
    await post('/api/reset', { profileId: 'cycling-planner' })
    respond = (_body, res) => nonStreamCompletion(res, '路线已规划')
    const cycling = (await chat('骑行到公园', false)).at(-1)!
    const cyclingRequest = requests.at(-1)
    assert.match(cyclingRequest.messages[0].content, /骑行规划助手/)
    assert.ok(!cyclingRequest.tools.some((tool: { function: { name: string } }) => tool.function.name === 'readFileContent'))

    assert.equal((await post('/api/reset', { profileId: 'repo-helper' })).status, 200)
    assert.equal((await post('/api/workspace', { path: workspace })).status, 200)
    const workspaceInfo = (await (await fetch(`${base}/api/sessions`)).json()).workspaces[0]
    await writeFile(join(dir, 'workspaces', workspaceInfo.id, 'memory.md'), '模块说明来自工作区记忆')
    respond = (_body, res) => nonStreamCompletion(res, '仓库已检查')
    const repo = (await chat('仓库结构是什么', false)).at(-1)!
    const prompt = requests.at(-1).messages[0].content
    assert.match(prompt, /当前日期 \d{4}-\d{2}-\d{2}/)
    assert.match(prompt, /hello\.txt/)
    assert.match(prompt, /模块说明来自工作区记忆/)

    const listed = await (await fetch(`${base}/api/sessions`)).json()
    const other = listed.sessions.find((entry: { id: string }) => entry.id === cycling.sessionId)
    assert.equal(other.workspaceId, null)
    assert.equal(other.profileId, 'cycling-planner')
    assert.equal(listed.sessions.find((entry: { id: string }) => entry.id === repo.sessionId).workspaceId, workspaceInfo.id)
    const sessionFile = await readFile(join(dir, 'sessions', `${repo.sessionId}.jsonl`), 'utf8')
    assert.match(sessionFile, /"role":"assistant","content":"仓库已检查"/)

    const selected = await post('/api/sessions/select', { sessionId: cycling.sessionId })
    assert.equal(selected.status, 200)
    assert.deepEqual(await selected.json(), {
        sessionId: cycling.sessionId, workspace: null, profileId: 'cycling-planner', interrupted: false,
        messages: [{ role: 'user', content: '骑行到公园' }, { role: 'assistant', content: '路线已规划' }],
    })
    const stale = await post('/api/chat', { sessionId: repo.sessionId, message: '不应进入另一个会话' })
    assert.equal(stale.status, 409)

    await restoreSession()
    await chat('距离是多少', false)
    assert.deepEqual(requests.at(-1).messages.slice(1).map((entry: { content: string }) => entry.content),
        ['骑行到公园', '路线已规划', '距离是多少'])
    assert.equal((await checkpointStore.load())?.sessionId, cycling.sessionId)
})

test('旧事件日志导入可重复运行，保留原文件和仓库关联', async () => {
    const { migrateLegacyLogs } = await import('../storage/legacy.ts')
    const { messageRepo } = await import('../storage/message.repo.ts')
    const { mkdir } = await import('node:fs/promises')
    const legacy = join(dir, 'legacy')
    await mkdir(legacy)
    const file = join(legacy, 'legacy_session.jsonl')
    const metadata = { sessionId: 'legacy_session', taskId: 'legacy_task', at: '2026-12-01T09:00:00.000Z' }
    const messages = [{ role: 'system', content: '助手' }, { role: 'user', content: '旧问题' }, { role: 'assistant', content: '旧回复' }]
    const data = [
        JSON.stringify({ ...metadata, type: 'task.start', goal: '旧问题', workspace: join(dir, 'workspace'), seq: 1 }),
        JSON.stringify({ ...metadata, type: 'task.completed', rounds: 1, messages, seq: 2 }),
        '{"interrupted write"',
    ].join('\n')
    await writeFile(file, data, 'utf8')
    await migrateLegacyLogs('', legacy)
    const snapshot = await messageRepo.load('legacy_session')
    assert.deepEqual(snapshot?.messages, messages.slice(1))
    assert.ok(snapshot?.workspaceId)
    await migrateLegacyLogs('', legacy)
    assert.equal((await messageRepo.list()).filter((record) => record.id === 'legacy_session').length, 1)
    assert.equal(await readFile(file, 'utf8'), data)
})

test('日常对话从独立会话开始，可恢复历史和原来的仓库会话', async (t) => {
    const { toolRegistry } = await import('../services/tools.service.ts')
    toolRegistry.register('mcp', [{
        name: 'testMapTool', description: '地图工具', parameters: {}, execute: () => null,
    }])
    t.after(() => toolRegistry.unregister(['testMapTool']))

    const post = (path: string, body: unknown) => fetch(`${base}${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const workspace = join(dir, 'workspace')
    assert.equal((await post('/api/reset', { profileId: 'repo-helper' })).status, 200)
    assert.equal((await post('/api/workspace', { path: workspace })).status, 200)
    respond = (_body, res) => nonStreamCompletion(res, '仓库会话回复')
    const repo = (await chat('仓库会话问题', false)).at(-1)!

    const reset = await post('/api/reset', { profileId: 'daily-chat' })
    assert.equal(reset.status, 200)
    const { sessionId, workspace: dailyWorkspace } = await reset.json()
    assert.notEqual(sessionId, repo.sessionId)
    assert.equal(dailyWorkspace, null)
    assert.equal((await post('/api/workspace', { path: workspace })).status, 409)

    respond = (_body, res) => nonStreamCompletion(res, '当然，给你一条生日祝福')
    const daily = (await chat('帮我写条生日祝福', false)).at(-1)!
    assert.equal(daily.sessionId, sessionId)
    const request = requests.at(-1)
    assert.match(request.messages[0].content, /日常对话助手/)
    assert.doesNotMatch(request.messages[0].content, /工作区|hello\.txt|仓库架构/)
    assert.deepEqual(request.messages.slice(1), [{ role: 'user', content: '帮我写条生日祝福' }])
    assert.deepEqual(request.tools.map((tool: { function: { name: string } }) => tool.function.name),
        ['searchWeb', 'getCurrentTime', 'read_role_memory', 'update_daily_preferences'])

    const list = await (await fetch(`${base}/api/sessions`)).json()
    assert.equal(list.profileId, 'daily-chat')
    const saved = list.sessions.find((item: { id: string }) => item.id === sessionId)
    assert.equal(saved.profileId, 'daily-chat')
    assert.equal(saved.workspaceId, null)

    await restoreSession()
    assert.equal((await checkpointStore.load())?.profileId, 'daily-chat')
    const original = await (await post('/api/sessions/select', { sessionId: repo.sessionId })).json()
    assert.equal(original.profileId, 'repo-helper')
    assert.equal(original.workspace.name, 'workspace')
    assert.equal(original.messages.at(-1)?.content, '仓库会话回复')

    const restored = await (await post('/api/sessions/select', { sessionId })).json()
    assert.equal(restored.profileId, 'daily-chat')
    assert.equal(restored.workspace, null)
    assert.equal(restored.messages.at(-1)?.content, '当然，给你一条生日祝福')
})

function postJson(path: string, body: unknown) {
    return fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })
}

function modelToolCalls(calls: { name: string; args: unknown }[]) {
    respond = (body, res) => {
        if (!body.tools) {
            nonStreamCompletion(res, '已处理')
            return
        }
        nonStreamCompletion(res, '', calls.map(({ name, args }, index) => ({
            id: `test-call-${index}`, type: 'function', function: { name, arguments: JSON.stringify(args) },
        })))
    }
}

test('角色偏好支持读取、部分更新和删除，切换会话仍保留并按角色隔离', async () => {
    const { initializeRoleMemories } = await import('../storage/role-memory.repo.ts')
    await initializeRoleMemories()
    const cyclingFile = join(dir, 'role-memories', 'cycling-planner.md')
    const dailyFile = join(dir, 'role-memories', 'daily-chat.md')

    assert.equal((await postJson('/api/reset', { profileId: 'cycling-planner' })).status, 200)
    modelToolCalls([
        { name: 'update_cycling_preferences', args: { homeCity: '杭州', ftpWatts: 220, terrain: '偏好平路' } },
        { name: 'read_role_memory', args: {} },
    ])
    const first = await chat('记住我常住杭州，FTP 220 瓦，偏好平路', false)
    const receipt = first.find((event) => event.type === 'tool.end' && event.name === 'read_role_memory')
    assert.ok(receipt?.type === 'tool.end' && receipt.status === 'done')
    assert.match(receipt.content, /常驻城市：杭州/)
    const initial = await readFile(cyclingFile, 'utf8')
    assert.match(initial, /FTP（瓦）：220/)
    assert.match(initial, /地形偏好：偏好平路/)
    assert.doesNotMatch(await readFile(dailyFile, 'utf8'), /杭州/)

    assert.equal((await postJson('/api/reset', { profileId: 'daily-chat' })).status, 200)
    modelToolCalls([{ name: 'update_daily_preferences', args: { answerStyle: '先给结论，附一个例子' } }])
    const dailyRequest = requests.length
    await chat('记住我喜欢先给结论并附一个例子', false)
    assert.doesNotMatch(requests[dailyRequest].messages[0].content, /杭州|FTP（瓦）/)
    assert.match(await readFile(dailyFile, 'utf8'), /回答风格：先给结论，附一个例子/)
    assert.equal(await readFile(cyclingFile, 'utf8'), initial)

    assert.equal((await postJson('/api/reset', { profileId: 'cycling-planner' })).status, 200)
    modelToolCalls([{ name: 'update_cycling_preferences', args: { ftpWatts: null, terrain: '偏好爬坡' } }])
    const cyclingRequest = requests.length
    await chat('请忘掉 FTP，改成偏好爬坡', false)
    assert.match(requests[cyclingRequest].messages[0].content, /常驻城市：杭州/)
    assert.doesNotMatch(requests[cyclingRequest].messages[0].content, /先给结论/)
    const updated = await readFile(cyclingFile, 'utf8')
    assert.match(updated, /常驻城市：杭州/)
    assert.match(updated, /地形偏好：偏好爬坡/)
    assert.doesNotMatch(updated, /FTP/)

    assert.equal((await postJson('/api/reset', { profileId: 'daily-chat' })).status, 200)
    respond = (_body, res) => nonStreamCompletion(res, '恢复后的日常对话')
    await restoreSession()
    await chat('打个招呼', false)
    assert.match(requests.at(-1).messages[0].content, /回答风格：先给结论，附一个例子/)
})

test('骑行 GPX 按会话导出，可从历史下载并保留同名文件', async () => {
    const start = await postJson('/api/reset', { profileId: 'cycling-planner' })
    assert.equal(start.status, 200)
    const { sessionId } = await start.json()
    const route = {
        filename: 'route_100km.gpx',
        title: '路线 & <测试>',
        points: [{ lat: 30.25, lon: 120.15, elevation: 8 }, { lat: 30.27, lon: 120.19 }],
    }
    modelToolCalls([
        { name: 'export_gpx', args: route },
        { name: 'export_gpx', args: { ...route, title: '备用路线' } },
        { name: 'export_gpx', args: { ...route, filename: 'invalid.gpx', points: [route.points[0]] } },
    ])
    const events = await chat('把提供的轨迹导出为 GPX', false)
    const statuses = events.flatMap((event) => event.type === 'tool.end' && event.name === 'export_gpx' ? [event.status] : [])
    assert.deepEqual(statuses, ['done', 'done', 'failed'])
    const { artifacts } = await (await fetch(`${base}/api/sessions`)).json()
    assert.deepEqual(artifacts.map((file: { filename: string }) => file.filename).sort(),
        ['route_100km.gpx', 'route_100km_2.gpx'])

    const routeArtifact = artifacts.find((item: { filename: string }) => item.filename === route.filename)
    const file = await fetch(`${base}${routeArtifact.downloadUrl}`)
    assert.equal(file.status, 200)
    assert.match(file.headers.get('content-type') ?? '', /^application\/gpx\+xml/)
    assert.match(file.headers.get('content-disposition') ?? '', /^attachment; filename=(?:"route_100km\.gpx"|route_100km\.gpx)$/)
    const xml = await file.text()
    assert.match(xml, /<name>路线 &amp; &lt;测试&gt;<\/name>/)
    assert.match(xml, /<trkpt lat="30\.25000000" lon="120\.15000000"><ele>8\.00<\/ele><\/trkpt>/)
    const folder = join(dir, 'artifacts', sessionId)
    assert.equal(xml, await readFile(join(folder, route.filename), 'utf8'))
    assert.match(await readFile(join(folder, 'route_100km_2.gpx'), 'utf8'), /备用路线/)

    await symlink(checkpointStore.fileFor(sessionId), join(folder, 'private.gpx'))
    const download = (id: string, filename: string) => fetch(
        `${base}/api/artifacts/download?${new URLSearchParams({ sessionId: id, filename })}`,
    )
    assert.equal((await download(sessionId, 'private.gpx')).status, 404)
    assert.equal((await download(sessionId, '../checkpoint.json')).status, 400)
    assert.equal((await download('missing-session', route.filename)).status, 404)

    assert.equal((await postJson('/api/reset', { profileId: 'daily-chat' })).status, 200)
    assert.deepEqual((await (await fetch(`${base}/api/sessions`)).json()).artifacts, [])
    assert.equal((await postJson('/api/sessions/select', { sessionId })).status, 200)
    await restoreSession()
    assert.deepEqual((await (await fetch(`${base}/api/sessions`)).json()).artifacts, artifacts)
    assert.equal((await download(sessionId, route.filename)).status, 200)
})

test('永久 JSONL 只保留对话，删除快照后可恢复历史继续提问', async () => {
    const reset = await postJson('/api/reset', { profileId: 'daily-chat' })
    const { sessionId } = await reset.json()
    modelToolCalls([{ name: 'read_role_memory', args: {} }])
    assert.equal((await chat('查看我的偏好', false)).at(-1)?.type, 'task.completed')
    const file = join(dir, 'sessions', `${sessionId}.jsonl`)
    const archived = (await readFile(file, 'utf8')).trimEnd().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(archived, [
        { role: 'user', content: '查看我的偏好' }, { role: 'assistant', content: '已处理' },
    ])
    assert.ok((await checkpointStore.load(sessionId))?.messages.some((message) => message.role === 'tool'))

    await postJson('/api/reset', { profileId: 'repo-helper' })
    await rm(checkpointStore.fileFor(sessionId))
    const opened = await postJson('/api/sessions/select', { sessionId })
    assert.equal(opened.status, 200)
    const history = await opened.json()
    assert.equal(history.profileId, 'daily-chat')
    assert.deepEqual(history.messages, archived)
    assert.equal((await checkpointStore.load(sessionId))?.messages[0].role, 'system')
    respond = (_body, res) => nonStreamCompletion(res, '已继续对话')
    assert.equal((await chat('补充一个问题', false)).at(-1)?.type, 'task.completed')
    assert.equal(requests.at(-1).messages[1].content, '查看我的偏好')
})

test('chat：同一会话可切换模型，检查点记录实际使用的模型', async () => {
    const res = await fetch(`${base}/api/models`)
    assert.equal(res.status, 200)
    const catalog = (await res.json()) as ChatModelList
    assert.deepEqual(catalog, {
        defaultModelId: 'configured',
        models: [
            { id: 'configured', name: 'mock-default', available: true },
            { id: 'deepseek', name: 'deepseek-flash', available: true },
            { id: 'openai', name: 'gpt-5.4-mini', available: true },
            { id: 'openai-sol', name: 'gpt-6.2-sol', available: true },
        ],
    })

    await resetMessages('daily-chat')
    respond = (_body, res) => nonStreamCompletion(res, '模型已答复')
    const first = await chat('先用默认模型', false)
    assert.equal(first.at(-1)?.type, 'task.completed')
    assert.equal(requests.at(-1).model, 'mock-default')

    const second = await chat('切换到 OpenAI', false, 'openai')
    assert.equal(second.at(-1)?.type, 'task.completed')
    assert.equal(second[0]?.sessionId, first[0]?.sessionId)
    assert.deepEqual(requestMetadata.at(-1), { path: '/v1/chat/completions', authorization: 'Bearer test-openai-only' })
    assert.equal(requests.at(-1).model, 'gpt-5.4-mini')
    assert.equal(requests.at(-1).thinking, undefined)
    assert.ok(requests.at(-1).messages.some(({ content }: { content: string }) => content === '先用默认模型'))
    assert.equal((await checkpointStore.load())?.execution.model, 'gpt-5.4-mini')

    const third = await chat('切回 DeepSeek', false, 'deepseek')
    assert.equal(third.at(-1)?.type, 'task.completed')
    assert.equal(third[0]?.sessionId, first[0]?.sessionId)
    assert.deepEqual(requestMetadata.at(-1), { path: '/chat/completions', authorization: 'Bearer test-only' })
    assert.equal(requests.at(-1).model, 'deepseek-flash')
    assert.deepEqual(requests.at(-1).thinking, { type: 'enabled' })
    assert.equal((await checkpointStore.load())?.execution.model, 'deepseek-flash')
})

test('chat：GPT-6.2 Sol 使用 Responses API，续接工具结果并支持流式和完整回答', async () => {
    await resetMessages('daily-chat')
    const reasoning = { type: 'reasoning', id: 'rs_time', summary: [], encrypted_content: 'encrypted-test' }
    const call = { type: 'function_call', id: 'fc_time', call_id: 'call_time', name: 'getCurrentTime', arguments: '{}' }
    const answer = {
        type: 'message', role: 'assistant', id: 'msg_time', status: 'completed',
        content: [{ type: 'output_text', text: '已查询时间', annotations: [] }],
    }
    let calls = 0
    respond = (body, res) => {
        calls++
        const output = calls === 1 ? [reasoning, call] : [answer]
        const response = { object: 'response', id: `resp_${calls}`, status: 'completed', output }
        if (body.stream) {
            const textEvents = calls === 1 ? [] : ['已查询', '时间'].map((delta) => ({
                type: 'response.output_text.delta', delta,
            }))
            writeStream(res, [...textEvents, { type: 'response.completed', response }])
        } else {
            res.end(JSON.stringify(response))
        }
    }

    const before = requests.length
    const events = await chat('请查询当前时间', true, 'openai-sol')
    assert.equal(events.at(-1)?.type, 'task.completed')
    assert.equal(calls, 2)
    assert.deepEqual(requestMetadata.at(-1), { path: '/v1/responses', authorization: 'Bearer test-openai-only' })
    const [first, second] = requests.slice(before)
    assert.equal(first.model, 'gpt-6.2-sol')
    assert.equal(first.store, false)
    assert.deepEqual(first.include, ['reasoning.encrypted_content'])
    assert.equal(first.input[0].role, 'developer')
    assert.ok(first.tools.some((tool: { type: string; name: string; strict: boolean }) =>
        tool.type === 'function' && tool.name === 'getCurrentTime' && tool.strict === false))
    assert.deepEqual(second.input.slice(0, first.input.length + 2), [...first.input, reasoning, call])
    const result = events.find((event) => event.type === 'tool.end')
    assert.equal(result?.status, 'done')
    assert.deepEqual(second.input[first.input.length + 2], {
        type: 'function_call_output', call_id: 'call_time', output: result?.content,
    })
    assert.deepEqual(events.filter((event) => event.type === 'model.delta').map((event) => event.content), ['已查询', '时间'])
    assert.equal((await checkpointStore.load())?.execution.model, 'gpt-6.2-sol')

    const followUp = await chat('再说一次', false, 'openai-sol')
    assert.equal(followUp.at(-1)?.type, 'task.completed')
    const completed = followUp.find((event) => event.type === 'task.completed')
    assert.equal(completed?.content, '已查询时间')
    assert.equal(followUp.some((event) => event.type === 'model.delta'), false)
    const history = requests.at(-1).input
    assert.deepEqual(history.slice(2, 4), [
        { type: 'function_call', call_id: 'call_time', name: 'getCurrentTime', arguments: '{}' },
        { type: 'function_call_output', call_id: 'call_time', output: result?.content },
    ])
    assert.deepEqual(history.at(-1), { role: 'user', content: '再说一次' })
})
