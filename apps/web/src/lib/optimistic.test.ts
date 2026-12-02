import type { PlayerState } from '@ytm-remote/shared';
import { describe, expect, it } from 'vitest';

import {
  addPending,
  applyPending,
  optimisticPatch,
  PENDING_TTL_MS,
  reconcile,
} from './optimistic';

const state: PlayerState = {
  status: 'online',
  track: {
    videoId: 'a',
    title: 't',
    artist: 'r',
    album: null,
    coverUrl: null,
    duration: 300,
  },
  isPlaying: true,
  position: 50,
  volume: 40,
  muted: false,
  like: 'INDIFFERENT',
};

describe('optimisticPatch', () => {
  it('inverte play/pause', () => {
    expect(optimisticPatch(state, { type: 'command', action: 'togglePlay' })).toEqual({
      isPlaying: false,
    });
  });

  it('aplica seek e volume', () => {
    expect(
      optimisticPatch(state, { type: 'command', action: 'seek', value: 120 }),
    ).toEqual({
      position: 120,
    });
    expect(
      optimisticPatch(state, { type: 'command', action: 'volume', value: 90 }),
    ).toEqual({
      volume: 90,
    });
  });

  it('alterna curtida', () => {
    expect(optimisticPatch(state, { type: 'command', action: 'like' })).toEqual({
      like: 'LIKE',
    });
    expect(
      optimisticPatch({ ...state, like: 'LIKE' }, { type: 'command', action: 'like' }),
    ).toEqual({ like: 'INDIFFERENT' });
  });
});

describe('pending', () => {
  it('mostra o valor otimista até o servidor confirmar', () => {
    let pending = addPending({}, { isPlaying: false }, 0);
    expect(applyPending(state, pending, 100).isPlaying).toBe(false);

    // Chegou um estado antigo (ainda tocando): mantém o otimista.
    pending = reconcile(pending, state, state, 200);
    expect(applyPending(state, pending, 200).isPlaying).toBe(false);

    // Servidor confirmou.
    const confirmed = { ...state, isPlaying: false };
    pending = reconcile(pending, state, confirmed, 300);
    expect(pending).toEqual({});
  });

  it('expira se o servidor nunca confirmar', () => {
    const pending = addPending({}, { volume: 90 }, 0);
    expect(applyPending(state, pending, PENDING_TTL_MS + 1).volume).toBe(40);
    expect(reconcile(pending, state, state, PENDING_TTL_MS + 1)).toEqual({});
  });

  it('aceita posição aproximada e volume arredondado', () => {
    const pending = addPending({}, { position: 120, volume: 33.4 }, 0);
    const server = { ...state, position: 121.2, volume: 33 };
    expect(reconcile(pending, state, server, 10)).toEqual({});
  });

  it('descarta tudo quando a música muda ou o player cai', () => {
    const pending = addPending({}, { position: 120 }, 0);
    const other = { ...state, track: { ...state.track!, videoId: 'b' } };
    expect(reconcile(pending, state, other, 10)).toEqual({});
    expect(reconcile(pending, state, { ...state, status: 'offline' }, 10)).toEqual({});
  });
});
