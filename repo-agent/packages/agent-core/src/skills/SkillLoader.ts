import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

export type SkillSummary = { name: string; description: string }
type Skill = SkillSummary & { instructions: string; builtin: boolean }

export class SkillLoader {
    private skills = new Map<string, Skill>()

    async scan(
        userDir?: string,
        builtinDir = fileURLToPath(new URL('./builtin-skills/', import.meta.url)),
    ) {
        const skills = new Map<string, Skill>()
        const userDirectories = userDir === undefined
            ? [join(homedir(), '.my-agent', 'skills'), join(homedir(), '.repo-agent', 'skills')]
            : [userDir]
        const directories = [[builtinDir, true] as const, ...userDirectories.map((directory) => [directory, false] as const)]
        for (const [directory, builtin] of directories) {
            const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
                if (error.code === 'ENOENT') return []
                throw error
            })
            for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
                if (!entry.isDirectory()) continue
                try {
                    const raw = await readFile(join(directory, entry.name, 'SKILL.md'), 'utf8')
                    const source = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw)
                    if (!source) throw new Error('缺少 YAML 元数据')
                    const meta = parse(source[1])
                    if (typeof meta?.name !== 'string' || !/^[a-z0-9-]+$/.test(meta.name)
                        || typeof meta.description !== 'string' || !meta.description.trim()) {
                        throw new Error('name 或 description 不合法')
                    }
                    skills.set(meta.name, { name: meta.name, description: meta.description, instructions: source[2].trim(), builtin })
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[skills] ${entry.name}：`, error)
                }
            }
        }
        this.skills = skills
    }

    available(builtinNames: readonly string[]): SkillSummary[] {
        return [...this.skills.values()].filter((skill) => !skill.builtin || builtinNames.includes(skill.name))
            .map(({ name, description }) => ({ name, description }))
    }

    load(name: string): string {
        const skill = this.skills.get(name)
        if (!skill) throw new Error(`未知技能：${name}`)
        return skill.instructions
    }
}
