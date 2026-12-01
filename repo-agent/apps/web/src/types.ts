import type { ChatMessage, Workspace as WorkspaceInfo } from '@repo-agent/shared'

export type {
    AgentEvent, BrowseEntry, BrowseResult, ChatMessage, ToolCall, ToolInfo, ToolSource,
    Workspace as WorkspaceInfo, WorkspaceShortcut,
} from '@repo-agent/shared'

/** 一轮工具调用的快照：model.start 到达时把 messages 存下来 */
export type RoundSnapshot = {
    round: number
    messages: ChatMessage[]
}

export type StepStatus = 'pending' | 'done' | 'failed' | 'cancelled'

export type Step = {
    id: string
    name: string
    argsText: string
    status: StepStatus
    note: string
}

export type Turn = {
    id: number
    user: string
    steps: Step[]
    cancelled?: boolean
    /** 中断原因（用户中断 / 客户端断开） */
    cancelReason?: string
    assistant?: string
    /** 正在接收 model.delta，气泡里显示闪烁光标 */
    streaming?: boolean
    error?: string
    snapshots: RoundSnapshot[]
    /** final 事件带回来的完整上下文；老版本后端没有该字段时退化为最后一个 round 快照 */
    finalMessages?: ChatMessage[]
}

export type SelectWorkspaceResult = {
    workspace: WorkspaceInfo
    sessionId: string
    /** 切换目录时服务端创建新会话。 */
    reset: boolean
}
