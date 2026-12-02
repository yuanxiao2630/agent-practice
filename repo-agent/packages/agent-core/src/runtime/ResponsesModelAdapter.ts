import OpenAI from 'openai'
import type { ChatMessage, ToolCall } from '@repo-agent/shared'
import type { CompletionResult, ModelAdapter, ModelRequest, OpenAIModelOptions } from './ModelAdapter.ts'

type Response = OpenAI.Responses.Response
type ResponseInput = OpenAI.Responses.ResponseInput

function toResponseInput(messages: ChatMessage[]): ResponseInput {
    const input: ResponseInput = []
    const customCalls = new Set<string>()
    for (const message of messages) {
        if (message.role === 'tool') {
            input.push({
                type: customCalls.has(message.tool_call_id) ? 'custom_tool_call_output' : 'function_call_output',
                call_id: message.tool_call_id,
                output: message.content,
            })
            continue
        }

        if (message.role !== 'assistant' || message.content) {
            input.push({ role: message.role === 'system' ? 'developer' : message.role, content: message.content })
        }
        if (message.role !== 'assistant') continue

        for (const call of message.tool_calls ?? []) {
            if (call.type === 'function') {
                input.push({ type: 'function_call', call_id: call.id, ...call.function })
            } else {
                customCalls.add(call.id)
                input.push({ type: 'custom_tool_call', call_id: call.id, ...call.custom })
            }
        }
    }
    return input
}

async function streamResponse(
    events: AsyncIterable<OpenAI.Responses.ResponseStreamEvent>,
    onDelta: ModelRequest['onDelta'],
): Promise<Response> {
    let response: Response | undefined
    for await (const event of events) {
        switch (event.type) {
            case 'response.output_text.delta':
            case 'response.refusal.delta':
                await onDelta(event.delta)
                break
            case 'response.completed':
            case 'response.incomplete':
            case 'response.failed':
                response = event.response
                break
            case 'error':
                throw new Error(event.message)
        }
    }
    if (!response) throw new Error('模型响应流在完成前关闭')
    return response
}

function toCompletion(response: Response): CompletionResult {
    const { status } = response
    if (status !== 'completed' && status !== 'incomplete') {
        throw new Error(response.error?.message ?? `模型未完成响应（${status ?? 'unknown'}）`)
    }

    const text: string[] = []
    const toolCalls: ToolCall[] = []
    for (const item of response.output) {
        if (item.type === 'message') {
            for (const part of item.content) {
                text.push(part.type === 'output_text' ? part.text : part.refusal)
            }
        } else if (status === 'completed' && item.type === 'function_call') {
            toolCalls.push({
                id: item.call_id,
                type: 'function',
                function: { name: item.name, arguments: item.arguments },
            })
        }
    }

    const finishReason = status === 'incomplete' ? (response.incomplete_details?.reason ?? 'incomplete')
        : toolCalls.length ? 'tool_calls' : 'stop'
    return { content: text.join(''), finishReason, toolCalls }
}

/** 每轮聊天创建一个适配器，在工具往返时保留 Responses 原始输出。 */
export function createOpenAIResponsesModel(options: OpenAIModelOptions): ModelAdapter {
    const openai = new OpenAI({ baseURL: options.baseURL, apiKey: options.apiKey ?? 'missing-openai-api-key' })
    let continuation: { input: ResponseInput; nextMessageIndex: number } | undefined

    return async ({ messages, tools, stream, signal, onDelta }) => {
        const input = continuation
            ? [...continuation.input, ...toResponseInput(messages.slice(continuation.nextMessageIndex))]
            : toResponseInput(messages)
        const params: OpenAI.Responses.ResponseCreateParams = {
            model: options.model,
            input,
            store: false,
            include: ['reasoning.encrypted_content'],
            reasoning: { effort: 'medium' },
            ...(tools?.length ? {
                tools: tools.map(({ type, function: { name, description, parameters } }) => ({
                    type, name, description, parameters: parameters ?? null, strict: false,
                })),
            } : {}),
        }
        const response = stream
            ? await streamResponse(await openai.responses.create({ ...params, stream: true }, { signal }), onDelta)
            : await openai.responses.create({ ...params, stream: false }, { signal })
        signal?.throwIfAborted()

        const result = toCompletion(response)
        if (result.toolCalls.length) {
            const output = response.output.filter((item) =>
                item.type === 'reasoning' || item.type === 'function_call' || item.type === 'message')
            // AgentLoop 会追加一条规范化的 assistant 消息。后续请求重用原始输出，
            // 包括加密推理项，并从这条消息之后追加工具回执及新指令。
            continuation = { input: [...input, ...output], nextMessageIndex: messages.length + 1 }
        } else {
            continuation = undefined
        }
        return result
    }
}
