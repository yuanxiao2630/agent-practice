import type { SessionArtifact } from './artifacts.ts'
import type { ChatMessage } from './events.ts'

export const profileIds = ['repo-helper', 'cycling-planner', 'daily-chat'] as const
export type ProfileId = (typeof profileIds)[number]

export type Workspace = { path: string; name: string }
export type SavedWorkspace = Workspace & { id: string }
export type WorkspaceShortcut = { label: string; path: string }
export type BrowseEntry = { name: string; path: string; hidden: boolean; isGitRepo: boolean }
export type BrowseResult = {
    path: string
    parent: string | null
    entries: BrowseEntry[]
    shortcuts: WorkspaceShortcut[]
    isGitRepo: boolean
    workspace: Workspace | null
}

export type SessionSummary = {
    id: string
    title: string
    workspaceId: string | null
    profileId: ProfileId
    createdAt: string
    updatedAt: string
}

export type SessionList = {
    activeSessionId: string
    profileId: ProfileId
    sessions: SessionSummary[]
    workspaces: SavedWorkspace[]
    artifacts: SessionArtifact[]
}

export type ChatHistory = {
    sessionId: string
    messages: ChatMessage[]
    interrupted: boolean
}

export type SessionView = ChatHistory & { workspace: Workspace | null; profileId: ProfileId }
export type ToolSource = 'builtin' | 'mcp' | 'plugin'
export type ToolInfo = { name: string; description: string; source: ToolSource; enabled: boolean }
