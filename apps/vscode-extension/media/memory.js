"use strict";
(() => {
  // webview-ui/memory.ts
  var vscode = acquireVsCodeApi();
  var root = document.getElementById("root");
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
`;
  var factsEl = document.getElementById("facts");
  var prefsEl = document.getElementById("prefs");
  var decisionsEl = document.getElementById("decisions");
  function renderList(el, items) {
    if (items.length === 0) {
      el.className = "empty";
      el.textContent = "Nothing learned yet.";
      return;
    }
    el.className = "";
    el.innerHTML = items.map((text) => `<div class="item">${text}</div>`).join("");
  }
  function render(snapshot) {
    renderList(
      factsEl,
      snapshot.facts.map((f) => `<span class="key">${f.key}:</span> ${f.value}`)
    );
    renderList(
      prefsEl,
      snapshot.prefs.map((f) => `<span class="key">${f.key}:</span> ${f.value}`)
    );
    renderList(
      decisionsEl,
      snapshot.decisions.map((d) => d.summary + (d.rationale ? ` \u2014 ${d.rationale}` : ""))
    );
  }
  window.addEventListener("message", (event) => {
    if (event.data.type === "snapshot") render(event.data.data);
  });
  var readyMessage = { type: "ready" };
  vscode.postMessage(readyMessage);
})();
//# sourceMappingURL=memory.js.map
