"use strict";
(() => {
  // webview-ui/chat.ts
  var vscode = acquireVsCodeApi();
  var root = document.getElementById("root");
  root.innerHTML = `
  <div class="status" id="status">Starting\u2026</div>
  <div class="messages" id="messages"></div>
  <div class="input-row">
    <textarea id="input" rows="2" placeholder="Message OpenCode\u2026"></textarea>
    <button id="send">Send</button>
  </div>
`;
  var statusEl = document.getElementById("status");
  var messagesEl = document.getElementById("messages");
  var inputEl = document.getElementById("input");
  var sendBtn = document.getElementById("send");
  var sending = false;
  function addMessage(role, text) {
    const el = document.createElement("div");
    el.className = `message ${role}`;
    el.textContent = text;
    messagesEl.appendChild(el);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
  function setSending(value) {
    sending = value;
    sendBtn.disabled = value;
    inputEl.disabled = value;
    if (value) addMessage("assistant", "Thinking\u2026");
    else {
      const pending = messagesEl.querySelector(".message.assistant:last-child");
      if (pending?.textContent === "Thinking\u2026") pending.remove();
    }
  }
  function send() {
    const text = inputEl.value.trim();
    if (!text || sending) return;
    addMessage("user", text);
    inputEl.value = "";
    setSending(true);
    const message = { type: "send", text };
    vscode.postMessage(message);
  }
  sendBtn.addEventListener("click", send);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  window.addEventListener("message", (event) => {
    const message = event.data;
    switch (message.type) {
      case "status":
        statusEl.textContent = message.text;
        break;
      case "pending":
        break;
      case "reply":
        setSending(false);
        addMessage("assistant", message.text);
        break;
      case "error":
        setSending(false);
        addMessage("error", `Error: ${message.message}`);
        break;
    }
  });
})();
//# sourceMappingURL=chat.js.map
