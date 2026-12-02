import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownOutlined, DownloadOutlined } from '@ant-design/icons'
import { Button, Drawer, Grid, Input, Spin, type GetRef } from 'antd'
import type { ChatModelList, ProfileId, SessionList } from '@repo-agent/shared'
import { fetchChatModels } from './api/chat.ts'
import { createSession, fetchSessions, openSession } from './api/sessions.ts'
import type { ColorThemeId } from './colorThemes.ts'
import SessionSidebar from './components/SessionSidebar.tsx'
import AppHeader from './components/AppHeader.tsx'
import ChatWelcome from './components/ChatWelcome.tsx'
import Composer from './components/Composer.tsx'
import TurnView from './components/TurnView.tsx'
import { useChat } from './hooks/useChat.ts'
import { useWorkspace } from './hooks/useWorkspace.ts'

const WorkspaceDialog = lazy(() => import('./components/WorkspaceDialog.tsx'))

const MODEL_PREF_KEY = 'repo-agent.chat-model'
const STREAM_PREF_KEY = 'repo-agent.stream-output'
const LEGACY_STREAM_PREF_KEY = 'my-agent.stream-output'

function isNearLatest(main: HTMLElement) {
    return main.scrollHeight - main.clientHeight - main.scrollTop <= 64
}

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

