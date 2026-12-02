import { EventEmitter } from 'node:events';

import type { ExtensionCommand, TabState } from '@ytm-remote/shared';
import { describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';

import { ExtensionAdapter } from './extensionAdapter.js';
import { PlayerOfflineError, PlayerRequestError } from './playerAdapter.js';

const TAB: TabState = {
  track: {
    videoId: 'v1',
    title: 'Título',
    artist: 'Artista',
    album: 'Álbum',
    coverUrl: 'https://lh3.googleusercontent.com/x=w544-h544',
    duration: 180,
  },
  isPlaying: true,
  position: 12,
  volume: 70,
  muted: false,
  like: 'INDIFFERENT',
};

/** WebSocket falso: registra o que o servidor envia. */
class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  sent: ExtensionCommand[] = [];
  closed?: { code: number; reason: string };
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
    this.readyState = 3;
    this.emit('close');
  }
  /** Simula uma mensagem vinda da extensão. */
  receive(msg: unknown) {
    this.emit('message', Buffer.from(JSON.stringify(msg)), false);
  }
}

function setup(options: ConstructorParameters<typeof ExtensionAdapter>[0] = {}) {
  const adapter = new ExtensionAdapter(options);
  const socket = new FakeSocket();
  adapter.attach(socket as unknown as WebSocket);
  return { adapter, socket };
}

describe('ExtensionAdapter', () => {
  it('fica offline sem extensão conectada', async () => {
    const adapter = new ExtensionAdapter();
    await expect(adapter.getState()).rejects.toThrow(/não conectada/);
    await expect(adapter.next()).rejects.toBeInstanceOf(PlayerOfflineError);
  });

  it('fica offline quando não há aba do YouTube Music', async () => {
    const { adapter, socket } = setup();
    await expect(adapter.getState()).rejects.toThrow(/nenhuma aba/);
    socket.receive({ type: 'state', payload: null });
    await expect(adapter.getState()).rejects.toThrow(/nenhuma aba/);
  });

  it('devolve o estado enviado pela aba', async () => {
    const onStateUpdate = vi.fn();
    const { adapter, socket } = setup({ onStateUpdate });
    socket.receive({ type: 'state', payload: TAB });
    await expect(adapter.getState()).resolves.toEqual({ status: 'online', ...TAB });
    expect(onStateUpdate).toHaveBeenCalledOnce();
  });

  it('ignora mensagens inválidas', async () => {
    const { adapter, socket } = setup();
    socket.receive({ type: 'state', payload: { title: 'faltando campos' } });
    socket.emit('message', Buffer.from('não é json'), false);
    await expect(adapter.getState()).rejects.toBeInstanceOf(PlayerOfflineError);
  });

  it('considera offline se a aba parar de mandar estado', async () => {
    let now = 0;
    const { adapter, socket } = setup({ staleAfterMs: 5000, now: () => now });
    socket.receive({ type: 'state', payload: TAB });
    now = 4000;
    await expect(adapter.getState()).resolves.toMatchObject({ status: 'online' });
    now = 6000;
    await expect(adapter.getState()).rejects.toBeInstanceOf(PlayerOfflineError);
  });

  it('envia comandos e resolve quando a extensão confirma', async () => {
    const { adapter, socket } = setup();

    const seek = adapter.seek(42);
    const volume = adapter.setVolume(150);
    const like = adapter.toggleLike();
    expect(socket.sent).toEqual([
      { type: 'command', id: 1, action: 'seek', value: 42 },
      { type: 'command', id: 2, action: 'volume', value: 100 },
      { type: 'command', id: 3, action: 'like' },
    ]);

    socket.receive({ type: 'ack', id: 2, ok: true });
    socket.receive({ type: 'ack', id: 1, ok: true });
    socket.receive({ type: 'ack', id: 3, ok: false, error: 'botão não encontrado' });

    await expect(seek).resolves.toBeUndefined();
    await expect(volume).resolves.toBeUndefined();
    await expect(like).rejects.toEqual(new PlayerRequestError('botão não encontrado'));
  });

  it.each([
    ['play', 'play'],
    ['pause', 'pause'],
    ['togglePlay', 'togglePlay'],
    ['next', 'next'],
    ['previous', 'previous'],
  ] as const)('%s envia a ação "%s"', async (method, action) => {
    const { adapter, socket } = setup();
    const done = adapter[method]();
    expect(socket.sent[0]).toMatchObject({ type: 'command', action });
    socket.receive({ type: 'ack', id: socket.sent[0]!.id, ok: true });
    await done;
  });

  it('falha o comando se a extensão não responder', async () => {
    vi.useFakeTimers();
    try {
      const { adapter } = setup({ commandTimeoutMs: 1000 });
      const next = adapter.next();
      const assertion = expect(next).rejects.toThrow(/não respondeu/);
      await vi.advanceTimersByTimeAsync(1001);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('falha comandos pendentes e fica offline quando a extensão desconecta', async () => {
    const onStateUpdate = vi.fn();
    const { adapter, socket } = setup({ onStateUpdate });
    socket.receive({ type: 'state', payload: TAB });
    const next = adapter.next();

    socket.close(1001, 'tchau');

    await expect(next).rejects.toBeInstanceOf(PlayerOfflineError);
    await expect(adapter.getState()).rejects.toThrow(/não conectada/);
    expect(onStateUpdate).toHaveBeenCalledTimes(2);
  });

  it('uma conexão nova substitui a anterior', async () => {
    const { adapter, socket: first } = setup();
    const second = new FakeSocket();
    adapter.attach(second as unknown as WebSocket);

    expect(first.closed?.code).toBe(4000);
    second.receive({ type: 'state', payload: TAB });
    await expect(adapter.getState()).resolves.toMatchObject({ status: 'online' });
  });
});
