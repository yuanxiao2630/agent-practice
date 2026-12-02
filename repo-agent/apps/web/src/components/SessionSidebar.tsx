import {
    BgColorsOutlined, CodeOutlined, CoffeeOutlined, CompassOutlined, FolderOutlined,
    LoadingOutlined, PlusOutlined, RightOutlined,
} from '@ant-design/icons'
import { Alert, Button, Empty, Select, Spin } from 'antd'
import { profileIds, type ProfileId, type SessionList, type SessionSummary } from '@repo-agent/shared'
import agentIcon from '../assets/agent-icon.png'
import { colorThemeIds, colorThemes, type ColorThemeId } from '../colorThemes.ts'
import { profileLabels } from '../profiles.ts'

const profileIcons = {
    'repo-helper': CodeOutlined,
    'cycling-planner': CompassOutlined,
    'daily-chat': CoffeeOutlined,
} satisfies Record<ProfileId, typeof CodeOutlined>

const profileOptions = profileIds.map((value) => {
    const Icon = profileIcons[value]
    return {
        value,
        label: <span className="profile-option"><Icon aria-hidden="true" />{profileLabels[value]}</span>,
    }
})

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

type WorkspaceGroup = { workspaceId: string; sessions: SessionSummary[] }

function groupHistory(sessions: SessionSummary[]) {
    const items: (SessionSummary | WorkspaceGroup)[] = []
    const workspaces = new Map<string, WorkspaceGroup>()

    // A folder takes the position of its most recent session in the history list.
    for (const session of sessions) {
        if (session.workspaceId === null) {
            items.push(session)
            continue
        }
        let group = workspaces.get(session.workspaceId)
        if (!group) {
            group = { workspaceId: session.workspaceId, sessions: [] }
            workspaces.set(session.workspaceId, group)
            items.push(group)
        }
        group.sessions.push(session)
    }

    return items
}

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
    const workspaces = new Map(data?.workspaces.map((workspace) => [workspace.id, workspace]))
    const profile = data?.profileId ?? 'repo-helper'
    const openingHistory = loadingHistoryId !== undefined

    function renderSession(session: SessionSummary) {
        const current = data?.activeSessionId === session.id
        const loading = loadingHistoryId === session.id
        const Icon = loading ? LoadingOutlined : profileIcons[session.profileId]
        const role = profileLabels[session.profileId]

        return (
            <li key={session.id}>
                <Button type="text" block className="session-button" disabled={locked}
                    icon={<Icon aria-hidden="true" title={role} />} aria-description={role}
                    aria-current={current ? 'true' : undefined}
                    aria-disabled={openingHistory || undefined} aria-busy={loading || undefined}
                    onClick={() => { if (!openingHistory) onOpen(session.id) }}>
                    <span className="truncate" title={session.title}>{session.title}</span>
                </Button>
            </li>
        )
    }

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
                        options={profileOptions} />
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
                    {data && groupHistory(data.sessions).map((item) => {
                        if ('id' in item) return renderSession(item)

                        const workspace = workspaces.get(item.workspaceId)
                        const name = workspace?.name ?? '工作区'
                        return (
                            <li key={`workspace:${item.workspaceId}`}>
                                <details className="workspace-folder" open>
                                    <summary title={workspace?.path}>
                                        <FolderOutlined aria-hidden="true" />
                                        <span className="truncate">{name}</span>
                                        <RightOutlined className="workspace-chevron" aria-hidden="true" />
                                    </summary>
                                    <ul className="workspace-sessions">{item.sessions.map(renderSession)}</ul>
                                </details>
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
