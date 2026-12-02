import {
    abortCauseOf, abortError, createOpenAIModel, createOpenAIResponsesModel, isAbortError,
    runAgentLoop, sealToolCalls, toolDefinitions,
} from '@repo-agent/agent-core'
import type { AgentEvent, AgentEventBody, ChatModelList } from '@repo-agent/shared'
import { CHAT_MODELS, DEFAULT_MODEL_ID, MAX_ROUNDS, type ChatModelConfig } from '../config/index.ts'
import { appLog } from '../storage/app-log.ts'
import { appendEvent, flushEventLog } from '../storage/event-log.ts'
import { TaskStatus } from '../types/task-state.ts'
import { buildPrompt } from './prompt.service.ts'
import {
    archiveSession, currentRun, finishRun, getMessages, getProfileId, getWorkspaceId,
    releaseRun, replaceMessages, saveCheckpoint, trackEvent, type ActiveRun,
} from './session.service.ts'
import { plugins, toolsFor } from './tools.service.ts'
import { getWorkspace } from './workspace.service.ts'

export function chatModelList(): ChatModelList {
    return {
        defaultModelId: DEFAULT_MODEL_ID,
        models: CHAT_MODELS.map(({ id, model, apiKey }) => ({ id, name: model, available: Boolean(apiKey) })),
    }
}

export function findChatModel(id: unknown = DEFAULT_MODEL_ID) {
    return CHAT_MODELS.find((config) => config.id === id)
}

export function cancelChat() {
    const run = currentRun()
    if (!run) return { ok: true, cancelled: false }
    run.controller.abort(abortError('用户中断', 'user'))
    return { ok: true, cancelled: true, runId: run.id }
}

export async function executeChat(run: ActiveRun, config: ChatModelConfig, stream: boolean, publish: (event: AgentEvent) => void) {
    const text = run.task.goal
    const signal = run.controller.signal
    const messages = getMessages()
    const profileId = getProfileId()
    const workspace = getWorkspace()
    const workspaceId = getWorkspaceId()

    // 信封统一在这里补：agent 只负责业务事件，不需要知道 sessionId/taskId/seq
    let seq = 0
    const emit = async (event: AgentEventBody) => {
        const full: AgentEvent = {
            ...event,
            sessionId: run.task.sessionId,
            taskId: run.id,
            seq: ++seq,
            at: new Date().toISOString(),
        }
        trackEvent(run, event)
        // 流式增量只用于边生成边展示：不落 checkpoint / JSONL，
        // 否则每个 token 都要写一次盘。恢复依赖 model.end 里的权威全文。
        if (event.type !== 'model.delta') {
            // checkpoint 是恢复依据；写失败就停止，不先发布无法恢复的完成事件。
            await saveCheckpoint(full.seq)
            if (event.type === 'task.completed' || event.type === 'task.cancelled' || event.type === 'task.failed') {
                await archiveSession()
            }
            // 事件日志独立于恢复快照，写入失败只记服务端日志。
            appendEvent(full)
            await flushEventLog()
        }
        publish(full)
    }

    const pluginRun = { sessionId: run.task.sessionId, profileId, message: text, signal }
    messages.push({ role: 'user', content: text })

    try {
        // 本次 run 实际发给模型的工具；和 task.start 用的是同一份
        const { tools, skills } = toolsFor(profileId)
        await emit({
            type: 'task.start',
            goal: text,
            workspace: run.task.workspace,
            tools: toolDefinitions(tools),
        })

        const context = await buildPrompt({ profileId, workspace, workspaceId, history: messages, skills, signal })
        replaceMessages(context)
        await plugins.beforeRun(pluginRun)
        const model = config.api === 'responses' ? createOpenAIResponsesModel(config) : createOpenAIModel(config)
        const result = await runAgentLoop({
            messages, model, maxRounds: MAX_ROUNDS, emit, signal, tools, stream, workspaceRoot: workspace?.path,
        })
        await plugins.afterRun(pluginRun, result)
        signal.throwIfAborted()

        finishRun(run, TaskStatus.Completed)
        await emit({
            type: 'task.completed',
            rounds: result.rounds,
            reason: result.reason,
            content: result.content,
            messages,
        })
    } catch (err) {
        if (isAbortError(err, run.controller.signal)) {
            const reasonErr = run.controller.signal.reason as Error | undefined
            const reason = reasonErr?.message ?? '已中断'
            const cause = abortCauseOf(reasonErr ?? err)

            // 只补缺的回执，不删已有记录：这一轮留在 messages 里可查
            sealToolCalls(messages, `本轮中断，该工具没有返回结果（${reason}）`)

            finishRun(run, TaskStatus.Cancelled, { cancelReason: reason })
            await reportTermination({
                type: 'task.cancelled',
                rounds: run.task.modelCalls,
                reason,
                cause,
                messages,
            })
        } else {
            const message = err instanceof Error ? err.message : String(err)
            sealToolCalls(messages, `执行失败，该工具没有返回结果（${message}）`)

            finishRun(run, TaskStatus.Failed, { error: message })
            await reportTermination({
                type: 'task.failed',
                rounds: run.task.modelCalls,
                error: message,
                messages,
            })
        }
    } finally {
        releaseRun(run)
    }

    async function reportTermination(event: AgentEventBody): Promise<void> {
        try {
            await emit(event)
        } catch (error) {
            const message = `对话保存失败：${error instanceof Error ? error.message : String(error)}`
            appLog.error('[chat storage]', error)
            finishRun(run, TaskStatus.Failed, { error: message })
            // 存储故障时仍报告给客户端；旧 checkpoint 保留，重启按 interrupted 恢复。
            publish({
                type: 'task.failed',
                rounds: run.task.modelCalls,
                error: message,
                messages,
                sessionId: run.task.sessionId,
                taskId: run.id,
                seq: ++seq,
                at: new Date().toISOString(),
            })
        }
    }
}