export default function App({ colorTheme, onColorThemeChange }: {
    colorTheme: ColorThemeId
    onColorThemeChange: (theme: ColorThemeId) => void
}) {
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
    const [sessionChange, setSessionChange] = useState<{ historyId?: string } | null>(null)
    const switching = sessionChange !== null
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

    const switchSession = useCallback(async (
        action: () => Promise<void>,
        { reportError = true, historyId }: { reportError?: boolean; historyId?: string } = {},
    ) => {
        if (busy || workspaceLoading || switchLock.current) return
        switchLock.current = true
        setSessionChange({ historyId })
        try {
            await action()
            await refreshSessions()
        } catch (error) {
            if (!reportError) throw error
            setSessionError(error instanceof Error ? error.message : String(error))
        } finally {
            switchLock.current = false
            setSessionChange(null)
        }
    }, [busy, workspaceLoading, refreshSessions])

    const startNew = (next: ProfileId) => void switchSession(async () => {
        const { sessionId, workspace } = await createSession(next)
        setWorkspace(workspace)
        setSessions((previous) => previous && { ...previous, activeSessionId: sessionId, profileId: next, artifacts: [] })
        clearChat(sessionId)
    })

    function activate(id: string) {
        if (id === sessions?.activeSessionId) return
        void switchSession(async () => {
            const selected = await openSession(id)
            setWorkspace(selected.workspace)
            setSessions((previous) => previous && { ...previous, activeSessionId: id, profileId: selected.profileId, artifacts: [] })
            restore(selected)
        }, { historyId: id })
    }

    const [picker, setPicker] = useState<'open' | 'closed' | null>(null)
    const [streamOutput, setStreamOutput] = useState(readStreamPreference)
    const [draft, setDraft] = useState('')
    const [historyOpen, setHistoryOpen] = useState(false)
    const [showLatest, setShowLatest] = useState(false)
    const screens = Grid.useBreakpoint()
    const inputRef = useRef<GetRef<typeof Input.TextArea>>(null)
    const mainRef = useRef<HTMLElement>(null)
    const chatWrapRef = useRef<HTMLDivElement>(null)
    const followLatest = useRef(true)
    const activeSessionId = sessions?.activeSessionId
    const conversationLoading = workspaceLoading || switching

    const pauseAutoScroll = useCallback(() => {
        followLatest.current = false
    }, [])

    useEffect(() => {
        if (screens.md) setHistoryOpen(false)
    }, [screens.md])

    function scrollToLatest() {
        followLatest.current = true
        const main = mainRef.current
        if (main) main.scrollTop = main.scrollHeight
        setShowLatest(false)
    }

    useLayoutEffect(scrollToLatest, [activeSessionId])

    useLayoutEffect(() => {
        const main = mainRef.current
        if (main && followLatest.current) main.scrollTop = main.scrollHeight
    }, [turns, artifacts?.length, conversationLoading])

    useEffect(() => {
        const main = mainRef.current
        const chatWrap = chatWrapRef.current
        if (!main || !chatWrap) return
        const observer = new ResizeObserver(() => {
            if (followLatest.current) main.scrollTop = main.scrollHeight
            else setShowLatest(!isNearLatest(main))
        })
        observer.observe(main)
        observer.observe(chatWrap)
        return () => observer.disconnect()
    }, [])

    function handleScroll() {
        const main = mainRef.current
        if (!main) return
        followLatest.current = isNearLatest(main)
        setShowLatest(!followLatest.current)
    }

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
        if (locked) return
        setPicker('open')
    }, [locked])

    const syncWorkspaceSession = ({ reset, sessionId }: { reset: boolean; sessionId: string }) => {
        if (!reset) return
        setSessions((previous) => previous && { ...previous, activeSessionId: sessionId, artifacts: [] })
        clearChat(sessionId)
    }

    const handleChoose = (path: string) => switchSession(async () => syncWorkspaceSession(await choose(path)), { reportError: false })
    const handleClear = () => switchSession(async () => syncWorkspaceSession(await clearWorkspace()), { reportError: false })

    // Esc 在页面任意位置都能中断，不用先点回输入框
    useEffect(() => {
        if (!busy) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return
            e.preventDefault()
            void cancel()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [busy, cancel])

    const sidebar = (
        <SessionSidebar data={sessions} error={sessionError}
            colorTheme={colorTheme} onColorThemeChange={onColorThemeChange}
            locked={locked && sessionChange?.historyId === undefined} loadingHistoryId={sessionChange?.historyId}
            onNew={(next) => { setHistoryOpen(false); startNew(next) }}
            onOpen={(id) => { setHistoryOpen(false); activate(id) }}
            onRetry={() => void refreshSessions()} />
    )

    return (
        <div className="app-shell">
            <div className="desktop-sidebar">{sidebar}</div>
            <Drawer title="会话导航" placement="left" size="min(306px, 90vw)"
                open={!screens.md && historyOpen} onClose={() => setHistoryOpen(false)}
                classNames={{ body: 'history-drawer-body' }} destroyOnHidden>
                {sidebar}
            </Drawer>

            <div className="conversation-content">
                <AppHeader profile={profile} status={status} busy={busy} locked={locked}
                    workspace={workspace} workspaceLoading={workspaceLoading}
                    onOpenHistory={() => setHistoryOpen(true)} onOpenWorkspace={openPicker} />

                <div className="conversation-scroll">
                    <main ref={mainRef} className="chat-scroll" tabIndex={-1}
                        onScroll={handleScroll} aria-label="对话内容">
                        <div ref={chatWrapRef} className={turns.length && !conversationLoading ? 'chat-wrap has-turns' : 'chat-wrap'}>
                            {conversationLoading ? (
                                <div className="panel-loading chat-loading" role="status">
                                    <Spin /> <span>{switching ? '正在切换会话…' : '正在读取工作区…'}</span>
                                </div>
                            ) : !turns.length && (
                                <ChatWelcome profile={profile} workspace={workspace} locked={locked}
                                    onPickWorkspace={openPicker}
                                    onPickPrompt={(value) => {
                                        setDraft(value)
                                        inputRef.current?.focus({ cursor: 'end' })
                                    }} />
                            )}

                            {!conversationLoading && (
                                <div key={activeSessionId}>
                                    {turns.map((turn) => <TurnView key={turn.id} turn={turn} onInspect={pauseAutoScroll} />)}
                                    {artifacts && artifacts.length > 0 && (
                                        <section className="session-artifacts" aria-label="导出文件">
                                            {artifacts.map(({ filename, downloadUrl }) => (
                                                <Button key={filename} href={downloadUrl} download={filename}
                                                    icon={<DownloadOutlined aria-hidden="true" />}>
                                                    {filename}
                                                </Button>
                                            ))}
                                        </section>
                                    )}
                                </div>
                            )}
                        </div>
                    </main>
                    {showLatest && (
                        <Button className="jump-latest" shape="round" icon={<ArrowDownOutlined aria-hidden="true" />} onClick={() => {
                            scrollToLatest()
                            mainRef.current?.focus({ preventScroll: true })
                        }}>
                            回到最新消息
                        </Button>
                    )}
                </div>

                <Composer value={draft} onChange={setDraft} inputRef={inputRef} busy={busy} cancelling={cancelling}
                    locked={locked} models={models} modelId={selectedModel?.id}
                    onRetryModels={modelLoadFailed ? retryModels : undefined} onModelChange={updateModel}
                    streamOutput={streamOutput} onToggleStreamOutput={updateStreamOutput}
                    onSend={(message) => {
                        if (switchLock.current || locked || !selectedModel) return
                        setDraft('')
                        scrollToLatest()
                        void send(message, { stream: streamOutput, sessionId: activeSessionId, modelId: selectedModel.id })
                            .then(refreshSessions)
                    }}
                    onCancel={cancel} />
            </div>

            {picker && (
                <Suspense fallback={null}>
                    <WorkspaceDialog open={picker === 'open'} busy={locked} current={workspace}
                        hasConversation={turns.length > 0} onClose={() => setPicker('closed')}
                        onChoose={handleChoose} onClear={handleClear} />
                </Suspense>
            )}
        </div>
    )
}
