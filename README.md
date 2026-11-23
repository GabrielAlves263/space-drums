# Space Drums

Bateria eletrônica com detecção de golpes no próprio microcontrolador (projeto da disciplina TecWeb II).
Um ESP32-C3 lê um acelerômetro MPU-6500, identifica os golpes e envia os eventos por USB serial;
o app em React recebe esses eventos e toca as amostras de áudio com baixa latência.

O backend (`server/`, Node + Fastify + PostgreSQL) cuida de contas, ajustes por usuário, kits e samples
enviados. É só uma camada de persistência: o app continua tocando **sem servidor e sem login**
(modo Demo/convidado), com o `localStorage` como cache.

## Backend (`server/`)

Requisitos e contrato da API: `docs/backend-requirements.md`.

```bash
# API + Postgres (porta 3333; Swagger em http://localhost:3333/docs)
docker compose up --build

# Front (outro terminal). O .env.development já aponta para http://localhost:3333/api/v1
npm run dev
```

- Abra o front e a API sempre por `localhost` (nunca misture com `127.0.0.1`), senão o cookie de sessão não é enviado.
- O seed cria os 11 samples e os 4 kits do sistema, e o admin (`SEED_ADMIN_*` em `server/.env.example`; senha padrão `troque-esta-senha`).
- Desenvolvimento sem Docker para a API: `cd server && cp .env.example .env && npm install && npx prisma migrate deploy && npm run seed && npm run dev` (precisa de um Postgres; `docker compose up db` serve).
- Testes de integração (Postgres em `localhost:5432`, banco `spacedrums_test` criado sozinho): `cd server && npm test`.
- Sem `VITE_API_URL` o front funciona como antes: tudo local, sem login.

## Stack

- Vite + React 19 + TypeScript
- Tailwind CSS v4 + componentes estilo shadcn (`src/shared/ui`)
- React Router DOM (rotas + guard fake via `localStorage`)
- Web Serial API (Chrome/Edge no desktop) + transporte mock para desenvolvimento
- Web Audio API (uma única `AudioContext`, agendamento por timestamp)
- MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`) rodando no navegador para a câmera
- Lucide React (ícones)

## Como rodar

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # valida tsc + gera dist/
npm run preview  # serve o build
npm run lint     # oxlint
npm test         # vitest (mapeamento, zonas da câmera, módulo de câmera)
```

