import { ArrowUpOutlined, FolderOpenOutlined, RightOutlined } from '@ant-design/icons'
import { Alert, Breadcrumb, Button, Empty, Input, Modal, Space, Spin, Switch, Tag } from 'antd'
import { useCallback, useEffect, useRef, useState } from 'react'
import { browseWorkspace } from '../api/workspace.ts'
import type { BrowseResult, WorkspaceInfo } from '../types.ts'

type Props = {
    open: boolean
    busy: boolean
    current: WorkspaceInfo | null
    hasConversation: boolean
    onClose: () => void
    onChoose: (path: string) => Promise<void>
    onClear: () => Promise<void>
}

function errorText(err: unknown): string {
    return err instanceof Error ? err.message : String(err)
}

/** 把绝对路径拆成面包屑；同时兼容 macOS/Linux 的 / 和 Windows 的盘符 */
function pathCrumbs(full: string): { label: string; path: string }[] {
    const win = /^([A-Za-z]:)[\\/](.*)$/.exec(full)
    if (win) {
        const root = `${win[1]}\\`
        const crumbs = [{ label: root, path: root }]
        let acc = root
        for (const part of win[2].split(/[\\/]/).filter(Boolean)) {
            acc = acc.endsWith('\\') ? acc + part : acc + '\\' + part
            crumbs.push({ label: part, path: acc })
        }
        return crumbs
    }

    if (!full.startsWith('/')) return [{ label: full, path: full }]

    const crumbs = [{ label: '/', path: '/' }]
    let acc = ''
    for (const part of full.split('/').filter(Boolean)) {
        acc += '/' + part
        crumbs.push({ label: part, path: acc })
    }
    return crumbs
}

export default function WorkspaceDialog({
    open,
    busy,
    current,
    hasConversation,
    onClose,
    onChoose,
    onClear,
}: Props) {
    const [data, setData] = useState<BrowseResult | null>(null)
    const [pathInput, setPathInput] = useState('')
    const [loading, setLoading] = useState(false)
    const [pending, setPending] = useState<'choose' | 'clear' | null>(null)
    const [error, setError] = useState('')
    const [showHidden, setShowHidden] = useState(false)

    const requestId = useRef(0)

    const load = useCallback(async (target?: string) => {
        const id = ++requestId.current
        setLoading(true)
        setError('')

        try {
            const result = await browseWorkspace(target)
            if (id !== requestId.current) return
            setData(result)
            setPathInput(result.path)
        } catch (err) {
            if (id !== requestId.current) return
            setError(errorText(err))
        } finally {
            if (id === requestId.current) setLoading(false)
        }
    }, [])

    useEffect(() => {
        if (!open) return
        setData(null)
        setPathInput('')
        setShowHidden(false)
        void load(current?.path)
        return () => { requestId.current++ }
    }, [open, current?.path, load])

    const crumbs = data ? pathCrumbs(data.path) : []
    const visible = data?.entries.filter((entry) => showHidden || !entry.hidden) ?? []
    const parent = data?.parent
    const pathReady = data && pathInput.trim() === data.path
    const disabled = loading || pending !== null
    const canChoose = pathReady && !disabled && !busy

    async function commit(action: 'choose' | 'clear') {
        if (action === 'choose' ? !canChoose || !data : !current || disabled || busy) return
        setPending(action)
        setError('')
        try {
            if (action === 'choose' && data) await onChoose(data.path)
            else await onClear()
            onClose()
        } catch (err) {
            setError(errorText(err))
        } finally {
            setPending(null)
        }
    }

    return (
        <Modal open={open} title="选择工作区" width={640} centered
            closable={!pending} keyboard={!pending} mask={{ closable: !pending }} onCancel={onClose}
            footer={
                <div className="workspace-footer">
                    {current && (
                        <Button danger type="text" disabled={disabled || busy} loading={pending === 'clear'}
                            onClick={() => void commit('clear')}>取消选择</Button>
                    )}
                    <div className="workspace-footer-actions">
                        <Button disabled={Boolean(pending)} onClick={onClose}>取消</Button>
                        <Button type="primary" disabled={!canChoose} loading={pending === 'choose'}
                            onClick={() => void commit('choose')}>选择此文件夹</Button>
                    </div>
                </div>
            }>
            <div className="workspace-browser">
                <form className="path-bar" onSubmit={(event) => {
                    event.preventDefault()
                    if (pathInput.trim() && !disabled) void load(pathInput.trim())
                }}>
                    <Space.Compact block>
                        <Input value={pathInput} onChange={(event) => setPathInput(event.target.value)}
                            disabled={disabled} spellCheck={false} aria-label="目录路径"
                            placeholder="输入或粘贴目录的绝对路径" />
                        <Button htmlType="submit" loading={loading} disabled={disabled || !pathInput.trim()}>前往</Button>
                    </Space.Compact>
                </form>

                {data && (
                    <>
                        <div className="workspace-shortcuts">
                            <Space size={6} wrap>
                                {data.shortcuts.map((item) => (
                                    <Button size="small" key={`${item.label}-${item.path}`} disabled={disabled}
                                        title={item.path} onClick={() => void load(item.path)}>
                                        {item.label}
                                    </Button>
                                ))}
                            </Space>
                            <label className="stream-setting">
                                <Switch size="small" checked={showHidden} onChange={setShowHidden}
                                    disabled={Boolean(pending)} aria-label="显示隐藏目录" />
                                <span>显示隐藏目录</span>
                            </label>
                        </div>
                        <Breadcrumb className="workspace-crumbs" items={crumbs.map((crumb, index) => ({
                            key: crumb.path,
                            title: index === crumbs.length - 1 ? <span title={crumb.path}>{crumb.label}</span> : (
                                <Button type="link" size="small" disabled={disabled} title={crumb.path}
                                    onClick={() => void load(crumb.path)}>{crumb.label}</Button>
                            ),
                        }))} />
                    </>
                )}

                <Spin spinning={loading}>
                    <div className="dir-list" aria-label="子目录" aria-busy={loading}>
                        {parent && (
                            <Button type="text" block className="dir-row" icon={<ArrowUpOutlined aria-hidden="true" />}
                                disabled={disabled} onClick={() => void load(parent)}>上一级</Button>
                        )}
                        {visible.map((entry) => (
                            <Button key={entry.path} type="text" block className="dir-row"
                                icon={<FolderOpenOutlined aria-hidden="true" />} disabled={disabled} title={entry.path}
                                onClick={() => void load(entry.path)}>
                                <span className="dir-entry">
                                    <span className="truncate">{entry.name}</span>
                                    {entry.isGitRepo && <Tag color="green">Git</Tag>}
                                    {entry.hidden && <Tag>隐藏</Tag>}
                                    <RightOutlined className="dir-arrow" aria-hidden="true" />
                                </span>
                            </Button>
                        ))}
                        {data && !visible.length && (
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="此目录没有可见的子文件夹" />
                        )}
                    </div>
                </Spin>
                {error ? (
                    <Alert type="error" title={error} showIcon />
                ) : (
                    <div className="workspace-note">
                        <span>{data && current?.path !== data.path && hasConversation
                            ? '切换工作区会开始新对话，当前对话可从历史打开。'
                            : 'Agent 的文件工具会在所选目录中工作。'}</span>
                        {data?.isGitRepo && <Tag color="green">Git 仓库</Tag>}
                    </div>
                )}
            </div>
        </Modal>
    )
}
