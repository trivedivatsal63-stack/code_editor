import spawn from "cross-spawn"
import type { ChildProcess } from "node:child_process"
import { createOpencodeClient, type OpencodeClient, type Session, type AssistantMessage, type Part } from "@opencode-ai/sdk"

/**
 * The real runtime shape of a "permission.asked" event's properties — verified empirically
 * against a live opencode server, since @opencode-ai/sdk's generated `Permission` type documents
 * different field names ("type"/"pattern") than what actually comes over the wire ("permission"/
 * "patterns"), and doesn't mention `metadata.diff` at all.
 */
export interface PermissionAskedEvent {
  id: string
  sessionID: string
  permission: "edit" | "bash" | "webfetch" | string
  patterns: string[]
  metadata: { filepath?: string; diff?: string; [key: string]: unknown }
  tool: { messageID: string; callID: string }
}

export interface OpencodeBridgeOptions {
  /** Absolute path to the project/workspace this OpenCode instance should operate on. */
  workspacePath: string
  /** Port for the local opencode server. Defaults to 4096. */
  port?: number
  /** Hostname to bind the local opencode server to. Defaults to 127.0.0.1 (never expose beyond loopback). */
  hostname?: string
  /** Default model, e.g. { providerID: "anthropic", modelID: "claude-3-7-sonnet-20250219" } */
  model?: { providerID: string; modelID: string }
  /**
   * Tool permission policy, e.g. { edit: "ask" } to require approval before file edits land on
   * disk (via onEvent's "permission.asked" + respondToPermission). Defaults to OpenCode's own
   * defaults (edits auto-applied) when omitted.
   */
  permission?: { edit?: "ask" | "allow" | "deny"; bash?: "ask" | "allow" | "deny"; webfetch?: "ask" | "allow" | "deny" }
}

export interface PromptResult {
  info: AssistantMessage
  parts: Part[]
}

export type OpencodeEventHandler = (event: { type: string; properties?: unknown }) => void

/**
 * Owns one local `opencode serve` process for a single workspace, and fans out its SSE event
 * stream to any number of listeners (renderer IPC, the memory engine's consolidation pipeline).
 *
 * Spawns the CLI directly (rather than the SDK's `createOpencode` helper) so we can set `cwd` to
 * the chosen workspace — the SDK helper always inherits the caller's cwd with no way to override
 * it, which silently points OpenCode at the wrong project.
 */
export class OpencodeBridge {
  private client: OpencodeClient | null = null
  private serverUrl: string | null = null
  private childProcess: ChildProcess | null = null
  private listeners = new Set<OpencodeEventHandler>()
  private streaming = false
  private stopRequested = false

  constructor(private readonly options: OpencodeBridgeOptions) {}

  get url(): string | null {
    return this.serverUrl
  }

  async start(): Promise<void> {
    if (this.client) return

    const hostname = this.options.hostname ?? "127.0.0.1"
    const port = this.options.port ?? 4096
    const config = {
      ...(this.options.model ? { model: `${this.options.model.providerID}/${this.options.model.modelID}` } : {}),
      ...(this.options.permission ? { permission: this.options.permission } : {})
    }

    const proc = spawn("opencode", ["serve", `--hostname=${hostname}`, `--port=${port}`], {
      cwd: this.options.workspacePath,
      env: { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) }
    })
    this.childProcess = proc

    const url = await new Promise<string>((resolve, reject) => {
      let output = ""
      const timeoutId = setTimeout(() => {
        proc.kill()
        reject(new Error(`Timeout waiting for opencode server to start.\nOutput so far: ${output}`))
      }, 15_000)

      proc.stdout?.on("data", (chunk: Buffer) => {
        output += chunk.toString()
        const match = output.match(/opencode server listening on\s+(https?:\/\/\S+)/)
        if (match) {
          clearTimeout(timeoutId)
          resolve(match[1])
        }
      })
      proc.stderr?.on("data", (chunk: Buffer) => {
        output += chunk.toString()
      })
      proc.on("exit", (code) => {
        clearTimeout(timeoutId)
        reject(new Error(`opencode serve exited with code ${code}\nOutput: ${output}`))
      })
      proc.on("error", (err) => {
        clearTimeout(timeoutId)
        reject(err)
      })
    })

    this.client = createOpencodeClient({ baseUrl: url })
    this.serverUrl = url

    this.pumpEvents()
  }

  async stop(): Promise<void> {
    this.stopRequested = true
    const proc = this.childProcess
    try {
      if (proc && proc.exitCode === null) {
        await new Promise<void>((resolve) => {
          proc.once("exit", () => resolve())
          proc.kill()
          setTimeout(resolve, 3000)
        })
      }
    } finally {
      this.client = null
      this.serverUrl = null
      this.childProcess = null
    }
  }

  onEvent(handler: OpencodeEventHandler): () => void {
    this.listeners.add(handler)
    return () => this.listeners.delete(handler)
  }

  private async pumpEvents(): Promise<void> {
    if (this.streaming || !this.client) return
    this.streaming = true
    try {
      const events = await this.client.event.subscribe()
      for await (const event of events.stream) {
        if (this.stopRequested) break
        for (const listener of this.listeners) {
          try {
            listener(event as { type: string; properties?: unknown })
          } catch (err) {
            console.error("[opencode-bridge] event listener threw", err)
          }
        }
      }
    } catch (err) {
      if (!this.stopRequested) console.error("[opencode-bridge] event stream ended unexpectedly", err)
    } finally {
      this.streaming = false
    }
  }

  private requireClient(): OpencodeClient {
    if (!this.client) throw new Error("OpencodeBridge: call start() before using the client")
    return this.client
  }

  async createSession(title: string): Promise<Session> {
    const { data } = await this.requireClient().session.create({
      body: { title },
      throwOnError: true
    })
    return data
  }

  /**
   * Sends a prompt and resolves once OpenCode finishes the turn. Register an onEvent() listener
   * beforehand to observe streaming tokens / tool calls / file diffs as they happen — this only
   * returns the final assembled result.
   */
  async sendMessage(
    sessionId: string,
    text: string,
    opts?: { model?: { providerID: string; modelID: string }; systemContext?: string }
  ): Promise<PromptResult> {
    const client = this.requireClient()
    const { data } = await client.session.prompt({
      path: { id: sessionId },
      body: {
        model: opts?.model ?? this.options.model,
        system: opts?.systemContext,
        parts: [{ type: "text", text }]
      },
      throwOnError: true
    })
    return data
  }

  /** Approves ("once"/"always") or denies ("reject") a pending permission request from a "permission.updated" event. */
  async respondToPermission(sessionId: string, permissionID: string, response: "once" | "always" | "reject"): Promise<void> {
    await this.requireClient().postSessionIdPermissionsPermissionId({
      path: { id: sessionId, permissionID },
      body: { response },
      throwOnError: true
    })
  }
}

export { createOpencodeClient }
export type { OpencodeClient, Session, AssistantMessage, Part }
