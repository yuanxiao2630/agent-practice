import { bodyOf } from '../http/body.ts'
import { HttpError, sendJson } from '../http/errors.ts'
import { changeWorkspace } from '../services/session.service.ts'
import { browseDirectory, getWorkspace } from '../services/workspace.service.ts'
import type { Ctx } from './types.ts'

export function getWorkspaceRoute({ res }: Ctx): void {
    sendJson(res, 200, { workspace: getWorkspace() })
}

export async function browseWorkspaceRoute({ req, res }: Ctx): Promise<void> {
    const path = req.query.path
    if (path !== undefined && typeof path !== 'string') throw new HttpError(400, 'path 必须是字符串')
    sendJson(res, 200, await browseDirectory(path))
}

export async function selectWorkspaceRoute({ req, res }: Ctx): Promise<void> {
    const target = bodyOf(req).path
    if (typeof target !== 'string' || !target.trim()) throw new HttpError(400, 'path 必填')
    sendJson(res, 200, await changeWorkspace(target))
}

export async function clearWorkspaceRoute({ res }: Ctx): Promise<void> {
    sendJson(res, 200, await changeWorkspace(null))
}
