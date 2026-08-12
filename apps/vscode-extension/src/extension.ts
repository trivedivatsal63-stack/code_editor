import * as vscode from "vscode"
import * as crypto from "node:crypto"
import { OpencodeBridge, type PromptResult } from "@hermes-ide/opencode-bridge"
import { MemoryStore, type Reasoner } from "@hermes-ide/memory"
import { ChatViewProvider } from "./chatViewProvider"
import { MemoryViewProvider } from "./memoryViewProvider"
import { HermesStatusBar } from "./statusBar"
import { registerPermissionHandler } from "./permissionHandler"

// OpenCode ships its own free model tier (no API key/login needed) — default to it so the
// extension works out of the box. Provider/model selection UI is deferred until after the
// product ships.
const DEFAULT_MODEL = { providerID: "opencode", modelID: "big-pickle" }

function extractReplyText(result: PromptResult): string {
  const text = result.parts
    .filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n")
  return text || "(OpenCode returned no text — check the workspace for file changes.)"
}

/** Exported from activate() so integration tests can drive a real chat turn without the webview DOM. */
export interface HermesIdeExports {
  sendTestMessage: (text: string) => Promise<string>
  getMemorySnapshot: () => { facts: unknown[]; prefs: unknown[]; decisions: unknown[] }
}

export async function activate(context: vscode.ExtensionContext): Promise<HermesIdeExports | undefined> {
  const statusBar = new HermesStatusBar()
  context.subscriptions.push(statusBar)

  const chatProvider = new ChatViewProvider(context.extensionUri)
  const memoryProvider = new MemoryViewProvider(context.extensionUri)
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("hermesIde.chatView", chatProvider),
    vscode.window.registerWebviewViewProvider("hermesIde.memoryView", memoryProvider)
  )

  const workspaceFolder = vscode.workspace.workspaceFolders?.[0]
  if (!workspaceFolder) {
    chatProvider.setStatus("Open a folder to start using Hermes IDE.")
    return undefined
  }
  const workspacePath = workspaceFolder.uri.fsPath

  statusBar.setModel(DEFAULT_MODEL)
  chatProvider.setStatus(`Starting OpenCode for ${workspacePath}...`)

  const bridge = new OpencodeBridge({
    workspacePath,
    port: 4096 + Math.floor(Math.random() * 500),
    model: DEFAULT_MODEL,
    permission: { edit: "ask" }
  })
  context.subscriptions.push({ dispose: () => void bridge.stop() })

  const dbName = crypto.createHash("sha1").update(workspacePath).digest("hex")
  const dbPath = vscode.Uri.joinPath(context.globalStorageUri, "memory", `${dbName}.db`).fsPath

  let memorySessionId: string | null = null
  const reasoner: Reasoner = async (systemPrompt, userContent) => {
    if (!memorySessionId) throw new Error("bridge not ready")
    const result = await bridge.sendMessage(memorySessionId, userContent, { systemContext: systemPrompt })
    return extractReplyText(result)
  }
  const memory = new MemoryStore(dbPath, reasoner)
  context.subscriptions.push({ dispose: () => memory.close() })

  try {
    await bridge.start()
    const [chatSession, memSession] = await Promise.all([
      bridge.createSession("Hermes IDE chat"),
      bridge.createSession("Hermes IDE memory (internal)")
    ])
    memorySessionId = memSession.id
    chatProvider.setStatus("OpenCode ready")
    statusBar.setReady(true)
    context.subscriptions.push(registerPermissionHandler(bridge, chatSession.id))

    const handleSend = async (text: string): Promise<string> => {
      const userTurnId = memory.addTurn(chatSession.id, "user", text)
      const recall = await memory.recall(text)
      const recallContext = memory.formatRecallAsContext(recall)

      const result = await bridge.sendMessage(chatSession.id, text, recallContext ? { systemContext: recallContext } : undefined)
      const reply = extractReplyText(result)

      const assistantTurnId = memory.addTurn(chatSession.id, "assistant", reply)
      void memory.embedTurn(userTurnId, text)
      void memory.embedTurn(assistantTurnId, reply)
      void memory
        .consolidate(chatSession.id)
        .then(() => memoryProvider.postSnapshot())
        .catch((err) => console.error("[hermes-ide] consolidate failed", err))

      return reply
    }

    chatProvider.onSend(handleSend)
    const getMemorySnapshot = () => ({
      facts: memory.getFacts(),
      prefs: memory.getPrefs(),
      decisions: memory.getDecisions()
    })
    memoryProvider.setSnapshotSource(getMemorySnapshot)

    return { sendTestMessage: handleSend, getMemorySnapshot }
  } catch (err) {
    const message = `OpenCode failed to start: ${(err as Error).message}`
    console.error("[hermes-ide]", message)
    chatProvider.setStatus(message)
    statusBar.setReady(false)
    return undefined
  }
}

export function deactivate(): void {}
