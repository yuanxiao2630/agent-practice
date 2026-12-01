import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildContext } from './ContextBuilder.ts'
import { runAgentLoop } from './AgentLoop.ts'
import { PluginManager } from '../plugins/PluginManager.ts'
import { SkillLoader } from '../skills/SkillLoader.ts'
import { loadSkillTool } from '../skills/loadSkillTool.ts'
import { ToolRegistry } from '../tools/ToolRegistry.ts'

test('技能只在调用 use_skill 后进入对话，插件工具和 Hook 可运行', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'agent-extensions-test-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    await mkdir(join(root, 'sample'))
    await writeFile(join(root, 'sample', 'SKILL.md'), '---\nname: sample\ndescription: 仅展示此摘要\n---\n按需加载的正文\n')
    await writeFile(join(root, 'plugin.mjs'), `
        export default {
            tools: [{ name: 'sampleTool', description: '示例', parameters: { type: 'object' },
                execute: (args) => args.data }],
            hooks: {
                beforeRun: (run) => { if (run.message !== '示例') throw new Error('无效请求') },
                afterRun: (run, result) => { if (result.content !== '成功') throw new Error('无效结果') },
            },
        }
    `)

    const registry = new ToolRegistry()
    const plugins = new PluginManager()
    await plugins.load(['./plugin.mjs'], root, registry)
    const skills = new SkillLoader()
    await skills.scan(root)
    const summary = skills.available(['repo-onboarding'])
    registry.register('builtin', [loadSkillTool(skills, summary.map((entry) => entry.name))])
    assert.equal(registry.list().find((entry) => entry.name === 'sampleTool')?.source, 'plugin')

    const messages = buildContext('基础提示词', [{ role: 'user', content: '示例' }], summary)
    assert.match(messages[0].content, /仅展示此摘要/)
    assert.doesNotMatch(messages[0].content, /按需加载的正文/)
    const signal = new AbortController().signal
    const run = { sessionId: 'session', profileId: 'repo-helper' as const, message: '示例', signal }
    await plugins.beforeRun(run)
    const result = await runAgentLoop({
        messages, signal, tools: registry.enabledTools(), maxRounds: 2,
        model: async ({ messages: context }) => {
            if (context.length === 2) return { content: '', finishReason: 'tool_calls', toolCalls: [
                { id: 'a', type: 'function', function: { name: 'use_skill', arguments: '{"name":"sample"}' } },
                { id: 'b', type: 'function', function: { name: 'sampleTool', arguments: '{"data":"插件结果"}' } },
            ] }
            assert.match(context.at(-2)?.content ?? '', /按需加载的正文/)
            assert.match(context.at(-1)?.content ?? '', /插件结果/)
            return { content: '成功', finishReason: 'stop', toolCalls: [] }
        },
    })
    await plugins.afterRun(run, result)
    assert.deepEqual(result, { reason: 'stop', content: '成功', rounds: 2 })
})
