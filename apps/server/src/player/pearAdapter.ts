import { z } from 'zod';

import type { LikeStatus, PlayerState } from '@ytm-remote/shared';

import {
  PlayerAuthError,
  PlayerOfflineError,
  PlayerRequestError,
  type PlayerAdapter,
} from './playerAdapter.js';

/**
 * Cliente do plugin "API Server" do pear-desktop.
 *
 * Endpoints conferidos no código-fonte do plugin
 * (pear-devs/pear-desktop, src/plugins/api-server):
 *
 *   POST /auth/{id}             → { accessToken } (JWT HS256, sem expiração)
 *   POST /api/v1/play | pause | toggle-play | next | previous | like   → 204
 *   POST /api/v1/seek-to  { seconds }                                  → 204
 *   POST /api/v1/volume   { volume }                                   → 204
 *   GET  /api/v1/song        → SongInfo (200) ou 204 sem música
 *   GET  /api/v1/volume      → { state, isMuted }
 *   GET  /api/v1/like-state  → { state: 'LIKE' | 'DISLIKE' | 'INDIFFERENT' | null }
 *
 * Todas as rotas /api/* exigem `Authorization: Bearer <jwt>` (salvo se o
 * plugin estiver com authStrategy = NONE).
 */

export const PEAR_DEFAULT_URL = 'http://127.0.0.1:26538';
export const PEAR_DEFAULT_CLIENT_ID = 'ytm-remote';

/** Onde o JWT do pear-desktop fica guardado entre reinícios. */
export interface TokenStore {
  get(): string | undefined;
  set(token: string | undefined): void;
}

export function memoryTokenStore(initial?: string): TokenStore {
  let token = initial;
  return {
    get: () => token,
    set: (t) => {
      token = t;
    },
  };
}

export interface PearAdapterOptions {
  baseUrl?: string;
  clientId?: string;
  tokenStore?: TokenStore;
  /** Timeout das chamadas normais (ms). */
  timeoutMs?: number;
  /**
   * Timeout da chamada de autorização (ms). É longo porque o pear-desktop
   * espera alguém clicar em "Permitir" no PC.
   */
  authTimeoutMs?: number;
  /**
   * Depois de uma recusa ("Negar"), quanto tempo esperar antes de abrir a
   * janela de autorização de novo (ms).
   */
  authRetryAfterDenyMs?: number;
  fetch?: typeof fetch;
  /** Relógio (para testes). */
  now?: () => number;
  /** Chamado quando o pear-desktop vai mostrar a janela de autorização. */
  onAuthRequest?: () => void;
}

const SongSchema = z.object({
  title: z.string(),
  artist: z.string(),
  imageSrc: z.string().nullish(),
  isPaused: z.boolean().optional(),
  songDuration: z.number(),
  elapsedSeconds: z.number().optional(),
  album: z.string().nullish(),
  videoId: z.string(),
});

const VolumeSchema = z.object({
  state: z.number(),
  isMuted: z.boolean(),
});

const LikeStateSchema = z.object({
  state: z.enum(['LIKE', 'DISLIKE', 'INDIFFERENT']).nullable(),
});

