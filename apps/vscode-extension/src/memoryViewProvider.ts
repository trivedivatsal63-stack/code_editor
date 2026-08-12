import * as vscode from "vscode"
import { renderWebviewHtml } from "./webviewHtml"
import type { MemoryInboundMessage, MemoryOutboundMessage, MemorySnapshot } from "./shared"

export class MemoryViewProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | undefined
  private snapshotSource: (() => MemorySnapshot) | undefined

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")] }
    webviewView.webview.html = renderWebviewHtml(webviewView.webview, this.extensionUri, "memory.js")

    webviewView.webview.onDidReceiveMessage((message: MemoryInboundMessage) => {
      if (message.type === "ready") this.postSnapshot()
    })
  }

  setSnapshotSource(fn: () => MemorySnapshot): void {
    this.snapshotSource = fn
  }

  postSnapshot(): void {
    if (!this.view || !this.snapshotSource) return
    const message: MemoryOutboundMessage = { type: "snapshot", data: this.snapshotSource() }
    void this.view.webview.postMessage(message)
  }
}
