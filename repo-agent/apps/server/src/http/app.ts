import { createServer } from 'node:http'
import express from 'express'
import { routes } from '../routes/index.ts'
import { readJsonObject } from './body.ts'
import { handleError, sendJson } from './errors.ts'
import { serveStatic } from './static.ts'

export function createApp() {
    const app = express()
    app.disable('x-powered-by')
    app.set('case sensitive routing', true)
    app.set('strict routing', true)

    const apiPaths = new Set(routes.map((route) => route.path))
    app.use((req, res, next) => {
        if (!req.path.startsWith('/api') || req.method !== 'HEAD') return next()
        sendJson(res, apiPaths.has(req.path) ? 405 : 404, { error: apiPaths.has(req.path) ? '方法不允许' : 'not found' })
    })
    for (const route of routes) {
        const handlers = route.json ? [readJsonObject] : []
        app[route.method](route.path, ...handlers, (req, res) => route.handler({ req, res }))
    }

    app.use(async (req, res) => {
        if (!req.path.startsWith('/api') && (req.method === 'GET' || req.method === 'HEAD')) {
            await serveStatic(req.path, res, req.method)
            return
        }
        const pathExists = apiPaths.has(req.path)
        sendJson(res, pathExists ? 405 : 404, { error: pathExists ? '方法不允许' : 'not found' })
    })

    app.use(handleError)
    return createServer(app)
}
