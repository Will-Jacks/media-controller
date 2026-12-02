import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';

import { OFFLINE_STATE, type PlayerState } from '@ytm-remote/shared';

import type { PlayerAdapter } from './player/playerAdapter.js';

export interface PollerOptions {
  /** Intervalo com o player online (ms). */
  intervalMs?: number;
  /** Intervalo máximo de nova tentativa com o player offline (ms). */
  maxOfflineIntervalMs?: number;
}

interface PollerEvents {
  /** Estado mudou (só é emitido quando há diferença real). */
  state: [PlayerState];
  /** Falha ao consultar o player (útil para log). */
  failure: [Error];
}

/**
 * Consulta o player periodicamente e emite `state` apenas quando algo muda.
 * Com o player offline, espera cada vez mais entre tentativas (backoff), até
 * `maxOfflineIntervalMs`, e volta ao intervalo normal assim que reconecta.
 */
export class StatePoller extends EventEmitter<PollerEvents> {
  private readonly intervalMs: number;
  private readonly maxOfflineIntervalMs: number;
  private current: PlayerState = OFFLINE_STATE;
  private lastError?: string;
  private failures = 0;
  private timer?: NodeJS.Timeout;
  private inFlight?: Promise<void>;
  private running = false;

  constructor(
    private readonly adapter: PlayerAdapter,
    options: PollerOptions = {},
  ) {
    super();
    this.intervalMs = options.intervalMs ?? 1000;
    this.maxOfflineIntervalMs = options.maxOfflineIntervalMs ?? 5000;
  }

  get state(): PlayerState {
    return this.current;
  }

  start() {
    if (this.running) return;
    this.running = true;
    void this.tick();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Consulta agora (ex.: logo após um comando), sem esperar o próximo ciclo. */
  refresh(): Promise<void> {
    return this.poll();
  }

  private async tick() {
    await this.poll();
    if (!this.running) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), this.nextDelay());
  }

  private nextDelay() {
    if (this.failures === 0) return this.intervalMs;
    return Math.min(
      this.intervalMs * 2 ** (this.failures - 1),
      this.maxOfflineIntervalMs,
    );
  }

  /** Evita consultas sobrepostas: quem chamar durante uma consulta espera a mesma. */
  private poll(): Promise<void> {
    this.inFlight ??= this.doPoll().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async doPoll() {
    let next: PlayerState;
    try {
      next = await this.adapter.getState();
      this.failures = 0;
      this.lastError = undefined;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.failures = Math.min(this.failures + 1, 16);
      // Loga só quando o motivo muda, para não poluir o terminal a cada segundo.
      if (error.message !== this.lastError) {
        this.lastError = error.message;
        this.emit('failure', error);
      }
      // Sem autorização ou sem conexão, para o celular é a mesma coisa.
      next = OFFLINE_STATE;
    }
    this.update(next);
  }

  private update(next: PlayerState) {
    if (isDeepStrictEqual(next, this.current)) return;
    this.current = next;
    this.emit('state', next);
  }
}
