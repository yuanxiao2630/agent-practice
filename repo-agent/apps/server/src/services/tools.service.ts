import {
    createBuiltinTools, loadSkillTool, McpManager, PluginManager, profiles, SkillLoader, ToolRegistry,
} from '@repo-agent/agent-core'
import type { ProfileId } from '@repo-agent/shared'
import { DATA_DIR, ENABLE_GIT_COMMANDS, mcpConfiguration, PLUGINS, SEARCH_API_KEY } from '../config/index.ts'
import { appLog } from '../storage/app-log.ts'
import { sessionTools } from './session-tools.ts'

export const toolRegistry = new ToolRegistry()
export const plugins = new PluginManager()
const mcp = new McpManager()
const skills = new SkillLoader()

toolRegistry.register('builtin', [
    ...createBuiltinTools({ searchApiKey: SEARCH_API_KEY, enableGitCommands: ENABLE_GIT_COMMANDS }),
    ...sessionTools,
])

export async function startTools() {
    await skills.scan().catch((error: unknown) => appLog.warn('[skills] 无法扫描技能：', error))
    if (skills.available(['repo-onboarding']).length) {
        toolRegistry.register('builtin', [loadSkillTool(skills, skills.available(['repo-onboarding']).map((skill) => skill.name))])
    }
    await plugins.load(PLUGINS, DATA_DIR, toolRegistry)
    await mcp.start(mcpConfiguration(), toolRegistry)
}

export function toolsFor(profileId: ProfileId) {
    const profile = profiles[profileId]
    const tools = toolRegistry.enabledTools(({ name, source }) => source === 'builtin'
        ? profile.builtinTools.includes(name)
        : (profile.allowExternalTools ?? true))
    const skillTool = tools.find((tool) => tool.name === 'use_skill')
    const available = skillTool ? skills.available(profile.skills) : []
    const selected = tools.filter((tool) => tool !== skillTool)
    if (available.length) selected.push(loadSkillTool(skills, available.map((skill) => skill.name)))
    return { tools: selected, skills: available }
}

export const closeTools = () => mcp.close()
