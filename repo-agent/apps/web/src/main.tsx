import { StrictMode, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App.tsx'
import { colorThemes, readColorTheme, saveColorTheme, type ColorThemeId } from './colorThemes.ts'
import 'antd/dist/reset.css'
import './styles.css'

function Root() {
    const [colorTheme, setColorTheme] = useState(readColorTheme)
    const { colors } = colorThemes[colorTheme]

    useLayoutEffect(() => {
        for (const [name, value] of Object.entries(colors)) {
            document.documentElement.style.setProperty(`--${name}`, value)
        }
    }, [colors])

    function changeColorTheme(next: ColorThemeId) {
        setColorTheme(next)
        saveColorTheme(next)
    }

    return (
        <ConfigProvider
            locale={zhCN}
            button={{ autoInsertSpace: false }}
            theme={{
                token: {
                    colorPrimary: colors.accent,
                    colorPrimaryBg: colors.tint,
                    colorText: colors.text,
                    colorTextSecondary: colors.muted,
                    colorBorder: colors.line,
                    colorBorderSecondary: colors.line,
                    colorBgLayout: colors.canvas,
                    borderRadius: 10,
                    controlHeight: 36,
                    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
                },
                components: {
                    Button: { primaryShadow: 'none' },
                    Modal: { titleFontSize: 18 },
                },
            }}
        >
            <App colorTheme={colorTheme} onColorThemeChange={changeColorTheme} />
        </ConfigProvider>
    )
}

createRoot(document.getElementById('app')!).render(
    <StrictMode>
        <Root />
    </StrictMode>,
)
