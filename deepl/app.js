/**
 * translate-operator-server.cjs
 *
 * What it does:
 * - External clients POST to /translate with JSON {text:"..."} or raw text/plain
 * - Server prints the incoming text to stdout and enqueues the request
 * - Operator UI at /ui shows incoming requests in real time (WebSocket)
 * - Operator can reply to a specific request (or oldest pending) from the UI
 * - Replies are applied to the pending HTTP response (same as if typed on stdin)
 * - Also supports replying from the terminal via stdin (readline)
 *
 * Install:
 *   npm i express cors ws
 *
 * Run:
 *   node translate-operator-server.cjs
 *   # or choose a port:
 *   PORT=3000 node translate-operator-server.cjs
 *
 * Open UI:
 *   http://localhost:3000/ui
 *
 * Notes:
 * - CORS is wide open (origin: true). Lock it down for production.
 * - Binds to 0.0.0.0 so other devices on your LAN can reach it.
 */

const express = require("express");
const cors = require("cors");
const http = require("http");
const readline = require("readline");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT || 3030);
const HISTORY_LIMIT = Number(process.env.HISTORY_LIMIT || 200);
const REPLY_TIMEOUT_MS = Number(process.env.REPLY_TIMEOUT_MS || 0); // 0 = no timeout

// --- CORS (wide open) ---
const corsMw = cors({ origin: true, credentials: true });
app.use(corsMw);
// Express 5-safe wildcard preflight matcher (avoid app.options("*", ...) crash)
app.options(/.*/, corsMw);

// Accept JSON and raw text bodies
app.use(express.json({ limit: "1mb" }));
app.use(express.text({ type: "*/*", limit: "1mb" }));

// --- State ---
let nextId = 1;

/**
 * requests: array of records for UI/history
 * record shape:
 *  { id, receivedAt, text, ip, status: "pending"|"replied"|"aborted"|"timeout",
 *    replyText?, repliedAt?, replySource? }
 */
const requests = [];

// pending: Map<id, { res, createdAt, timeoutHandle? }>
const pending = new Map();

// Keep UI clients (WebSocket connections)
const uiClients = new Set();

// --- Utilities ---
function nowIso() {
  return new Date().toISOString();
}

function pushHistory(record) {
  requests.unshift(record);
  if (requests.length > HISTORY_LIMIT) requests.length = HISTORY_LIMIT;
}

function broadcast(msgObj) {
  const msg = JSON.stringify(msgObj);
  for (const ws of uiClients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}

function getOldestPendingId() {
  // pending insertion order is preserved in Map
  const it = pending.keys();
  const first = it.next();
  return first.done ? null : first.value;
}

function markStatus(id, patch) {
  const rec = requests.find((r) => r.id === id);
  if (!rec) return;
  Object.assign(rec, patch);
  broadcast({ type: "update", request: rec });
}

function respondToRequest(id, replyText, replySource) {
  const job = pending.get(id);
  if (!job) return { ok: false, error: "not_pending" };

  const { res, timeoutHandle } = job;
  if (timeoutHandle) clearTimeout(timeoutHandle);

  // If connection already ended, treat as not pending
  if (res.writableEnded) {
    pending.delete(id);
    markStatus(id, { status: "aborted" });
    return { ok: false, error: "connection_closed" };
  }

  // Send reply
  res.status(200).type("text").send(String(replyText));
  pending.delete(id);

  markStatus(id, {
    status: "replied",
    replyText: String(replyText),
    repliedAt: nowIso(),
    replySource: replySource || "unknown",
  });

  console.log(
    `[sent] Replied to request #${id} via ${replySource}: ${replyText}`
  );
  broadcast({ type: "pending_count", count: pending.size });

  return { ok: true };
}

// Terminal stdin support (optional but handy)
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: true,
});

rl.on("line", (line) => {
  if (pending.size === 0) {
    console.log(`[stdin] No pending requests. You typed: ${line}`);
    return;
  }
  const id = getOldestPendingId();
  respondToRequest(id, line, "stdin");
});

// --- Routes ---
app.get("/", (_req, res) => res.redirect("/ui"));

app.get("/health", (_req, res) => {
  res.json({ ok: true, time: nowIso(), pending: pending.size });
});