Para usar a câmera, baixe uma vez o modelo e o WASM (veja [Câmera](#câmera-modo-c)):
`npm run camera:assets:first-run`.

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
- calibração não bloqueante (`CAL`) que adota a pose atual como referência de gravidade,
  zera o yaw e grava o bias do giroscópio;
- orientação estimada no firmware: `yaw` integra a componente do giroscópio no eixo vertical
  e `pitch` é a inclinação do eixo da baqueta; ambos vão no `HIT` e podem ser lidos com `ORI?`;
- protocolo de linhas terminadas em `\n`, com comandos `PING`, `HELLO`, `CFG`, `CAL`, `ORI?` e `STAT?`.

Circuito, ligações e detalhes do protocolo: [HELP.md](HELP.md).

## Rotas

| Rota         | Tela                                            |
| ------------ | ----------------------------------------------- |
| `/login`     | Entrar (apelido/email + senha)                  |
| `/register`  | Crie sua conta (apelido + email + senha mín 8)  |
| `/dashboard` | Shell + painel lateral trocável                 |
| `/camera-demo` | Teste isolado da câmera (protegida)          |

`/dashboard` é protegida por `RequireAuth` — sem token redireciona para `/login`.

## Dashboard

Shell único (`DashboardLayout`) com 5 painéis no lado direito, trocados pelos ícones do topo:

- **Connect** (`components/connect`) — 3 slots (baqueta esquerda, direita e pedal), modo USB/Demo,
  status do handshake (firmware, IMU, escala, RTT, sincronismo de clock), calibração e log de
  diagnóstico das linhas seriais.
- **Sample** (`components/sample`) — sample por peça, sliders de Volume, Threshold, Pitch e Panning,
  botão de ouvir e restaurar padrões. O **Threshold** é invertido em relação ao firmware
  (slider alto = mais sensível): `thr_g = 3,0 − (slider/100)×2,5`. Os ajustes são persistidos
  por peça em `localStorage`.
- **Metronome** (`components/metronome`) — 4/4, BPM (padrão 90), play com clique no downbeat,
  +/- e reset, com agendamento por look-ahead no `AudioContext`.
- **Mapeamento** (`components/mapping` + `src/mapping`) — escolhe como o golpe vira peça
  (`selected`, `yaw` ou `camera`), envia `CAL` para “centralizar na caixa”, mostra yaw/pitch ao vivo
  e os setores angulares; no modo Demo, simula golpes no centro de cada setor.

No palco central, a bateria é clicável: escolher uma peça pelo hotspot toca o sample correspondente
e define a peça de fallback. O flash do golpe segue a peça **identificada** pelo mapeamento.
O botão **Recalibrar Posição** envia `CAL` a todos os dispositivos conectados.

Um golpe recebido (`HIT d=... v=... t=... yaw=... pitch=...`) é convertido do relógio do
dispositivo para `performance.now()`, compensando a latência de saída do áudio.

### Mapeamento por orientação (modo A, temporário)

O app escolhe a peça de cada golpe por uma fonte de mapeamento: a peça selecionada, o **yaw** da
baqueta (temporário) ou a **câmera**:

| Fonte | Como decide |
|---|---|
| `selected` | Sempre a peça do seletor (comportamento antigo, padrão). |
| `yaw` | Setores angulares: crash `[-180,-60)`, hi-hat `[-60,-20)`, caixa `[-20,20)`, tom `[20,80)`, ride `[80,180)`. O pedal sempre toca bumbo. |
| `camera` | Zonas relativas ao corpo, vistas pela webcam (ajustáveis no painel Câmera). Sem câmera ligada, cai na peça selecionada. |

Fluxo de teste: painel **Conectar** → modo **Demo** → conectar uma baqueta → painel
**Mapeamento** → fonte **Orientação (A)** → **Centralizar na caixa** → usar os botões
“simular golpes”. No hardware, **aponte as duas baquetas para a caixa e pare antes de clicar**:
o `CAL` começa no clique, usa um bloco de 300 ms para confirmar que o sinal está estável e só
então coleta 1 s de amostras. O critério é a **estabilidade** (desvio-padrão e diferença entre
as metades da janela), não o valor absoluto — assim um bias grande do giroscópio não impede a
calibração. Se houver movimento, o painel mostra `ERR cal moving` e a referência anterior é
mantida.

O yaw é a **taxa de azimute do eixo da baqueta**, não a componente bruta do giroscópio na
vertical: com a baqueta inclinada, girar o punho em torno dela (roll) não muda mais o yaw.
Com a baqueta parada, o firmware **congela o yaw** e reajusta o bias lentamente (zero-rate
update, τ ≈ 2 s), então o valor não fica andando sozinho. O `ORI` inclui `still=1` nesse estado.

O yaw **deriva** com o tempo (é a mesma limitação do projeto de referência): recalibre a cada
2–3 min. O modo A existe para validar a integração e a experiência; o modo C substitui apenas a
fonte de mapeamento, sem refazer o resto.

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
  mapping/             # fonte de mapeamento, setores de yaw, classificação e persistência
  settings/            # peças, preferências por peça e persistência
  shared/              # ui (button, input, card, select) e lib (cn)
  mocks/               # slots de dispositivo e nomes de kit
  assets/              # bateria.png
```

## Amostras

`src/audio/samples.ts` descreve as 9 amostras de `public/samples/` (duas de kick, duas de snare,
duas de hi-hat, crash, ride e tom). Elas são sintéticas e podem ser regeradas com:

```bash
node scripts/gen-samples.mjs
```

Para usar gravações reais, basta substituir os `.wav` e atualizar os rótulos em `src/audio/samples.ts`.

## Limitações conhecidas

- A sessão é um JWT simples (7 dias) em cookie `httpOnly`, sem refresh nem revogação no servidor; trocar `JWT_SECRET` invalida todas.
- O deploy previsto é só local (`localhost`). Fora dele, revisar `COOKIE_SECURE`, `CORS_ORIGINS` e o `SameSite` do cookie.
- Ao entrar numa conta, os kits criados no modo convidado (localStorage) não migram para o servidor; os ajustes por peça migram só se a conta for nova.
- O modo `yaw` (A) sofre **gyro drift**: funciona por poucos minutos e exige recalibração.
  Ele é temporário até o módulo de câmera (C) entrar.
- Os valores iniciais das zonas da câmera (`DEFAULT_CAMERA_ZONES`) são estimativas: calibre com baquetas reais pelos sliders do painel Câmera e copie os valores de volta para o código.
- A divisão tom/ride do yaw (`[20,80)`/`[80,180)`) é só uma sugestão inicial; o yaw sofre drift.
- O `dxSide` das zonas da câmera é simétrico: o hi-hat encolhe junto com o tom.
- O Threshold é configurado por peça, mas hoje é enviado a todas as placas conectadas.
- Web Serial só funciona em Chromium no desktop, em `localhost` ou HTTPS.
- Os timestamps do firmware são `uint32` em µs (volta a cada ~71 min); o host desembrulha.
- As amostras são sintéticas e a latência ainda será medida em hardware real.

## Próximos passos

- [ ] Implementar o módulo de câmera (`docs/camera-integration.md`) e a fonte `camera`
- [ ] Aposentar o modo `yaw` quando a câmera estiver validada
- [ ] Roteamento peça ↔ dispositivo (duas baquetas e pedal independentes)
- [x] Kits funcionais (conjunto de samples por kit)
- [ ] Validar latência e drift de clock em sessões longas no hardware real
- [ ] Testes automatizados do protocolo, da sessão, do classificador e do firmware
- [x] Upload de `.wav` e presets por usuário
- [x] Auth real + backend
- [ ] Gravação e histórico de sessões/golpes (`docs/backend-requirements.md`, seção 12)

## Câmera (modo C)

A câmera descobre **onde estão suas mãos** para o app decidir **qual peça cada golpe toca**. O IMU
continua sendo quem detecta o golpe e a força (rápido e preciso); a câmera só responde "onde?",
sem o drift do yaw.

1. `npm run camera:assets:first-run` (uma vez; baixa o modelo, copia o WASM, grava o checksum no lock).
2. `npm run dev`, abra o painel **Câmera** (ícone de câmera) e clique em *Ligar câmera*.
3. Em **Mapeamento**, escolha a fonte **Câmera (C)**.
4. Fique de frente, tronco e braços enquadrados (1,5–2,5 m), câmera parada, luz na frente.

Zonas (relativas ao peito, em larguras de ombro): hi-hat à esquerda, caixa no centro (a maior),
tom à direita; acima da linha alta, **crash** à esquerda e **ride** à direita. O bumbo vem do pedal.
Os sliders do painel Câmera ajustam, ao vivo e com persistência, a largura do snare (`dxSide`), a
altura da linha crash/ride (`dyHigh`) e a compensação da ponta da baqueta (`stickOffsetY`). Detalhes e decisões em
[`src/camera/README.md`](src/camera/README.md) e [`docs/camera-integration.md`](docs/camera-integration.md).
Nenhum frame é gravado ou enviado: o processamento é local.
