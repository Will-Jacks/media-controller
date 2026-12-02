import type { ConnectionStatus } from '../lib/connection';

interface Props {
  status: ConnectionStatus;
  playerOnline: boolean;
  retryIn: number | null;
}

export function StatusPill({ status, playerOnline, retryIn }: Props) {
  let tone: 'ok' | 'warn' | 'bad';
  let label: string;

  if (status === 'connected') {
    tone = playerOnline ? 'ok' : 'warn';
    label = playerOnline ? 'Conectado' : 'Player offline';
  } else if (status === 'connecting') {
    tone = 'warn';
    label = 'Conectando';
  } else if (status === 'reconnecting') {
    tone = 'bad';
    label = retryIn ? `Reconectando em ${retryIn}s` : 'Reconectando';
  } else {
    tone = 'bad';
    label = 'Não pareado';
  }

  return (
    <span className={`status status-${tone}`} role="status" aria-live="polite">
      <span className="status-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
