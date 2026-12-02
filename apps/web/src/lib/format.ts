/** 75 → "1:15", 3725 → "1:02:05". */
export function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * Pede uma capa maior ao CDN do Google, quando a URL tem o sufixo de
 * tamanho (ex.: "=w120-h120-l90-rj").
 */
export function hiResCover(url: string | null, size = 800): string | null {
  if (!url) return null;
  return url.replace(/=w\d+-h\d+([^/]*)$/, `=w${size}-h${size}$1`);
}
