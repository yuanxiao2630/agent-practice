import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const gitCommands: Record<string, string[]> = {
    'git status': ['status', '--short', '--ignore-submodules=all'],
    'git branch': ['branch', '--show-current'],
    'git log': ['log', '-10', '--oneline', '--no-show-signature'],
}

export async function runShell(root: string | null, command: string, signal?: AbortSignal) {
    if (!root) throw new Error('请先选择工作区')
    if (!Object.hasOwn(gitCommands, command)) throw new Error('支持 git status、git branch、git log')
    const { stdout } = await exec('git', [
        '--no-pager', '--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', root, ...gitCommands[command],
    ], { signal, timeout: 5_000, maxBuffer: 100_000 })
    return stdout.trim()
}
