import { join } from 'node:path'
import { format } from 'node:util'
import { LOG_DIR } from '../config/index.ts'
import { createLogWriter } from './append-log.ts'

const writer = createLogWriter(join(LOG_DIR, 'app.log'))

function log(level: 'info' | 'warn' | 'error', message: string, details: unknown[]) {
    console[level](message, ...details)
    const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${format(message, ...details)}`
    writer.append(() => line)
}

export const appLog = {
    info: (message: string, ...details: unknown[]) => log('info', message, details),
    warn: (message: string, ...details: unknown[]) => log('warn', message, details),
    error: (message: string, ...details: unknown[]) => log('error', message, details),
    flush: writer.flush,
}
