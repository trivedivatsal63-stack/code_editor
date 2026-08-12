import type { MemoryInboundMessage, MemoryOutboundMessage, MemorySnapshot } from "../src/shared"

const vscode = acquireVsCodeApi()

const root = document.getElementById("root")!
root.innerHTML = `
  <section>
    <h4>Project facts</h4>
    <div id="facts" class="empty">Nothing learned yet.</div>
  </section>
  <section>
    <h4>User preferences</h4>
    <div id="prefs" class="empty">Nothing learned yet.</div>
  </section>
  <section>
    <h4>Decisions</h4>
    <div id="decisions" class="empty">Nothing learned yet.</div>
  </section>
`

const factsEl = document.getElementById("facts")!
const prefsEl = document.getElementById("prefs")!
const decisionsEl = document.getElementById("decisions")!

function renderList(el: HTMLElement, items: string[]): void {
  if (items.length === 0) {
    el.className = "empty"
    el.textContent = "Nothing learned yet."
    return
  }
  el.className = ""
  el.innerHTML = items.map((text) => `<div class="item">${text}</div>`).join("")
}

function render(snapshot: MemorySnapshot): void {
  renderList(
    factsEl,
    snapshot.facts.map((f) => `<span class="key">${f.key}:</span> ${f.value}`)
  )
  renderList(
    prefsEl,
    snapshot.prefs.map((f) => `<span class="key">${f.key}:</span> ${f.value}`)
  )
  renderList(
    decisionsEl,
    snapshot.decisions.map((d) => d.summary + (d.rationale ? ` — ${d.rationale}` : ""))
  )
}

window.addEventListener("message", (event: MessageEvent<MemoryOutboundMessage>) => {
  if (event.data.type === "snapshot") render(event.data.data)
})

const readyMessage: MemoryInboundMessage = { type: "ready" }
vscode.postMessage(readyMessage)
