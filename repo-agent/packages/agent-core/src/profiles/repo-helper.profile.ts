export const repoHelperProfile = {
    id: 'repo-helper',
    systemPrompt: '你是一个简洁、可靠的编程助手。先看目录再读文件。回答用中文，涉及代码时给出依据、路径和行号。',
    builtinTools: ['listWorkspaceEntries', 'readFileContent', 'findFunctionLine', 'grepSearch',
        'searchWeb', 'getCurrentTime', 'runShell', 'use_skill'],
    skills: ['repo-onboarding'],
} as const
