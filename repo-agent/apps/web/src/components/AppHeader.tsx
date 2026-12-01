import type { ChatModelId, ChatModelInfo } from '@repo-agent/shared'
import ToolPanel from './ToolPanel.tsx'
import agentIcon from '../assets/agent-icon.png'
import type { WorkspaceInfo } from '../types.ts'

const modelProvider: Record<ChatModelId, string> = {
    deepseek: 'DeepSeek',
    openai: 'OpenAI',
    configured: '自定义',
}

export default function AppHeader({
    status,
    busy,
    workspace,
    workspaceLoading,
    models,
    modelId,
    onRetryModels,
    onModelChange,
    streamOutput,
    onToggleStreamOutput,
    onOpenWorkspace,
}: {
    status: string
    busy: boolean
    workspace: WorkspaceInfo | null
    workspaceLoading: boolean
    models: ChatModelInfo[] | undefined
    modelId: ChatModelId | undefined
    onRetryModels?: () => void
    onModelChange: (id: string) => void
    streamOutput: boolean
    onToggleStreamOutput: (next: boolean) => void
    onOpenWorkspace?: () => void
}) {
    const locked = busy || workspaceLoading

    return (
        <header className="app-header">
            <h1>
                <img className="app-icon" src={agentIcon} width={32} height={32} alt="" />
                Repo Agent
            </h1>
            <span className={`status ${busy ? 'busy' : status === '已中断' ? 'warn' : ''}`}>
                {status}
            </span>
            <span className="spacer" />

            {onRetryModels ? (
                <button type="button" onClick={onRetryModels} disabled={locked}>重试加载模型</button>
            ) : (
                <label className="model-picker">
                    <span>模型</span>
                    <select
                        value={modelId ?? ''}
                        disabled={locked || !modelId}
                        title={!modelId && models ? '在 .env 中配置模型的 API 密钥，然后重启服务' : undefined}
                        onChange={(event) => onModelChange(event.target.value)}
                    >
                        {!modelId && <option value="">{models ? '未配置 API 密钥' : '加载中…'}</option>}
                        {models?.map(({ id, name, available }) => (
                            <option key={id} value={id} disabled={!available}>
                                {`${modelProvider[id]} · ${name}${available ? '' : '（未配置密钥）'}`}
                            </option>
                        ))}
                    </select>
                </label>
            )}

            <div className="stream-mode">
                <span className="stream-mode-label">流式输出</span>
                <button
                    type="button"
                    role="switch"
                    aria-checked={streamOutput}
                    aria-label={streamOutput ? '关闭流式输出' : '开启流式输出'}
                    title={
                        streamOutput
                            ? '当前逐字显示回答；点击改为等完整回答一次性显示'
                            : '当前等完整回答一次性显示；点击改回逐字流式显示'
                    }
                    className={`switch small ${streamOutput ? 'on' : ''}`}
                    disabled={locked}
                    onClick={() => onToggleStreamOutput(!streamOutput)}
                >
                    <span className="knob" aria-hidden="true" />
                </button>
            </div>

            {onOpenWorkspace && (
                <div className="workspace-widget">
                    {workspace && (
                        <button
                            type="button"
                            className="workspace-chip"
                            onClick={onOpenWorkspace}
                            disabled={locked}
                            title={`${workspace.path}（点击切换）`}
                        >
                            <span aria-hidden="true">📁</span>
                            <span className="workspace-name">{workspace.name}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        className={`workspace-add ${workspace ? 'compact' : ''}`}
                        onClick={onOpenWorkspace}
                        disabled={locked}
                        title="选择要处理的仓库目录"
                        aria-label="选择仓库目录"
                    >
                        <span aria-hidden="true">＋</span>
                        {!workspace && (
                            <span>{workspaceLoading ? '读取中…' : '选择仓库'}</span>
                        )}
                    </button>
                </div>
            )}

            <ToolPanel busy={busy} />
        </header>
    )
}
