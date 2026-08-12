import type { ChatInboundMessage, ChatOutboundMessage } from "../src/shared"

const vscode = acquireVsCodeApi()

const root = document.getElementById("root")!
root.innerHTML = `
  <div class="status" id="status">Starting…</div>
  <div class="messages" id="messages"></div>
  <div class="input-row">
    <textarea id="input" rows="2" placeholder="Message OpenCode…"></textarea>
    <button id="send">Send</button>
  </div>
`

const statusEl = document.getElementById("status") as HTMLDivElement
const messagesEl = document.getElementById("messages") as HTMLDivElement
const inputEl = document.getElementById("input") as HTMLTextAreaElement
const sendBtn = document.getElementById("send") as HTMLButtonElement

let sending = false

function addMessage(role: "user" | "assistant" | "error", text: string): void {
  const el = document.createElement("div")
  el.className = `message ${role}`
  el.textContent = text
  messagesEl.appendChild(el)
  messagesEl.scrollTop = messagesEl.scrollHeight
}

function setSending(value: boolean): void {
  sending = value
  sendBtn.disabled = value
  inputEl.disabled = value
  if (value) addMessage("assistant", "Thinking…")
  else {
    const pending = messagesEl.querySelector(".message.assistant:last-child")
    if (pending?.textContent === "Thinking…") pending.remove()
  }
}

function send(): void {
  const text = inputEl.value.trim()
  if (!text || sending) return
  addMessage("user", text)
  inputEl.value = ""
  setSending(true)
  const message: ChatInboundMessage = { type: "send", text }
  vscode.postMessage(message)
}

sendBtn.addEventListener("click", send)
inputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault()
    send()
  }
})

window.addEventListener("message", (event: MessageEvent<ChatOutboundMessage>) => {
  const message = event.data
  switch (message.type) {
    case "status":
      statusEl.textContent = message.text
      break
    case "pending":
      break
    case "reply":
      setSending(false)
      addMessage("assistant", message.text)
      break
    case "error":
      setSending(false)
      addMessage("error", `Error: ${message.message}`)
      break
  }
})