// Operator UI (single page, no build step)
app.get("/ui", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Translate Operator UI</title>
  <style>
    :root { color-scheme: light dark; }
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; }
    header { padding: 14px 16px; border-bottom: 1px solid rgba(127,127,127,.25); display:flex; align-items:center; justify-content:space-between; gap:12px; }
    main { display: grid; grid-template-columns: 380px 1fr; height: calc(100vh - 56px); }
    @media (max-width: 900px) { main { grid-template-columns: 1fr; height: auto; } }
    .pane { padding: 14px 16px; overflow:auto; }
    .left { border-right: 1px solid rgba(127,127,127,.25); }
    .meta { font-size: 12px; opacity: .8; }
    .pill { font-size: 12px; padding: 2px 8px; border-radius: 999px; border:1px solid rgba(127,127,127,.4); }
    .pending { font-weight: 700; }
    .list { display:flex; flex-direction:column; gap:10px; margin-top: 12px; }
    .card { border: 1px solid rgba(127,127,127,.25); border-radius: 12px; padding: 10px 12px; cursor:pointer; }
    .card:hover { outline: 2px solid rgba(127,127,127,.25); }
    .card.active { outline: 2px solid rgba(0,128,255,.55); }
    .card .top { display:flex; align-items:center; justify-content:space-between; gap:10px; }
    .status { font-size: 12px; }
    .status.pending { color: #d97706; }
    .status.replied { color: #16a34a; }
    .status.aborted, .status.timeout { color: #dc2626; }
    pre { margin: 8px 0 0; white-space: pre-wrap; word-break: break-word; }
    textarea { width: 100%; min-height: 120px; padding: 10px; font-size: 14px; border-radius: 10px; border:1px solid rgba(127,127,127,.35); }
    input[type="text"] { width: 100%; padding: 10px; font-size: 14px; border-radius: 10px; border:1px solid rgba(127,127,127,.35); }
    button { padding: 10px 12px; border-radius: 10px; border:1px solid rgba(127,127,127,.35); background: transparent; cursor:pointer; }
    button.primary { background: rgba(0,128,255,.14); border-color: rgba(0,128,255,.45); }
    button:disabled { opacity: .5; cursor:not-allowed; }
    .row { display:flex; gap: 10px; align-items:center; }
    .row > * { flex: 1; }
    .right h2 { margin-top: 0; }
    .log { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; opacity: .9; }
    .logline { margin: 6px 0; }
    .hint { font-size: 12px; opacity: .75; margin-top: 6px; }
  </style>
</head>
<body>
  <header>
    <div>
      <div style="font-weight:700">Translate Operator UI</div>
      <div class="meta">Incoming /translate requests appear here in real time.</div>
    </div>
    <div class="row" style="flex:0 0 auto; gap:8px;">
      <span class="pill">WS: <span id="wsState">connecting…</span></span>
      <span class="pill">Pending: <span id="pendingCount">0</span></span>
    </div>
  </header>

  <main>
    <section class="pane left">
      <div class="row" style="gap:8px">
        <input id="filter" type="text" placeholder="Filter by text / id / status…" />
        <button id="clearBtn" title="Clear selection">Clear</button>
      </div>

      <div class="hint">
        Click a request to reply. If nothing is selected, “Reply oldest” will respond to the oldest pending request.
      </div>

      <div class="list" id="list"></div>
    </section>

    <section class="pane right">
      <h2>Reply</h2>
      <div class="meta">Selected request: <span id="selectedMeta">(none)</span></div>

      <div style="margin-top:10px">
        <label class="meta"><b>Request text</b></label>
        <pre id="selectedText" style="border:1px solid rgba(127,127,127,.25); border-radius:12px; padding:10px; min-height:64px;">(none)</pre>
      </div>

      <div style="margin-top:10px">
        <label class="meta"><b>Your reply</b></label>
        <textarea id="replyText" placeholder="Type reply and press Send…"></textarea>
      </div>

      <div class="row" style="margin-top:10px">
        <button class="primary" id="sendBtn">Send to selected</button>
        <button id="sendOldestBtn">Reply oldest</button>
      </div>

      <div class="hint" id="hint"></div>

      <h3 style="margin-top:18px">Live log</h3>
      <div id="log" class="log"></div>
    </section>
  </main>

<script>
(() => {
  const wsStateEl = document.getElementById("wsState");
  const pendingCountEl = document.getElementById("pendingCount");
  const listEl = document.getElementById("list");
  const filterEl = document.getElementById("filter");
  const clearBtn = document.getElementById("clearBtn");

  const selectedMetaEl = document.getElementById("selectedMeta");
  const selectedTextEl = document.getElementById("selectedText");

  const replyTextEl = document.getElementById("replyText");
  const sendBtn = document.getElementById("sendBtn");
  const sendOldestBtn = document.getElementById("sendOldestBtn");
  const hintEl = document.getElementById("hint");

  const logEl = document.getElementById("log");

  let ws = null;
  let requests = []; // newest-first
  let selectedId = null;

  function log(line) {
    const div = document.createElement("div");
    div.className = "logline";
    div.textContent = "[" + new Date().toLocaleTimeString() + "] " + line;
    logEl.prepend(div);
    // keep it from growing forever
    while (logEl.children.length > 200) logEl.removeChild(logEl.lastChild);
  }

  function statusClass(status) {
    return "status " + (status || "");
  }

  function renderList() {
    const q = (filterEl.value || "").trim().toLowerCase();

    listEl.innerHTML = "";
    const filtered = requests.filter(r => {
      if (!q) return true;
      return (
        String(r.id).includes(q) ||
        (r.status || "").toLowerCase().includes(q) ||
        (r.text || "").toLowerCase().includes(q) ||
        (r.replyText || "").toLowerCase().includes(q)
      );
    });

    for (const r of filtered) {
      const card = document.createElement("div");
      card.className = "card" + (r.id === selectedId ? " active" : "");
      card.onclick = () => select(r.id);

      const top = document.createElement("div");
      top.className = "top";

      const left = document.createElement("div");
      left.innerHTML = "<b>#"+r.id+"</b> <span class='meta'>"+(r.receivedAt || "")+"</span>";

      const right = document.createElement("div");
      const st = document.createElement("span");
      st.className = statusClass(r.status);
      st.textContent = r.status;
      right.appendChild(st);

      top.appendChild(left);
      top.appendChild(right);

      const pre = document.createElement("pre");
      pre.textContent = (r.text || "").slice(0, 400);

      card.appendChild(top);
      card.appendChild(pre);

      if (r.status === "replied") {
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = "Reply: " + (r.replyText || "");
        card.appendChild(meta);
      }

      listEl.appendChild(card);
    }

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "meta";
      empty.style.marginTop = "12px";
      empty.textContent = "(no matching requests)";
      listEl.appendChild(empty);
    }
  }

  function select(id) {
    selectedId = id;
    const r = requests.find(x => x.id === id);
    if (!r) {
      selectedMetaEl.textContent = "(none)";
      selectedTextEl.textContent = "(none)";
      renderList();
      return;
    }
    selectedMetaEl.textContent = "#" + r.id + " • " + r.status + " • " + (r.ip || "");
    selectedTextEl.textContent = r.text || "";
    hintEl.textContent = r.status === "pending"
      ? "This request is pending. Sending a reply will respond to the original POST client."
      : "This request is not pending anymore (" + r.status + ").";

    renderList();
  }

  function clearSelection() {
    selectedId = null;
    selectedMetaEl.textContent = "(none)";
    selectedTextEl.textContent = "(none)";
    hintEl.textContent = "";
    renderList();
  }

  clearBtn.onclick = clearSelection;
  filterEl.oninput = renderList;

  function setWsState(state) {
    wsStateEl.textContent = state;
  }

  function connectWs() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(proto + "//" + location.host + "/ws");

    ws.onopen = () => {
      setWsState("connected");
      log("WebSocket connected");
    };

    ws.onclose = () => {
      setWsState("disconnected");
      log("WebSocket disconnected (retrying…)");

      // retry
      setTimeout(connectWs, 800);
    };

    ws.onerror = () => {
      setWsState("error");
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.type === "snapshot") {
        requests = msg.requests || [];
        pendingCountEl.textContent = msg.pendingCount ?? 0;
        renderList();
        if (selectedId) select(selectedId);
        log("Snapshot received (" + requests.length + " requests)");
      }

      if (msg.type === "new_request") {
        // newest-first
        requests.unshift(msg.request);
        if (requests.length > 200) requests.length = 200;
        pendingCountEl.textContent = msg.pendingCount ?? pendingCountEl.textContent;
        renderList();
        log("New request #" + msg.request.id);
      }

      if (msg.type === "update") {
        const r = msg.request;
        const idx = requests.findIndex(x => x.id === r.id);
        if (idx !== -1) requests[idx] = r;
        else requests.unshift(r);
        renderList();
        if (selectedId === r.id) select(r.id);
        log("Request #" + r.id + " updated: " + r.status);
      }

      if (msg.type === "pending_count") {
        pendingCountEl.textContent = msg.count;
      }

      if (msg.type === "error") {
        log("Error: " + msg.error);
      }
    };
  }

  function sendReply(payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      log("Cannot send: WebSocket not connected");
      return;
    }
    ws.send(JSON.stringify(payload));
  }

  sendBtn.onclick = () => {
    const text = (replyTextEl.value || "").trim();
    if (!text) return;
    if (!selectedId) {
      log("No request selected; use Reply oldest or click a request.");
      return;
    }
    sendReply({ type: "reply", id: selectedId, text });
    replyTextEl.value = "";
  };

  sendOldestBtn.onclick = () => {
    const text = (replyTextEl.value || "").trim();
    if (!text) return;
    sendReply({ type: "reply_oldest", text });
    replyTextEl.value = "";
  };

  // Ctrl+Enter to send to selected (or oldest if none selected)
  replyTextEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const text = (replyTextEl.value || "").trim();
      if (!text) return;
      if (selectedId) sendReply({ type: "reply", id: selectedId, text });
      else sendReply({ type: "reply_oldest", text });
      replyTextEl.value = "";
    }
  });

  connectWs();
})();
</script>
</body>
</html>`);
});

// Main endpoint: external clients post here
app.post("/translate", (req, res) => {
  const id = nextId++;

  const text =
    (req.body && typeof req.body === "object" && req.body.text) ||
    (typeof req.body === "string" ? req.body : "");

  const ip =
    req.headers["x-forwarded-for"]?.toString().split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "";

  const record = {
    id,
    receivedAt: nowIso(),
    text: text === "" ? "(empty body)" : String(text),
    ip,
    status: "pending",
  };

  pushHistory(record);

  console.log(`\n[request #${id}] /translate received from ${ip}:`);
  console.log(record.text);
  console.log(`[request #${id}] Waiting for operator reply (UI or stdin)...`);

  // Enqueue pending response
  let timeoutHandle = null;

  if (REPLY_TIMEOUT_MS > 0) {
    timeoutHandle = setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);

      if (!res.writableEnded) {
        res
          .status(504)
          .type("text")
          .send("Timed out waiting for operator reply");
      }
      markStatus(id, { status: "timeout" });
      console.log(
        `[timeout] Request #${id} timed out after ${REPLY_TIMEOUT_MS}ms`
      );
      broadcast({ type: "pending_count", count: pending.size });
    }, REPLY_TIMEOUT_MS);
  }

  pending.set(id, { res, createdAt: Date.now(), timeoutHandle });

  // If client truly aborts (disconnects before response)
  req.on("aborted", () => {
    if (!pending.has(id)) return;
    pending.delete(id);
    if (timeoutHandle) clearTimeout(timeoutHandle);

    markStatus(id, { status: "aborted" });
    console.log(`[aborted] Client aborted request #${id}`);
    broadcast({ type: "pending_count", count: pending.size });
  });

  // If connection closes before we replied
  res.on("close", () => {
    if (res.writableEnded) return;
    if (!pending.has(id)) return;

    pending.delete(id);
    if (timeoutHandle) clearTimeout(timeoutHandle);

    markStatus(id, { status: "aborted" });
    console.log(`[closed] Connection closed before reply for request #${id}`);
    broadcast({ type: "pending_count", count: pending.size });
  });

  // Notify UI clients
  broadcast({
    type: "new_request",
    request: record,
    pendingCount: pending.size,
  });
  broadcast({ type: "pending_count", count: pending.size });
});

