import { Suspense, lazy, useState } from 'react'
import { CheckOutlined, CopyOutlined } from '@ant-design/icons'
import { Avatar, Button, Tooltip } from 'antd'
import agentIcon from '../assets/agent-icon.png'

const Markdown = lazy(() => import('./Markdown.tsx'))

export default function AssistantBubble({ text, streaming }: { text: string; streaming?: boolean }) {
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

    async function copy() {
        try {
            await navigator.clipboard.writeText(text)
            setCopyState('copied')
        } catch {
            setCopyState('failed')
        }
    }

    const copyLabel = copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败，点击重试' : '复制回答'

    return (
        <div className="assistant-message">
            <Avatar src={agentIcon} size={36} shape="square" alt="" />
            <div className="assistant-content">
                <div className="message-label">Repo Agent</div>
                <div className="markdown">
                    <Suspense fallback={<div className="markdown-fallback">{text}</div>}>
                        <Markdown text={text} />
                    </Suspense>
                    {streaming && <span className="stream-cursor" aria-hidden="true" />}
                </div>
                {!streaming && (
                    <Tooltip title={copyLabel} onOpenChange={(open) => { if (!open) setCopyState('idle') }}>
                        <Button type="text" size="small" icon={copyState === 'copied' ? <CheckOutlined aria-hidden="true" /> : <CopyOutlined aria-hidden="true" />}
                            aria-label={copyLabel}
                            onClick={() => void copy()} />
                    </Tooltip>
                )}
            </div>
        </div>
    )
}
