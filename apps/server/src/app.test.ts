import { OFFLINE_STATE, type ServerMessage } from '@ytm-remote/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import { buildApp, isTrustedExtensionRequest, tokensMatch } from './app.js';
import { ExtensionAdapter } from './player/extensionAdapter.js';
import { PlayerOfflineError } from './player/playerAdapter.js';
import { StatePoller } from './poller.js';
import { fakeAdapter, ONLINE_STATE } from './testing.js';

const TOKEN = 'token-de-teste-com-tamanho-ok';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function setup() {
  const adapter = fakeAdapter();
  const poller = new StatePoller(adapter);
  await poller.refresh();
  app = await buildApp({ adapter, poller, getClientToken: () => TOKEN });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as { port: number };
  return { adapter, poller, port };
}

/** Abre um WebSocket e acumula as mensagens recebidas. */
function connect(port: number, token?: string) {
  const query = token === undefined ? '' : `?token=${encodeURIComponent(token)}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`);
  const messages: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.on('message', (data) => {
    messages.push(JSON.parse(data.toString()));
    waiters.splice(0).forEach((w) => w());
  });
  const closed = new Promise<{ code: number }>((resolve) =>
    ws.on('close', (code) => resolve({ code })),
  );
  /** Espera até haver `n` mensagens. */
  const nth = async (n: number) => {
    while (messages.length < n) await new Promise<void>((r) => waiters.push(r));
    return messages[n - 1]!;
  };
  const opened = new Promise<void>((resolve) => ws.on('open', () => resolve()));
  return { ws, messages, nth, closed, opened };
}

describe('tokensMatch', () => {
  it('compara tokens de forma exata', () => {
    expect(tokensMatch('abc', 'abc')).toBe(true);
    expect(tokensMatch('abd', 'abc')).toBe(false);
    expect(tokensMatch('ab', 'abc')).toBe(false);
    expect(tokensMatch(null, 'abc')).toBe(false);
    expect(tokensMatch('', 'abc')).toBe(false);
  });
});

describe('WebSocket /ws', () => {
  it('recusa conexão sem token', async () => {
    const { port } = await setup();
    const c = connect(port);
    expect(await c.closed).toEqual({ code: 4401 });
    expect(c.messages).toEqual([{ type: 'error', message: 'token inválido' }]);
  });

  it('recusa token errado', async () => {
    const { port } = await setup();
    const c = connect(port, 'errado');
    expect((await c.closed).code).toBe(4401);
  });

  it('envia o estado atual ao conectar com token válido', async () => {
    const { port } = await setup();
    const c = connect(port, TOKEN);
    expect(await c.nth(1)).toEqual({ type: 'state', payload: ONLINE_STATE });
    c.ws.close();
  });

  it('executa comandos no adapter', async () => {
    const { port, adapter } = await setup();
    const c = connect(port, TOKEN);
    await c.nth(1);

    c.ws.send(JSON.stringify({ type: 'command', action: 'togglePlay' }));
    c.ws.send(JSON.stringify({ type: 'command', action: 'next' }));
    c.ws.send(JSON.stringify({ type: 'command', action: 'previous' }));
    c.ws.send(JSON.stringify({ type: 'command', action: 'seek', value: 30 }));
    c.ws.send(JSON.stringify({ type: 'command', action: 'volume', value: 80 }));
    c.ws.send(JSON.stringify({ type: 'command', action: 'like' }));

    await expect.poll(() => adapter.toggleLike.mock.calls.length).toBe(1);
    expect(adapter.togglePlay).toHaveBeenCalledOnce();
    expect(adapter.next).toHaveBeenCalledOnce();
    expect(adapter.previous).toHaveBeenCalledOnce();
    expect(adapter.seek).toHaveBeenCalledWith(30);
    expect(adapter.setVolume).toHaveBeenCalledWith(80);
    c.ws.close();
  });

  it('transmite mudanças de estado para os clientes', async () => {
    const { port, adapter, poller } = await setup();
    const c = connect(port, TOKEN);
    await c.nth(1);

    adapter.getState.mockResolvedValue({ ...ONLINE_STATE, isPlaying: false });
    await poller.refresh();

    expect(await c.nth(2)).toEqual({
      type: 'state',
      payload: { ...ONLINE_STATE, isPlaying: false },
    });
    c.ws.close();
  });

  it('responde erro para mensagem inválida sem derrubar a conexão', async () => {
    const { port, adapter } = await setup();
    const c = connect(port, TOKEN);
    await c.nth(1);

    c.ws.send('isso não é json');
    expect(await c.nth(2)).toEqual({
      type: 'error',
      message: expect.stringContaining('inválid'),
    });

    c.ws.send(JSON.stringify({ type: 'command', action: 'volume', value: 999 }));
    expect((await c.nth(3)).type).toBe('error');
    expect(adapter.setVolume).not.toHaveBeenCalled();
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
    c.ws.close();
  });

  it('avisa "player offline" quando o comando falha por falta de conexão', async () => {
    const { port, adapter, poller } = await setup();
    const c = connect(port, TOKEN);
    await c.nth(1);

    adapter.getState.mockRejectedValue(new PlayerOfflineError());
    await poller.refresh();
    expect(await c.nth(2)).toEqual({ type: 'state', payload: OFFLINE_STATE });

    adapter.next.mockRejectedValue(new PlayerOfflineError());
    c.ws.send(JSON.stringify({ type: 'command', action: 'next' }));
    expect(await c.nth(3)).toEqual({ type: 'error', message: 'player offline' });
    expect(await c.nth(4)).toEqual({ type: 'state', payload: OFFLINE_STATE });
    c.ws.close();
  });
});

