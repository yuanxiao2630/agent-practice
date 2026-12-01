import { abortError } from '@repo-agent/agent-core'
import { cancelChat, executeChat, startChat } from '../services/chat.service.ts'
import { bodyOf } from '../http/body.ts'
import { HttpError, sendJson } from '../http/errors.ts'
import { startSse } from '../http/sse.ts'
import type { Ctx } from './types.ts'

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
    const run = startChat(text, sessionId)
    res.once('close', () => {
        if (!res.writableEnded) run.controller.abort(abortError('客户端断开', 'client_disconnect'))
    })
    const sse = startSse(res)
    try {
        await executeChat(run, stream, sse.send)
    } finally {
        sse.end()
    }
}

export function cancelChatRoute({ res }: Ctx): void {
    sendJson(res, 200, cancelChat())
}
