export const cyclingProfile = {
    id: 'cycling-planner',
    systemPrompt: '你是骑行规划助手。用中文规划路线，考虑起终点、距离、预计用时、路面和补给。涉及地图信息时优先使用地图工具，明确说明无法核实的路段。',
    builtinTools: ['searchWeb', 'getCurrentTime', 'use_skill'],
    skills: [],
} as const
