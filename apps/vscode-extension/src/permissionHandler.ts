import * as vscode from "vscode"
import type { OpencodeBridge, PermissionAskedEvent } from "@hermes-ide/opencode-bridge"

/**
 * Wires "permission.asked" events (fired when OpenCode's `permission.edit` policy is "ask",
 * before a file edit is written to disk) to a real accept/reject flow: the proposed diff opens
 * in a read-only editor and a modal prompt blocks the turn until the user decides.
 *
 * Scoped to a single session — the hidden memory-consolidation session should never prompt.
 */
export function registerPermissionHandler(bridge: OpencodeBridge, sessionId: string): vscode.Disposable {
  const unsubscribe = bridge.onEvent((event) => {
    if (event.type !== "permission.asked") return
    const properties = event.properties as PermissionAskedEvent
    if (properties.sessionID !== sessionId) return
    void handlePermission(bridge, properties)
  })
  return { dispose: unsubscribe }
}

async function handlePermission(bridge: OpencodeBridge, permission: PermissionAskedEvent): Promise<void> {
  const filepath = permission.metadata.filepath ?? permission.patterns.join(", ")
  const filename = filepath.split(/[\\/]/).pop() ?? filepath

  if (permission.metadata.diff) {
    const doc = await vscode.workspace.openTextDocument({ content: permission.metadata.diff, language: "diff" })
    await vscode.window.showTextDocument(doc, { preview: true, viewColumn: vscode.ViewColumn.Beside })
  }

  const choice = await vscode.window.showWarningMessage(`Hermes IDE wants to edit ${filename}`, { modal: true, detail: filepath }, "Approve", "Reject")

  try {
    await bridge.respondToPermission(permission.sessionID, permission.id, choice === "Approve" ? "once" : "reject")
  } catch (err) {
    console.error("[hermes-ide] failed to respond to permission request", err)
  }
}
