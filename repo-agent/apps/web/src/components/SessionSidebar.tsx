import { BgColorsOutlined, LoadingOutlined, MessageOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Select, Spin } from 'antd'
import { profileIds, type ProfileId, type SessionList } from '@repo-agent/shared'
import agentIcon from '../assets/agent-icon.png'
import { colorThemeIds, colorThemes, type ColorThemeId } from '../colorThemes.ts'
import { profileLabels } from '../profiles.ts'

const themeOptions = colorThemeIds.map((value) => {
    const { label, colors } = colorThemes[value]
    return {
        value,
        label: (
            <span className="theme-option">
                <span className="theme-swatch" aria-hidden="true" style={{ backgroundColor: colors.tint, borderColor: colors.accent }} />
                {label}
            </span>
        ),
    }
})

export default function SessionSidebar({
    data, error, locked, loadingHistoryId, onNew, onOpen, onRetry, colorTheme, onColorThemeChange,
}: {
    data: SessionList | null
    error: string
    locked: boolean
    loadingHistoryId?: string
    onNew: (profile: ProfileId) => void
    onOpen: (id: string) => void
    onRetry: () => void
    colorTheme: ColorThemeId
    onColorThemeChange: (theme: ColorThemeId) => void
}) {
    const workspaceNames = new Map(data?.workspaces.map(({ id, name }) => [id, name]))
    const profile = data?.profileId ?? 'repo-helper'
    const openingHistory = loadingHistoryId !== undefined

    return (
        <aside className="session-sidebar" aria-label="会话导航">
            <div className="sidebar-brand">
                <img src={agentIcon} width={40} height={40} alt="" />
                <span>Repo Agent</span>
            </div>
            <div className="session-actions" inert={openingHistory}>
                <Button type="primary" icon={<PlusOutlined aria-hidden="true" />} onClick={() => onNew(profile)} disabled={locked}>
                    新对话
                </Button>
                <div className="profile-picker">
                    <span>助手角色</span>
                    <Select virtual={false} aria-label="助手角色" value={profile} disabled={locked} onChange={onNew}
                        options={profileIds.map((id) => ({ value: id, label: profileLabels[id] }))} />
                </div>
            </div>
            <nav className="session-history" aria-label="历史会话">
                <h2>历史会话</h2>
                {error && (
                    <Alert type="error" title="会话操作失败" description={error} showIcon
                        action={<Button type="link" size="small" onClick={onRetry}>重试</Button>} />
                )}
                {!data && !error && <div className="sidebar-loading" role="status"><Spin size="small" /> 正在读取会话…</div>}
                {data?.sessions.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无会话" />}
                <ul>
                    {data?.sessions.map((session) => {
                        const current = data.activeSessionId === session.id
                        const loading = loadingHistoryId === session.id
                        const Icon = loading ? LoadingOutlined : MessageOutlined
                        return (
                            <li key={session.id}>
                                <Button type="text" block className="session-button" disabled={locked}
                                    icon={<Icon aria-hidden="true" />} aria-current={current ? 'true' : undefined}
                                    aria-disabled={openingHistory || undefined} aria-busy={loading || undefined}
                                    onClick={() => { if (!openingHistory) onOpen(session.id) }}>
                                    <span className="session-entry">
                                        <span className="truncate" title={session.title}>{session.title}</span>
                                        <small className="truncate">{session.workspaceId
                                            ? (workspaceNames.get(session.workspaceId) ?? '工作区')
                                            : profileLabels[session.profileId]}</small>
                                    </span>
                                </Button>
                            </li>
                        )
                    })}
                </ul>
            </nav>
            <div className="theme-picker">
                <span className="theme-picker-label"><BgColorsOutlined aria-hidden="true" /> 颜色主题</span>
                <Select virtual={false} size="small" aria-label="颜色主题" value={colorTheme}
                    options={themeOptions} onChange={onColorThemeChange} />
            </div>
        </aside>
    )
}