// --- WebSocket endpoint for UI realtime updates + replies ---
const wss = new WebSocket.Server({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  // Only accept upgrades for /ws
  const url = req.url || "";
  if (!url.startsWith("/ws")) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws, req) => {
  uiClients.add(ws);

  const ip =
    req.headers["x-forwarded-for"]?.toString().split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "";

  ws.send(
    JSON.stringify({
      type: "snapshot",
      requests,
      pendingCount: pending.size,
      serverTime: nowIso(),
    })
  );

  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      ws.send(JSON.stringify({ type: "error", error: "bad_json" }));
      return;
    }

    if (msg.type === "reply") {
      const id = Number(msg.id);
      const text = String(msg.text ?? "");
      if (!Number.isFinite(id) || !text.trim()) {
        ws.send(JSON.stringify({ type: "error", error: "bad_reply_payload" }));
        return;
      }

      // Treat UI reply as "stdin-like": same handler
      const result = respondToRequest(id, text, `ui:${ip}`);
      if (!result.ok) {
        ws.send(JSON.stringify({ type: "error", error: result.error, id }));
      }
      return;
    }

    if (msg.type === "reply_oldest") {
      const text = String(msg.text ?? "");
      if (!text.trim()) {
        ws.send(JSON.stringify({ type: "error", error: "empty_text" }));
        return;
      }
      const id = getOldestPendingId();
      if (!id) {
        ws.send(JSON.stringify({ type: "error", error: "no_pending" }));
        return;
      }
      const result = respondToRequest(id, text, `ui:${ip}`);
      if (!result.ok) {
        ws.send(JSON.stringify({ type: "error", error: result.error, id }));
      }
      return;
    }

    ws.send(JSON.stringify({ type: "error", error: "unknown_message_type" }));
  });

  ws.on("close", () => {
    uiClients.delete(ws);
  });
});

// Start
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
  console.log(`UI: http://localhost:${PORT}/ui`);
  console.log(`POST /translate from anywhere (CORS enabled).`);
  if (REPLY_TIMEOUT_MS > 0) {
    console.log(`Reply timeout: ${REPLY_TIMEOUT_MS}ms`);
  }
});
