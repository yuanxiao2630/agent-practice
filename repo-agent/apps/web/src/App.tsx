import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatModelList, ProfileId, SessionList } from '@repo-agent/shared'
import { fetchChatModels } from './api/chat.ts'
import { createSession, fetchSessions, openSession } from './api/sessions.ts'
import SessionSidebar from './components/SessionSidebar.tsx'
import AppHeader from './components/AppHeader.tsx'
import Composer from './components/Composer.tsx'
import TurnView from './components/TurnView.tsx'
import WorkspaceDialog from './components/WorkspaceDialog.tsx'
import { useChat } from './hooks/useChat.ts'
import { useWorkspace } from './hooks/useWorkspace.ts'

const MODEL_PREF_KEY = 'repo-agent.chat-model'
const STREAM_PREF_KEY = 'repo-agent.stream-output'
const LEGACY_STREAM_PREF_KEY = 'my-agent.stream-output'

/** 默认开启流式；localStorage 不可用时退回默认值，不影响对话 */
function readStreamPreference(): boolean {
    try {
        const preference = window.localStorage.getItem(STREAM_PREF_KEY)
            ?? window.localStorage.getItem(LEGACY_STREAM_PREF_KEY)
        return preference !== 'off'
    } catch {
        return true
    }
}

export default function App() {
    const {
        turns,
        busy,
        cancelling,
        status,
        send,
        cancel,
        restore,
        clear: clearChat,
    } = useChat()
    const {
        workspace,
        loading: workspaceLoading,
        choose,
        clear: clearWorkspace,
        setWorkspace,
    } = useWorkspace()

    const [modelList, setModelList] = useState<ChatModelList | null>(null)
    const [modelLoadFailed, setModelLoadFailed] = useState(false)
    const [modelLoadAttempt, setModelLoadAttempt] = useState(0)
    const [modelPreference, setModelPreference] = useState<string | null>(() => {
        try {
            return window.localStorage.getItem(MODEL_PREF_KEY)
        } catch {
            return null
        }
    })
    const models = modelList?.models
    const selectedModel = models?.find(({ id, available }) => available && id === modelPreference)
        ?? models?.find(({ id, available }) => available && id === modelList?.defaultModelId)
        ?? models?.find(({ available }) => available)

    useEffect(() => {
        const controller = new AbortController()
        fetchChatModels(controller.signal).then(setModelList).catch(() => {
            if (!controller.signal.aborted) setModelLoadFailed(true)
        })
        return () => controller.abort()
    }, [modelLoadAttempt])

    function retryModels() {
        setModelLoadFailed(false)
        setModelLoadAttempt((attempt) => attempt + 1)
    }

    function updateModel(next: string) {
        setModelPreference(next)
        try {
            window.localStorage.setItem(MODEL_PREF_KEY, next)
        } catch {
            /* localStorage 不可用时仍允许在当前页面切换 */
        }
    }

    const [sessions, setSessions] = useState<SessionList | null>(null)
    const [sessionError, setSessionError] = useState('')
    const [switching, setSwitching] = useState(false)
    const switchLock = useRef(false)
    const refreshNumber = useRef(0)
    const locked = busy || switching || workspaceLoading
    const artifacts = sessions?.artifacts
    const profile = sessions?.profileId ?? 'repo-helper'

    const refreshSessions = useCallback(async () => {
        const request = ++refreshNumber.current
        try {
            const data = await fetchSessions()
            if (refreshNumber.current === request) {
                setSessions(data)
                setSessionError('')
            }
        } catch (error) {
            if (refreshNumber.current === request) {
                setSessionError(error instanceof Error ? error.message : String(error))
            }
        }
    }, [])

    useEffect(() => {
        void refreshSessions()
        return () => { refreshNumber.current++ }
    }, [refreshSessions])

    const switchSession = useCallback(async (action: () => Promise<void>, reportError = true) => {
        if (busy || workspaceLoading || switchLock.current) return
        switchLock.current = true
        setSwitching(true)
        try {
            await action()
            await refreshSessions()
        } catch (error) {
            if (!reportError) throw error
            setSessionError(error instanceof Error ? error.message : String(error))
        } finally {
            switchLock.current = false
            setSwitching(false)
        }
    }, [busy, workspaceLoading, refreshSessions])

    const startNew = (next: ProfileId) => void switchSession(async () => {
        const { sessionId, workspace } = await createSession(next)
        setWorkspace(workspace)
        setSessions((previous) => previous && { ...previous, activeSessionId: sessionId, profileId: next, artifacts: [] })
        clearChat(sessionId)
    })

    const activate = (id: string) => void switchSession(async () => {
        const selected = await openSession(id)
        setWorkspace(selected.workspace)
        setSessions((previous) => previous && { ...previous, activeSessionId: id, profileId: selected.profileId, artifacts: [] })
        restore(selected)
    })

    const [pickerOpen, setPickerOpen] = useState(false)
    const [streamOutput, setStreamOutput] = useState(readStreamPreference)
    const mainRef = useRef<HTMLElement>(null)

    // 记住用户选择：下次打开页面继续沿用，但只在发送那一刻读取
    const updateStreamOutput = useCallback((next: boolean) => {
        setStreamOutput(next)
        try {
            window.localStorage.setItem(STREAM_PREF_KEY, next ? 'on' : 'off')
        } catch {
            /* 隐身模式等禁用 localStorage 的情况，忽略即可 */
        }
    }, [])

    const openPicker = useCallback(() => {
        if (!locked) setPickerOpen(true)
    }, [locked])

    const syncWorkspaceSession = ({ reset, sessionId }: { reset: boolean; sessionId: string }) => {
        if (!reset) return
        setSessions((previous) => previous && { ...previous, activeSessionId: sessionId, artifacts: [] })
        clearChat(sessionId)
    }

    const handleChoose = (path: string) => switchSession(async () => syncWorkspaceSession(await choose(path)), false)
    const handleClear = () => switchSession(async () => syncWorkspaceSession(await clearWorkspace()), false)

    // 新消息、工具步骤、流式事件都会让 turns 变化，统一滚到底部
    useEffect(() => {
        const el = mainRef.current
        if (el) el.scrollTop = el.scrollHeight
    }, [turns, artifacts?.length])

    // Esc 在页面任意位置都能中断，不用先点回输入框
    useEffect(() => {
        if (!busy) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            void cancel()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [busy, cancel])

    return (
        <>
            <AppHeader
                status={status}
                busy={busy}
                workspace={workspace}
                workspaceLoading={workspaceLoading || switching}
                models={models}
                modelId={selectedModel?.id}
                onRetryModels={modelLoadFailed ? retryModels : undefined}
                onModelChange={updateModel}
                streamOutput={streamOutput}
                onToggleStreamOutput={updateStreamOutput}
                onOpenWorkspace={profile === 'daily-chat' ? undefined : openPicker}
            />

            <div className="conversation-layout">
                <SessionSidebar data={sessions} error={sessionError} locked={locked} onNew={startNew}
                    onOpen={activate} onRetry={() => void refreshSessions()} />
                <div className="conversation-content">
                    <main ref={mainRef}>
                        <div className="wrap">
                            {workspaceLoading ? (
                                <div className="empty">
                                    <p className="muted">正在读取仓库状态…</p>
                                </div>
                            ) : (
                                turns.length === 0 &&
                                (profile === 'daily-chat' ? (
                                    <div className="empty">
                                        <p className="empty-title">日常对话</p>
                                        <p className="muted">聊聊日常，或者一起写作、翻译和整理思路。</p>
                                    </div>
                                ) : profile === 'cycling-planner' ? (
                                    <div className="empty">
                                        <p className="empty-title">骑行路线规划</p>
                                        <p className="muted">输入起点、终点和希望骑行的距离。</p>
                                    </div>
                                ) : !workspace ? (
                                    <div className="empty">
                                        <div className="empty-icon" aria-hidden="true">
                                            📁
                                        </div>
                                        <p className="empty-title">未选择工作区</p>
                                        <p className="muted">
                                            可以直接进行普通对话；选择目录后，Agent 才能读取其中的文件。
                                        </p>
                                        <button
                                            type="button"
                                            className="primary empty-cta"
                                            onClick={openPicker}
                                            disabled={busy}
                                        >
                                            ＋ 选择仓库目录
                                        </button>
                                    </div>
                                ) : (
                                    <div className="empty">
                                        <p>
                                            正在处理 <strong>{workspace.name}</strong>
                                        </p>
                                        <p className="workspace-path-line muted" title={workspace.path}>
                                            {workspace.path}
                                        </p>
                                        <p className="muted">
                                            输入一个问题，Agent 会先调工具查看仓库，再给结论。
                                        </p>
                                        <p className="muted">
                                            生成过程中可以随时点「停止」或按 Esc 中断；回答下方「查看上下文」能看到完整 messages。
                                        </p>
                                    </div>
                                ))
                            )}

                            {turns.map((turn) => (
                                <TurnView key={turn.id} turn={turn} />
                            ))}
                            {artifacts && artifacts.length > 0 && (
                                <section className="session-artifacts" aria-label="导出文件">
                                    {artifacts.map(({ filename, downloadUrl }) => (
                                        <a key={filename} href={downloadUrl} download={filename}>
                                            下载 {filename}
                                        </a>
                                    ))}
                                </section>
                            )}
                        </div>
                    </main>

                    <Composer
                        busy={busy}
                        cancelling={cancelling}
                        switching={switching || workspaceLoading || !selectedModel}
                        showWorkspaceHint={!workspace && profile === 'repo-helper' && !workspaceLoading}
                        onPickWorkspace={openPicker}
                        onSend={(text) => {
                            if (switchLock.current || !selectedModel) return
                            void send(text, {
                                stream: streamOutput, sessionId: sessions?.activeSessionId, modelId: selectedModel.id,
                            }).then(refreshSessions)
                        }}
                        onCancel={cancel}
                    />

                </div>
            </div>

            <WorkspaceDialog
                open={pickerOpen}
                busy={locked}
                current={workspace}
                hasConversation={turns.length > 0}
                onClose={() => setPickerOpen(false)}
                onChoose={handleChoose}
                onClear={handleClear}
            />
        </>
    )
}
