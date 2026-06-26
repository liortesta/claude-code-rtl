// Claude RTL Viewer - VSCode/Cursor Extension
// Reads ~/.claude/projects/ JSONL files and renders with proper Hebrew RTL support

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CLAUDE_DIR = path.join(os.homedir(), '.claude', 'projects');
const PINS_FILE = path.join(os.homedir(), '.claude', 'rtl-viewer-pins.json');

function activate(context) {
    context.subscriptions.push(
        vscode.commands.registerCommand('claude-rtl-viewer.open', () => {
            ClaudeRtlPanel.createOrShow();
        })
    );
}

class ClaudeRtlPanel {
    static currentPanel = undefined;

    static createOrShow() {
        const column = vscode.ViewColumn.Beside;
        if (ClaudeRtlPanel.currentPanel) {
            ClaudeRtlPanel.currentPanel._panel.reveal(column);
            return;
        }
        const panel = vscode.window.createWebviewPanel(
            'claudeRtl',
            '💬 Claude Sessions',
            column,
            { enableScripts: true, retainContextWhenHidden: true }
        );
        ClaudeRtlPanel.currentPanel = new ClaudeRtlPanel(panel);
    }

    constructor(panel) {
        this._panel = panel;
        this._panel.webview.html = getHtml();

        this._panel.onDidDispose(() => {
            ClaudeRtlPanel.currentPanel = undefined;
        });

        this._panel.webview.onDidReceiveMessage(msg => {
            switch (msg.command) {
                case 'getSessions':
                    this._panel.webview.postMessage({ command: 'sessions', data: getAllSessions() });
                    break;
                case 'getSession':
                    this._panel.webview.postMessage({ command: 'sessionData', data: readSession(msg.sessionPath) });
                    break;
                case 'togglePin':
                    togglePin(msg.sessionId);
                    this._panel.webview.postMessage({ command: 'pins', data: getPins() });
                    break;
                case 'refresh':
                    this._panel.webview.postMessage({ command: 'sessions', data: getAllSessions() });
                    break;
            }
        });
    }
}

// ── Data Functions ──────────────────────────────────────────────────────────

function getAllSessions() {
    const pins = getPins();
    const sessions = [];

    if (!fs.existsSync(CLAUDE_DIR)) return sessions;

    let projects;
    try { projects = fs.readdirSync(CLAUDE_DIR); } catch { return sessions; }

    for (const project of projects) {
        const projectPath = path.join(CLAUDE_DIR, project);
        try {
            if (!fs.statSync(projectPath).isDirectory()) continue;
        } catch { continue; }

        let files;
        try {
            files = fs.readdirSync(projectPath).filter(f => f.endsWith('.jsonl'));
        } catch { continue; }

        for (const file of files) {
            const filePath = path.join(projectPath, file);
            let stat;
            try { stat = fs.statSync(filePath); } catch { continue; }

            const sessionId = file.replace('.jsonl', '');
            let firstMessage = '';
            let timestamp = stat.mtime.toISOString();
            let msgCount = 0;

            try {
                const raw = fs.readFileSync(filePath, 'utf8');
                const lines = raw.trim().split('\n').filter(l => l.trim());
                for (const line of lines) {
                    try {
                        const entry = JSON.parse(line);
                        if (entry.timestamp && !firstMessage) timestamp = entry.timestamp;
                        if (entry.type === 'user' && entry.message?.content) {
                            const c = entry.message.content;
                            const text = Array.isArray(c)
                                ? (c.find(x => x.type === 'text')?.text || '')
                                : String(c);
                            if (text && !firstMessage) firstMessage = text.substring(0, 120).replace(/\n/g, ' ');
                            msgCount++;
                        }
                        if (entry.type === 'assistant') msgCount++;
                    } catch {}
                }
            } catch {}

            sessions.push({
                id: sessionId,
                project,
                path: filePath,
                title: firstMessage || sessionId.substring(0, 16) + '…',
                timestamp,
                pinned: pins.includes(sessionId),
                msgCount,
            });
        }
    }

    sessions.sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return new Date(b.timestamp) - new Date(a.timestamp);
    });

    return sessions;
}

