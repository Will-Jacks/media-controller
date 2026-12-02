// Roda DENTRO da página do YouTube Music ("world": "MAIN" no manifest), para
// poder usar a API interna do player (#movie_player), a mesma que o
// pear-desktop usa. Não tem acesso às APIs do Chrome: conversa com o
// bridge.js por window.postMessage.
(() => {
  const FROM_PAGE = 'ytm-remote:page';
  const TO_PAGE = 'ytm-remote:bridge';
  const REPORT_INTERVAL_MS = 1000;

  // Estados do player do YouTube: 1 = tocando, 2 = pausado, 3 = carregando.
  const PLAYING = 1;
  const BUFFERING = 3;

  const player = () => document.querySelector('#movie_player');
  const playerBar = () => document.querySelector('ytmusic-player-bar');
  const likeRenderer = () =>
    document.querySelector('ytmusic-player-bar #like-button-renderer') ??
    document.querySelector('#like-button-renderer');

  const post = (msg) =>
    window.postMessage({ source: FROM_PAGE, ...msg }, window.location.origin);

  const num = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);

  function largestArtwork(metadata) {
    const art = metadata?.artwork ?? [];
    let best = null;
    let bestSize = -1;
    for (const item of art) {
      const size = Number.parseInt(String(item.sizes ?? '0').split('x')[0], 10) || 0;
      if (size > bestSize) {
        best = item.src;
        bestSize = size;
      }
    }
    return best;
  }

  function likeStatus() {
    const el = likeRenderer();
    if (!el) return null;
    const status = el.likeStatus ?? el.getAttribute('like-status');
    return status === 'LIKE' || status === 'DISLIKE' || status === 'INDIFFERENT'
      ? status
      : null;
  }

  /** Lê o estado atual. `null` se o player ainda não carregou. */
  function readState() {
    const p = player();
    if (!p || typeof p.getPlayerState !== 'function') return null;

    const data = typeof p.getVideoData === 'function' ? p.getVideoData() : null;
    const metadata = navigator.mediaSession?.metadata ?? null;
    const videoId = data?.video_id || null;
    const playerState = p.getPlayerState();
    const duration = Math.max(0, num(p.getDuration?.()));

    const track = videoId
      ? {
          videoId,
          title: metadata?.title || data?.title || '',
          artist: metadata?.artist || data?.author || '',
          album: metadata?.album || null,
          coverUrl: largestArtwork(metadata),
          duration,
        }
      : null;

    return {
      track,
      isPlaying: !!track && (playerState === PLAYING || playerState === BUFFERING),
      position: Math.min(Math.max(0, num(p.getCurrentTime?.())), duration || Infinity),
      volume: Math.min(100, Math.max(0, Math.round(num(p.getVolume?.())))),
      muted: !!p.isMuted?.(),
      like: track ? likeStatus() : null,
    };
  }

  function clickLike() {
    const el = likeRenderer();
    if (!el) return false;
    // Clicar no botão alterna a curtida, igual a quando você clica na página.
    const button =
      el.querySelector('#button-shape-like button') ??
      el.querySelector('.like button') ??
      el.querySelector('.like');
    if (button) {
      button.click();
      return true;
    }
    if (typeof el.updateLikeStatus === 'function') {
      el.updateLikeStatus(likeStatus() === 'LIKE' ? 'INDIFFERENT' : 'LIKE');
      return true;
    }
    return false;
  }

  function clickPlayerBarButton(selector) {
    const button = document.querySelector(`${selector}.ytmusic-player-bar`);
    if (!button) return false;
    button.click();
    return true;
  }

  /** Executa um comando. Devolve uma mensagem de erro, ou null se deu certo. */
  function run(action, value) {
    const p = player();
    if (!p || typeof p.getPlayerState !== 'function')
      return 'o player ainda não carregou';

    switch (action) {
      case 'play':
        p.playVideo();
        return null;
      case 'pause':
        p.pauseVideo();
        return null;
      case 'togglePlay':
        if (p.getPlayerState() === PLAYING || p.getPlayerState() === BUFFERING)
          p.pauseVideo();
        else p.playVideo();
        return null;
      case 'next':
        return clickPlayerBarButton('.next-button')
          ? null
          : 'botão "próxima" não encontrado';
      case 'previous':
        return clickPlayerBarButton('.previous-button')
          ? null
          : 'botão "anterior" não encontrado';
      case 'seek':
        p.seekTo(Math.max(0, num(value)), true);
        return null;
      case 'volume': {
        const volume = Math.min(100, Math.max(0, Math.round(num(value))));
        const bar = playerBar();
        // updateVolume atualiza também o controle de volume da página.
        if (typeof bar?.updateVolume === 'function') bar.updateVolume(volume);
        else p.setVolume(volume);
        if (volume > 0 && p.isMuted?.()) p.unMute();
        return null;
      }
      case 'like':
        return clickLike() ? null : 'botão "gostei" não encontrado';
      default:
        return `comando desconhecido: ${action}`;
    }
  }

  function report() {
    try {
      post({ type: 'state', payload: readState() });
    } catch (err) {
      console.warn('[YTM Remote] erro ao ler o player:', err);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== TO_PAGE) return;
    const { type, id, action, value } = event.data;
    if (type !== 'command') return;

    let error;
    try {
      error = run(action, value);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    post({ type: 'ack', id, ok: error === null, ...(error ? { error } : {}) });
    // Manda o estado logo depois, para o celular atualizar rápido.
    setTimeout(report, 150);
  });

  setInterval(report, REPORT_INTERVAL_MS);
  report();
})();
