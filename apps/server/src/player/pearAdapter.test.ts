import { beforeEach, describe, expect, it, vi } from 'vitest';

import { memoryTokenStore, PearAdapter } from './pearAdapter.js';
import {
  PlayerAuthError,
  PlayerOfflineError,
  PlayerRequestError,
} from './playerAdapter.js';

const BASE = 'http://pear.test:26538';

type Call = { method: string; path: string; auth?: string | null; body?: unknown };
type Handler = (call: Call) => Response | Promise<Response>;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const noContent = () => new Response(null, { status: 204 });

const SONG = {
  title: 'Paranoid Android',
  artist: 'Radiohead',
  views: 1,
  imageSrc: 'https://lh3.googleusercontent.com/cover.jpg',
  isPaused: false,
  songDuration: 387,
  elapsedSeconds: 61,
  album: 'OK Computer',
  videoId: 'abc123',
  mediaType: 'AUDIO',
};

/** Cria um fetch falso que registra as chamadas e responde via `handler`. */
function fakeFetch(handler: Handler) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      auth: headers.get('authorization'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return handler(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

/** Simula um pear-desktop com AUTH_AT_FIRST que aceita o token "jwt-1". */
function pearServer(overrides: Partial<Record<string, Handler>> = {}): Handler {
  return (call) => {
    const key = `${call.method} ${call.path}`;
    const override = overrides[key];
    if (override) return override(call);

    if (key === 'POST /auth/ytm-remote') return json({ accessToken: 'jwt-1' });
    if (call.auth !== 'Bearer jwt-1')
      return new Response('Unauthorized', { status: 401 });

    switch (key) {
      case 'GET /api/v1/song':
        return json(SONG);
      case 'GET /api/v1/volume':
        return json({ state: 42, isMuted: false });
      case 'GET /api/v1/like-state':
        return json({ state: 'LIKE' });
      default:
        return call.method === 'POST' ? noContent() : json({}, 404);
    }
  };
}

describe('PearAdapter', () => {
  let tokens: ReturnType<typeof memoryTokenStore>;

  beforeEach(() => {
    tokens = memoryTokenStore();
  });

  const make = (handler: Handler) => {
    const fake = fakeFetch(handler);
    const adapter = new PearAdapter({
      baseUrl: BASE,
      fetch: fake.fetch,
      tokenStore: tokens,
    });
    return { adapter, calls: fake.calls };
  };

  describe('autenticação', () => {
    it('pede o token em /auth/{id} na primeira chamada e o reaproveita', async () => {
      const { adapter, calls } = make(pearServer());

      await adapter.next();
      await adapter.previous();

      expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        'POST /auth/ytm-remote',
        'POST /api/v1/next',
        'POST /api/v1/previous',
      ]);
      expect(calls[1]?.auth).toBe('Bearer jwt-1');
      expect(tokens.get()).toBe('jwt-1');
    });

    it('usa o token salvo sem pedir autorização de novo', async () => {
      tokens.set('jwt-1');
      const { adapter, calls } = make(pearServer());

      await adapter.togglePlay();

      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        path: '/api/v1/toggle-play',
        auth: 'Bearer jwt-1',
      });
    });

    it('pede um token novo quando o salvo é recusado (401)', async () => {
      tokens.set('jwt-antigo');
      const { adapter, calls } = make(pearServer());

      await adapter.play();

      expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
        'POST /api/v1/play',
        'POST /auth/ytm-remote',
        'POST /api/v1/play',
      ]);
      expect(tokens.get()).toBe('jwt-1');
    });

    it('faz uma única chamada de autorização para comandos simultâneos', async () => {
      const { adapter, calls } = make(pearServer());

      await Promise.all([adapter.play(), adapter.next(), adapter.getState()]);

      expect(calls.filter((c) => c.path.startsWith('/auth'))).toHaveLength(1);
    });

    it('lança PlayerAuthError quando a autorização é negada (403)', async () => {
      const { adapter } = make(
        pearServer({
          'POST /auth/ytm-remote': () => new Response(null, { status: 403 }),
        }),
      );

      await expect(adapter.play()).rejects.toBeInstanceOf(PlayerAuthError);
      expect(tokens.get()).toBeUndefined();
    });

    it('não abre a janela de autorização de novo logo após uma recusa', async () => {
      let now = 0;
      let deny = true;
      const fake = fakeFetch(
        pearServer({
          'POST /auth/ytm-remote': () =>
            deny ? new Response(null, { status: 403 }) : json({ accessToken: 'jwt-1' }),
        }),
      );
      const adapter = new PearAdapter({
        baseUrl: BASE,
        fetch: fake.fetch,
        tokenStore: tokens,
        authRetryAfterDenyMs: 60_000,
        now: () => now,
      });
      const authCalls = () => fake.calls.filter((c) => c.path.startsWith('/auth')).length;

      await expect(adapter.getState()).rejects.toBeInstanceOf(PlayerAuthError);
      now = 30_000;
      await expect(adapter.getState()).rejects.toThrow(/aguardando/);
      expect(authCalls()).toBe(1);

      now = 60_000;
      deny = false;
      await expect(adapter.getState()).resolves.toMatchObject({ status: 'online' });
      expect(authCalls()).toBe(2);
    });

    it('lança PlayerAuthError se o token novo também for recusado', async () => {
      const { adapter } = make((call) =>
        call.path.startsWith('/auth')
          ? json({ accessToken: 'jwt-x' })
          : new Response('Unauthorized', { status: 401 }),
      );
      await expect(adapter.play()).rejects.toBeInstanceOf(PlayerAuthError);
    });
  });

  describe('comandos', () => {
    beforeEach(() => tokens.set('jwt-1'));

    it.each([
      ['play', '/api/v1/play'],
      ['pause', '/api/v1/pause'],
      ['togglePlay', '/api/v1/toggle-play'],
      ['next', '/api/v1/next'],
      ['previous', '/api/v1/previous'],
      ['toggleLike', '/api/v1/like'],
    ] as const)('%s → POST %s', async (method, path) => {
      const { adapter, calls } = make(pearServer());
      await adapter[method]();
      expect(calls).toEqual([
        { method: 'POST', path, auth: 'Bearer jwt-1', body: undefined },
      ]);
    });

    it('seek envia { seconds } para /seek-to', async () => {
      const { adapter, calls } = make(pearServer());
      await adapter.seek(93.5);
      expect(calls[0]).toMatchObject({
        path: '/api/v1/seek-to',
        body: { seconds: 93.5 },
      });
    });

    it('seek não envia posição negativa', async () => {
      const { adapter, calls } = make(pearServer());
      await adapter.seek(-5);
      expect(calls[0]?.body).toEqual({ seconds: 0 });
    });

    it('setVolume envia { volume } arredondado e limitado a 0..100', async () => {
      const { adapter, calls } = make(pearServer());
      await adapter.setVolume(33.6);
      await adapter.setVolume(150);
      await adapter.setVolume(-3);
      expect(calls.map((c) => c.body)).toEqual([
        { volume: 34 },
        { volume: 100 },
        { volume: 0 },
      ]);
      expect(calls[0]?.path).toBe('/api/v1/volume');
    });

    it('lança PlayerRequestError em respostas de erro', async () => {
      const { adapter } = make(
        pearServer({ 'POST /api/v1/next': () => new Response('boom', { status: 500 }) }),
      );
      await expect(adapter.next()).rejects.toMatchObject({
        name: 'PlayerRequestError',
        status: 500,
      });
    });
  });

  describe('getState', () => {
    beforeEach(() => tokens.set('jwt-1'));

    it('monta o PlayerState a partir de /song, /volume e /like-state', async () => {
      const { adapter } = make(pearServer());

      await expect(adapter.getState()).resolves.toEqual({
        status: 'online',
        track: {
          videoId: 'abc123',
          title: 'Paranoid Android',
          artist: 'Radiohead',
          album: 'OK Computer',
          coverUrl: 'https://lh3.googleusercontent.com/cover.jpg',
          duration: 387,
        },
        isPlaying: true,
        position: 61,
        volume: 42,
        muted: false,
        like: 'LIKE',
      });
    });

    it('reconhece música pausada e campos opcionais ausentes', async () => {
      const { adapter } = make(
        pearServer({
          'GET /api/v1/song': () =>
            json({
              ...SONG,
              isPaused: true,
              imageSrc: null,
              album: null,
              elapsedSeconds: undefined,
            }),
        }),
      );

      const state = await adapter.getState();
      expect(state.isPlaying).toBe(false);
      expect(state.position).toBe(0);
      expect(state.track?.coverUrl).toBeNull();
      expect(state.track?.album).toBeNull();
    });

    it('retorna track null quando /song responde 204', async () => {
      const { adapter } = make(pearServer({ 'GET /api/v1/song': noContent }));

      const state = await adapter.getState();
      expect(state).toMatchObject({
        status: 'online',
        track: null,
        isPlaying: false,
        like: null,
      });
    });

    it('tolera falha em /like-state', async () => {
      const { adapter } = make(
        pearServer({
          'GET /api/v1/like-state': () => new Response('x', { status: 500 }),
        }),
      );
      const state = await adapter.getState();
      expect(state.like).toBeNull();
      expect(state.track).not.toBeNull();
    });

    it('lança PlayerRequestError se /song vier num formato inesperado', async () => {
      const { adapter } = make(
        pearServer({ 'GET /api/v1/song': () => json({ foo: 1 }) }),
      );
      await expect(adapter.getState()).rejects.toBeInstanceOf(PlayerRequestError);
    });
  });

  describe('player offline', () => {
    it('converte erro de rede em PlayerOfflineError', async () => {
      tokens.set('jwt-1');
      const { adapter } = make(() => {
        throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
      });

      await expect(adapter.getState()).rejects.toBeInstanceOf(PlayerOfflineError);
      await expect(adapter.next()).rejects.toBeInstanceOf(PlayerOfflineError);
    });

    it('converte erro de rede na autorização em PlayerOfflineError', async () => {
      const { adapter } = make(() => {
        throw new TypeError('fetch failed');
      });
      await expect(adapter.play()).rejects.toBeInstanceOf(PlayerOfflineError);
    });

    it('converte timeout em PlayerOfflineError', async () => {
      tokens.set('jwt-1');
      const fetchImpl = ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })) as unknown as typeof fetch;
      const adapter = new PearAdapter({
        baseUrl: BASE,
        fetch: fetchImpl,
        tokenStore: tokens,
        timeoutMs: 20,
      });

      await expect(adapter.next()).rejects.toBeInstanceOf(PlayerOfflineError);
    });
  });
});
