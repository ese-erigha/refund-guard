declare module 'cloudflare:workers' {
  export class DurableObject<Env = unknown> {
    ctx: {
      storage: {
        sql: {
          exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] }
        }
      }
      blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>
    }
    env: Env
    constructor(ctx: unknown, env: Env)
  }
}
