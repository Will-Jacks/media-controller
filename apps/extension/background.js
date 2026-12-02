// Service worker da extensão: mantém o WebSocket com o servidor do YTM Remote
// (ws://127.0.0.1:<porta>/extension) e repassa mensagens entre o servidor e
// as abas do YouTube Music.

const DEFAULT_PORT = 8787;
const PING_INTERVAL_MS = 20_000;
const VERSION = chrome.runtime.getManifest().version;

/** @type {Map<number, { port: chrome.runtime.Port, state: object | null, focusedAt: number }>} */
const tabs = new Map();
let serverPort = DEFAULT_PORT;
/** @type {WebSocket | null} */
let ws = null;
let attempt = 0;
let retryTimer = null;
let serverStatus = 'desconectado';
let lastError = null;

const ready = chrome.storage.local.get('serverPort').then(({ serverPort: saved }) => {
  if (Number.isInteger(saved)) serverPort = saved;
});

/** Aba que o celular controla: a que está tocando, senão a usada por último. */
function chooseTab() {
  let best = null;
  for (const tab of tabs.values()) {
    if (!best) {
      best = tab;
      continue;
    }
    const playing = !!tab.state?.isPlaying;
    const bestPlaying = !!best.state?.isPlaying;
    if (playing !== bestPlaying ? playing : tab.focusedAt > best.focusedAt) best = tab;
  }
  return best;
}

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function pushState() {
  send({ type: 'state', payload: chooseTab()?.state ?? null });
}

async function connect() {
  await ready;
  if (ws || tabs.size === 0) return;
  clearTimeout(retryTimer);
  retryTimer = null;
  serverStatus = 'conectando';

  const socket = new WebSocket(`ws://127.0.0.1:${serverPort}/extension`);
  ws = socket;

  socket.onopen = () => {
    attempt = 0;
    serverStatus = 'conectado';
    lastError = null;
    send({ type: 'hello', version: VERSION });
    pushState();
  };

  socket.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg?.type !== 'command') return;
    const tab = chooseTab();
    if (!tab) {
      send({
        type: 'ack',
        id: msg.id,
        ok: false,
        error: 'nenhuma aba do YouTube Music aberta',
      });
      return;
    }
    tab.port.postMessage(msg);
  };

  socket.onclose = (event) => {
    if (ws !== socket) return;
    ws = null;
    serverStatus = 'desconectado';
    if (event.code === 4401) lastError = 'o servidor recusou a conexão';
    else if (event.code === 4000)
      lastError = 'outra janela do navegador assumiu a conexão';
    else lastError = `servidor não encontrado em 127.0.0.1:${serverPort}`;
    scheduleReconnect();
  };
}

function scheduleReconnect() {
  if (tabs.size === 0 || retryTimer) return;
  const delay = Math.min(10_000, 1000 * 2 ** attempt++);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, delay);
}

function disconnect() {
  clearTimeout(retryTimer);
  retryTimer = null;
  const socket = ws;
  ws = null;
  serverStatus = 'desconectado';
  socket?.close(1000, 'sem abas do YouTube Music');
}

chrome.runtime.onConnect.addListener((port) => {
  const tabId = port.sender?.tab?.id;
  if (port.name !== 'ytm-remote' || tabId === undefined) return;

  tabs.set(tabId, { port, state: null, focusedAt: Date.now() });
  connect();

  port.onMessage.addListener((msg) => {
    const tab = tabs.get(tabId);
    if (!tab) return;
    if (msg?.type === 'state') {
      tab.state = msg.payload ?? null;
      if (chooseTab() === tab) pushState();
    } else if (msg?.type === 'ack') {
      send(msg);
    }
  });

  port.onDisconnect.addListener(() => {
    tabs.delete(tabId);
    if (tabs.size === 0) disconnect();
    else pushState();
  });
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  const tab = tabs.get(tabId);
  if (tab) tab.focusedAt = Date.now();
});

// Trocou a porta no popup: reconecta.
chrome.storage.onChanged.addListener((changes) => {
  if (!changes.serverPort) return;
  serverPort = changes.serverPort.newValue ?? DEFAULT_PORT;
  disconnect();
  attempt = 0;
  connect();
});

// Status para o popup.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'status') return;
  const state = chooseTab()?.state ?? null;
  sendResponse({
    serverStatus,
    serverPort,
    lastError,
    tabCount: tabs.size,
    track: state?.track ?? null,
  });
});

// Mensagens periódicas mantêm o service worker e a conexão ativos.
setInterval(() => send({ type: 'ping' }), PING_INTERVAL_MS);
