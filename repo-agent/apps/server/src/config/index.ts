import { config as loadEnv } from 'dotenv'
import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import type { McpServerConfig, OpenAIModelOptions } from '@repo-agent/agent-core'
import type { ChatModelId } from '@repo-agent/shared'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
loadEnv({ path: join(root, '.env'), quiet: true })
export const DATA_DIR = resolve(process.env.DATA_DIR ?? join(root, '.data'))
export const LEGACY_LOG_DIR = join(root, 'logs', 'sessions')
export const LEGACY_CHECKPOINT_FILE = join(root, 'logs', 'checkpoint.json')

const text = z.string().trim().min(1)
const stringMap = z.record(z.string(), z.string())
const mcpServer = z.union([
    z.object({ type: z.literal('stdio').default('stdio'), command: text, prefix: text.optional(), args: z.array(z.string()).optional(),
        cwd: text.optional(), env: stringMap.optional() }),
    z.object({ type: z.enum(['http', 'streamable-http', 'sse']).default('http').transform((value) => value === 'streamable-http' ? 'http' : value), url: z.url({ protocol: /^https?$/ }), prefix: text.optional(),
        headers: stringMap.optional() }),
])
const mcpServers = z.record(text, mcpServer)
const configSchema = z.object({
    model: z.object({ name: text.optional(), baseURL: z.url().optional(), apiKeyEnv: text.optional(),
        maxRounds: z.number().int().positive().optional(),
        reasoningEffort: z.enum(['off', 'low', 'medium', 'high']).optional() }).optional(),
    mcp: mcpServers.optional(),
    plugins: z.array(text).optional(),
    enableGitCommands: z.boolean().optional(),
})

function readConfig<T>(file: string, schema: z.ZodType<T>): T {
    try {
        return schema.parse(JSON.parse(readFileSync(join(DATA_DIR, file), 'utf8')))
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return schema.parse({})
        throw new Error(`无法读取 ${file}，请检查 JSON 及配置字段`)
    }
}

const config = readConfig('config.json', configSchema)
const standaloneMcp = readConfig('mcp.json', z.object({ mcpServers: mcpServers.optional() }))
const defaultModel = {
    name: 'deepseek-flash',
    baseURL: 'https://api.deepseek.com',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    maxRounds: 10,
}

