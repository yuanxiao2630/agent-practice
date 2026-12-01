import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import type { AgentEvent } from '@repo-agent/shared'
import { createEventLog, migrateEventLogs } from './event-log.ts'

function taskStart(sessionId: string, taskId: string, seq = 1): AgentEvent {
    return {
        sessionId,
        taskId,
        seq,
        at: '2026-01-01T00:00:00.000Z',
        type: 'task.start',
        goal: '测试任务',
        tools: [],
    }
}

test('运行追踪在同一个文件中按追加顺序保存不同任务和会话', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-event-log-'))
    t.after(() => rm(dir, { recursive: true, force: true }))

    const log = createEventLog(dir)
    const events = [taskStart('session-a', 'task-1'), taskStart('session-b', 'task-2'), taskStart('session-a', 'task-3', 2)]
    for (const event of events) log.append(event)
    await log.flush()

    assert.deepEqual(await readdir(dir), ['llm-trace.jsonl'])
    const content = await readFile(log.file, 'utf8')
    assert.deepEqual(content.trim().split('\n').map((line) => JSON.parse(line)), events)
})

test('追踪中的长工具输出写入临时缓存，模型快照复用同一份缓存', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-trace-cache-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const cache = join(dir, 'tmp')
    const log = createEventLog(join(dir, 'logs'), cache)
    const text = '长工具输出'.repeat(10_000)
    const content = JSON.stringify({ text })
    const { sessionId, taskId, at } = taskStart('session-a', 'task-1')
    log.append({
        sessionId, taskId, at, seq: 5, type: 'tool.end', status: 'done', round: 1,
        name: 'file', toolCallId: 'call', durationMs: 1, content,
    })
    const messages = [{ role: 'tool' as const, tool_call_id: 'call', content }]
    log.append({ sessionId, taskId, at, seq: 6, type: 'model.start', round: 2, messages })
    messages[0].content = '消息数组随后继续修改'
    await log.flush()

    const [tool, model] = (await readFile(log.file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
    assert.equal(tool.contentBytes, Buffer.byteLength(content))
    assert.equal(tool.content, content.slice(0, 2048))
    assert.ok(tool.cachedOutput.startsWith('tmp/'))
    assert.equal(model.messages[0].cachedOutput, tool.cachedOutput)
    assert.deepEqual(await readdir(cache), [basename(tool.cachedOutput)])
    assert.equal(await readFile(join(dir, tool.cachedOutput), 'utf8'), content)
})

test('旧 events 聚合到追踪文件，归档原始日志且重复迁移不产生重复事件', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-trace-migration-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const previous = join(dir, 'events')
    const target = join(dir, 'logs')
    const log = createEventLog(target)
    const first = taskStart('session-a', 'task-1')
    const second = taskStart('session-b', 'task-2')
    log.append(first)
    await log.flush()
    await mkdir(previous)
    const original = [JSON.stringify(first), JSON.stringify(second), '中断的尾行'].join('\n')
    await writeFile(join(previous, 'legacy.jsonl'), original)

    assert.equal(await migrateEventLogs(previous, target), 1)
    const trace = await readFile(log.file, 'utf8')
    assert.deepEqual(trace.trim().split('\n').map((line) => JSON.parse(line)), [first, second])
    const archive = (await readdir(target)).find((file) => file.startsWith('legacy-events-'))
    assert.ok(archive)
    assert.equal(await readFile(join(target, archive, 'legacy.jsonl'), 'utf8'), original)
    assert.equal(await migrateEventLogs(previous, target), 0)
    assert.equal(await readFile(log.file, 'utf8'), trace)
})
