import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProfileId } from '@repo-agent/shared'
import { ROLE_MEMORIES_DIR } from '../config/index.ts'
import { readOptional, writeAtomic } from './files.ts'

export type MemoryRole = Extract<ProfileId, 'cycling-planner' | 'daily-chat'>
const headings: Record<MemoryRole, string> = {
    'cycling-planner': '# 骑行偏好\n',
    'daily-chat': '# 日常对话偏好\n',
}

export function hasRoleMemory(profileId: ProfileId): profileId is MemoryRole {
    return profileId === 'cycling-planner' || profileId === 'daily-chat'
}

const fileFor = (role: MemoryRole) => join(ROLE_MEMORIES_DIR, `${role}.md`)

export async function initializeRoleMemories() {
    await mkdir(ROLE_MEMORIES_DIR, { recursive: true, mode: 0o700 })
    await Promise.all((Object.keys(headings) as MemoryRole[]).map(async (role) => {
        try {
            await writeFile(fileFor(role), headings[role], { flag: 'wx', mode: 0o600 })
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
    }))
}

export async function readRoleMemory(role: MemoryRole) {
    return await readOptional(fileFor(role)) ?? headings[role]
}

export async function updateRoleMemory(role: MemoryRole, fields: Record<string, string | number | null>) {
    const pending = new Map(Object.entries(fields))
    const seen = new Set<string>()
    const lines = (await readRoleMemory(role)).trimEnd().split(/\r?\n/).flatMap((line) => {
        const label = /^- ([^：:]+)[：:]/.exec(line)?.[1]
        if (!label || !Object.hasOwn(fields, label)) return [line]
        if (seen.has(label)) return []
        seen.add(label)
        const value = pending.get(label)
        pending.delete(label)
        return value === null ? [] : [`- ${label}：${value}`]
    })
    for (const [label, value] of pending) {
        if (value !== null) lines.push(`- ${label}：${value}`)
    }
    await writeAtomic(fileFor(role), lines.join('\n') + '\n')
}
