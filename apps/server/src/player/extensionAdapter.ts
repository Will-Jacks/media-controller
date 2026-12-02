import {
  ExtensionMessageSchema,
  type ExtensionAction,
  type ExtensionCommand,
  type PlayerState,
  type TabState,
} from '@ytm-remote/shared';
import type { WebSocket } from 'ws';

import {
  PlayerOfflineError,
  PlayerRequestError,
  type PlayerAdapter,
} from './playerAdapter.js';

export interface ExtensionAdapterOptions {
  /** Tempo máximo para a extensão confirmar um comando (ms). */
  commandTimeoutMs?: number;
  /** Sem notícias da aba por mais que isso, o player é considerado offline (ms). */
  staleAfterMs?: number;
  /** Chamado sempre que a extensão manda um estado novo. */
  onStateUpdate?: () => void;
  now?: () => number;
}

interface PendingCommand {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Backend que controla o YouTube Music aberto no navegador, através da
 * extensão em `apps/extension`. A extensão conecta em /extension, envia o
 * estado da aba a cada segundo e executa os comandos que recebe.
 */
export class ExtensionAdapter implements PlayerAdapter {
  private socket?: WebSocket;
  private lastState: TabState | null = null;
  private lastStateAt = 0;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCommand>();
  private readonly commandTimeoutMs: number;
  private readonly staleAfterMs: number;
  private readonly onStateUpdate?: () => void;
  private readonly now: () => number;

  constructor(options: ExtensionAdapterOptions = {}) {
    this.commandTimeoutMs = options.commandTimeoutMs ?? 3000;
    this.staleAfterMs = options.staleAfterMs ?? 5000;
    this.onStateUpdate = options.onStateUpdate;
    this.now = options.now ?? Date.now;
  }

  get connected() {
    return this.socket !== undefined;
  }

  /** Associa a conexão da extensão. Uma conexão nova substitui a anterior. */
  attach(socket: WebSocket) {
    if (this.socket && this.socket !== socket) {
      this.socket.close(4000, 'substituída por outra conexão');
    }
    this.socket = socket;
    this.lastState = null;

    socket.on('message', (raw, isBinary) => {
      if (isBinary) return;
      this.onMessage(raw.toString());
    });
    socket.on('close', () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.lastState = null;
      this.failAll(new PlayerOfflineError('extensão desconectada'));
      this.onStateUpdate?.();
    });
  }

  play = () => this.command('play');
  pause = () => this.command('pause');
  togglePlay = () => this.command('togglePlay');
  next = () => this.command('next');
  previous = () => this.command('previous');
  seek = (seconds: number) => this.command('seek', Math.max(0, seconds));
  setVolume = (volume: number) =>
    this.command('volume', Math.min(100, Math.max(0, volume)));
  toggleLike = () => this.command('like');

  async getState(): Promise<PlayerState> {
    if (!this.socket) {
      throw new PlayerOfflineError('extensão do navegador não conectada');
    }
    if (!this.lastState || this.now() - this.lastStateAt > this.staleAfterMs) {
      throw new PlayerOfflineError('nenhuma aba do YouTube Music aberta');
    }
    return { status: 'online', ...this.lastState };
  }

  private onMessage(raw: string) {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = ExtensionMessageSchema.safeParse(data);
    if (!parsed.success) return;
    const msg = parsed.data;

    switch (msg.type) {
      case 'state':
        this.lastState = msg.payload;
        this.lastStateAt = this.now();
        this.onStateUpdate?.();
        return;
      case 'ack': {
        const pending = this.pending.get(msg.id);
        if (!pending) return;
        this.pending.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.ok) pending.resolve();
        else
          pending.reject(
            new PlayerRequestError(msg.error ?? 'a extensão recusou o comando'),
          );
        return;
      }
      case 'hello':
      case 'ping':
        return;
    }
  }

  private command(action: ExtensionAction, value?: number): Promise<void> {
    const socket = this.socket;
    if (!socket || socket.readyState !== socket.OPEN) {
      return Promise.reject(
        new PlayerOfflineError('extensão do navegador não conectada'),
      );
    }
    const id = this.nextId++;
    const msg: ExtensionCommand = { type: 'command', id, action, value };

    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PlayerOfflineError('a extensão não respondeu'));
      }, this.commandTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify(msg));
    });
  }

  private failAll(err: Error) {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(err);
      this.pending.delete(id);
    }
  }
}
