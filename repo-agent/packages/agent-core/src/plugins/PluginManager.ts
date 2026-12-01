import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ProfileId } from '@repo-agent/shared'
import type { AgentResult } from '../runtime/AgentLoop.ts'
import type { ToolRegistry } from '../tools/ToolRegistry.ts'
import type { Tool } from '../tools/types.ts'

export type PluginRun = { sessionId: string; profileId: ProfileId; message: string; signal: AbortSignal }
type Hooks = {
    beforeRun?: (run: PluginRun) => void | Promise<void>
    afterRun?: (run: PluginRun, result: AgentResult) => void | Promise<void>
}
type Plugin = { tools?: Tool[]; hooks?: Hooks }

export class PluginManager {
    private readonly hooks: Hooks[] = []

    async load(specifiers: string[], baseDirectory: string, registry: ToolRegistry) {
        for (const specifier of specifiers) {
            const id = /^(?:\.|\/)/.test(specifier) ? pathToFileURL(resolve(baseDirectory, specifier)).href : specifier
            const imported = await import(id)
            const plugin: Plugin = imported.default ?? imported
            const tools = plugin.tools ?? []
            if (!Array.isArray(tools) || tools.some((tool) => typeof tool?.name !== 'string'
                || typeof tool.description !== 'string' || typeof tool.execute !== 'function'
                || !tool.parameters || typeof tool.parameters !== 'object' || Array.isArray(tool.parameters))) {
                throw new Error(`插件工具格式无效：${specifier}`)
            }
            if (plugin.hooks && (typeof plugin.hooks !== 'object'
                || Object.values(plugin.hooks).some((hook) => typeof hook !== 'function'))) {
                throw new Error(`插件 Hook 格式无效：${specifier}`)
            }
            registry.register('plugin', tools)
            if (plugin.hooks) this.hooks.push(plugin.hooks)
        }
    }

    async beforeRun(run: PluginRun) {
        for (const hooks of this.hooks) {
            run.signal.throwIfAborted()
            await hooks.beforeRun?.(run)
        }
    }

    async afterRun(run: PluginRun, result: AgentResult) {
        for (const hooks of this.hooks) {
            run.signal.throwIfAborted()
            await hooks.afterRun?.(run, result)
        }
    }
}
