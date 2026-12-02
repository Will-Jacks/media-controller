import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';

import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  EXTENSION_WS_PATH,
  parseClientMessage,
  TOKEN_QUERY_PARAM,
  WS_CLOSE_UNAUTHORIZED,
  WS_PATH,
  type ClientMessage,
  type PlayerState,
  type ServerMessage,
} from '@ytm-remote/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';

import {
  PlayerAuthError,
  PlayerOfflineError,
  type PlayerAdapter,
} from './player/playerAdapter.js';
import type { ExtensionAdapter } from './player/extensionAdapter.js';
import type { StatePoller } from './poller.js';

export interface AppDeps {
  adapter: PlayerAdapter;
  poller: StatePoller;
  /** Devolve o token atual do celular. */
  getClientToken: () => string;
  /** Pasta com o PWA compilado. Se não existir, só o WebSocket é servido. */
  webDist?: string;
  /** Intervalo do ping que derruba conexões mortas (ms). */
  heartbeatMs?: number;
  logger?: boolean;
  /** Quando o backend é a extensão do navegador, habilita o endpoint /extension. */
  extension?: ExtensionAdapter;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * A extensão roda no mesmo PC. Exigir conexão local e origem de extensão
 * impede que outro aparelho da rede, ou um site aberto no navegador, se passe
 * por ela (sites não conseguem falsificar o cabeçalho Origin).
 */
export function isTrustedExtensionRequest(
  remoteAddress: string | undefined,
  origin?: string,
) {
  return (
    !!remoteAddress &&
    LOOPBACK.has(remoteAddress) &&
    !!origin &&
    /^(chrome-extension|moz-extension):\/\/[\w-]+$/.test(origin)
  );
}

export function tokensMatch(given: string | null | undefined, expected: string) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const send = (socket: WebSocket, msg: ServerMessage) => {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
};

/** Executa um comando do celular no player. */
export async function runCommand(adapter: PlayerAdapter, msg: ClientMessage) {
  switch (msg.action) {
    case 'togglePlay':
      return adapter.togglePlay();
    case 'next':
      return adapter.next();
    case 'previous':
      return adapter.previous();
    case 'seek':
      return adapter.seek(msg.value);
    case 'volume':
      return adapter.setVolume(msg.value);
    case 'like':
      return adapter.toggleLike();
  }
}

function describeError(err: unknown) {
  if (err instanceof PlayerOfflineError) return 'player offline';
  if (err instanceof PlayerAuthError)
    return `sem autorização no pear-desktop: ${err.message}`;
  return err instanceof Error ? err.message : 'erro desconhecido';
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { adapter, poller, getClientToken, webDist, heartbeatMs = 30_000 } = deps;
  const app = Fastify({ logger: deps.logger ?? false });

  await app.register(fastifyWebsocket, {
    options: { maxPayload: 4 * 1024 },
  });

  const clients = new Set<WebSocket>();
  const alive = new WeakSet<WebSocket>();

  const broadcast = (state: PlayerState) => {
    const msg: ServerMessage = { type: 'state', payload: state };
    for (const socket of clients) send(socket, msg);
  };
  poller.on('state', broadcast);

  // Ping periódico: iPhones que bloquearam a tela costumam sumir sem fechar a conexão.
  const heartbeat = setInterval(() => {
    for (const socket of clients) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();

  app.addHook('onClose', async () => {
    clearInterval(heartbeat);
    poller.off('state', broadcast);
    for (const socket of clients) socket.close(1001, 'servidor encerrando');
  });

  app.get(WS_PATH, { websocket: true }, (socket, req) => {
    const token = new URL(req.url, 'http://localhost').searchParams.get(
      TOKEN_QUERY_PARAM,
    );
    if (!tokensMatch(token, getClientToken())) {
      send(socket, { type: 'error', message: 'token inválido' });
      socket.close(WS_CLOSE_UNAUTHORIZED, 'token inválido');
      return;
    }

    clients.add(socket);
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    socket.on('close', () => clients.delete(socket));

    send(socket, { type: 'state', payload: poller.state });

    socket.on('message', async (raw, isBinary) => {
      if (isBinary) {
        send(socket, { type: 'error', message: 'mensagens binárias não são aceitas' });
        return;
      }
      const parsed = parseClientMessage(raw.toString());
      if (!parsed.ok) {
        send(socket, { type: 'error', message: `mensagem inválida: ${parsed.error}` });
        return;
      }
      try {
        await runCommand(adapter, parsed.data);
      } catch (err) {
        send(socket, { type: 'error', message: describeError(err) });
        // Garante que o celular desfaça a atualização otimista.
        send(socket, { type: 'state', payload: poller.state });
        return;
      }
      // Busca o estado real logo após o comando, sem esperar o próximo ciclo.
      await poller.refresh();
    });
  });

  if (deps.extension) {
    const extension = deps.extension;
    app.get(EXTENSION_WS_PATH, { websocket: true }, (socket, req) => {
      if (!isTrustedExtensionRequest(req.socket.remoteAddress, req.headers.origin)) {
        socket.close(WS_CLOSE_UNAUTHORIZED, 'apenas a extensão local pode conectar');
        return;
      }
      extension.attach(socket);
    });
  }

  app.get('/healthz', async () => ({ ok: true, player: poller.state.status }));

  if (webDist && existsSync(join(webDist, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webDist,
      // index.html e o service worker não podem ficar em cache, senão o PWA não atualiza.
      setHeaders(reply, path) {
        if (/(index\.html|sw\.js|registerSW\.js|manifest\.webmanifest)$/.test(path)) {
          reply.header('Cache-Control', 'no-cache');
        } else if (path.includes(`${sep}assets${sep}`)) {
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (
        req.method === 'GET' &&
        !req.url.startsWith(WS_PATH) &&
        !req.url.startsWith(EXTENSION_WS_PATH)
      ) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'not found' });
    });
  }

  return app;
}