const AuthSchema = z.object({ accessToken: z.string() });

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export class PearAdapter implements PlayerAdapter {
  private readonly baseUrl: string;
  private readonly clientId: string;
  private readonly tokens: TokenStore;
  private readonly timeoutMs: number;
  private readonly authTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly onAuthRequest?: () => void;
  private readonly authRetryAfterDenyMs: number;
  private readonly now: () => number;
  private pendingAuth?: Promise<string>;
  private deniedAt?: number;

  constructor(options: PearAdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? PEAR_DEFAULT_URL).replace(/\/+$/, '');
    this.clientId = options.clientId ?? PEAR_DEFAULT_CLIENT_ID;
    this.tokens = options.tokenStore ?? memoryTokenStore();
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.authTimeoutMs = options.authTimeoutMs ?? 120_000;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.onAuthRequest = options.onAuthRequest;
    this.authRetryAfterDenyMs = options.authRetryAfterDenyMs ?? 60_000;
    this.now = options.now ?? Date.now;
  }

  play = () => this.command('play');
  pause = () => this.command('pause');
  togglePlay = () => this.command('toggle-play');
  next = () => this.command('next');
  previous = () => this.command('previous');

  seek = (seconds: number) => this.command('seek-to', { seconds: Math.max(0, seconds) });

  setVolume = (volume: number) =>
    this.command('volume', { volume: Math.round(clamp(volume, 0, 100)) });

  /**
   * O plugin só tem `POST /like` (que chama `updateLikeStatus('LIKE')` do
   * YouTube Music). Não está claro se isso desfaz uma curtida existente; o
   * estado real volta no próximo `getState()`.
   */
  toggleLike = async () => {
    await this.command('like');
  };

  async getState(): Promise<PlayerState> {
    const [songRes, volumeRes, like] = await Promise.all([
      this.request('GET', 'song'),
      this.request('GET', 'volume'),
      this.getLikeState(),
    ]);

    const volume = VolumeSchema.safeParse(await readJson(volumeRes));
    const song =
      songRes.status === 204 ? null : SongSchema.safeParse(await readJson(songRes));
    if (song && !song.success) {
      throw new PlayerRequestError('resposta inesperada de /song', songRes.status);
    }

    const track = song?.data ?? null;
    const duration = Math.max(0, track?.songDuration ?? 0);

    return {
      status: 'online',
      track: track && {
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        album: track.album ?? null,
        coverUrl: track.imageSrc ?? null,
        duration,
      },
      isPlaying: track ? !track.isPaused : false,
      position: clamp(track?.elapsedSeconds ?? 0, 0, duration || Infinity),
      volume: volume.success ? clamp(volume.data.state, 0, 100) : 0,
      muted: volume.success ? volume.data.isMuted : false,
      like: track ? like : null,
    };
  }

  private async getLikeState(): Promise<LikeStatus | null> {
    try {
      const res = await this.request('GET', 'like-state');
      const parsed = LikeStateSchema.safeParse(await readJson(res));
      return parsed.success ? parsed.data.state : null;
    } catch (err) {
      // O estado de curtida é opcional; só a falta de conexão deve propagar.
      if (err instanceof PlayerOfflineError) throw err;
      return null;
    }
  }

  private async command(path: string, body?: unknown): Promise<void> {
    await this.request('POST', path, body);
  }

  /** Chamada a /api/v1/{path} com autenticação e uma nova tentativa em caso de 401. */
  private async request(method: 'GET' | 'POST', path: string, body?: unknown) {
    let token = await this.ensureToken();
    let res = await this.send(method, path, token, body);

    if (res.status === 401) {
      // Token inválido (ex.: segredo do plugin mudou). Pede outro e tenta de novo.
      this.tokens.set(undefined);
      token = await this.ensureToken();
      res = await this.send(method, path, token, body);
    }

    if (res.status === 401) {
      throw new PlayerAuthError('o pear-desktop recusou o token de acesso');
    }
    if (!res.ok) {
      throw new PlayerRequestError(
        `pear-desktop respondeu ${res.status} em ${method} ${path}`,
        res.status,
      );
    }
    return res;
  }

  private send(method: string, path: string, token: string, body?: unknown) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return this.fetchWithTimeout(
      `${this.baseUrl}/api/v1/${path}`,
      {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      this.timeoutMs,
    );
  }

  private ensureToken(): Promise<string> {
    const token = this.tokens.get();
    if (token) return Promise.resolve(token);

    // Evita abrir várias janelas de autorização ao mesmo tempo.
    this.pendingAuth ??= this.authorize().finally(() => {
      this.pendingAuth = undefined;
    });
    return this.pendingAuth;
  }

  private async authorize(): Promise<string> {
    if (this.deniedAt !== undefined) {
      const wait = this.deniedAt + this.authRetryAfterDenyMs - this.now();
      if (wait > 0) {
        // Mensagem fixa, para o log não repetir a cada consulta.
        throw new PlayerAuthError(
          'autorização negada no pear-desktop; aguardando para pedir de novo',
        );
      }
    }
    this.onAuthRequest?.();
    const res = await this.fetchWithTimeout(
      `${this.baseUrl}/auth/${encodeURIComponent(this.clientId)}`,
      { method: 'POST' },
      this.authTimeoutMs,
    );

    if (res.status === 403) {
      this.deniedAt = this.now();
      throw new PlayerAuthError('autorização negada no pear-desktop');
    }
    this.deniedAt = undefined;
    if (!res.ok) {
      throw new PlayerRequestError(
        `pear-desktop respondeu ${res.status} em /auth`,
        res.status,
      );
    }

    const parsed = AuthSchema.safeParse(await readJson(res));
    if (!parsed.success) {
      throw new PlayerRequestError('resposta inesperada de /auth', res.status);
    }

    this.tokens.set(parsed.data.accessToken);
    return parsed.data.accessToken;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      // Conexão recusada, timeout, DNS... tudo significa "player inacessível".
      throw new PlayerOfflineError('player offline', { cause: err });
    }
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}
