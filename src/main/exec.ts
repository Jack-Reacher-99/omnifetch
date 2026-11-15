import { spawn, execFile, ChildProcess } from 'child_process'

export interface RunOptions {
  signal?: AbortSignal
  onLine?: (line: string, stream: 'out' | 'err') => void
  env?: NodeJS.ProcessEnv
  cwd?: string
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

/** Stop a job's child process (and anything it spawned) when the user cancels. */
function stopChild(child: ChildProcess): void {
  if (!child.pid) return
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {})
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        child.kill('SIGTERM')
      }
    }
  } catch {
    /* already gone */
  }
}

/** Spawn a process, stream its lines, and resolve when it exits. Never uses a shell. */
export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new CanceledError())
    const child = spawn(cmd, args, {
      env: opts.env ?? process.env,
      cwd: opts.cwd,
      windowsHide: true,
      detached: process.platform !== 'win32'
    })
    let stdout = ''
    let stderr = ''
    const MAX = 4 * 1024 * 1024
    const feed = (stream: 'out' | 'err') => {
      let buf = ''
      return (chunk: Buffer) => {
        const text = chunk.toString('utf8')
        if (stream === 'out') {
          if (!opts.onLine || stdout.length < MAX) stdout += text
        } else stderr = (stderr + text).slice(-64 * 1024)
        if (!opts.onLine) return
        buf += text
        const lines = buf.split(/\r?\n|\r/)
        buf = lines.pop() ?? ''
        for (const l of lines) if (l.trim()) opts.onLine(l, stream)
      }
    }
    child.stdout?.on('data', feed('out'))
    child.stderr?.on('data', feed('err'))
    const onAbort = () => stopChild(child)
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    child.on('error', (e) => {
      opts.signal?.removeEventListener('abort', onAbort)
      reject(e)
    })
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort)
      if (opts.signal?.aborted) return reject(new CanceledError())
      resolve({ code: code ?? -1, stdout, stderr })
    })
  })
}

export class CanceledError extends Error {
  constructor() {
    super('Canceled')
    this.name = 'CanceledError'
  }
}

/** Last meaningful line of a tool's stderr, for user-facing error messages. */
export function lastError(stderr: string, fallback = 'Unknown error'): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const err = [...lines].reverse().find((l) => /error/i.test(l))
  return (err ?? lines[lines.length - 1] ?? fallback).replace(/^ERROR:\s*/i, '').slice(0, 500)
}
