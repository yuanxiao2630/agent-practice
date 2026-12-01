import { profileIds, type ProfileId, type SessionList } from '@repo-agent/shared'

const profileLabels: Record<ProfileId, string> = {
    'repo-helper': '代码仓库助手',
    'cycling-planner': '骑行规划助手',
    'daily-chat': '日常对话',
}

export default function SessionSidebar({ data, error, locked, onNew, onOpen, onRetry }: {
    data: SessionList | null
    error: string
    locked: boolean
    onNew: (profile: ProfileId) => void
    onOpen: (id: string) => void
    onRetry: () => void
}) {
    const workspaceNames = new Map(data?.workspaces.map(({ id, name }) => [id, name]))
    const profile = data?.profileId ?? 'repo-helper'

    return (
        <aside className="session-sidebar" aria-label="会话">
            <div className="session-actions">
                <label htmlFor="chat-profile">助手角色</label>
                <select id="chat-profile" value={profile} disabled={locked} onChange={(event) => {
                    const next = profileIds.find((id) => id === event.target.value)
                    if (next) onNew(next)
                }}>
                    {profileIds.map((id) => <option value={id} key={id}>{profileLabels[id]}</option>)}
                </select>
                <button type="button" onClick={() => onNew(profile)} disabled={locked}>＋ 新对话</button>
            </div>
            <nav className="session-history" aria-label="历史会话">
                <h2>历史会话</h2>
                {error && <div className="session-error" role="alert">
                    <p>{error}</p>
                    <button type="button" onClick={onRetry}>重试</button>
                </div>}
                {!data && !error && <p className="muted">正在读取会话…</p>}
                {data?.sessions.length === 0 && <p className="muted">暂无会话</p>}
                <ul>
                    {data?.sessions.map((session) => (
                        <li key={session.id}>
                            <button type="button" disabled={locked}
                                aria-current={data.activeSessionId === session.id ? 'true' : undefined}
                                onClick={() => onOpen(session.id)}>
                                <span title={session.title}>{session.title}</span>
                                <small>{session.workspaceId
                                    ? (workspaceNames.get(session.workspaceId) ?? '工作区')
                                    : profileLabels[session.profileId]}</small>
                            </button>
                        </li>
                    ))}
                </ul>
            </nav>
        </aside>
    )
}
