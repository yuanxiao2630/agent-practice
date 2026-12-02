import { CheckCircleOutlined, CloseCircleOutlined, LoadingOutlined, MinusCircleOutlined } from '@ant-design/icons'
import { Tag } from 'antd'
import type { Step } from '../types.ts'

const stepStates = {
    pending: { icon: LoadingOutlined, label: '执行中', color: 'processing' },
    done: { icon: CheckCircleOutlined, label: '已完成', color: 'success' },
    failed: { icon: CloseCircleOutlined, label: '失败', color: 'error' },
    cancelled: { icon: MinusCircleOutlined, label: '已停止', color: 'default' },
}

export default function StepList({ steps }: { steps: Step[] }) {
    return (
        <ul className="steps" aria-label="工具执行步骤">
            {steps.map((step) => {
                const { icon: Icon, label, color } = stepStates[step.status]
                const detail = step.status === 'pending' ? step.argsText : step.note
                return (
                    <li key={step.id}>
                        <Tag color={color} icon={<Icon aria-hidden="true" />}>{label}</Tag>
                        <code>{step.name}</code>
                        {detail && <span className="truncate" title={detail}>{detail}</span>}
                    </li>
                )
            })}
        </ul>
    )
}
