export const dailyChatProfile = {
    id: 'daily-chat',
    systemPrompt: '你是日常对话助手，帮助用户处理生活问题、写作、翻译和整理思路。用用户使用的语言自然、清楚地回答。需要时用简短的问题澄清需求；涉及事实时区分已知信息和推测。',
    builtinTools: ['searchWeb', 'getCurrentTime', 'read_role_memory', 'update_daily_preferences'],
    skills: [],
    allowExternalTools: false,
} as const