function readSession(filePath) {
    if (!fs.existsSync(filePath)) return [];
    const messages = [];
    try {
        const lines = fs.readFileSync(filePath, 'utf8').trim().split('\n').filter(l => l.trim());
        for (const line of lines) {
            try {
                const e = JSON.parse(line);
                if (e.type === 'user' && e.message?.content) {
                    const c = e.message.content;
                    const text = Array.isArray(c)
                        ? (c.find(x => x.type === 'text')?.text || '')
                        : String(c);
                    if (text) messages.push({ role: 'user', text, timestamp: e.timestamp, uuid: e.uuid });
                } else if (e.type === 'assistant' && e.message?.content) {
                    const c = e.message.content;
                    const text = Array.isArray(c) ? (c.find(x => x.type === 'text')?.text || '') : '';
                    if (text) messages.push({ role: 'assistant', text, timestamp: e.timestamp, uuid: e.uuid, model: e.message?.model });
                }
            } catch {}
        }
    } catch {}
    return messages;
}

function getPins() {
    try {
        if (fs.existsSync(PINS_FILE)) return JSON.parse(fs.readFileSync(PINS_FILE, 'utf8'));
    } catch {}
    return [];
}

function togglePin(sessionId) {
    const pins = getPins();
    const idx = pins.indexOf(sessionId);
    if (idx >= 0) pins.splice(idx, 1); else pins.push(sessionId);
    try { fs.writeFileSync(PINS_FILE, JSON.stringify(pins)); } catch {}
}

// ── Webview HTML ────────────────────────────────────────────────────────────

