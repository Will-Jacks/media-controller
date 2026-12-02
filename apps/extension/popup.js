const $ = (id) => document.getElementById(id);

async function refresh() {
  let status;
  try {
    status = await chrome.runtime.sendMessage({ type: 'status' });
  } catch {
    return;
  }
  if (!status) return;

  $('server').textContent = `${status.serverStatus} (porta ${status.serverPort})`;
  $('server-dot').className =
    'dot ' +
    (status.serverStatus === 'conectado'
      ? 'ok'
      : status.serverStatus === 'conectando'
        ? 'warn'
        : '');
  $('tabs').textContent = String(status.tabCount);
  $('track').textContent = status.track
    ? `${status.track.title} — ${status.track.artist}`
    : '—';

  const error = $('error');
  error.hidden = !status.lastError || status.serverStatus === 'conectado';
  error.textContent = status.lastError ?? '';

  const hint = $('hint');
  if (status.tabCount === 0) {
    hint.hidden = false;
    hint.textContent =
      'Abra music.youtube.com. Se a aba já estava aberta antes de instalar a extensão, recarregue-a (F5).';
  } else if (status.serverStatus !== 'conectado') {
    hint.hidden = false;
    hint.textContent = 'Rode "npm start" na pasta do projeto, no PC.';
  } else {
    hint.hidden = true;
  }

  if (document.activeElement !== $('port')) $('port').value = String(status.serverPort);
}

$('port-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const port = Number($('port').value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return;
  await chrome.storage.local.set({ serverPort: port });
  $('port').blur();
  setTimeout(refresh, 300);
});

refresh();
setInterval(refresh, 1000);
