import {
  parseServerMessage,
  TOKEN_QUERY_PARAM,
  WS_CLOSE_UNAUTHORIZED,
  WS_PATH,
  type CommandMessage,
  type PlayerState,
} from '@ytm-remote/shared';

import {
  addPending,
  applyPending,
  optimisticPatch,
  reconcile,
  type Pending,
} from './optimistic';

export type ConnectionStatus =
  'connecting' | 'connected' | 'reconnecting' | 'unauthorized';

export interface RemoteSnapshot {
  status: ConnectionStatus;
  /** Estado exibido (servidor + otimista). `null` até a primeira mensagem. */
  state: PlayerState | null;
  /** Momento (ms) em que `state.position` foi medido, para interpolar a barra. */
  positionAt: number;
  /** Último erro enviado pelo servidor, com id para a UI saber que é novo. */
  error: { id: number; message: string } | null;
  /** Segundos até a próxima tentativa, quando reconectando. */
  retryInSeconds: number | null;
}

const MIN_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;
/** Depois de tanto tempo em segundo plano, a conexão é refeita ao voltar. */
const STALE_AFTER_HIDDEN_MS = 5_000;

export function backoffDelay(attempt: number, random = Math.random) {
  const base = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** attempt);
  return Math.round(base * (0.8 + random() * 0.4));
}

/**
 * Conexão com o servidor: reconecta sozinha com backoff exponencial, refaz a
 * conexão quando o app volta do segundo plano e aplica atualizações otimistas.
 */
export class RemoteConnection {
  private ws?: WebSocket;
  private attempt = 0;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private serverState: PlayerState | null = null;
  private pending: Pending = {};
  private pendingTimer?: ReturnType<typeof setTimeout>;
  private hiddenAt?: number;
  private errorId = 0;
  private stopped = false;
  private listeners = new Set<() => void>();
  private snapshot: RemoteSnapshot = {
    status: 'connecting',
    state: null,
    positionAt: Date.now(),
    error: null,
    retryInSeconds: null,
  };

  constructor(private readonly token: string) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  start() {
    this.stopped = false;
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('online', this.reconnectNow);
    window.addEventListener('pageshow', this.onPageShow);
    this.connect();
  }

  stop() {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('online', this.reconnectNow);
    window.removeEventListener('pageshow', this.onPageShow);
    clearTimeout(this.retryTimer);
    clearTimeout(this.pendingTimer);
    this.dropSocket();
  }

  send(command: CommandMessage) {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      this.setError('sem conexão com o PC');
      return;
    }
    if (this.serverState) {
      const patch = optimisticPatch(this.applied(), command);
      this.pending = addPending(this.pending, patch, Date.now());
      this.schedulePendingExpiry();
      this.publish({
        positionAt: 'position' in patch ? Date.now() : this.snapshot.positionAt,
      });
    }
    this.ws.send(JSON.stringify(command));
  }

  private connect() {
    if (this.stopped) return;
    clearTimeout(this.retryTimer);
    this.dropSocket();

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${protocol}://${window.location.host}${WS_PATH}?${TOKEN_QUERY_PARAM}=${encodeURIComponent(this.token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.publish({ status: 'connected', retryInSeconds: null });
    };
    ws.onmessage = (event) => {
      if (typeof event.data === 'string') this.onMessage(event.data);
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      if (event.code === WS_CLOSE_UNAUTHORIZED) {
        this.publish({ status: 'unauthorized', retryInSeconds: null });
        return;
      }
      this.scheduleReconnect();
    };
  }

  private onMessage(raw: string) {
    const parsed = parseServerMessage(raw);
    if (!parsed.ok) return;
    const msg = parsed.data;

    if (msg.type === 'error') {
      this.pending = {};
      this.setError(msg.message);
      return;
    }

    const now = Date.now();
    this.pending = reconcile(this.pending, this.serverState, msg.payload, now);
    this.serverState = msg.payload;
    this.publish({
      positionAt: 'position' in this.pending ? this.snapshot.positionAt : now,
    });
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    const delay = backoffDelay(this.attempt++);
    this.publish({ status: 'reconnecting', retryInSeconds: Math.ceil(delay / 1000) });
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  private reconnectNow = () => {
    if (this.stopped || this.snapshot.status === 'unauthorized') return;
    if (this.ws?.readyState === WebSocket.OPEN) return;
    this.attempt = 0;
    this.connect();
  };

  private onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now();
      return;
    }
    const hiddenFor = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
    this.hiddenAt = undefined;
    // O iOS congela a página em segundo plano e a conexão pode estar morta
    // mesmo parecendo aberta. Melhor refazer.
    if (hiddenFor > STALE_AFTER_HIDDEN_MS && this.snapshot.status !== 'unauthorized') {
      this.attempt = 0;
      this.connect();
    } else {
      this.reconnectNow();
    }
  };

  private onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) this.reconnectNow();
  };

  private dropSocket() {
    const ws = this.ws;
    if (!ws) return;
    this.ws = undefined;
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
  }

  private setError(message: string) {
    this.publish({ error: { id: ++this.errorId, message } });
  }

  private schedulePendingExpiry() {
    clearTimeout(this.pendingTimer);
    const expiries = Object.values(this.pending).map((f) => f?.expiresAt ?? 0);
    if (!expiries.length) return;
    const wait = Math.max(0, Math.min(...expiries) - Date.now()) + 10;
    this.pendingTimer = setTimeout(() => {
      const server = this.serverState;
      this.pending = server ? reconcile(this.pending, server, server, Date.now()) : {};
      this.publish({});
      this.schedulePendingExpiry();
    }, wait);
  }

  private applied(): PlayerState {
    return applyPending(this.serverState!, this.pending, Date.now());
  }

  private publish(patch: Partial<RemoteSnapshot>) {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      state: this.serverState ? this.applied() : null,
    };
    this.listeners.forEach((l) => l());
  }
}
