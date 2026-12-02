import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import type { CommandMessage } from '@ytm-remote/shared';

import { RemoteConnection } from './connection';

export function useRemote(token: string) {
  const [connection] = useState(() => new RemoteConnection(token));

  useEffect(() => {
    connection.start();
    return () => connection.stop();
  }, [connection]);

  const snapshot = useSyncExternalStore(connection.subscribe, connection.getSnapshot);
  const send = useCallback((cmd: CommandMessage) => connection.send(cmd), [connection]);

  return { ...snapshot, send };
}

/** Re-renderiza a cada `intervalMs` enquanto `active` for verdadeiro. */
export function useTicker(active: boolean, intervalMs = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs]);
  return now;
}
