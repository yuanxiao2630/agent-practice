import express from 'express'
import type { NextFunction, Request, Response } from 'express'
import { BODY_LIMIT } from '../config/index.ts'
import { HttpError } from './errors.ts'

const parseJson = express.json({
    limit: BODY_LIMIT,
    strict: false,
    type: () => true,
})

/** 校验请求体并把空请求体统一为对象。 */
export function readJsonObject(req: Request, res: Response, next: NextFunction): void {
    parseJson(req, res, (err?: unknown) => {
        if (err) {
            next(err)
            return
        }

        // 空 body 时 body-parser 可能留 undefined；统一成 {}，让字段校验报更具体的错
        if (req.body === undefined) {
            req.body = {}
            next()
            return
        }

        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
            next(new HttpError(400, '请求体必须是 JSON 对象'))
            return
        }

        next()
    })
}

/** 经过 readJsonObject 之后，body 一定是普通对象；这里只做类型收口 */
export function bodyOf(req: Request): Record<string, unknown> {
    return req.body as Record<string, unknown>
}
