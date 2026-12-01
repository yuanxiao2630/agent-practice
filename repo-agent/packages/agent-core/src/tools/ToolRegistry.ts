import type { ToolInfo, ToolSource } from '@repo-agent/shared'
import type { Tool } from './types.ts'

export class ToolRegistry {
    private readonly entries = new Map<string, { tool: Tool; source: ToolSource; enabled: boolean }>()

    register(source: ToolSource, tools: readonly Tool[]) {
        const names = new Set<string>()
        for (const tool of tools) {
            if (!/^[a-zA-Z0-9_-]{1,64}$/.test(tool.name) || names.has(tool.name) || this.entries.has(tool.name)) {
                throw new Error(`工具名称无效或已注册：${tool.name}`)
            }
            names.add(tool.name)
        }
        for (const tool of tools) this.entries.set(tool.name, { tool, source, enabled: true })
    }

    unregister(names: Iterable<string>) {
        for (const name of names) this.entries.delete(name)
    }

    isEnabled(name: string) { return this.entries.get(name)?.enabled ?? false }

    enabledTools(allow: (info: ToolInfo) => boolean = () => true): Tool[] {
        return this.list().filter((entry) => entry.enabled && allow(entry))
            .map((entry) => this.entries.get(entry.name)!.tool)
    }

    setEnabled(name: string, enabled: boolean): boolean {
        if (name === '*') {
            for (const entry of this.entries.values()) entry.enabled = enabled
            return true
        }
        const entry = this.entries.get(name)
        if (!entry) return false
        entry.enabled = enabled
        return true
    }

    setSourceEnabled(source: ToolSource, enabled: boolean): boolean {
        const entries = [...this.entries.values()].filter((entry) => entry.source === source)
        for (const entry of entries) entry.enabled = enabled
        return entries.length > 0
    }

    list(): ToolInfo[] {
        return [...this.entries.values()].map(({ tool: { name, description }, source, enabled }) =>
            ({ name, description, source, enabled }))
    }

    snapshot() {
        const tools = this.list()
        return { tools, enabled: tools.filter((tool) => tool.enabled).length, total: tools.length }
    }
}
