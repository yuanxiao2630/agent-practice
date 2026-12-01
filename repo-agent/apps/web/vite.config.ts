import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { parseEnv } from 'node:util'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const projectRoot = fileURLToPath(new URL('../..', import.meta.url))
const envFile = fileURLToPath(new URL('../../.env', import.meta.url))
const configuredPort = process.env.PORT
    ?? (existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')).PORT : undefined)
const parsedPort = Number(configuredPort)
const apiPort = Number.isSafeInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000

export default defineConfig({
    // root 由命令行的 `vite apps/web` 指定，产物落在 apps/web/dist
    plugins: [react()],
    server: {
        // 事件协议在packages/shared/，开发服务器要允许读取 apps/web 之外的文件
        fs: {
            allow: [projectRoot],
        },
        // 默认会只绑 ::1，导致 http://127.0.0.1:5173 打不开；显式绑 IPv4
        host: '127.0.0.1',
        port: 5173,
        proxy: {
            // 开发时页面在 :5173，API 使用根目录配置中的端口；通过代理变同源，SSE 直接透传
            '/api': {
                target: `http://127.0.0.1:${apiPort}`,
                changeOrigin: true,
                ws: false,
            },
        },
    },
    build: {
        // 相对 root（apps/web），实际产物落在 apps/web/dist
        outDir: 'dist',
        emptyOutDir: true,
    },
})
