import { FolderOpenOutlined, MenuOutlined } from '@ant-design/icons'
import { Badge, Button } from 'antd'
import type { ProfileId } from '@repo-agent/shared'
import { profileLabels } from '../profiles.ts'
import type { WorkspaceInfo } from '../types.ts'
import ToolPanel from './ToolPanel.tsx'

export default function AppHeader({
    profile, status, busy, locked, workspace, workspaceLoading, onOpenHistory, onOpenWorkspace,
}: {
    profile: ProfileId
    status: string
    busy: boolean
    locked: boolean
    workspace: WorkspaceInfo | null
    workspaceLoading: boolean
    onOpenHistory: () => void
    onOpenWorkspace: () => void
}) {
    const statusType = busy ? 'processing' : status === '就绪' ? 'success' : 'warning'

    return (
        <header className="app-header">
            <Button className="mobile-history" type="text" icon={<MenuOutlined aria-hidden="true" />}
                aria-label="打开会话导航" onClick={onOpenHistory} />
            <div className="header-title">
                <h1>{profileLabels[profile]}</h1>
                <div className="run-status" role="status">
                    <Badge status={statusType} text={status} />
                </div>
            </div>
            <div className="header-actions">
                {profile !== 'daily-chat' && (
                    <Button className="workspace-trigger" icon={<FolderOpenOutlined aria-hidden="true" />}
                        title={workspace?.path} disabled={locked} loading={workspaceLoading}
                        onClick={onOpenWorkspace}>
                        <span className="truncate">{workspace?.name ?? '选择工作区'}</span>
                    </Button>
                )}
                <ToolPanel busy={locked} />
            </div>
        </header>
    )
}
