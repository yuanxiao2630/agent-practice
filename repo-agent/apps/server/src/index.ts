import { DEEPSEEK_API_KEY, HOST, initializeDataDirectory, MIGRATE_LEGACY, PORT, WEB_DIST } from './config/index.ts'
import { createApp } from './http/app.ts'
import { flushEventLog } from './storage/event-log.ts'
import { closeTools, startTools } from './services/tools.service.ts'
import { abortError } from '@repo-agent/agent-core'
import { checkpointStore } from './storage/checkpoint.ts'
import { currentRun, getSessionId, restoreSession } from './services/session.service.ts'
import { migrateLegacyLogs, readLegacyCheckpoint } from './storage/legacy.ts'
import { initializeRoleMemories } from './storage/role-memory.repo.ts'

if (!DEEPSEEK_API_KEY) {
    console.warn('[config] 模型 API 密钥尚未设置，请检查 model.apiKeyEnv 或 DEEPSEEK_API_KEY')
}

await Promise.all([initializeDataDirectory(), initializeRoleMemories()])
const restored = await restoreSession()
if (MIGRATE_LEGACY) {
    if (!restored) {
        const legacy = await readLegacyCheckpoint()
        if (legacy) await restoreSession(checkpointStore, legacy)
    }
    await migrateLegacyLogs(getSessionId())
}
await startTools()

const app = createApp()

app.on('error', (error) => {
    console.error('[server] 监听失败：', error.message)
    void closeTools()
    process.exitCode = 1
})
app.listen(PORT, HOST, () => {
    console.log(`API 已启动: http://${HOST}:${PORT}`)
    console.log(`静态目录: ${WEB_DIST}`)
    console.log('开发：先 npm run dev，然后访问 http://127.0.0.1:5173')
    console.log('生产：先 npm run build，然后访问上面这个 API 地址')
})

/** 关服务时先断开 MCP 连接，再放进程走 */
let closing = false
async function shutdown(signal: string): Promise<void> {
    if (closing) return
    closing = true
    console.log(`\n[${signal}] 正在关闭…`)

    currentRun()?.controller.abort(abortError('服务关闭', 'server_shutdown'))
    // 等待任务 catch/finally 保存取消现场；不响应取消的工具最多等待 3 秒。
    await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3_000)
        app.close(() => { clearTimeout(timer); resolve() })
    })
    await flushEventLog().catch(() => {})
    await checkpointStore.flush().catch((error) => console.error('[checkpoint] 关闭时写入失败：', error))
    await closeTools()

    process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
