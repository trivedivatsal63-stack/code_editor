export interface MemorySnapshot {
  facts: { key: string; value: string }[]
  prefs: { key: string; value: string }[]
  decisions: { summary: string; rationale?: string }[]
}

// Messages exchanged between the extension host and the chat webview.
export type ChatOutboundMessage = { type: "status"; text: string } | { type: "reply"; text: string } | { type: "error"; message: string } | { type: "pending" }
export type ChatInboundMessage = { type: "send"; text: string }

// Messages exchanged between the extension host and the memory webview.
export type MemoryOutboundMessage = { type: "snapshot"; data: MemorySnapshot }
export type MemoryInboundMessage = { type: "ready" }
