import type { CommandMessage, PlayerState } from '@ytm-remote/shared';

/** Quanto tempo uma alteração otimista vale se o servidor não confirmar (ms). */
export const PENDING_TTL_MS = 2500;

type PendingField<K extends keyof PlayerState> = {
  value: PlayerState[K];
  expiresAt: number;
};
export type Pending = { [K in keyof PlayerState]?: PendingField<K> };

/** O que a UI deve mostrar imediatamente após um comando. */
export function optimisticPatch(
  state: PlayerState,
  command: CommandMessage,
): Partial<PlayerState> {
  switch (command.action) {
    case 'togglePlay':
      return { isPlaying: !state.isPlaying };
    case 'seek':
      return { position: command.value };
    case 'volume':
      return { volume: command.value };
    case 'like':
      return { like: state.like === 'LIKE' ? 'INDIFFERENT' : 'LIKE' };
    case 'next':
    case 'previous':
      // Não dá para adivinhar a próxima música; a UI só mostra o toque.
      return {};
  }
}

export function addPending(
  pending: Pending,
  patch: Partial<PlayerState>,
  now: number,
): Pending {
  const next: Pending = { ...pending };
  for (const key of Object.keys(patch) as (keyof PlayerState)[]) {
    (next as Record<string, unknown>)[key] = {
      value: patch[key],
      expiresAt: now + PENDING_TTL_MS,
    };
  }
  return next;
}

/** Estado exibido = estado do servidor + alterações otimistas ainda válidas. */
export function applyPending(
  state: PlayerState,
  pending: Pending,
  now: number,
): PlayerState {
  const merged = { ...state } as Record<string, unknown>;
  for (const [key, field] of Object.entries(pending)) {
    if (field && field.expiresAt > now) merged[key] = field.value;
  }
  return merged as PlayerState;
}

function confirms(key: keyof PlayerState, server: unknown, expected: unknown) {
  if (key === 'position') return Math.abs((server as number) - (expected as number)) < 2;
  if (key === 'volume') return Math.abs((server as number) - (expected as number)) <= 1;
  return server === expected;
}

/**
 * Remove as alterações que o servidor já confirmou ou que expiraram. Se a
 * música mudou, descarta tudo: o estado novo do servidor vale.
 */
export function reconcile(
  pending: Pending,
  previous: PlayerState | null,
  server: PlayerState,
  now: number,
): Pending {
  if (server.status !== 'online' || previous?.track?.videoId !== server.track?.videoId) {
    return {};
  }
  const next: Pending = {};
  for (const [k, field] of Object.entries(pending)) {
    const key = k as keyof PlayerState;
    if (!field || field.expiresAt <= now) continue;
    if (confirms(key, server[key], field.value)) continue;
    (next as Record<string, unknown>)[key] = field;
  }
  return next;
}
