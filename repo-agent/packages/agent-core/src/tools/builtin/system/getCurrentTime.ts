export function getCurrentTime() {
    return { utc: new Date().toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
}
