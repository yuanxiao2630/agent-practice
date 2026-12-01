import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { migrateArchivedCheckpoints } from './checkpoint-migration.ts'
import { createCheckpointStore, parseCheckpoint, type Checkpoint } from './checkpoint.ts'
import { createTaskState, TaskPhase, TaskStatus } from '../types/task-state.ts'

function exampleCheckpoint(): Checkpoint {
    return {
        version: 1,
        sessionId: 'session-test',
        lastEventSeq: 0,
        savedAt: new Date().toISOString(),
        task: null,
        messages: [{ role: 'system', content: 'test' }],
        workspace: null,
        execution: { model: 'test-model', maxRounds: 10, round: 0, nextAction: 'done', pendingToolCallIds: [] },
    }
}

test('checkpoint：不存在时返回 null，忽略未提交的 tmp 文件', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-checkpoint-'))
    try {
        const store = createCheckpointStore(dir)
        const file = store.fileFor('session-test')
        await writeFile(`${file}.tmp`, JSON.stringify(exampleCheckpoint()))
        assert.equal(await store.load(), null)
    } finally { await rm(dir, { recursive: true, force: true }) }
})

test('checkpoint：串行原子保存，入队后修改原对象不影响快照', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-checkpoint-'))
    try {
        const store = createCheckpointStore(dir)
        const checkpoint = exampleCheckpoint()
        const first = store.save(checkpoint)
        checkpoint.messages.push({ role: 'user', content: 'second' })
        await first
        assert.equal((await store.load())?.messages.length, 1)

        const second = store.save(checkpoint)
        checkpoint.messages.push({ role: 'assistant', content: 'third' })
        const third = store.save(checkpoint)
        await Promise.all([second, third, store.flush()])
        assert.deepEqual((await store.load())?.messages, checkpoint.messages)
        assert.deepEqual((await readdir(dir)).sort(), ['.active.json', 'session-test.checkpoint.json'])
    } finally { await rm(dir, { recursive: true, force: true }) }
})

test('checkpoint：损坏、版本错误、字段缺失均报错，原文件保留', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-checkpoint-'))
    try {
        const store = createCheckpointStore(dir)
        const file = store.fileFor('session-test')
        for (const contents of ['{broken', JSON.stringify({ ...exampleCheckpoint(), version: 2 }), '{}']) {
            await writeFile(file, contents)
            await assert.rejects(store.load('session-test'), /无法恢复 checkpoint/)
            assert.equal(await readFile(file, 'utf8'), contents)
        }
    } finally { await rm(dir, { recursive: true, force: true }) }
})

test('checkpoint：写入失败不破坏旧文件，后续写入仍可成功', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-checkpoint-'))
    try {
        const store = createCheckpointStore(dir)
        const file = store.fileFor('session-test')
        await store.save(exampleCheckpoint())
        const original = await readFile(file, 'utf8')
        // 用目录占据临时文件路径，确定性模拟写入失败（不依赖当前用户权限）。
        await mkdir(`${file}.tmp`)
        await assert.rejects(store.save(exampleCheckpoint()))
        assert.equal(await readFile(file, 'utf8'), original)
        await rm(`${file}.tmp`, { recursive: true })
        await store.save(exampleCheckpoint())
        assert.ok(await store.load())
    } finally { await rm(dir, { recursive: true, force: true }) }
})

test('checkpoint：拒绝不匹配的 seq、会话、轮次、工具 ID 和非法历史消息', () => {
    assert.throws(() => parseCheckpoint({ ...exampleCheckpoint(), lastEventSeq: 1 }))
    assert.throws(() => parseCheckpoint({ ...exampleCheckpoint(), workspace: '../relative' }))
    assert.throws(() => parseCheckpoint({ ...exampleCheckpoint(), execution: { ...exampleCheckpoint().execution, round: 1 } }))
    assert.throws(() => parseCheckpoint({ ...exampleCheckpoint(), messages: [{ role: 'tool', tool_call_id: 'orphan', content: '' }] }))

    const checkpoint = exampleCheckpoint()
    checkpoint.task = createTaskState('test', undefined, checkpoint.sessionId)
    checkpoint.task.status = TaskStatus.Running
    checkpoint.task.phase = TaskPhase.RunningTools
    checkpoint.execution.nextAction = 'run_tools'
    checkpoint.messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'test', arguments: '{}' } }] })
    assert.throws(() => parseCheckpoint(checkpoint), /待执行工具/)
    checkpoint.execution.pendingToolCallIds = ['call-1']
    assert.ok(parseCheckpoint(checkpoint))
    assert.throws(() => parseCheckpoint({ ...checkpoint, sessionId: 'wrong-session' }), /会话不匹配/)
    checkpoint.messages.push({ role: 'user', content: 'invalid before tool receipt' })
    assert.throws(() => parseCheckpoint(checkpoint), /历史工具调用/)
})

test('checkpoint：每会话只保留最新快照，迁移历史不切换当前会话', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-session-checkpoints-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const store = createCheckpointStore(dir)
    const current = exampleCheckpoint()
    const history = { ...exampleCheckpoint(), sessionId: 'history' }

    await store.save(current)
    current.messages.push({ role: 'user', content: '更新后的消息' })
    await store.save(current)
    await store.saveHistorical(history)
    await store.saveHistorical({ ...current, messages: [{ role: 'system', content: '较旧的快照' }] })
    assert.equal(await store.activeId(), current.sessionId)
    assert.deepEqual((await store.load())?.messages, current.messages)
    assert.deepEqual(await store.load(history.sessionId), history)
    assert.deepEqual((await readdir(dir)).sort(), ['.active.json', 'history.checkpoint.json', 'session-test.checkpoint.json'])
})

test('迁移旧版会话时保留完整快照，长期文件只保留对话', async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'agent-checkpoint-layout-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const sessions = join(dir, 'sessions')
    const store = createCheckpointStore(join(dir, 'checkpoints'))
    await mkdir(sessions)

    const old = exampleCheckpoint()
    old.messages.push(
        { role: 'user', content: '旧问题' },
        { role: 'assistant', content: '先调用工具', tool_calls: [{ id: 'old-call', type: 'function', function: { name: 'readFileContent', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'old-call', content: '旧工具回执' },
        { role: 'assistant', content: '旧答复' },
    )
    const { messages, ...meta } = old
    const file = join(sessions, `${old.sessionId}.jsonl`)
    await writeFile(file, [meta, ...messages].map((item) => JSON.stringify(item)).join('\n') + '\n')
    assert.equal(await migrateArchivedCheckpoints(sessions, store), 1)
    assert.equal(await store.activeId(), null)
    assert.deepEqual(await store.load(old.sessionId), old)
    const raw = await readFile(file, 'utf8')
    assert.deepEqual(raw.trimEnd().split('\n').map((row) => JSON.parse(row)),
        [{ role: 'user', content: '旧问题' }, { role: 'assistant', content: '旧答复' }])
    const index = JSON.parse(await readFile(join(sessions, 'index.json'), 'utf8'))
    assert.equal(index[0]?.id, old.sessionId)
    assert.equal(await migrateArchivedCheckpoints(sessions, store), 0)
    assert.equal(await readFile(file, 'utf8'), raw)
})
