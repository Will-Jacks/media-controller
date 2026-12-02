import { TOKEN_QUERY_PARAM } from '@ytm-remote/shared';
import qrcode from 'qrcode-terminal';

import { buildApp } from './app.js';
import { LocalStore, readOptions } from './config.js';
import { getLocalAddresses, isTailscale } from './network.js';
import { ExtensionAdapter } from './player/extensionAdapter.js';
import { PearAdapter } from './player/pearAdapter.js';
import type { PlayerAdapter } from './player/playerAdapter.js';
import { StatePoller } from './poller.js';

const options = readOptions();
const store = new LocalStore(options.dataDir);

if (process.argv.includes('--new-token')) {
  store.rotateClientToken();
  console.log('Token do celular renovado. Escaneie o novo QR code.');
}

let adapter: PlayerAdapter;
let extension: ExtensionAdapter | undefined;
if (options.player === 'pear') {
  adapter = new PearAdapter({
    baseUrl: options.pearUrl,
    tokenStore: store.pearTokenStore(),
    onAuthRequest: () =>
      console.log(
        '\n🔐 Pedindo autorização ao pear-desktop: clique em "Permitir" na janela que abriu no PC.\n',
      ),
  });
} else {
  extension = new ExtensionAdapter({
    // Estado novo da aba: repassa ao celular sem esperar o próximo ciclo.
    onStateUpdate: () => void poller.refresh(),
  });
  adapter = extension;
}

const poller = new StatePoller(adapter, { intervalMs: options.pollIntervalMs });
let lastStatus: string | undefined;
poller.on('state', (state) => {
  if (state.status === lastStatus) return;
  lastStatus = state.status;
  const name = options.player === 'pear' ? 'pear-desktop' : 'YouTube Music (extensão)';
  console.log(
    state.status === 'online'
      ? `🎵 ${name} conectado`
      : options.player === 'pear'
        ? `⏸  pear-desktop offline: tentando reconectar em ${options.pearUrl}`
        : '⏸  YouTube Music offline: abra music.youtube.com no Chrome com a extensão instalada',
  );
});
poller.on('failure', (err) => console.warn(`⚠️  ${err.message}`));

const app = await buildApp({
  adapter,
  poller,
  getClientToken: () => store.clientToken,
  webDist: options.webDist,
  extension,
});

try {
  await app.listen({ host: options.host, port: options.port });
} catch (err) {
  console.error(
    `Não foi possível abrir a porta ${options.port}:`,
    (err as Error).message,
  );
  process.exit(1);
}

poller.start();
printPairingInfo();

function printPairingInfo() {
  const addresses = getLocalAddresses();
  const url = (ip: string) =>
    `http://${ip}:${options.publicPort}/?${TOKEN_QUERY_PARAM}=${encodeURIComponent(store.clientToken)}`;

  console.log('\nYTM Remote rodando');
  console.log(`  servidor: ${options.host}:${options.port}`);
  console.log(
    `  player:   ${options.player === 'pear' ? `pear-desktop (${options.pearUrl})` : 'extensão do navegador'}`,
  );
  console.log(`  dados:    ${store.path}`);

  const main = addresses[0];
  if (!main) {
    console.log('\nNenhum IP de rede encontrado. O PC está conectado ao Wi-Fi/cabo?');
    return;
  }

  console.log(
    `\nAbra no iPhone (mesma rede Wi-Fi), IP ${main.address} (${main.iface}):\n`,
  );
  qrcode.generate(url(main.address), { small: true }, (qr) => console.log(qr));
  console.log(`  ${url(main.address)}\n`);

  const others = addresses.slice(1);
  if (others.length) {
    console.log('Outros endereços desta máquina:');
    for (const a of others) {
      const label = isTailscale(a.address) ? ' (Tailscale)' : '';
      console.log(`  ${a.iface}${label}: ${url(a.address)}`);
    }
    console.log('');
  }
  console.log(
    '⚠️  Não exponha esta porta à internet. Para acesso fora de casa, use o Tailscale.\n',
  );
}

const shutdown = async () => {
  poller.stop();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
