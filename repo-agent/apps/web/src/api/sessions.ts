import type { ProfileId, SessionList, SessionView, Workspace } from '@repo-agent/shared'

async function json<T>(response: Response): Promise<T> {
    const data = await response.json()
    if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${response.status}`)
    return data as T
}

function post(path: string, data: unknown) {
    return fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
    })
}

export async function fetchSessions(): Promise<SessionList> {
    return json(await fetch('/api/sessions'))
}

export async function openSession(sessionId: string): Promise<SessionView> {
    return json(await post('/api/sessions/select', { sessionId }))
}

export async function createSession(profileId: ProfileId): Promise<{ sessionId: string; workspace: Workspace | null }> {
    return json(await post('/api/reset', { profileId }))
}