describe('isTrustedExtensionRequest', () => {
  const ext = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

  it('aceita extensão conectando pelo próprio PC', () => {
    expect(isTrustedExtensionRequest('127.0.0.1', ext)).toBe(true);
    expect(isTrustedExtensionRequest('::1', ext)).toBe(true);
    expect(isTrustedExtensionRequest('::ffff:127.0.0.1', ext)).toBe(true);
  });

  it('recusa outros aparelhos da rede', () => {
    expect(isTrustedExtensionRequest('192.168.0.20', ext)).toBe(false);
  });

  it('recusa sites e conexões sem Origin', () => {
    expect(isTrustedExtensionRequest('127.0.0.1', 'https://evil.example')).toBe(false);
    expect(isTrustedExtensionRequest('127.0.0.1', 'chrome-extension://x/../evil')).toBe(
      false,
    );
    expect(isTrustedExtensionRequest('127.0.0.1', undefined)).toBe(false);
  });
});

describe('WebSocket /extension', () => {
  async function setupExtension() {
    const extension = new ExtensionAdapter();
    const poller = new StatePoller(extension);
    app = await buildApp({
      adapter: extension,
      poller,
      getClientToken: () => TOKEN,
      extension,
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as { port: number };
    return { extension, poller, port };
  }

  it('recusa conexão sem Origin de extensão', async () => {
    const { port } = await setupExtension();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/extension`, {
      origin: 'https://music.youtube.com',
    });
    const code = await new Promise((resolve) => ws.on('close', resolve));
    expect(code).toBe(4401);
  });

  it('liga a extensão ao celular de ponta a ponta', async () => {
    const { port, poller } = await setupExtension();
    const ext = new WebSocket(`ws://127.0.0.1:${port}/extension`, {
      origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    });
    await new Promise((resolve) => ext.on('open', resolve));
    const commands: unknown[] = [];
    ext.on('message', (data) => {
      const cmd = JSON.parse(data.toString());
      commands.push(cmd);
      ext.send(JSON.stringify({ type: 'ack', id: cmd.id, ok: true }));
    });

    const tab = { ...ONLINE_STATE, status: undefined };
    ext.send(JSON.stringify({ type: 'state', payload: tab }));
    await expect
      .poll(async () => (await poller.refresh(), poller.state.status))
      .toBe('online');

    const phone = connect(port, TOKEN);
    expect(await phone.nth(1)).toEqual({ type: 'state', payload: ONLINE_STATE });
    phone.ws.send(JSON.stringify({ type: 'command', action: 'seek', value: 33 }));

    await expect
      .poll(() => commands)
      .toEqual([{ type: 'command', id: 1, action: 'seek', value: 33 }]);
    phone.ws.close();
    ext.close();
  });
});
