import * as vscode from "vscode"

export class HermesStatusBar implements vscode.Disposable {
  private item: vscode.StatusBarItem
  private model: { providerID: string; modelID: string } | null = null

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100)
    this.item.text = "$(sync~spin) Hermes IDE"
    this.item.show()
  }

  setModel(model: { providerID: string; modelID: string }): void {
    this.model = model
    this.render(false)
  }

  setReady(ready: boolean): void {
    this.render(ready)
  }

  private render(ready: boolean): void {
    const modelLabel = this.model ? `${this.model.providerID}/${this.model.modelID}` : "no model"
    this.item.text = ready ? `$(check) Hermes IDE — ${modelLabel}` : `$(sync~spin) Hermes IDE — ${modelLabel}`
    this.item.tooltip = ready ? "OpenCode is ready" : "OpenCode is starting..."
  }

  dispose(): void {
    this.item.dispose()
  }
}
