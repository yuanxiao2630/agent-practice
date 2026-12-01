import { downloadArtifactRoute } from './artifact.route.ts'
import { cancelChatRoute, chatRoute, listChatModelsRoute } from './chat.route.ts'
import { contextRoute, historyRoute, listSessionsRoute, resetRoute, selectSessionRoute } from './session.route.ts'
import { getToolsRoute, toggleToolRoute } from './tools.route.ts'
import {
    browseWorkspaceRoute,
    clearWorkspaceRoute,
    getWorkspaceRoute,
    selectWorkspaceRoute,
} from './workspace.route.ts'
import type { Route } from './types.ts'

/**
 * 路由表：精确匹配 method + pathname。
 * 端点还少，用表比 if 链好读；超过 20 个再考虑路径参数和前缀匹配。
 */
export const routes: Route[] = [
    // 对话
    { method: 'get', path: '/api/models', handler: listChatModelsRoute },
    { method: 'post', path: '/api/chat', json: true, handler: chatRoute },
    { method: 'post', path: '/api/chat/cancel', handler: cancelChatRoute },
    { method: 'get', path: '/api/history', handler: historyRoute },
    { method: 'get', path: '/api/context', handler: contextRoute },
    { method: 'post', path: '/api/reset', json: true, handler: resetRoute },

    { method: 'get', path: '/api/sessions', handler: listSessionsRoute },
    { method: 'get', path: '/api/artifacts/download', handler: downloadArtifactRoute },
    { method: 'post', path: '/api/sessions/select', json: true, handler: selectSessionRoute },

    // 工作区
    { method: 'get', path: '/api/workspace', handler: getWorkspaceRoute },
    { method: 'post', path: '/api/workspace', json: true, handler: selectWorkspaceRoute },
    { method: 'delete', path: '/api/workspace', handler: clearWorkspaceRoute },
    { method: 'get', path: '/api/workspace/browse', handler: browseWorkspaceRoute },

    // 工具
    { method: 'get', path: '/api/tools', handler: getToolsRoute },
    { method: 'post', path: '/api/tools/toggle', json: true, handler: toggleToolRoute },
]