const value = (name: string) => process.env[name]?.trim() || undefined
function positiveInteger(name: string, fallback: number) {
    const parsed = Number(value(name))
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

export const PORT = positiveInteger('PORT', 3000)
export const HOST = value('HOST') ?? '127.0.0.1'
export const BODY_LIMIT = positiveInteger('BODY_LIMIT', 1_000_000)
export const WEB_DIST = fileURLToPath(new URL('../../../web/dist', import.meta.url))
export const SESSIONS_DIR = join(DATA_DIR, 'sessions')
export const WORKSPACES_DIR = join(DATA_DIR, 'workspaces')
export const ROLE_MEMORIES_DIR = join(DATA_DIR, 'role-memories')
export const ARTIFACTS_DIR = join(DATA_DIR, 'artifacts')
export const LOG_DIR = resolve(value('LOG_DIR') ?? join(DATA_DIR, 'logs'))
export const PREVIOUS_EVENT_DIR = join(DATA_DIR, 'events')
export const TMP_DIR = join(DATA_DIR, 'tmp')
export const API_DEBUG_CAPTURE = value('API_DEBUG_CAPTURE') === '1'
if (LOG_DIR === SESSIONS_DIR) throw new Error('LOG_DIR 与会话消息目录必须使用不同路径')
export const CHECKPOINT_DIR = resolve(value('CHECKPOINT_DIR') ?? join(DATA_DIR, 'checkpoints'))
export const PREVIOUS_CHECKPOINT_FILE = resolve(value('CHECKPOINT_FILE') ?? join(SESSIONS_DIR, '.active.json'))
export const MIGRATE_LEGACY = !value('DATA_DIR') && !value('CHECKPOINT_FILE') && !value('LOG_DIR')

export const MODEL = value('MODEL') ?? config.model?.name ?? defaultModel.name
export const MAX_ROUNDS = positiveInteger('MAX_ROUNDS', config.model?.maxRounds ?? defaultModel.maxRounds)
export const SEARCH_API_KEY = value('DEEPSEEK_API_KEY')

export type ChatModelConfig = OpenAIModelOptions & { id: ChatModelId; apiKeyEnv: string; api?: 'responses' }

const baseURL = value('DEEPSEEK_BASE_URL') ?? config.model?.baseURL ?? defaultModel.baseURL
const modelHost = new URL(baseURL).hostname
const openAIBaseURL = 'https://api.openai.com/v1'
const openAIKeyEnv = 'OPENAI_API_KEY'
const openAISol = 'gpt-6.2-sol'
const isOpenAI = modelHost === 'api.openai.com'
export const DEFAULT_MODEL_ID: ChatModelId = modelHost === 'api.deepseek.com' ? 'deepseek'
    : isOpenAI ? 'openai' : 'configured'
const apiKeyEnv = config.model?.apiKeyEnv ?? (isOpenAI ? openAIKeyEnv : defaultModel.apiKeyEnv)

export const CHAT_MODELS: ChatModelConfig[] = [{
    id: DEFAULT_MODEL_ID,
    model: MODEL,
    baseURL,
    apiKeyEnv,
    apiKey: value(apiKeyEnv),
    api: isOpenAI && MODEL === openAISol ? 'responses' : undefined,
    reasoningEffort: isOpenAI ? undefined
        : config.model?.reasoningEffort ?? (DEFAULT_MODEL_ID === 'deepseek' ? 'high' : undefined),
}]
if (DEFAULT_MODEL_ID !== 'deepseek') CHAT_MODELS.push({
    id: 'deepseek',
    model: defaultModel.name,
    baseURL: defaultModel.baseURL,
    apiKeyEnv: defaultModel.apiKeyEnv,
    apiKey: SEARCH_API_KEY,
    reasoningEffort: 'high',
})
for (const [id, model] of [['openai', 'gpt-5.4-mini'], ['openai-sol', openAISol]] as const) {
    if (id === DEFAULT_MODEL_ID || (isOpenAI && model === MODEL)) continue
    CHAT_MODELS.push({
        id, model, baseURL: openAIBaseURL, apiKeyEnv: openAIKeyEnv, apiKey: value(openAIKeyEnv),
        api: model === openAISol ? 'responses' : undefined,
    })
}

export const AMAP_WEB_KEY = value('AMAP_WEB_KEY')
export const PLUGINS = config.plugins ?? []
export const ENABLE_GIT_COMMANDS = config.enableGitCommands ?? false

export function mcpConfiguration(): Record<string, McpServerConfig> {
    const servers = { ...standaloneMcp.mcpServers, ...config.mcp }
    if (AMAP_WEB_KEY && !Object.hasOwn(servers, 'amap')) {
        const url = new URL('https://mcp.amap.com/mcp')
        url.searchParams.set('key', AMAP_WEB_KEY)
        servers.amap = { type: 'http', url: url.href }
    }
    return servers
}

export async function initializeDataDirectory() {
    await Promise.all([ARTIFACTS_DIR, TMP_DIR, CHECKPOINT_DIR].map((directory) => mkdir(directory, { recursive: true, mode: 0o700 })))
    await Promise.all([
        [join(DATA_DIR, 'config.json'), JSON.stringify({ model: defaultModel, mcp: {},
            plugins: [], enableGitCommands: false }, null, 2) + '\n'],
        [join(SESSIONS_DIR, 'index.json'), '[]\n'],
        [join(WORKSPACES_DIR, 'index.json'), '[]\n'],
        [join(LOG_DIR, 'app.log'), ''],
        [join(LOG_DIR, 'llm-trace.jsonl'), ''],
    ].map(async ([file, data]) => {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 })
        await writeFile(file, data, { flag: 'wx', mode: 0o600 }).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'EEXIST') throw error
        })
    }))
}
