# Space Drums

Sistema de ajuste de timbres para simulador de bateria (projeto da disciplina TecWeb II).
Frontend mockado das telas de autenticação e dashboard — sem backend por enquanto.

## Stack

- Vite + React 19 + TypeScript
- Tailwind CSS v4 + componentes estilo shadcn (`src/shared/ui`)
- React Router DOM (rotas + guard fake via `localStorage`)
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

## Rotas

| Rota        | Tela                                            |
| ----------- | ----------------------------------------------- |
| `/login`    | Entrar (apelido/email + senha)                  |
| `/register` | Crie sua conta (apelido + email + senha mín 8)  |
| `/dashboard`| Shell + painel lateral trocável                 |

`/dashboard` é protegida por `RequireAuth` — sem token redireciona para `/login`.

## Dashboard

Shell único (`DashboardLayout`) com 3 estados no painel direito, trocados pelos ícones do topo:

- **Connect** (`components/connect`) — conectar baquetas/pedal (mock em memória, bateria escurecida).
- **Sample** (`components/sample`) — selects de kit/peça/sample + sliders Volume, Threshold, Pitch, Panning.
- **Metronome** (`components/metronome`) — dots, 4/4, BPM (default 232), play com beep WebAudio, +/- e reset.

## Estrutura

```
src/
  app/          # router
  pages/        # Login, Register, Dashboard
  components/
    auth/       # layout, forms, useFakeAuth
    dashboard/  # layout, TopBar, DrumKitView
    connect/    # painel de dispositivos
    sample/     # painel + useSampleSettings
    metronome/  # painel + useMetronome
  shared/ui/    # button, input, card, select (shadcn-style)
  shared/lib.ts # cn()
  mocks/        # devices, kits, samples
  assets/       # bateria.png
```

## Mocks

Tudo em `src/mocks/devices.ts`: dispositivos, kits (`Standard`, `Rock`...),
peças (`KICK 1`...), samples (`Kick_Acoustic_01.wav`...) e
`defaultSampleSettings` (volume 75, threshold 75, pitch 0, pan Center).

## Próximos passos

- [ ] Bateria clicável com preview de áudio real
- [ ] WebMIDI/Bluetooth para dispositivos físicos
- [ ] Auth real + persistência das configurações
- [ ] Upload de `.wav` e presets por usuário
