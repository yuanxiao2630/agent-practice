import { useState } from 'react'
import { CodeOutlined } from '@ant-design/icons'
import { Button, Collapse, Tabs, Tag } from 'antd'
import type { ChatMessage, RoundSnapshot } from '../types.ts'

function messageText(message: ChatMessage): string {
    const parts = message.content ? [message.content] : []
    if (message.role === 'assistant') {
        for (const call of message.tool_calls ?? []) {
            parts.push(`→ ${call.function?.name ?? call.type}(${call.function?.arguments ?? ''})`)
        }
    }
    return parts.join('\n\n')
}

const roleColors = { system: 'purple', user: 'blue', assistant: 'cyan', tool: 'orange' }

function ContextMessage({ message, index, onInspect }: {
    message: ChatMessage
    index: number
    onInspect: () => void
}) {
    const [expanded, setExpanded] = useState(false)
    const text = messageText(message)
    const long = text.length > 400 || text.split('\n').length > 6

    return (
        <article className="context-message">
            <header>
                <span>#{index + 1}</span>
                <Tag color={roleColors[message.role]}>{message.role}</Tag>
                {message.role === 'tool' && message.tool_call_id && (
                    <Tag title={message.tool_call_id}>{message.tool_call_id.slice(0, 8)}</Tag>
                )}
            </header>
            <pre className={long && !expanded ? 'context-preview' : undefined} tabIndex={0}>
                {text || '（空）'}
            </pre>
            {long && (
                <Button type="link" size="small" aria-expanded={expanded} onClick={() => {
                    onInspect()
                    setExpanded(!expanded)
                }}>
                    {expanded ? '收起消息' : '展开消息全文'}
                </Button>
            )}
        </article>
    )
}

function MessageCards({ messages, onInspect }: { messages: ChatMessage[]; onInspect: () => void }) {
    return (
        <div className="context-messages">
            {messages.map((message, index) => (
                <ContextMessage key={index} message={message} index={index} onInspect={onInspect} />
            ))}
        </div>
    )
}

export default function MessageInspector({ snapshots, finalMessages, onInspect }: {
    snapshots: RoundSnapshot[]
    finalMessages?: ChatMessage[]
    onInspect: () => void
}) {
    const [selected, setSelected] = useState<string>()
    const tabs = snapshots.map(({ round, messages }) => ({
        key: String(round),
        label: `第 ${round} 轮 · ${messages.length} 条`,
        children: <MessageCards messages={messages} onInspect={onInspect} />,
    }))
    if (finalMessages) tabs.push({
        key: 'final',
        label: `最终 · ${finalMessages.length} 条`,
        children: <MessageCards messages={finalMessages} onInspect={onInspect} />,
    })
    const latest = tabs.at(-1)
    if (!latest) return null

    return (
        <Collapse className="message-inspector" size="small" ghost destroyOnHidden
            onChange={(keys) => { if (keys.length) onInspect() }} items={[{
            key: 'context',
            label: <span className="inspector-label"><CodeOutlined aria-hidden="true" /> 查看上下文</span>,
            children: <Tabs size="small" activeKey={tabs.some(({ key }) => key === selected) ? selected : latest.key}
                onChange={(key) => { setSelected(key); onInspect() }} items={tabs} destroyOnHidden />,
        }]} />
    )
}
