// Ponte entre a página (page-controller.js) e o service worker da extensão
// (background.js). Roda no "mundo isolado" do content script, que tem acesso
// a chrome.runtime mas não às variáveis da página.
(() => {
  const FROM_PAGE = 'ytm-remote:page';
  const TO_PAGE = 'ytm-remote:bridge';

  let port = null;
  let dead = false;

  function connect() {
    if (dead) return;
    try {
      port = chrome.runtime.connect({ name: 'ytm-remote' });
    } catch {
      // A extensão foi recarregada ou removida: recarregue a aba.
      dead = true;
      return;
    }
    port.onMessage.addListener((msg) => {
      window.postMessage({ source: TO_PAGE, ...msg }, window.location.origin);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      // O Chrome pode reiniciar o service worker; reconecta em seguida.
      setTimeout(connect, 1000);
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== FROM_PAGE) return;
    const msg = { ...event.data };
    delete msg.source;
    try {
      port?.postMessage(msg);
    } catch {
      port = null;
    }
  });

  connect();
})();
