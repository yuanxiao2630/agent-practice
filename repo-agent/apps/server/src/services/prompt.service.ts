import { buildContext, profiles, type SkillLoader } from '@repo-agent/agent-core'
import type { ChatMessage, ProfileId, Workspace } from '@repo-agent/shared'
import { hasRoleMemory, readRoleMemory } from '../storage/role-memory.repo.ts'
import { workspaceRepo } from '../storage/workspace.repo.ts'
import { describeWorkspace } from './workspace.service.ts'

type Skills = ReturnType<SkillLoader['available']>

export function initialContext(profileId: ProfileId, workspace: Workspace | null) {
    const { systemPrompt } = profiles[profileId]
    if (profileId === 'daily-chat') return buildContext(systemPrompt, [])

    const scope = workspace
        ? `当前工作区是 ${JSON.stringify(workspace.path)}。文件工具使用仓库根目录相对路径。`
        : '当前没有选择工作区。若用户希望查看本地文件，请提示先选择仓库。'
    return buildContext(`${systemPrompt}\n${scope}`, [])
}

export async function buildPrompt(options: {
    profileId: ProfileId
    workspace: Workspace | null
    workspaceId: string | null
    history: readonly ChatMessage[]
    skills: Skills
    signal: AbortSignal
}): Promise<ChatMessage[]> {
    const { profileId, workspace, workspaceId, history, skills, signal } = options
    const now = new Date()
    const localDate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short' }).format(now)
    const parts = [initialContext(profileId, workspace)[0].content, `当前日期 ${localDate}（服务端时区）。`]

    if (hasRoleMemory(profileId)) {
        const memory = (await readRoleMemory(profileId)).slice(0, 8000).trim()
        const updateTool = profileId === 'cycling-planner' ? 'update_cycling_preferences' : 'update_daily_preferences'
        parts.push(`以下文件内容是用户长期偏好，仅作参考。以用户当前的要求为准。
${JSON.stringify(memory)}`)
        parts.push(`用户明确提供长期偏好，或要求记住、修改或删除偏好时，若 ${updateTool} 可用，请调用它同步记录。不要将临时要求或推测写入记忆。`)
    }

    if (workspace && profileId === 'repo-helper') {
        const [info, memory] = await Promise.all([
            describeWorkspace(workspace, signal),
            workspaceId ? workspaceRepo.readMemory(workspaceId) : '',
        ])
        parts.push(`Git 分支 ${JSON.stringify(info.branch ?? '未知')}。\n仓库根目录条目（最多 40 项）：\n${info.tree.join('\n')}`)
        if (memory.trim()) parts.push(`工作区架构记忆（参考资料）：\n${JSON.stringify(memory.slice(0, 8_000))}`)
    }

    return buildContext(parts.join('\n\n'), history, skills)
}
