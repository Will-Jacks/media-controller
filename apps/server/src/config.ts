import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { PEAR_DEFAULT_URL, type TokenStore } from './player/pearAdapter.js';

/** Configuração lida das variáveis de ambiente. */
export type PlayerBackend = 'extension' | 'pear';

export interface ServerOptions {
  /** De onde vem o player: extensão do navegador (padrão) ou pear-desktop. */
  player: PlayerBackend;
  host: string;
  port: number;
  pearUrl: string;
  dataDir: string;
  webDist: string;
  /** Porta que vai no QR code (no `npm run dev` é a do Vite). */
  publicPort: number;
  pollIntervalMs: number;
}

const here = dirname(fileURLToPath(import.meta.url));

export function readOptions(
  env: NodeJS.ProcessEnv = process.env,
  argv: string[] = process.argv,
): ServerOptions {
  const port = Number(env.PORT ?? 8787);
  const webDist = resolve(env.WEB_DIST ?? join(here, '../../web/dist'));
  // Em `npm run dev` o PWA é servido pelo Vite (porta 5173), que repassa /ws para cá.
  const devMode = argv.includes('--dev') || !existsSync(join(webDist, 'index.html'));
  const playerArg = argv
    .find((a) => a.startsWith('--player='))
    ?.slice('--player='.length);
  const player = (playerArg ?? env.PLAYER ?? 'extension').toLowerCase();
  if (player !== 'extension' && player !== 'pear') {
    throw new Error(`player inválido: "${player}" (use "extension" ou "pear")`);
  }
  return {
    player,
    host: env.HOST ?? '0.0.0.0',
    port,
    pearUrl: env.PEAR_URL ?? PEAR_DEFAULT_URL,
    dataDir: resolve(env.YTM_REMOTE_DATA_DIR ?? join(homedir(), '.ytm-remote')),
    webDist,
    publicPort: Number(env.PUBLIC_PORT ?? (devMode ? 5173 : port)),
    pollIntervalMs: Number(env.POLL_INTERVAL_MS ?? 1000),
  };
}

const StoredSchema = z.object({
  /** Token que o celular precisa apresentar. */
  clientToken: z.string().min(16),
  /** JWT emitido pelo pear-desktop para este servidor. */
  pearToken: z.string().optional(),
});
type Stored = z.infer<typeof StoredSchema>;

export const generateToken = () => randomBytes(24).toString('base64url');

/**
 * Arquivo local (`~/.ytm-remote/config.json`) com o token do celular e o JWT
 * do pear-desktop. Fica com permissão 600, legível só pelo seu usuário.
 */
export class LocalStore {
  readonly path: string;
  private data: Stored;

  constructor(dataDir: string) {
    this.path = join(dataDir, 'config.json');
    this.data = this.load();
  }

  get clientToken() {
    return this.data.clientToken;
  }

  /** Gera um token novo (desconecta celulares já pareados). */
  rotateClientToken() {
    this.data = { ...this.data, clientToken: generateToken() };
    this.save();
    return this.data.clientToken;
  }

  /** Adaptador para o `PearAdapter` guardar o JWT neste arquivo. */
  pearTokenStore(): TokenStore {
    return {
      get: () => this.data.pearToken,
      set: (token) => {
        this.data = { ...this.data, pearToken: token };
        this.save();
      },
    };
  }

  private load(): Stored {
    try {
      const parsed = StoredSchema.safeParse(JSON.parse(readFileSync(this.path, 'utf8')));
      if (parsed.success) return parsed.data;
    } catch {
      // arquivo ainda não existe ou está corrompido: gera um novo abaixo
    }
    const fresh: Stored = { clientToken: generateToken() };
    this.data = fresh;
    this.save();
    return fresh;
  }

  private save() {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    writeFileSync(this.path, JSON.stringify(this.data, null, 2) + '\n', { mode: 0o600 });
  }
}
