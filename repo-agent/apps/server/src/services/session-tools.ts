import { z } from 'zod'
import type { Tool } from '@repo-agent/agent-core'
import { hasRoleMemory, readRoleMemory, updateRoleMemory, type MemoryRole } from '../storage/role-memory.repo.ts'
import { exportGpx, gpxExport } from './gpx.service.ts'
import { currentRun, getProfileId } from './session.service.ts'

const preference = z.string().trim().min(1).max(500).regex(/^[^\r\n]+$/).nullable()
const cyclingPreferences = z.strictObject({
    homeCity: preference.optional().describe('用户明确给出的常驻城市'),
    ftpWatts: z.number().int().positive().nullable().optional().describe('用户提供的 FTP，单位瓦'),
    terrain: preference.optional().describe('用户长期偏好的路线地形，如平路、爬坡或混合'),
})
const dailyPreferences = z.strictObject({
    answerStyle: preference.describe('日常回答的长期偏好，如语言、语气、详略或格式'),
})

function parameters(schema: z.ZodType): Record<string, unknown> {
    const { $schema: _meta, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })
    return json
}

function checkRole(role: MemoryRole) {
    if (getProfileId() !== role) throw new Error('该工具只适用于对应的助手角色')
}

export const sessionTools: Tool[] = [
    {
        name: 'read_role_memory',
        description: '读取当前角色的长期偏好。',
        parameters: parameters(z.strictObject({})),
        async execute() {
            const role = getProfileId()
            if (!hasRoleMemory(role)) throw new Error('当前角色没有长期偏好文件')
            return (await readRoleMemory(role)).slice(0, 8000)
        },
    },
    {
        name: 'update_cycling_preferences',
        description: '保存用户明确提供的长期骑行偏好。只传需要更新的字段，传 null 删除对应偏好。',
        parameters: parameters(cyclingPreferences),
        async execute(args, { signal }) {
            checkRole('cycling-planner')
            const patch = cyclingPreferences.parse(args)
            const fields: Record<string, string | number | null> = {}
            if (patch.homeCity !== undefined) fields['常驻城市'] = patch.homeCity
            if (patch.ftpWatts !== undefined) fields['FTP（瓦）'] = patch.ftpWatts
            if (patch.terrain !== undefined) fields['地形偏好'] = patch.terrain
            if (Object.keys(fields).length === 0) throw new Error('请至少指定一项偏好')
            signal?.throwIfAborted()
            await updateRoleMemory('cycling-planner', fields)
            return { saved: true }
        },
    },
    {
        name: 'update_daily_preferences',
        description: '保存用户明确提出的长期回答风格。传入完整的新风格说明，或传 null 清除。',
        parameters: parameters(dailyPreferences),
        async execute(args, { signal }) {
            checkRole('daily-chat')
            const { answerStyle } = dailyPreferences.parse(args)
            signal?.throwIfAborted()
            await updateRoleMemory('daily-chat', { '回答风格': answerStyle })
            return { saved: true }
        },
    },
    {
        name: 'export_gpx',
        description: '将已确认的 WGS84 骑行轨迹导出为 GPX 文件。仅在有完整、按顺序排列的轨迹坐标时调用，使用实际轨迹点，不要编造坐标。',
        parameters: parameters(gpxExport),
        execute(args, { signal }) {
            checkRole('cycling-planner')
            const run = currentRun()
            if (!run) throw new Error('没有可关联的骑行会话')
            const input = gpxExport.parse(args)
            signal?.throwIfAborted()
            return exportGpx(run.task.sessionId, input)
        },
    },
]
