import { CHAT_MODELS, HOST, initializeDataDirectory, MIGRATE_LEGACY, PORT, WEB_DIST } from './config/index.ts'
import { createApp } from './http/app.ts'
import { appLog } from './storage/app-log.ts'
import { flushEventLog, migrateEventLogs } from './storage/event-log.ts'
import { flushApiCaptures } from './storage/runtime-cache.ts'
import { closeTools, startTools } from './services/tools.service.ts'
import { abortError } from '@repo-agent/agent-core'
import { checkpointStore } from './storage/checkpoint.ts'
import { migrateArchivedCheckpoints, readPreviousCheckpoint, removePreviousCheckpoint } from './storage/checkpoint-migration.ts'
import { currentRun, getSessionId, restoreSession } from './services/session.service.ts'
import { migrateLegacyLogs, readLegacyCheckpoint } from './storage/legacy.ts'
import { initializeRoleMemories } from './storage/role-memory.repo.ts'

if (!CHAT_MODELS.some(({ apiKey }) => apiKey)) {
    appLog.warn('[config] 模型 API 密钥尚未设置，请检查 DEEPSEEK_API_KEY、OPENAI_API_KEY 或 model.apiKeyEnv')
}

await Promise.all([initializeDataDirectory(), initializeRoleMemories()])
const migratedEvents = await migrateEventLogs()
if (migratedEvents) appLog.info(`[logs] 已迁移 ${migratedEvents} 条旧事件`)
const migratedCheckpoints = await migrateArchivedCheckpoints()
if (migratedCheckpoints) appLog.info(`[checkpoint] 已拆分 ${migratedCheckpoints} 个旧会话文件`)
const previous = await readPreviousCheckpoint()
const activeId = await checkpointStore.activeId().catch(() => null)
if (previous && activeId && previous.sessionId !== activeId) await checkpointStore.saveHistorical(previous)
const legacy = !previous && !activeId && MIGRATE_LEGACY ? await readLegacyCheckpoint() : null
const restored = await restoreSession(checkpointStore, activeId ? undefined : previous ?? legacy ?? undefined)
if (previous && restored) await removePreviousCheckpoint()
if (MIGRATE_LEGACY) await migrateLegacyLogs(getSessionId())
await startTools()

const app = createApp()

app.on('error', (error) => {
    appLog.error('[server] 监听失败：', error.message)
    void closeTools()
    process.exitCode = 1
})
app.listen(PORT, HOST, () => {
    appLog.info(`API 已启动: http://${HOST}:${PORT}`)
    appLog.info(`静态目录: ${WEB_DIST}`)
    appLog.info('开发：先 npm run dev，然后访问 http://127.0.0.1:5173')
    appLog.info('生产：先 npm run build，然后访问上面这个 API 地址')
})

/** 关服务时先断开 MCP 连接，再放进程走 */
let closing = false
async function shutdown(signal: string): Promise<void> {
    if (closing) return
    closing = true
    appLog.info(`\n[${signal}] 正在关闭…`)

    currentRun()?.controller.abort(abortError('服务关闭', 'server_shutdown'))
    // 等待任务 catch/finally 保存取消现场；不响应取消的工具最多等待 3 秒。
    await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3_000)
        app.close(() => { clearTimeout(timer); resolve() })
    })
    await flushEventLog().catch(() => {})
    await checkpointStore.flush().catch((error) => appLog.error('[checkpoint] 关闭时写入失败：', error))
    await closeTools()
    await flushApiCaptures()
    await appLog.flush()

    process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
