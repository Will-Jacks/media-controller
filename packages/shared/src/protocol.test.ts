import { describe, expect, it } from 'vitest';

import {
  OFFLINE_STATE,
  parseClientMessage,
  parseServerMessage,
  type PlayerState,
} from './protocol.js';

describe('parseClientMessage', () => {
  it.each(['togglePlay', 'next', 'previous', 'like'])(
    'aceita "%s" sem value',
    (action) => {
      const result = parseClientMessage(JSON.stringify({ type: 'command', action }));
      expect(result).toEqual({ ok: true, data: { type: 'command', action } });
    },
  );

  it('aceita seek com value', () => {
    const result = parseClientMessage(
      JSON.stringify({ type: 'command', action: 'seek', value: 42.5 }),
    );
    expect(result).toEqual({
      ok: true,
      data: { type: 'command', action: 'seek', value: 42.5 },
    });
  });

  it('aceita volume entre 0 e 100', () => {
    for (const value of [0, 55, 100]) {
      const result = parseClientMessage(
        JSON.stringify({ type: 'command', action: 'volume', value }),
      );
      expect(result.ok).toBe(true);
    }
  });

  it('recusa JSON inválido', () => {
    expect(parseClientMessage('{nope')).toEqual({ ok: false, error: 'JSON inválido' });
  });

  it('recusa type desconhecido', () => {
    const result = parseClientMessage(JSON.stringify({ type: 'hello', action: 'next' }));
    expect(result.ok).toBe(false);
  });

  it('recusa action desconhecida', () => {
    const result = parseClientMessage(
      JSON.stringify({ type: 'command', action: 'rm -rf' }),
    );
    expect(result.ok).toBe(false);
  });

  it('recusa seek sem value', () => {
    const result = parseClientMessage(
      JSON.stringify({ type: 'command', action: 'seek' }),
    );
    expect(result.ok).toBe(false);
  });

  it('recusa seek negativo', () => {
    const result = parseClientMessage(
      JSON.stringify({ type: 'command', action: 'seek', value: -1 }),
    );
    expect(result.ok).toBe(false);
  });

  it('recusa volume fora de 0..100 ou não numérico', () => {
    for (const value of [-1, 101, '50', null]) {
      const result = parseClientMessage(
        JSON.stringify({ type: 'command', action: 'volume', value }),
      );
      expect(result.ok).toBe(false);
    }
  });
});

describe('parseServerMessage', () => {
  const state: PlayerState = {
    status: 'online',
    track: {
      videoId: 'abc',
      title: 'Música',
      artist: 'Artista',
      album: null,
      coverUrl: 'https://example.com/cover.jpg',
      duration: 200,
    },
    isPlaying: true,
    position: 10,
    volume: 70,
    muted: false,
    like: 'INDIFFERENT',
  };

  it('aceita mensagem de estado', () => {
    const msg = { type: 'state', payload: state };
    expect(parseServerMessage(JSON.stringify(msg))).toEqual({ ok: true, data: msg });
  });

  it('aceita o estado offline', () => {
    const msg = { type: 'state', payload: OFFLINE_STATE };
    expect(parseServerMessage(JSON.stringify(msg)).ok).toBe(true);
  });

  it('aceita mensagem de erro', () => {
    const msg = { type: 'error', message: 'player offline' };
    expect(parseServerMessage(JSON.stringify(msg))).toEqual({ ok: true, data: msg });
  });

  it('recusa estado incompleto', () => {
    const msg = { type: 'state', payload: { status: 'online' } };
    expect(parseServerMessage(JSON.stringify(msg)).ok).toBe(false);
  });
});
