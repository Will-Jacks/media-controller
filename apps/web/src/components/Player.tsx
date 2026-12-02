import { useEffect, useRef, useState } from 'react';

import { formatTime, hiResCover } from '../lib/format';
import { useRemote, useTicker } from '../lib/useRemote';
import {
  HeartIcon,
  MusicIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  VolumeHighIcon,
  VolumeLowIcon,
} from './icons';
import { Slider } from './Slider';
import { StatusPill } from './StatusPill';

const VOLUME_THROTTLE_MS = 120;

export function Player({
  token,
  onUnauthorized,
}: {
  token: string;
  onUnauthorized: () => void;
}) {
  const { status, state, positionAt, error, retryInSeconds, send } = useRemote(token);

  useEffect(() => {
    if (status === 'unauthorized') onUnauthorized();
  }, [status, onUnauthorized]);

  const toast = useToast(error);
  const sendVolume = useThrottle(
    (value: number) => send({ type: 'command', action: 'volume', value }),
    VOLUME_THROTTLE_MS,
  );

  const connected = status === 'connected';
  const online = connected && state?.status === 'online';
  const track = online ? state.track : null;
  const hasTrack = !!track;
  const isPlaying = online && !!state.isPlaying;
  const duration = track?.duration ?? 0;

  // Interpola a posição entre as atualizações do servidor (que vêm a cada ~1 s).
  const now = useTicker(isPlaying && hasTrack);
  const basePosition = state?.position ?? 0;
  const position = isPlaying
    ? Math.min(duration, basePosition + Math.max(0, now - positionAt) / 1000)
    : basePosition;

  const cover = hiResCover(track?.coverUrl ?? null);
  const liked = state?.like === 'LIKE';

  return (
    <div className="app">
      {cover && (
        <div className="backdrop" style={{ backgroundImage: `url("${cover}")` }} />
      )}

      <header className="topbar">
        <span className="brand">YTM Remote</span>
        <StatusPill
          status={status}
          playerOnline={state?.status === 'online'}
          retryIn={retryInSeconds}
        />
      </header>

      <main className="stage">
        <div className={`artwork ${isPlaying ? 'is-playing' : ''}`}>
          {cover ? (
            <img src={cover} alt="" draggable={false} />
          ) : (
            <div className="artwork-empty">
              <MusicIcon />
            </div>
          )}
          {connected && state?.status === 'offline' && (
            <div className="artwork-overlay">
              <strong>Player offline</strong>
              <span>Abra o pear-desktop no PC. A conexão volta sozinha.</span>
            </div>
          )}
          {!connected && (
            <div className="artwork-overlay">
              <strong>
                {status === 'connecting' ? 'Conectando…' : 'Sem conexão com o PC'}
              </strong>
              <span>
                Confira se o servidor está rodando e se o iPhone está no mesmo Wi-Fi.
              </span>
            </div>
          )}
        </div>

        <div className="meta">
          <div className="meta-text">
            <h1 className="title">{track?.title ?? (online ? 'Nada tocando' : '—')}</h1>
            <p className="artist">
              {track ? [track.artist, track.album].filter(Boolean).join(' · ') : ' '}
            </p>
          </div>
          <button
            type="button"
            className={`icon-button like ${liked ? 'is-active' : ''}`}
            aria-label={liked ? 'Remover curtida' : 'Curtir'}
            aria-pressed={liked}
            disabled={!hasTrack}
            onClick={() => send({ type: 'command', action: 'like' })}
          >
            <HeartIcon filled={liked} />
          </button>
        </div>
      </main>

      <section className="controls" aria-label="Controles">
        <div className="progress">
          <Slider
            label="Posição na música"
            value={position}
            max={duration}
            step={1}
            disabled={!hasTrack || duration <= 0}
            valueText={(v) => `${formatTime(v)} de ${formatTime(duration)}`}
            onCommit={(value) => send({ type: 'command', action: 'seek', value })}
          />
          <div className="times">
            <span>{formatTime(position)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <div className="transport">
          <button
            type="button"
            className="icon-button skip"
            aria-label="Anterior"
            disabled={!online}
            onClick={() => send({ type: 'command', action: 'previous' })}
          >
            <PreviousIcon />
          </button>
          <button
            type="button"
            className="play-button"
            aria-label={isPlaying ? 'Pausar' : 'Tocar'}
            disabled={!online}
            onClick={() => send({ type: 'command', action: 'togglePlay' })}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            className="icon-button skip"
            aria-label="Próxima"
            disabled={!online}
            onClick={() => send({ type: 'command', action: 'next' })}
          >
            <NextIcon />
          </button>
        </div>

        <div className="volume">
          <VolumeLowIcon className="volume-icon" />
          <Slider
            label="Volume"
            value={state?.volume ?? 0}
            max={100}
            disabled={!online}
            valueText={(v) => `${Math.round(v)}%`}
            onInput={sendVolume}
            onCommit={(value) => send({ type: 'command', action: 'volume', value })}
          />
          <VolumeHighIcon className="volume-icon" />
        </div>
      </section>

      <div
        className={`toast ${toast ? 'is-visible' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toast}
      </div>
    </div>
  );
}

/** Mostra a mensagem de erro por alguns segundos. */
function useToast(error: { id: number; message: string } | null) {
  const [dismissedId, setDismissedId] = useState(0);
  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setDismissedId(error.id), 3000);
    return () => clearTimeout(id);
  }, [error]);
  return error && error.id !== dismissedId ? error.message : null;
}

/** Limita a frequência de chamadas (garante a última via onCommit do slider). */
function useThrottle<T>(fn: (value: T) => void, ms: number) {
  const last = useRef(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  return (value: T) => {
    const now = Date.now();
    if (now - last.current < ms) return;
    last.current = now;
    fnRef.current(value);
  };
}
