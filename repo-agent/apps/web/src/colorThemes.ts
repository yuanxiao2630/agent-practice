export const colorThemes = {
    green: {
        label: '浅绿',
        colors: {
            accent: '#21675c',
            text: '#1c2d29',
            muted: '#586862',
            canvas: '#fafbf8',
            sidebar: '#f0f4ef',
            soft: '#f4f7f2',
            tint: '#e4efe9',
            line: '#dce5dc',
        },
    },
    purple: {
        label: '浅紫',
        colors: {
            accent: '#694399',
            text: '#2d213b',
            muted: '#645571',
            canvas: '#fbf9fe',
            sidebar: '#f1eafa',
            soft: '#f7f2fc',
            tint: '#eee2f9',
            line: '#e3d9ee',
        },
    },
    white: {
        label: '纯白',
        colors: {
            accent: '#3d4655',
            text: '#24282f',
            muted: '#5d6470',
            canvas: '#ffffff',
            sidebar: '#f7f8fa',
            soft: '#f3f4f6',
            tint: '#ebedf0',
            line: '#e1e4e9',
        },
    },
}

export type ColorThemeId = keyof typeof colorThemes
export const colorThemeIds = Object.keys(colorThemes) as ColorThemeId[]

const themePreferenceKey = 'repo-agent.color-theme'

export function readColorTheme(): ColorThemeId {
    try {
        const stored = window.localStorage.getItem(themePreferenceKey)
        return colorThemeIds.find((id) => id === stored) ?? 'green'
    } catch {
        return 'green'
    }
}

export function saveColorTheme(id: ColorThemeId) {
    try {
        window.localStorage.setItem(themePreferenceKey, id)
    } catch {
        // 无法写入 localStorage 时，仍在当前页面应用主题。
    }
}
