import type { PlayerState } from '@ytm-remote/shared';
import { vi } from 'vitest';

import type { PlayerAdapter } from './player/playerAdapter.js';

export const ONLINE_STATE: PlayerState = {
  status: 'online',
  track: {
    videoId: 'v1',
    title: 'Título',
    artist: 'Artista',
    album: null,
    coverUrl: null,
    duration: 200,
  },
  isPlaying: true,
  position: 10,
  volume: 50,
  muted: false,
  like: 'INDIFFERENT',
};

/** Adapter falso para testes do servidor. */
export function fakeAdapter(state: PlayerState = ONLINE_STATE) {
  const adapter = {
    play: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    togglePlay: vi.fn(async () => {}),
    next: vi.fn(async () => {}),
    previous: vi.fn(async () => {}),
    seek: vi.fn(async (_s: number) => {}),
    setVolume: vi.fn(async (_v: number) => {}),
    toggleLike: vi.fn(async () => {}),
    getState: vi.fn(async (): Promise<PlayerState> => state),
  } satisfies PlayerAdapter;
  return adapter;
}
