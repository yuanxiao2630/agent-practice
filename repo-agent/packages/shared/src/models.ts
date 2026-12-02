export type ChatModelId = 'deepseek' | 'openai' | 'openai-sol' | 'configured'

export type ChatModelInfo = {
    id: ChatModelId
    name: string
    available: boolean
}

export type ChatModelList = {
    defaultModelId: ChatModelId
    models: ChatModelInfo[]
}
