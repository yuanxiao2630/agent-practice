import type { ChatMessage } from '@repo-agent/shared'
import type { SkillSummary } from '../skills/SkillLoader.ts'

export function buildContext(
    systemPrompt: string,
    history: readonly ChatMessage[],
    skills: readonly SkillSummary[] = [],
): ChatMessage[] {
    const catalog = skills.map(({ name, description }) => `- ${name}：${description}`).join('\n')
    const content = catalog
        ? `${systemPrompt}\n\n按需技能（调用 use_skill 读取完整说明）：\n${catalog}`
        : systemPrompt
    return [{ role: 'system', content }, ...history.filter((entry) => entry.role !== 'system')]
}

export function buildFinalAnswerPrompt(maxRounds: number): string {
    return `已达到最大工具调用轮次（${maxRounds} 轮）。请基于已有结果直接总结，说明还有哪些信息无法确认。`
}
