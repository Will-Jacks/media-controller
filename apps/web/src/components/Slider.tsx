import { useRef, useState, type CSSProperties } from 'react';

interface SliderProps {
  value: number;
  max: number;
  step?: number;
  disabled?: boolean;
  label: string;
  valueText?: (value: number) => string;
  /** Chamado continuamente durante o arraste. */
  onInput?: (value: number) => void;
  /** Chamado quando o dedo solta (valor final). */
  onCommit: (value: number) => void;
  className?: string;
}

/**
 * Range input estilizado. Enquanto o usuário arrasta, mostra o valor local e
 * ignora as atualizações que chegam do servidor.
 */
export function Slider({
  value,
  max,
  step = 1,
  disabled,
  label,
  valueText,
  onInput,
  onCommit,
  className,
}: SliderProps) {
  const [rawDragValue, setDragValue] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);
  // Desabilitado no meio de um arraste (ex.: player caiu): vale o valor externo.
  const dragValue = disabled ? null : rawDragValue;
  const shown = dragValue ?? value;
  const pct = max > 0 ? Math.min(100, Math.max(0, (shown / max) * 100)) : 0;

  const commit = () => {
    if (dragRef.current === null) return;
    if (!disabled) onCommit(dragRef.current);
    dragRef.current = null;
    setDragValue(null);
  };

  return (
    <input
      type="range"
      className={`slider ${dragValue !== null ? 'is-dragging' : ''} ${className ?? ''}`}
      style={{ '--pct': `${pct}%` } as CSSProperties}
      min={0}
      max={max || 1}
      step={step}
      value={shown}
      disabled={disabled}
      aria-label={label}
      aria-valuetext={valueText?.(shown)}
      onChange={(e) => {
        const v = Number(e.currentTarget.value);
        dragRef.current = v;
        setDragValue(v);
        onInput?.(v);
      }}
      onPointerUp={commit}
      onTouchEnd={commit}
      onKeyUp={commit}
      onBlur={commit}
    />
  );
}
