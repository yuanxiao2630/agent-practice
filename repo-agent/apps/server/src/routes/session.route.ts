import { profileIds } from '@repo-agent/shared'
import { bodyOf } from '../http/body.ts'
import { HttpError, sendJson } from '../http/errors.ts'
import {
    getMessages, getSessionId, history, isRunning, resetMessages, selectSession, sessionList, taskSnapshot,
} from '../services/session.service.ts'
import { getWorkspace } from '../services/workspace.service.ts'
import { storageId } from '../storage/workspace.repo.ts'
import type { Ctx } from './types.ts'

export async function listSessionsRoute({ res }: Ctx) {
    sendJson(res, 200, await sessionList())
}

export async function selectSessionRoute({ req, res }: Ctx) {
    const id = storageId.safeParse(bodyOf(req).sessionId)
    if (!id.success) throw new HttpError(400, 'sessionId 不合法')
    sendJson(res, 200, await selectSession(id.data))
}

export function historyRoute({ res }: Ctx): void {
    sendJson(res, 200, history())
}

export function contextRoute({ res }: Ctx): void {
    sendJson(res, 200, { sessionId: getSessionId(), messages: getMessages(), running: isRunning(), task: taskSnapshot() })
}

export async function resetRoute({ req, res }: Ctx): Promise<void> {
    const requested = bodyOf(req).profileId
    const profile = profileIds.find((id) => id === requested)
    if (requested !== undefined && !profile) throw new HttpError(400, '未知助手角色')
    await resetMessages(profile)
    sendJson(res, 200, { ok: true, sessionId: getSessionId(), workspace: getWorkspace() })
}
