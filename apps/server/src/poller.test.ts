import { OFFLINE_STATE } from '@ytm-remote/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerOfflineError } from './player/playerAdapter.js';
import { StatePoller } from './poller.js';
import { fakeAdapter, ONLINE_STATE } from './testing.js';

describe('StatePoller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('emite state só quando algo muda', async () => {
    const adapter = fakeAdapter();
    const poller = new StatePoller(adapter, { intervalMs: 1000 });
    const onState = vi.fn();
    poller.on('state', onState);

    poller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(onState).toHaveBeenCalledTimes(1);
    expect(poller.state).toEqual(ONLINE_STATE);

    // Mesmo estado: nada é emitido.
    await vi.advanceTimersByTimeAsync(3000);
    expect(adapter.getState).toHaveBeenCalledTimes(4);
    expect(onState).toHaveBeenCalledTimes(1);

    // A posição avançou: emite de novo.
    adapter.getState.mockResolvedValue({ ...ONLINE_STATE, position: 11 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(onState).toHaveBeenCalledTimes(2);
    expect(onState).toHaveBeenLastCalledWith({ ...ONLINE_STATE, position: 11 });
    poller.stop();
  });

  it('vira offline quando o player some e volta sozinho com backoff', async () => {
    const adapter = fakeAdapter();
    const poller = new StatePoller(adapter, {
      intervalMs: 1000,
      maxOfflineIntervalMs: 4000,
    });
    const states: string[] = [];
    const onError = vi.fn();
    poller.on('state', (s) => states.push(s.status));
    poller.on('failure', onError);

    poller.start();
    await vi.advanceTimersByTimeAsync(0);

    adapter.getState.mockRejectedValue(new PlayerOfflineError());
    await vi.advanceTimersByTimeAsync(1000); // falha 1 → espera 1 s
    expect(poller.state).toEqual(OFFLINE_STATE);

    const before = adapter.getState.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000); // falha 2 → espera 2 s
    await vi.advanceTimersByTimeAsync(2000); // falha 3 → espera 4 s
    await vi.advanceTimersByTimeAsync(4000); // falha 4 → espera 4 s (teto)
    expect(adapter.getState.mock.calls.length - before).toBe(3);
    // O mesmo erro é reportado uma única vez.
    expect(onError).toHaveBeenCalledTimes(1);

    adapter.getState.mockResolvedValue(ONLINE_STATE);
    await vi.advanceTimersByTimeAsync(4000);
    expect(poller.state.status).toBe('online');
    expect(states).toEqual(['online', 'offline', 'online']);
    poller.stop();
  });

  it('refresh() reaproveita uma consulta em andamento', async () => {
    const adapter = fakeAdapter();
    const poller = new StatePoller(adapter);
    await Promise.all([poller.refresh(), poller.refresh(), poller.refresh()]);
    expect(adapter.getState).toHaveBeenCalledTimes(1);
  });
});
