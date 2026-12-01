import OpenAI from 'openai'
import type { ChatMessage, ToolCall, ToolDefinition } from '@repo-agent/shared'

type FunctionToolCall = Extract<ToolCall, { type: 'function' }>
export type CompletionResult = { content: string; finishReason: string; toolCalls: ToolCall[] }
export type ModelRequest = {
    messages: ChatMessage[]
    tools?: ToolDefinition[]
    stream: boolean
    signal?: AbortSignal
    onDelta: (content: string) => void | Promise<void>
}
export type ModelAdapter = (request: ModelRequest) => Promise<CompletionResult>
export type OpenAIModelOptions = {
    model: string
    baseURL: string
    apiKey?: string
    reasoningEffort?: 'low' | 'medium' | 'high' | 'off'
}

// DeepSeek 的 thinking / reasoning_effort 是 OpenAI 兼容接口的扩展字段，
// openai SDK 的类型里没有，包一层类型，避免每个调用点都做强转
type DeepSeekChatParams = Omit<OpenAI.ChatCompletionCreateParamsStreaming, 'stream'> & {
    thinking?: { type: 'enabled' | 'disabled' }
    reasoning_effort?: 'low' | 'medium' | 'high'
}

/** 非流式响应里的 tool_calls 已经是完整的，只统一类型，不做聚合 */
function normalizeToolCalls(
    calls: NonNullable<OpenAI.ChatCompletionMessage['tool_calls']>,
): ToolCall[] {
    return calls.map((call) =>
        call.type === 'function'
            ? {
                  id: call.id,
                  type: 'function' as const,
                  function: { name: call.function.name, arguments: call.function.arguments },
              }
            : {
                  id: call.id,
                  type: 'custom' as const,
                  custom: { name: call.custom.name, input: call.custom.input },
              },
    )
}

export function createOpenAIModel(options: OpenAIModelOptions): ModelAdapter {
    // 没配 key 也让服务能起来：模型调用会失败，但页面和工具面板仍然可用，
    // 比启动时直接崩掉更好排查
    const openai = new OpenAI({
        baseURL: options.baseURL,
        apiKey: options.apiKey ?? 'missing-deepseek-api-key',
    })

    /** 流式请求：模型的每个 token 都会经 SSE 立即推给页面 */
    function chatStream(params: DeepSeekChatParams, signal?: AbortSignal) {
        return openai.chat.completions.create({ ...params, stream: true }, { signal })
    }

    /** 非流式请求：等模型整段生成完再一次性返回 */
    function chatOnce(params: DeepSeekChatParams, signal?: AbortSignal) {
        return openai.chat.completions.create({ ...params, stream: false }, { signal })
    }

    /**
     * 消费一次流式回复：
     * - 文本增量立刻 emit（页面可以边生成边渲染）；
     * - tool_call 的 id / name / arguments 分片在本地拼回完整调用，
     *   保证进入 messages 的仍然是一条合法、完整的 assistant 消息。
     */
    async function streamCompletion(
        params: DeepSeekChatParams,
        onDelta: ModelRequest['onDelta'],
        signal?: AbortSignal,
    ): Promise<CompletionResult> {
        const stream = await chatStream(params, signal)
        let content = ''
        let finishReason = 'unknown'
        const drafts: FunctionToolCall[] = []

        for await (const chunk of stream) {
            if (signal?.aborted) signal.throwIfAborted()

            const choice = chunk.choices[0]
            if (!choice) continue
            if (choice.finish_reason) finishReason = choice.finish_reason

            const delta = choice.delta
            const piece = delta?.content
            if (piece) {
                content += piece
                await onDelta(piece)
            }

            for (const part of delta?.tool_calls ?? []) {
                const index = part.index ?? drafts.length
                const draft = (drafts[index] ??= {
                    id: '',
                    type: 'function',
                    function: { name: '', arguments: '' },
                })
                if (part.id) draft.id = part.id
                if (part.function?.name) draft.function.name += part.function.name
                if (part.function?.arguments) draft.function.arguments += part.function.arguments
            }
        }

        const toolCalls = drafts.filter((draft) => draft.id || draft.function.name)
        // 个别兼容接口最后一片不带 finish_reason，按实际收到的内容兜底
        if (finishReason === 'unknown' && toolCalls.length > 0) finishReason = 'tool_calls'

        return { content, finishReason, toolCalls }
    }

    /** 非流式回复：不产生 model.delta，等内容全部到齐后一次返回 */
    async function completeOnce(
        params: DeepSeekChatParams,
        signal?: AbortSignal,
    ): Promise<CompletionResult> {
        const completion = await chatOnce(params, signal)
        const choice = completion.choices[0]
        if (!choice) throw new Error('模型返回了空的 choices')

        return {
            content: choice.message.content ?? '',
            finishReason: choice.finish_reason ?? 'unknown',
            toolCalls: normalizeToolCalls(choice.message.tool_calls ?? []),
        }
    }


    return ({ messages, tools, stream, signal, onDelta }) => {
        const effort = options.reasoningEffort
        const params: DeepSeekChatParams = {
            messages,
            model: options.model,
            ...(tools?.length ? { tools } : {}),
            ...(effort === 'off' ? { thinking: { type: 'disabled' } } : effort
                ? { thinking: { type: 'enabled' }, reasoning_effort: effort } : {}),
        }
        return stream ? streamCompletion(params, onDelta, signal) : completeOnce(params, signal)
    }
}