function getHtml() {
    return `<!DOCTYPE html>
<html lang="he">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Claude RTL Viewer</title>
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
    font-family: 'Segoe UI', 'Arial Hebrew', Arial, sans-serif;
    background: var(--vscode-editor-background);
    color: var(--vscode-editor-foreground);
    height: 100vh;
    overflow: hidden;
}

.app { display: flex; height: 100vh; overflow: hidden; }

/* ─── SIDEBAR ─── */
.sidebar {
    width: 270px;
    min-width: 180px;
    max-width: 350px;
    border-inline-end: 1px solid var(--vscode-panel-border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--vscode-sideBar-background, var(--vscode-editor-background));
    resize: horizontal;
}
.sidebar-header {
    padding: 10px 14px;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: var(--vscode-sideBarTitle-foreground, var(--vscode-editor-foreground));
    border-bottom: 1px solid var(--vscode-panel-border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
}
.icon-btn {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--vscode-editor-foreground);
    opacity: 0.6;
    font-size: 14px;
    padding: 2px 4px;
    border-radius: 3px;
}
.icon-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground); }

.search-wrap { padding: 8px 10px; border-bottom: 1px solid var(--vscode-panel-border); }
.search-wrap input {
    width: 100%;
    padding: 5px 8px;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 4px;
    font-size: 12px;
    direction: auto;
    unicode-bidi: plaintext;
}
.search-wrap input:focus { outline: 1px solid var(--vscode-focusBorder); }

.session-list { flex: 1; overflow-y: auto; }

.session-item {
    padding: 9px 14px 9px 10px;
    cursor: pointer;
    position: relative;
    border-bottom: 1px solid var(--vscode-panel-border);
    border-inline-start: 3px solid transparent;
    transition: background 0.1s;
}
.session-item:hover { background: var(--vscode-list-hoverBackground); }
.session-item.active {
    background: var(--vscode-list-activeSelectionBackground);
    color: var(--vscode-list-activeSelectionForeground);
    border-inline-start-width: 3px;
}
.session-title {
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    /* ★ RTL fix for sidebar titles */
    direction: auto;
    unicode-bidi: plaintext;
    text-align: start;
    margin-bottom: 4px;
}
.session-meta {
    font-size: 10px;
    color: var(--vscode-descriptionForeground);
    display: flex;
    justify-content: space-between;
    align-items: center;
}
.badge {
    font-size: 9px;
    padding: 1px 5px;
    border-radius: 10px;
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
}
.session-project {
    font-size: 9px;
    color: var(--vscode-descriptionForeground);
    opacity: 0.65;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 3px;
}
.pin-indicator { font-size: 10px; position: absolute; top: 6px; inset-inline-end: 8px; }

/* ─── MAIN ─── */
.main { flex: 1; display: flex; flex-direction: column; overflow: hidden; min-width: 0; }

.conv-header {
    padding: 10px 16px;
    border-bottom: 1px solid var(--vscode-panel-border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    background: var(--vscode-editor-background);
    min-height: 44px;
}
.conv-title {
    font-size: 12px;
    font-weight: 600;
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    /* ★ RTL fix */
    direction: auto;
    unicode-bidi: plaintext;
    text-align: start;
}
.conv-actions { display: flex; gap: 6px; flex-shrink: 0; }
.action-btn {
    background: none;
    border: 1px solid var(--vscode-button-secondaryBorder, var(--vscode-panel-border));
    color: var(--vscode-editor-foreground);
    padding: 3px 10px;
    border-radius: 4px;
    cursor: pointer;
    font-size: 11px;
    white-space: nowrap;
}
.action-btn:hover { background: var(--vscode-toolbar-hoverBackground); }
.action-btn.pinned { border-color: var(--vscode-focusBorder); color: var(--vscode-focusBorder); }

.messages {
    flex: 1;
    overflow-y: auto;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}

/* ─── THE CORE RTL FIX ─── */
.msg-wrapper { display: flex; flex-direction: column; max-width: 82%; }
.msg-wrapper.user { align-self: flex-end; align-items: flex-end; }
.msg-wrapper.assistant { align-self: flex-start; align-items: flex-start; }

.msg {
    padding: 10px 14px;
    border-radius: 10px;
    line-height: 1.65;
    font-size: 13px;
    white-space: pre-wrap;
    word-break: break-word;

    /* ★★★ THE RTL FIX ★★★
       unicode-bidi: plaintext  → browser uses Unicode Bidi Algorithm per-paragraph
       direction: auto doesn't exist in CSS; we handle it via JS on the element */
    unicode-bidi: plaintext;
    text-align: start;
}
.msg.user {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-end-inline-end-radius: 2px;
}
.msg.assistant {
    background: var(--vscode-editor-inactiveSelectionBackground, #2a2a2a);
    border-end-inline-start-radius: 2px;
}
.msg-meta {
    font-size: 10px;
    color: var(--vscode-descriptionForeground);
    margin-top: 4px;
    direction: ltr;
    opacity: 0.75;
}

.empty-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--vscode-descriptionForeground);
    text-align: center;
    padding: 40px;
}
.empty-state .icon { font-size: 52px; }
.empty-state p { font-size: 13px; }

.loading { text-align: center; padding: 24px; color: var(--vscode-descriptionForeground); font-size: 12px; }
</style>
</head>
<body>
<div class="app">

  <!-- SIDEBAR -->
  <div class="sidebar">
    <div class="sidebar-header">
      <span>📂 שיחות Claude</span>
      <div style="display:flex;gap:4px">
        <button class="icon-btn" onclick="refresh()" title="רענן">↺</button>
        <span id="count" style="font-size:10px;opacity:.6"></span>
      </div>
    </div>
    <div class="search-wrap">
      <input id="search" type="text" placeholder="🔍 חפש שיחה..." oninput="filter(this.value)">
    </div>
    <div class="session-list" id="list">
      <div class="loading">טוען סשנים...</div>
    </div>
  </div>

  <!-- MAIN -->
  <div class="main">
    <div class="conv-header">
      <div class="conv-title" id="conv-title">בחר שיחה</div>
      <div class="conv-actions" id="conv-actions" style="display:none">
        <button class="action-btn" id="pin-btn" onclick="doPin()">📌 נעץ</button>
      </div>
    </div>
    <div class="messages" id="messages">
      <div class="empty-state">
        <div class="icon">💬</div>
        <p>בחר שיחה מהרשימה משמאל<br>כל ההודעות יוצגו עם RTL תקין לעברית</p>
      </div>
    </div>
  </div>

</div>

<script>
const vscode = acquireVsCodeApi();
let all = [], filtered = [], pins = [], active = null;

/* ── helpers ── */
function hue(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
    return Math.abs(h) % 360;
}
function projectColor(p) { return \`hsl(\${hue(p)},55%,52%)\`; }

function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('he-IL', { day:'2-digit', month:'2-digit', year:'2-digit' })
         + ' ' + d.toLocaleTimeString('he-IL', { hour:'2-digit', minute:'2-digit' });
}

function shortProject(p) {
    return p.replace(/^c--Users-lior-/, '').replace(/-/g, '/').replace(/Documents\\//, '');
}

function esc(s) {
    return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* Detect if text is predominantly Hebrew/RTL */
function textDir(s) {
    const rtl = (s.match(/[֐-׿؀-ۿ]/g)||[]).length;
    const ltr = (s.match(/[a-zA-Z]/g)||[]).length;
    return rtl > ltr ? 'rtl' : 'ltr';
}

/* ── session map: id → {path, title} ── */
const sessionMap = {};

/* ── render sessions ── */
function renderList(list) {
    const el = document.getElementById('list');
    document.getElementById('count').textContent = list.length + ' שיחות';
    if (!list.length) { el.innerHTML = '<div class="loading">אין תוצאות</div>'; return; }
    list.forEach(s => { sessionMap[s.id] = { path: s.path, title: s.title }; });
    el.innerHTML = list.map(s => {
        const color = projectColor(s.project);
        const isActive = active && active.id === s.id;
        return \`<div class="session-item \${isActive?'active':''}"
             style="border-inline-start-color:\${color}"
             data-sid="\${esc(s.id)}"
             title="\${esc(s.title)}">
          \${s.pinned ? '<span class="pin-indicator">📌</span>' : ''}
          <div class="session-title" dir="\${textDir(s.title)}">\${esc(s.title)}</div>
          <div class="session-meta">
            <span style="color:\${color}">\${fmtDate(s.timestamp)}</span>
            <span class="badge">\${s.msgCount||0} הודעות</span>
          </div>
          <div class="session-project">\${esc(shortProject(s.project))}</div>
        </div>\`;
    }).join('');

    // event delegation — avoids conflicts with window.open
    el.onclick = e => {
        const item = e.target.closest('[data-sid]');
        if (!item) return;
        const sid = item.dataset.sid;
        const s = sessionMap[sid];
        if (s) openSession(sid, s.path, s.title);
    };
}

/* ── render messages ── */
function renderMessages(msgs) {
    const el = document.getElementById('messages');
    if (!msgs||!msgs.length) { el.innerHTML = '<div class="loading">שיחה ריקה</div>'; return; }
    el.innerHTML = msgs.map(m => {
        const dir = textDir(m.text);
        return \`<div class="msg-wrapper \${m.role}">
          <div class="msg \${m.role}" dir="\${dir}">\${esc(m.text)}</div>
          <div class="msg-meta">\${fmtDate(m.timestamp)}\${m.model?' · '+m.model:''}</div>
        </div>\`;
    }).join('');
    el.scrollTop = el.scrollHeight;
}

/* ── actions ── */
function openSession(id, filePath, title) {
    active = { id, title, path: filePath };
    document.getElementById('conv-title').textContent = title;
    document.getElementById('conv-title').dir = textDir(title);
    document.getElementById('conv-actions').style.display = '';
    document.getElementById('pin-btn').className = 'action-btn' + (pins.includes(id) ? ' pinned' : '');
    document.getElementById('pin-btn').textContent = pins.includes(id) ? '📌 נעוץ' : '📌 נעץ';
    document.getElementById('messages').innerHTML = '<div class="loading">טוען...</div>';
    renderList(filtered.length ? filtered : all);  // refresh active state
    vscode.postMessage({ command: 'getSession', sessionPath: filePath });
}

function doPin() {
    if (!active) return;
    vscode.postMessage({ command: 'togglePin', sessionId: active.id });
}

function filter(q) {
    if (!q.trim()) { filtered = []; renderList(all); return; }
    const lq = q.toLowerCase();
    filtered = all.filter(s => s.title.toLowerCase().includes(lq) || s.project.toLowerCase().includes(lq));
    renderList(filtered);
}

function refresh() {
    document.getElementById('list').innerHTML = '<div class="loading">מרענן...</div>';
    vscode.postMessage({ command: 'refresh' });
}

/* ── message bus ── */
window.addEventListener('message', e => {
    const msg = e.data;
    if (msg.command === 'sessions') {
        all = msg.data || [];
        filtered = [];
        renderList(all);
    } else if (msg.command === 'sessionData') {
        renderMessages(msg.data);
    } else if (msg.command === 'pins') {
        pins = msg.data || [];
        all = all.map(s => ({...s, pinned: pins.includes(s.id)}));
        if (active) {
            document.getElementById('pin-btn').className = 'action-btn' + (pins.includes(active.id) ? ' pinned' : '');
            document.getElementById('pin-btn').textContent = pins.includes(active.id) ? '📌 נעוץ' : '📌 נעץ';
        }
        renderList(filtered.length ? filtered : all);
    }
});

// kick off
vscode.postMessage({ command: 'getSessions' });
</script>
</body>
</html>`;
}

module.exports = { activate };
