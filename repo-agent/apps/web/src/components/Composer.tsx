import { useEffect, useRef, type RefObject } from 'react'
import { ArrowUpOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons'
import { Button, Input, Select, Switch, type GetRef } from 'antd'
import type { ChatModelId, ChatModelInfo } from '@repo-agent/shared'

const modelProvider: Record<ChatModelId, string> = {
    deepseek: 'DeepSeek',
    openai: 'OpenAI',
    'openai-sol': 'OpenAI',
    configured: '自定义',
}

export default function Composer({
    value, onChange, inputRef, busy, cancelling, locked, models, modelId, onRetryModels, onModelChange,
    streamOutput, onToggleStreamOutput, onSend, onCancel,
}: {
    value: string
    onChange: (value: string) => void
    inputRef: RefObject<GetRef<typeof Input.TextArea> | null>
    busy: boolean
    cancelling: boolean
    locked: boolean
    models?: ChatModelInfo[]
    modelId?: ChatModelId
    onRetryModels?: () => void
    onModelChange: (id: string) => void
    streamOutput: boolean
    onToggleStreamOutput: (next: boolean) => void
    onSend: (text: string) => void
    onCancel: () => void
}) {
    const wasBusy = useRef(false)
    const canSend = !locked && Boolean(modelId && value.trim())

    function submit() {
        if (!canSend) return
        onSend(value.trim())
        inputRef.current?.focus()
    }

    useEffect(() => {
        const active = document.activeElement
        if (wasBusy.current && !busy && (active?.closest('.composer') || active === document.body)) {
            inputRef.current?.focus()
        }
        wasBusy.current = busy
    }, [busy, inputRef])

    return (
        <div className="composer-dock">
            <form className="composer" onSubmit={(event) => { event.preventDefault(); submit() }}>
                <Input.TextArea ref={inputRef} value={value} variant="borderless"
                    autoSize={{ minRows: 2, maxRows: 7 }}
                    aria-label="输入问题"
                    placeholder="输入你的问题…"
                    onChange={(event) => onChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey
                            && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                            event.preventDefault()
                            submit()
                        }
                    }} />
                <div className="composer-toolbar">
                    <div className="composer-settings">
                        {onRetryModels ? (
                            <Button size="small" type="text" icon={<ReloadOutlined aria-hidden="true" />} onClick={onRetryModels}
                                disabled={locked}>重试加载模型</Button>
                        ) : (
                            <Select virtual={false} size="small" variant="borderless" className="model-select"
                                aria-label="模型" value={modelId} loading={!models}
                                placeholder={models ? '未配置 API 密钥' : '加载模型…'}
                                title={models && !modelId ? '在 .env 中配置 API 密钥，然后重启服务' : undefined}
                                popupMatchSelectWidth={false} disabled={locked || !modelId}
                                onChange={onModelChange}
                                options={models?.map(({ id, name, available }) => ({
                                    value: id,
                                    label: `${modelProvider[id]} · ${name}${available ? '' : '（未配置密钥）'}`,
                                    disabled: !available,
                                }))} />
                        )}
                        <label className="stream-setting">
                            <Switch size="small" checked={streamOutput} disabled={locked}
                                aria-label="流式输出" onChange={onToggleStreamOutput} />
                            <span>流式输出</span>
                        </label>
                    </div>
                    {busy ? (
                        <Button danger icon={<StopOutlined aria-hidden="true" />} onClick={onCancel} loading={cancelling}
                            title="停止生成（Esc）">
                            停止
                        </Button>
                    ) : (
                        <Button type="primary" htmlType="submit" icon={<ArrowUpOutlined aria-hidden="true" />} disabled={!canSend}>
                            发送
                        </Button>
                    )}
                </div>
            </form>
            <p className="composer-keyboard">
                {busy ? 'Esc 停止生成' : 'Enter 发送 · Shift + Enter 换行'}
            </p>
        </div>
    )
}
