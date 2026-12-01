import type { ProfileId } from '@repo-agent/shared'
import { cyclingProfile } from './cycling.profile.ts'
import { dailyChatProfile } from './daily-chat.profile.ts'
import { repoHelperProfile } from './repo-helper.profile.ts'

type Profile = {
    id: ProfileId
    systemPrompt: string
    builtinTools: readonly string[]
    skills: readonly string[]
    allowExternalTools?: boolean
}

export const profiles: Record<ProfileId, Profile> = {
    'repo-helper': repoHelperProfile,
    'cycling-planner': cyclingProfile,
    'daily-chat': dailyChatProfile,
}
