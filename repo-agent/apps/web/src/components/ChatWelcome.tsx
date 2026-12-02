import {
    ArrowRightOutlined, BlockOutlined, CodeOutlined, CompassOutlined, EditOutlined, FileSearchOutlined,
    FolderOpenOutlined, MessageOutlined, NodeIndexOutlined, ReadOutlined, TranslationOutlined,
} from '@ant-design/icons'
import { Button } from 'antd'
import type { ProfileId } from '@repo-agent/shared'
import type { WorkspaceInfo } from '../types.ts'
import agentIcon from '../assets/agent-icon.png'

const prompts = {
    'repo-helper': [
        { icon: BlockOutlined, label: '了解项目结构', text: '帮我梳理这个仓库的目录结构和主要模块。' },
        { icon: FileSearchOutlined, label: '找到项目入口', text: '帮我找到项目的启动入口，解释启动流程。' },
        { icon: CodeOutlined, label: '查看项目测试', text: '看看仓库里有哪些测试，并告诉我如何运行它们。' },
    ],
    'cycling-planner': [
        { icon: CompassOutlined, label: '规划周末骑行', text: '帮我规划一条周末骑行路线，起点是【地点】，目标距离约【公里数】公里。' },
        { icon: NodeIndexOutlined, label: '设计往返路线', text: '帮我规划一条从【起点】到【终点】的骑行往返路线，优先选择坡度较缓的道路。' },
        { icon: ReadOutlined, label: '准备骑行装备', text: '我计划骑行约 50 公里，帮我列一份装备和补给清单。' },
    ],
    'daily-chat': [
        { icon: EditOutlined, label: '润色文字', text: '帮我润色下面的文字，保留原意，让表达更自然：\n' },
        { icon: TranslationOutlined, label: '翻译内容', text: '请用自然的英文翻译下面这段话：\n' },
        { icon: MessageOutlined, label: '一起整理思路', text: '帮我把下面这些想法整理成清晰的提纲：\n' },
    ],
}

export default function ChatWelcome({
    profile, workspace, locked, onPickWorkspace, onPickPrompt,
}: {
    profile: ProfileId
    workspace: WorkspaceInfo | null
    locked: boolean
    onPickWorkspace: () => void
    onPickPrompt: (value: string) => void
}) {
    const needsWorkspace = profile === 'repo-helper' && !workspace
    const title = profile === 'cycling-planner' ? '下一程，骑去哪里？'
        : profile === 'daily-chat' ? '今天想聊点什么？'
            : workspace ? `一起看看 ${workspace.name}` : '从一个问题开始'
    const description = profile === 'cycling-planner' ? '告诉我起点、终点和期望里程，我们一起规划路线。'
        : profile === 'daily-chat' ? '随便聊聊，或者一起写作、翻译和整理思路。'
            : workspace ? '试试询问目录结构、启动流程或某段代码。'
                : '想让 Agent 读取项目文件时，先选择工作区。'

    return (
        <section className="welcome" aria-labelledby="welcome-title">
            <div className="welcome-portrait">
                <img src={agentIcon} alt="" width={56} height={56} />
            </div>
            <h2 id="welcome-title">{title}</h2>
            <p>{description}</p>
            {needsWorkspace && (
                <Button className="welcome-action" icon={<FolderOpenOutlined aria-hidden="true" />} disabled={locked}
                    onClick={onPickWorkspace}>
                    选择仓库目录
                </Button>
            )}
            <div className="prompt-grid" aria-label="示例问题">
                {prompts[profile].map(({ icon: Icon, label, text }) => (
                    <Button key={label} className="prompt-button" disabled={locked}
                        icon={<Icon aria-hidden="true" />} onClick={() => onPickPrompt(text)}>
                        <span>{label}</span>
                        <ArrowRightOutlined className="prompt-arrow" aria-hidden="true" />
                    </Button>
                ))}
            </div>
        </section>
    )
}
