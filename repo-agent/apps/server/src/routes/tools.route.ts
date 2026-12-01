import { toolRegistry } from '../services/tools.service.ts'
import { isRunning } from '../services/session.service.ts'
import { bodyOf } from '../http/body.ts'
import { HttpError, sendJson } from '../http/errors.ts'
import type { Ctx } from './types.ts'

/** 工具面板：当前所有工具 + 开关状态 */
export function getToolsRoute({ res }: Ctx): void {
    sendJson(res, 200, toolRegistry.snapshot())
}

/**
 * 开关工具：name 传 '*' 表示全部；source 表示整个分组（如 MCP 总开关）。
 * name 和 source 二选一，避免「看起来两个都传了但只生效一个」的歧义。
 */
export function toggleToolRoute({ req, res }: Ctx): void {
    const body = bodyOf(req)

    const name = typeof body['name'] === 'string' ? body['name'].trim() : ''
    const source = body['source']
    const enabled = body['enabled']

    if (typeof enabled !== 'boolean') throw new HttpError(400, 'enabled 必填')
    if (source !== undefined && source !== 'builtin' && source !== 'mcp' && source !== 'plugin') {
        throw new HttpError(400, 'source 只能是 builtin、mcp 或 plugin')
    }
    if (Boolean(name) === Boolean(source)) {
        throw new HttpError(400, 'name 和 source 需要且只能传一个')
    }

    // 工具列表在每轮请求开始时确定，运行中切换会让同一轮前后不一致
    if (isRunning()) throw new HttpError(409, 'Agent 正在运行，等这一轮结束再调整工具')

    if (source) {
        if (!toolRegistry.setSourceEnabled(source, enabled)) {
            throw new HttpError(404, '该分组暂无工具')
        }
    } else if (!toolRegistry.setEnabled(name, enabled)) {
        throw new HttpError(404, `未知工具: ${name}`)
    }

    sendJson(res, 200, toolRegistry.snapshot())
}
