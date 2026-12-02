import type { PlayerState } from '@ytm-remote/shared';

/**
 * Interface única para controlar o player. A implementação atual fala com o
 * pear-desktop (`pearAdapter.ts`), mas qualquer outro backend (ex.: uma extensão
 * de navegador) pode implementar esta mesma interface.
 */
export interface PlayerAdapter {
  play(): Promise<void>;
  pause(): Promise<void>;
  togglePlay(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  /** Vai para a posição indicada, em segundos. */
  seek(seconds: number): Promise<void>;
  /** Volume de 0 a 100. */
  setVolume(volume: number): Promise<void>;
  toggleLike(): Promise<void>;
  /**
   * Estado atual do player. Lança `PlayerOfflineError` quando o player não
   * está acessível.
   */
  getState(): Promise<PlayerState>;
}

/** O player está fechado ou não respondeu. */
export class PlayerOfflineError extends Error {
  constructor(message = 'player offline', options?: ErrorOptions) {
    super(message, options);
    this.name = 'PlayerOfflineError';
  }
}

/** O player recusou a autorização (ex.: clicaram em "Negar" no pear-desktop). */
export class PlayerAuthError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PlayerAuthError';
  }
}

/** O player respondeu com um erro inesperado. */
export class PlayerRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'PlayerRequestError';
  }
}
