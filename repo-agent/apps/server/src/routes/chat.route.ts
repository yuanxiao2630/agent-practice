import { abortError } from '@repo-agent/agent-core'
import { cancelChat, chatModelList, executeChat, findChatModel } from '../services/chat.service.ts'
import { beginRun } from '../services/session.service.ts'
import { bodyOf } from '../http/body.ts'
import { HttpError, sendJson } from '../http/errors.ts'
import { startSse } from '../http/sse.ts'
import type { Ctx } from './types.ts'

export function listChatModelsRoute({ res }: Ctx): void {
    sendJson(res, 200, chatModelList())
}

export async function chatRoute({ req, res }: Ctx): Promise<void> {
    const body = bodyOf(req)
    const text = typeof body.message === 'string' ? body.message.trim() : ''
    if (!text) throw new HttpError(400, 'message 不能为空')
    const stream = body.stream === undefined ? true : body.stream
    if (typeof stream !== 'boolean') throw new HttpError(400, 'stream 必须是布尔值')

    const sessionId = body.sessionId
    if (sessionId !== undefined && (typeof sessionId !== 'string' || !sessionId)) {
        throw new HttpError(400, 'sessionId 不合法')
    }
    const selected = findChatModel(body.modelId)
    if (!selected) throw new HttpError(400, '未知模型')
    if (!selected.config.apiKey) {
        throw new HttpError(503, `${selected.config.model} 尚未配置 API 密钥（${selected.config.apiKeyEnv}）`)
    }

    const run = beginRun(text, sessionId, selected.config.model)
    res.once('close', () => {
        if (!res.writableEnded) run.controller.abort(abortError('客户端断开', 'client_disconnect'))
    })
    const sse = startSse(res)
    try {
        await executeChat(run, selected.adapter, stream, sse.send)
    } finally {
        sse.end()
    }
}

export function cancelChatRoute({ res }: Ctx): void {
    sendJson(res, 200, cancelChat())
}
