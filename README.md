# YTM Remote

Controle remoto para o YouTube Music que roda no seu computador, usado pelo iPhone na mesma
rede Wi-Fi. O app do iPhone é um PWA (instalado pelo Safari), então não precisa de conta de
desenvolvedor da Apple nem da App Store.

```
iPhone (PWA) ⇄ WebSocket ⇄ servidor Node (PC) ⇄ WebSocket local ⇄ extensão do Chrome ⇄ aba do music.youtube.com
```

- **Extensão do Chrome** (`apps/extension`): controla o YouTube Music aberto no seu navegador
  de sempre, já logado. Nenhum app de terceiros tem acesso à sua conta Google.
- **Servidor Node** (`apps/server`): serve o PWA, abre um WebSocket para o celular, repassa os
  comandos ao player e envia ao celular o estado só quando algo muda. A comunicação com o
  player fica isolada em `apps/server/src/player/` (interface `PlayerAdapter`).
- **PWA** (`apps/web`): a interface do controle remoto.

Como alternativa à extensão, o servidor também funciona com o
[pear-desktop](#alternativa-pear-desktop), um app desktop não oficial do YouTube Music.

Funções: play/pause, anterior/próxima, capa/título/artista, barra de progresso com seek,
volume, curtir e indicador de conexão com reconexão automática.

## Requisitos

- Node.js 20 ou mais novo
- Google Chrome 116 ou mais novo (Edge e Brave também servem)
- iPhone e PC na mesma rede Wi-Fi

## 1. Instalar o projeto

No terminal (PowerShell no Windows), dentro da pasta do projeto:

```bash
npm install
```

```bash
npm run build
```

## 2. Instalar a extensão no Chrome

Você só faz isso uma vez. A extensão não está na Chrome Web Store, então ela é instalada a
partir da pasta do projeto, no "modo do desenvolvedor" do Chrome.

1. No Chrome, digite `chrome://extensions` na barra de endereço e aperte Enter.
2. No canto superior direito, ligue a chave **Modo do desenvolvedor** (_Developer mode_).
3. Clique em **Carregar sem compactação** (_Load unpacked_), que aparece no canto superior
   esquerdo.
4. Escolha a pasta **`apps\extension`** dentro do projeto (por exemplo,
   `C:\Users\voce\Documents\apps\media-controller\apps\extension`) e clique em
   **Selecionar pasta**.
5. O card **YTM Remote** aparece na lista. Para deixar o ícone sempre visível, clique no ícone
   de quebra-cabeça 🧩 ao lado da barra de endereço e no alfinete 📌 do **YTM Remote**.

No Edge o caminho é `edge://extensions` (**Modo de desenvolvedor**, no menu à esquerda), e no
Brave é `brave://extensions`. O resto é igual.

> **Não apague nem mova a pasta do projeto.** O Chrome carrega a extensão direto dela. Se
> você mover a pasta, remova a extensão e carregue de novo.

> **Aviso "Desative extensões no modo de desenvolvedor".** O Chrome pode mostrar esse aviso
> ao abrir. É normal para extensões instaladas assim: clique no **X** para fechar. **Não**
> clique em "Desativar".

**O que a extensão pode acessar:** só páginas de `music.youtube.com` (para ler a música
atual e apertar os botões do player) e a conexão com o servidor no próprio PC
(`127.0.0.1`). Ela não lê outros sites nem envia nada para a internet. O código fica em
`apps/extension`, em JavaScript simples, se quiser conferir.

## 3. Iniciar

1. Rode o servidor:

   ```bash
   npm start
   ```

2. No Chrome, abra [music.youtube.com](https://music.youtube.com) e coloque uma música para
   tocar. **Se a aba já estava aberta antes de instalar a extensão, recarregue-a (F5).**
3. Clique no ícone do YTM Remote na barra do Chrome. O popup deve mostrar **Servidor:
   conectado** e **Abas do YouTube Music: 1**.
4. Na primeira vez, o Windows pergunta se o Node.js pode usar a rede. Marque **Redes
   privadas** e clique em **Permitir**.

O terminal mostra o IP do PC na rede local e um **QR code**:

```
YTM Remote rodando
  servidor: 0.0.0.0:8787
  player:   extensão do navegador
  dados:    /home/voce/.ytm-remote/config.json

Abra no iPhone (mesma rede Wi-Fi), IP 192.168.0.42 (wlan0):

  ██ QR code ██

  http://192.168.0.42:8787/?token=…
```

No dia a dia basta rodar `npm start` e deixar uma aba do YouTube Music aberta no Chrome. O
`npm run build` só precisa ser repetido quando você atualizar o código.

## 4. Instalar no iPhone

1. Abra a **Câmera** do iPhone, aponte para o QR code e toque no link que aparece. Ele abre no
   Safari.
2. Confira se o controle aparece com o indicador **Conectado**.
3. No Safari, toque em **Compartilhar** (o quadrado com a seta) e depois em **Adicionar à Tela
   de Início**.
4. Abra o **YTM Remote** pela Tela de Início. Ele abre em tela cheia, como um app.

> Faça o passo 3 na página aberta pelo QR code. O endereço dela contém o token de
> pareamento, e o iPhone guarda esse endereço no ícone. Se você abrir a página de outro jeito
> e o app pedir pareamento, escaneie o QR code de novo ou cole o link do terminal na tela de
> pareamento.

## Segurança

- Na primeira execução, o servidor gera um token aleatório e o salva em
  `~/.ytm-remote/config.json` (permissão 600). O token continua o mesmo entre reinícios.
- Sem um token válido, o servidor recusa a conexão WebSocket do celular.
- A conexão da extensão (`/extension`) só é aceita se vier do próprio PC **e** de uma
  extensão de navegador. Outros aparelhos da rede e sites abertos no navegador não conseguem
  se passar por ela.
- Para gerar um token novo (por exemplo, se alguém tiver visto o QR code), rode:

  ```bash
  npm run pair:reset
  ```

  Os aparelhos pareados antes são desconectados e precisam escanear o novo QR code.

- O servidor escuta em `0.0.0.0` para o celular alcançá-lo na rede local. **Nunca** exponha a
  porta à internet (redirecionamento de porta no roteador, DMZ etc.). A conexão é HTTP sem
  criptografia e foi feita para uma rede de confiança.

### Acesso fora de casa: Tailscale

Para usar o controle fora da rede de casa (por exemplo, no 4G), use o
[Tailscale](https://tailscale.com/) em vez de abrir portas no roteador:

1. Instale o Tailscale no PC e no iPhone e entre com a mesma conta nos dois.
2. Rode `npm start`. Em **"Outros endereços desta máquina"**, o terminal lista o endereço
   `100.x.y.z` marcado como **(Tailscale)**, com o link completo.
3. Abra esse link no iPhone com o Tailscale ligado. Você pode adicionar à Tela de Início um
   segundo ícone com esse endereço.

O tráfego passa pela rede privada e criptografada do Tailscale, e a porta continua fechada
para a internet.

## Solução de problemas

### O iPhone não abre a página / fica em "Reconectando"

**Firewall do Windows.** Na primeira vez que o Node abre uma porta, o Windows pergunta se deve
permitir o acesso. Marque **Redes privadas** e clique em **Permitir**. Se você negou ou a
janela não apareceu:

- Abra **Segurança do Windows → Firewall e proteção de rede → Permitir um aplicativo pelo
  firewall**, encontre **Node.js JavaScript Runtime** e marque **Particular**.
- Ou, num PowerShell como administrador:

  ```powershell
  New-NetFirewallRule -DisplayName "YTM Remote" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Private
  ```

- Confira se a rede Wi-Fi está marcada como **Privada**, e não **Pública**, em
  **Configurações → Rede e Internet → Wi-Fi → (sua rede)**.

**Firewall do macOS.** Em **Ajustes do Sistema → Rede → Firewall → Opções**, permita conexões
de entrada para o `node`. Se o macOS perguntar "Deseja que o node aceite conexões de rede de
entrada?", clique em **Permitir**.

**Celular e PC em redes diferentes.**

- Confira se o iPhone está no **mesmo Wi-Fi** do PC, e não no 4G/5G ou numa rede de
  convidados. Redes de convidados costumam isolar os aparelhos.
- Roteadores com **isolamento de clientes / AP isolation** ligado impedem a comunicação entre
  aparelhos. Desligue a opção no roteador ou use o Tailscale.
- Se o PC estiver no cabo e o iPhone no Wi-Fi do mesmo roteador, deve funcionar. Se o Wi-Fi
  for de outro roteador ou de um repetidor em modo roteador, talvez não funcione.
- Para testar, abra `http://<ip-do-pc>:8787/healthz` no Safari do iPhone. Se aparecer
  `{"ok":true,...}`, a rede está funcionando.

**O IP do PC mudou.** O roteador pode dar outro IP ao PC depois de um reinício, e o ícone do
iPhone continua apontando para o IP antigo.

- Rode `npm start`, escaneie o novo QR code, remova o ícone antigo e adicione o novo à Tela de
  Início.
- Para evitar que isso se repita, configure no roteador uma **reserva de DHCP** (IP fixo) para
  o PC.

**O terminal mostrou o IP errado.** Se o PC tem várias interfaces (VPN, Docker, máquinas
virtuais), o QR code pode apontar para a interface errada. Use um dos links em **"Outros
endereços desta máquina"**.

### "Player offline"

O servidor está funcionando, mas não recebe notícias do YouTube Music. Clique no ícone do YTM
Remote no Chrome:

- **Abas do YouTube Music: 0**: abra `music.youtube.com`. Se a aba já estava aberta, recarregue
  com F5. Isso também é necessário depois de atualizar ou recarregar a extensão.
- **Servidor: desconectado**: confira se o `npm start` está rodando. Se você mudou a porta do
  servidor (`PORT`), coloque a mesma porta no campo **Porta do servidor** do popup.
- O terminal também avisa: "extensão do navegador não conectada" ou "nenhuma aba do YouTube
  Music aberta".

A extensão reconecta sozinha quando o servidor volta. Não é preciso reiniciar nada.

### Um comando não funciona (ex.: próxima ou curtir)

A extensão aperta os botões da própria página do YouTube Music. Se o Google mudar o layout da
página, algum comando pode parar de funcionar e o celular mostra uma mensagem como _botão
"próxima" não encontrado_. Os seletores ficam em `apps/extension/page-controller.js`.

### Várias abas do YouTube Music abertas

O celular controla a aba que está tocando. Se nenhuma estiver tocando, controla a que você
usou por último.

### O app pede pareamento de novo

O token salvo não é mais aceito, por exemplo depois de `npm run pair:reset` ou se o arquivo
`~/.ytm-remote/config.json` foi apagado. Escaneie o QR code atual.

## Configuração avançada

Variáveis de ambiente do servidor:

| Variável              | Padrão                   | Descrição                              |
| --------------------- | ------------------------ | -------------------------------------- |
| `PORT`                | `8787`                   | Porta do servidor                      |
| `HOST`                | `0.0.0.0`                | Interface onde o servidor escuta       |
| `PLAYER`              | `extension`              | `extension` ou `pear`                  |
| `PEAR_URL`            | `http://127.0.0.1:26538` | Endereço do API Server do pear-desktop |
| `YTM_REMOTE_DATA_DIR` | `~/.ytm-remote`          | Pasta do arquivo de tokens             |
| `POLL_INTERVAL_MS`    | `1000`                   | Intervalo de consulta ao player        |
| `PUBLIC_PORT`         | porta do servidor        | Porta usada no link do QR code         |

No Windows (PowerShell), defina a variável antes do comando:
`$env:PEAR_URL="http://127.0.0.1:26538"; npm start`.

## Alternativa: pear-desktop

Em vez da extensão, o servidor também controla o
[pear-desktop](https://github.com/pear-devs/pear-desktop/releases), um app desktop **não
oficial** do YouTube Music. Nesse caso você faz login na sua conta Google dentro de um app de
terceiros, que passa a ter acesso à sua sessão. Prefira a extensão se isso for um problema.

1. Instale o pear-desktop pela
   [página de releases](https://github.com/pear-devs/pear-desktop/releases) e faça login.
2. No menu **Plugins**, ative **Servidor API [Beta]** (_API Server [Beta]_). No submenu do
   plugin, mantenha a **Porta** `26538` e a **Estratégia de autorização** em **Autorizar na
   primeira solicitação**. Troque o **Nome do anfitrião** para `127.0.0.1`: com o padrão
   `0.0.0.0`, a API do pear-desktop fica acessível a qualquer aparelho da rede.
3. Inicie o servidor no modo pear:

   ```bash
   npm run start:pear
   ```

4. Na primeira vez, o pear-desktop abre a janela **"Pedido de autorização API"**. Clique em
   **Permitir**. O token de acesso fica salvo em `~/.ytm-remote/config.json`. Se você clicar
   em **Negar**, o servidor espera 1 minuto e pede de novo.

Com o pear-desktop, curtir sempre envia "curtir": pelo código do plugin, não dá para saber se
isso desfaz uma curtida existente.

## Desenvolvimento

```bash
npm run dev
```

O comando sobe o servidor (com recarga automática, usando a extensão) e o Vite em `:5173`. O Vite repassa o
WebSocket `/ws` para o servidor, e o QR code aponta para o Vite, então dá para testar no iPhone
com hot reload.

Outros comandos:

| Comando                            | O que faz                                                 |
| ---------------------------------- | --------------------------------------------------------- |
| `npm test`                         | Testes (Vitest): protocolo, adapters, WebSocket, PWA      |
| `npm run lint`                     | ESLint                                                    |
| `npm run format`                   | Prettier                                                  |
| `npm run typecheck`                | Checagem de tipos de todos os pacotes                     |
| `npm run icons -w @ytm-remote/web` | Gera os ícones PNG a partir de `apps/web/public/logo.svg` |

Depois de mudar arquivos da extensão, clique em **↻ Recarregar** no card dela em
`chrome://extensions` e recarregue a aba do YouTube Music.

Estrutura:

```
packages/shared/      protocolos do WebSocket (tipos + schemas zod)
apps/extension/
  manifest.json       extensão Manifest V3
  background.js       service worker: conexão com o servidor
  bridge.js           content script: ponte entre a página e o service worker
  page-controller.js  roda na página: lê o player e executa os comandos
  popup.*             status ao clicar no ícone
apps/server/src/
  player/             PlayerAdapter (interface), ExtensionAdapter e PearAdapter
  poller.ts           consulta periódica, só emite quando o estado muda
  app.ts              Fastify: WebSocket /ws, PWA estático
  config.ts           opções e arquivo de tokens
  index.ts            ponto de entrada, QR code
apps/web/src/
  lib/connection.ts   WebSocket com reconexão e atualização otimista
  components/         interface
```

### Trocar o backend do player

Os backends ficam em `apps/server/src/player/` (`extensionAdapter.ts` e `pearAdapter.ts`). Para
criar outro, implemente a interface `PlayerAdapter` (`play`, `pause`, `togglePlay`, `next`,
`previous`, `seek`, `setVolume`, `toggleLike`, `getState`) e escolha a instância em
`apps/server/src/index.ts`. Se o player estiver inacessível, lance `PlayerOfflineError`.

### Protocolo

Cliente → servidor (`value` é obrigatório em `seek`, em segundos, e em `volume`, de 0 a 100):

```text
{ "type": "command", "action": "togglePlay" | "next" | "previous" | "seek" | "volume" | "like", "value"?: number }
```

Servidor → cliente:

```text
{ "type": "state", "payload": { "status": "online", "track": { … }, "isPlaying": true, "position": 61, "volume": 42, "muted": false, "like": "LIKE" } }
{ "type": "error", "message": "player offline" }
```

O token vai na query ao abrir o WebSocket (`/ws?token=…`). Se o token for inválido, a conexão
é fechada com o código `4401`.
