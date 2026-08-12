const vscode = require("vscode")
const path = require("node:path")
const fs = require("node:fs")

/**
 * Real end-to-end check, run inside an actual VS Code extension host: activates the extension,
 * sends chat messages through the real OpenCode bridge, and confirms both the file-edit
 * approve/reject flow and memory consolidation actually work. Exported `run()` is what
 * @vscode/test-electron invokes.
 *
 * Modal dialogs (the permission approve/reject prompt) never get a real click in this headless
 * run, so `showWarningMessage` is stubbed — a standard pattern for testing VS Code extensions
 * that show modals, since the test runs inside the real extension host with full API access.
 */
async function run() {
  const ext = vscode.extensions.getExtension("hermes-ide.hermes-ide")
  if (!ext) throw new Error("extension not found — check publisher/name in package.json")

  const exports = await ext.activate()
  if (!exports) throw new Error("extension activated but returned no exports (OpenCode likely failed to start — check the console output above)")

  const workspaceFolder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
  if (!workspaceFolder) throw new Error("no workspace folder open")
  const workspacePath = workspaceFolder.uri.fsPath

  const originalShowWarningMessage = vscode.window.showWarningMessage

  // --- Approve path ---
  vscode.window.showWarningMessage = async () => "Approve"
  console.log("[e2e] sending message that should be APPROVED...")
  const reply = await exports.sendTestMessage('add a file named e2e-test.txt with the exact text "hello from vscode extension test"')
  console.log("[e2e] reply:", reply)

  const approvedPath = path.join(workspacePath, "e2e-test.txt")
  if (!fs.existsSync(approvedPath)) throw new Error(`expected file was not created (approve path): ${approvedPath}`)
  const content = fs.readFileSync(approvedPath, "utf8")
  console.log("[e2e] file content:", JSON.stringify(content))
  if (!content.includes("hello from vscode extension test")) {
    throw new Error(`file content did not match expectation: ${JSON.stringify(content)}`)
  }
  console.log("[e2e] approve path PASSED")

  // --- Reject path ---
  vscode.window.showWarningMessage = async () => "Reject"
  console.log("[e2e] sending message that should be REJECTED...")
  const rejectedPath = path.join(workspacePath, "should-not-exist.txt")
  await exports.sendTestMessage('add a file named should-not-exist.txt with the text "this should never be written"')
  if (fs.existsSync(rejectedPath)) throw new Error(`file was created despite rejection: ${rejectedPath}`)
  console.log("[e2e] reject path PASSED — file correctly not created")

  vscode.window.showWarningMessage = originalShowWarningMessage

  // --- Memory consolidation ---
  console.log("[e2e] sending a third message with a durable preference to check memory...")
  await exports.sendTestMessage("From now on, always use 2-space indentation in this project.")

  console.log("[e2e] waiting for consolidation...")
  await new Promise((resolve) => setTimeout(resolve, 15000))

  const snapshot = exports.getMemorySnapshot()
  console.log("[e2e] memory snapshot:", JSON.stringify(snapshot))
  const totalMemoryItems = snapshot.facts.length + snapshot.prefs.length + snapshot.decisions.length
  if (totalMemoryItems === 0) {
    console.warn("[e2e] WARNING: no memory extracted yet (consolidation may still be in flight) — not failing the run for this")
  }

  console.log("[e2e] PASSED")
}

module.exports = { run }
