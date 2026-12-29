// Orca runs a trusted-worker plugin in Node, but .orca/types ships only the Orca typings,
// not @types/node. These minimal declarations cover the Node APIs the worker and its tests use.

declare const process: {
  env: Record<string, string | undefined>
  platform: string
  execPath: string
}

declare module 'node:child_process' {
  export type DataStream = {
    on(event: 'data', listener: (chunk: Uint8Array) => void): unknown
    on(event: 'error', listener: (error: Error) => void): unknown
    on(event: 'end', listener: () => void): unknown
  }
  export type ChildProcess = {
    stdout: DataStream | null
    stderr: DataStream | null
    stdin: {
      write(chunk: string): boolean
      end(): void
      on?(event: 'error', listener: (error: Error) => void): unknown
    } | null
    on(event: 'error', listener: (error: Error) => void): unknown
    on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown
    kill(signal?: string): boolean
    unref(): void
  }
  export function spawn(
    command: string,
    args?: readonly string[],
    options?: { env?: Record<string, string | undefined> }
  ): ChildProcess
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function readdirSync(path: string): string[]
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
  export function writeFileSync(path: string, data: string, options?: { mode?: number }): void
  export function appendFileSync(path: string, data: string): void
  export function chmodSync(path: string, mode: number): void
  export function mkdtempSync(prefix: string): string
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
}

declare module 'node:fs/promises' {
  export type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean }
  export type Stats = { mtimeMs: number; size: number }
  export type FileHandle = {
    read(
      buffer: Uint8Array,
      offset: number,
      length: number,
      position: number
    ): Promise<{ bytesRead: number }>
    close(): Promise<void>
  }
  export function open(path: string, flags: 'r'): Promise<FileHandle>
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function stat(path: string): Promise<Stats>
}

declare module 'node:os' {
  export function homedir(): string
  export function tmpdir(): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
  export function basename(path: string, suffix?: string): string
}
