import { useCallback, useEffect, useRef, useState } from 'react'
import { SettingOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Drawer, Empty, Space, Spin, Switch, Tag } from 'antd'
import { fetchTools, toggleTools, type ToolToggleTarget } from '../api/tools.ts'
import type { ToolInfo, ToolSource } from '../types.ts'

const sourceLabels: Record<ToolSource, string> = {
    builtin: '内置工具',
    mcp: 'MCP 工具',
    plugin: '插件工具',
}

function targetKey(target: ToolToggleTarget): string {
    return 'name' in target ? `name:${target.name}` : `source:${target.source}`
}

export default function ToolPanel({ busy }: { busy: boolean }) {
    const [open, setOpen] = useState(false)
    const [tools, setTools] = useState<ToolInfo[]>([])
    const [loading, setLoading] = useState(true)
    const [pending, setPending] = useState<{ key: string; enabled: boolean } | null>(null)
    const [error, setError] = useState('')
    const updating = useRef(false)

    const load = useCallback(async () => {
        setLoading(true)
        setError('')
        try {
            setTools(await fetchTools())
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { void load() }, [load])

    async function update(target: ToolToggleTarget, enabled: boolean) {
        if (busy || updating.current || loading) return
        updating.current = true
        setPending({ key: targetKey(target), enabled })
        setError('')
        try {
            setTools(await toggleTools(target, enabled))
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
        } finally {
            updating.current = false
            setPending(null)
        }
    }

    const enabledCount = tools.filter((tool) => tool.enabled).length
    const locked = busy || pending !== null || loading

    return (
        <>
            <Button className="tools-trigger" icon={<SettingOutlined aria-hidden="true" />} onClick={() => setOpen(true)}
                aria-haspopup="dialog" aria-expanded={open}
                aria-label={tools.length ? `工具，已启用 ${enabledCount} / ${tools.length}` : '工具'}>
                <span className="tools-label">工具</span> {tools.length > 0 && <span className="tool-count">{enabledCount}/{tools.length}</span>}
            </Button>

            <Drawer open={open} onClose={() => setOpen(false)} title="可用工具"
                size="min(440px, 100vw)"
                footer={busy ? '当前操作完成后即可调整工具。' : undefined}>
                <div className="tool-drawer-toolbar">
                    <span>已启用 {enabledCount} / {tools.length}</span>
                    <Space size={6} wrap>
                        <Button size="small" loading={pending?.key === 'name:*' && pending.enabled}
                            disabled={locked || enabledCount === tools.length}
                            onClick={() => void update({ name: '*' }, true)}>全部开启</Button>
                        <Button size="small" loading={pending?.key === 'name:*' && !pending.enabled}
                            disabled={locked || enabledCount === 0}
                            onClick={() => void update({ name: '*' }, false)}>全部关闭</Button>
                    </Space>
                </div>

                {error && (
                    <Alert showIcon type="error" title={error}
                        action={<Button type="link" size="small" disabled={loading} onClick={() => void load()}>重试</Button>} />
                )}

                {loading ? (
                    <div className="panel-loading" role="status"><Spin /> <span>正在加载工具…</span></div>
                ) : tools.length === 0 ? (
                    !error && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可用工具" />
                ) : (
                    <div className="tool-groups">
                        {(Object.keys(sourceLabels) as ToolSource[]).map((source) => {
                            const group = tools.filter((tool) => tool.source === source)
                            if (!group.length) return null
                            const count = group.filter((tool) => tool.enabled).length
                            const allEnabled = count === group.length

                            return (
                                <section className="tool-group" key={source}>
                                    <div className="tool-group-header">
                                        <h3>{sourceLabels[source]}</h3>
                                        <Tag>{count}/{group.length}</Tag>
                                        <Checkbox checked={allEnabled} indeterminate={count > 0 && !allEnabled}
                                            disabled={locked} aria-label={`启用全部${sourceLabels[source]}`}
                                            onChange={(event) => void update({ source }, event.target.checked)}>
                                            全选
                                        </Checkbox>
                                    </div>
                                    {group.map((tool) => (
                                        <div className="tool-item" key={tool.name}>
                                            <div>
                                                <strong>{tool.name}</strong>
                                                {tool.description && <p>{tool.description}</p>}
                                            </div>
                                            <Switch checked={tool.enabled} disabled={locked}
                                                loading={pending?.key === targetKey({ name: tool.name })}
                                                aria-label={`启用 ${tool.name}`}
                                                onChange={(enabled) => void update({ name: tool.name }, enabled)} />
                                        </div>
                                    ))}
                                </section>
                            )
                        })}
                    </div>
                )}
            </Drawer>
        </>
    )
}
