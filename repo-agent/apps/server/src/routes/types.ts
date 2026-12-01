import type { Request, Response } from 'express'

export type Ctx = { req: Request; res: Response }
export type Route = {
    method: 'get' | 'post' | 'delete'
    path: string
    json?: boolean
    handler: (ctx: Ctx) => Promise<void> | void
}
