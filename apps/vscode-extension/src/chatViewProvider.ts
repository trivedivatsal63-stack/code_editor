import * as vscode from "vscode"
import { renderWebviewHtml } from "./webviewHtml"
import type { ChatInboundMessage, ChatOutboundMessage } from "./shared"

type SendHandler = (text: string) => Promise<string>

export class ChatViewProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | undefined
  private pendingStatus: string | undefined
  private handler: SendHandler | undefined

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView
    webviewView.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")] }
    webviewView.webview.html = renderWebviewHtml(webviewView.webview, this.extensionUri, "chat.js")

    webviewView.webview.onDidReceiveMessage(async (message: ChatInboundMessage) => {
      if (message.type !== "send") return
      if (!this.handler) {
        this.post({ type: "error", message: "Hermes IDE is still starting up." })
        return
      }
      this.post({ type: "pending" })
      try {
        const reply = await this.handler(message.text)
        this.post({ type: "reply", text: reply })
      } catch (err) {
        this.post({ type: "error", message: (err as Error).message })
      }
    })

    if (this.pendingStatus) this.post({ type: "status", text: this.pendingStatus })
  }

  onSend(handler: SendHandler): void {
    this.handler = handler
  }

  setStatus(text: string): void {
    this.pendingStatus = text
    this.post({ type: "status", text })
  }

  private post(message: ChatOutboundMessage): void {
    void this.view?.webview.postMessage(message)
  }
}
