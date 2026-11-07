# Space Drums

Bateria eletrônica com detecção de golpes no próprio microcontrolador (projeto da disciplina TecWeb II).
Um ESP32-C3 lê um acelerômetro MPU-6500, identifica os golpes e envia os eventos por USB serial;
o app em React recebe esses eventos e toca as amostras de áudio com baixa latência.

Não há backend: a autenticação é simulada e as preferências ficam no `localStorage`.

## Stack

- Vite + React 19 + TypeScript
- Tailwind CSS v4 + componentes estilo shadcn (`src/shared/ui`)
- React Router DOM (rotas + guard fake via `localStorage`)
- Web Serial API (Chrome/Edge no desktop) + transporte mock para desenvolvimento
- Web Audio API (uma única `AudioContext`, agendamento por timestamp)
- Lucide React (ícones)

## Como rodar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # valida tsc + gera dist/
npm run preview  # serve o build
npm run lint     # oxlint
```

Qualquer login/cadastro libera o acesso (mock: grava `sd-token` no `localStorage`).

### Conectando a placa

1. Grave o sketch `firmware/SpaceDrum/SpaceDrum.ino` na Arduino IDE com **USB CDC On Boot = Enabled**
   (obrigatório no ESP32-C3 Super Mini).
2. Feche o Serial Monitor da Arduino IDE — a porta é exclusiva.
3. No painel **Connect**, escolha **USB Serial** e clique em *Conectar* no slot desejado.
   A porta é filtrada pelo VID da Espressif (`0x303A`).
4. Sem placa, use o modo **Demo**: o firmware é simulado no navegador com o mesmo protocolo.
   O raio em cada slot simula um golpe.

Web Serial exige Chromium no desktop e página em `localhost` ou HTTPS; o painel avisa quando
o navegador não suporta.

## Firmware

`firmware/SpaceDrum/SpaceDrum.ino` — um sketch Arduino para ESP32-C3 + MPU-6500:

- driver direto dos registradores no barramento I2C (`0x68`), sem biblioteca;
- acelerômetro em **±8 g** (4096 LSB/g), porque ±2 g saturava os golpes;
- detecção no dispositivo: gravidade como vetor EMA, jerk gate, pico em janela de 120 ms,
  refratário de 45 ms e timestamp interpolado;
- calibração não bloqueante (`CAL`) que adota a pose atual como referência de gravidade;
- protocolo de linhas terminadas em `\n`, com comandos `PING`, `HELLO`, `CFG`, `CAL` e `STAT?`.

Circuito, ligações e detalhes do protocolo: [HELP.md](HELP.md).

## Rotas

| Rota         | Tela                                            |
| ------------ | ----------------------------------------------- |
| `/login`     | Entrar (apelido/email + senha)                  |
| `/register`  | Crie sua conta (apelido + email + senha mín 8)  |
| `/dashboard` | Shell + painel lateral trocável                 |

`/dashboard` é protegida por `RequireAuth` — sem token redireciona para `/login`.

## Dashboard

Shell único (`DashboardLayout`) com 3 painéis no lado direito, trocados pelos ícones do topo:

- **Connect** (`components/connect`) — 3 slots (baqueta esquerda, direita e pedal), modo USB/Demo,
  status do handshake (firmware, IMU, escala, RTT, sincronismo de clock), calibração e log de
  diagnóstico das linhas seriais.
- **Sample** (`components/sample`) — sample por peça, sliders de Volume, Threshold, Pitch e Panning,
  botão de ouvir e restaurar padrões. O **Threshold** é invertido em relação ao firmware
  (slider alto = mais sensível): `thr_g = 3,0 − (slider/100)×2,5`. Os ajustes são persistidos
  por peça em `localStorage`.
- **Metronome** (`components/metronome`) — 4/4, BPM (padrão 90), play com clique no downbeat,
  +/- e reset, com agendamento por look-ahead no `AudioContext`.

No palco central, a bateria é clicável: escolher uma peça pelo hotspot toca o sample correspondente
e define qual peça o próximo golpe físico vai disparar. O botão **Recalibrar Posição** envia `CAL`
a todos os dispositivos conectados.

Um golpe recebido (`HIT d=... v=... t=...`) é convertido do relógio do dispositivo para
`performance.now()`, compensando a latência de saída do áudio.

## Estrutura

```
firmware/
  SpaceDrum/           # sketch Arduino: driver do MPU-6500, detector e protocolo
scripts/
  gen-samples.mjs      # gera as amostras sintéticas de public/samples/
public/
  samples/             # WAVs usados pelo audio engine
src/
  app/                 # router
  pages/               # Login, Register, Dashboard
  components/
    auth/              # layout, forms, useFakeAuth
    dashboard/         # layout, TopBar, DrumKitView
    connect/           # painel de dispositivos
    sample/            # painel de samples e ajustes por peça
    metronome/         # painel + useMetronome
  hardware/            # protocolo, DeviceSession, sincronismo de clock, transportes (webSerial, mock)
  audio/               # AudioContext, engine, banco de amostras e hooks de playback
  settings/            # peças, preferências por peça e persistência
  shared/              # ui (button, input, card, select) e lib (cn)
  mocks/               # slots de dispositivo e nomes de kit
  assets/              # bateria.png
```

## Amostras

`src/audio/samples.ts` descreve as 8 amostras de `public/samples/` (duas de kick, duas de snare,
duas de hi-hat, crash e tom). Elas são sintéticas e podem ser regeradas com:

```bash
node scripts/gen-samples.mjs
```

Para usar gravações reais, basta substituir os `.wav` e atualizar os rótulos em `src/audio/samples.ts`.

## Limitações conhecidas

- Autenticação e persistência de usuário são simuladas; não há backend.
- Um dispositivo toca a **peça selecionada** no seletor — ainda não existe roteamento peça ↔ dispositivo.
- O Threshold é configurado por peça, mas hoje é enviado a todas as placas conectadas.
- O seletor de **Kit** ainda é decorativo: não altera os samples por peça.
- Web Serial só funciona em Chromium no desktop, em `localhost` ou HTTPS.
- Os timestamps do firmware são `uint32` em µs (volta a cada ~71 min); o host desembrulha.
- As amostras são sintéticas e a latência ainda será medida em hardware real.

## Próximos passos

- [ ] Roteamento peça ↔ dispositivo (duas baquetas e pedal independentes)
- [ ] Kits funcionais (conjunto de samples por kit)
- [ ] Validar latência e drift de clock em sessões longas no hardware real
- [ ] Testes automatizados do protocolo, da sessão e do firmware
- [ ] Upload de `.wav` e presets por usuário
- [ ] Auth real + backend
