import { requireString, type Tool } from '../tools/types.ts'
import type { SkillLoader } from './SkillLoader.ts'

export function loadSkillTool(loader: SkillLoader, names: readonly string[]): Tool {
    return {
        name: 'use_skill',
        description: '读取一项按需技能的完整说明',
        parameters: {
            type: 'object',
            properties: { name: { type: 'string', enum: names } },
            required: ['name'],
            additionalProperties: false,
        },
        execute(args) {
            const name = requireString(args.name, 'name')
            if (!names.includes(name)) throw new Error(`当前角色没有启用技能：${name}`)
            return loader.load(name)
        },
    }
}
