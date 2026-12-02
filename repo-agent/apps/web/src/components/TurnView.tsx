import { Suspense, lazy, memo } from 'react'
import { Alert } from 'antd'
import type { Turn } from '../types.ts'
import AssistantBubble from './AssistantBubble.tsx'
import StepList from './StepList.tsx'

const MessageInspector = lazy(() => import('./MessageInspector.tsx'))

export default memo(function TurnView({ turn, onInspect }: { turn: Turn; onInspect: () => void }) {
    return (
        <article className="turn">
            {turn.user && (
                <div className="user-message">
                    <div className="message-label">你</div>
                    <div className="user-bubble">{turn.user}</div>
                </div>
            )}
            {turn.steps.length > 0 && <StepList steps={turn.steps} />}
            {turn.assistant && <AssistantBubble text={turn.assistant} streaming={turn.streaming} />}
            {turn.cancelled && (
                <Alert type="warning" showIcon title={turn.cancelReason === '客户端断开' ? '连接已断开' : '已停止生成'}
                    description="已生成的消息和工具结果保留在上下文里，可以继续提问。" />
            )}
            {turn.error && <Alert type="error" showIcon title="生成失败" description={turn.error} />}
            {(turn.snapshots.length > 0 || turn.finalMessages) && (
                <Suspense fallback={null}>
                    <MessageInspector snapshots={turn.snapshots} finalMessages={turn.finalMessages} onInspect={onInspect} />
                </Suspense>
            )}
        </article>
    )
})
