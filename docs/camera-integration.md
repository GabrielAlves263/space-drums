# Integração do módulo de câmera — SpaceDrum

**Versão:** 1.0
**Data:** 2026-11-07
**Público:** responsável pelo módulo de câmera
**Status:** contrato inicial para desenvolvimento em paralelo

---

## 1. Objetivo

O SpaceDrum combina duas fontes de dados:

| Fonte | Responsabilidade |
|---|---|
| **IMU** (ESP32-C3 + MPU-6500, Web Serial) | Detectar o **instante exato** do golpe, a velocidade e o pico de aceleração. |
| **Câmera** (este módulo) | Informar **onde** estão os punhos/baquetas e o tronco, para o app decidir **qual peça** foi golpeada. |

O app é uma SPA **React 19 + Vite + TypeScript**, roda no navegador (Chrome/Edge desktop), fala com a placa por **Web Serial** e toca o áudio com **Web Audio API**. Não há backend.

Enquanto o módulo de câmera é desenvolvido, o app tem um modo temporário de mapeamento por **yaw do giroscópio** (fonte `yaw`). A câmera será a fonte definitiva (`camera`). O contrato abaixo é o alvo estável entre as duas partes.

### Status

Implementado em `src/camera/` (módulo) e `src/mapping/cameraZones.ts` (zonas do app). Desvios deliberados do rascunho: o sinal de `dx` segue o lado do baterista (não o x cru), `dy` é corrigido pela proporção do vídeo, a faixa alta tem crash (esquerda) e ride (direita), e as zonas têm ajuste manual (`stickOffsetY`, `dyHigh`, `dxSide`). Veja `src/camera/README.md`.

### Estado atual do lado do app (modo A)

- O firmware já envia `yaw`/`pitch` no `HIT` e responde `ORI?` com a orientação ao vivo.
- `src/mapping/` centraliza a decisão da peça: `MappingSource = 'selected' | 'yaw' | 'camera'` e `classifyHit(hit, settings, fallback)`.
- A fonte `camera` já existe na UI, mas hoje cai na peça selecionada. Quando o módulo chegar, ele não precisa mexer no áudio, no protocolo serial nem no dashboard: basta entregar `CameraFrame`s e o app passa a classificar pela posição dos punhos.
- O modo `yaw` sofre drift e será aposentado; ele existe para validar a integração e a experiência enquanto a câmera não fica pronta.

---

## 2. Arquitetura recomendada

### Opção A (recomendada): MediaPipe no navegador

- Pacote: `@mediapipe/tasks-vision` (Tasks Vision API).
- Modelo: `pose_landmarker_lite.task` (float16) para menor latência; `pose_landmarker_full.task` se a precisão do lite não bastar.
- Módulo em `src/camera/`, no mesmo repositório e na mesma página do app.
- Modelo e arquivos WASM servidos localmente (ex.: `public/models/` e `public/wasm/`), sem depender de CDN em produção.

**Vantagens:** mesmo relógio (`performance.now()`) do app, sem rede, sem CORS, sem servidor, privacidade total.

### Opção B: serviço Python

- Serviço separado (OpenCV/MediaPipe Python) enviando JSON por WebSocket (`ws://localhost:8765`), no schema do Apêndice B.
- Exige sincronização de relógio com ping/pong; a precisão é menor que a Opção A.
- O app implementará um `WebSocketCameraTracker` que adapta o serviço à interface `CameraTracker`.

> **Recomendação forte:** Opção A. Só opte pela B se houver uma razão forte para usar Python.

---

## 3. Contrato de dados

O módulo deve implementar exatamente esta interface. Ela é o contrato entre o módulo e o app.

```ts
export type HandSide = 'left' | 'right'

export interface Point2D {
  /** 0..1, origem no canto superior esquerdo; x cresce para a direita. */
  x: number
  /** 0..1; y cresce para baixo. */
  y: number
  /** Profundidade relativa opcional (mão mais perto = negativo). */
  z?: number
  /** 0..1; visibilidade do landmark. */
  visibility?: number
}

export interface HandSample {
  /** Lado anatômico da mão, independente do espelhamento da imagem. */
  side: HandSide
  /** Punho (MediaPipe Pose: landmark 15/16). */
  wrist: Point2D
  /** Cotovelo (landmark 13/14); necessário para estimar a ponta da baqueta. */
  elbow: Point2D
  /** Ponta estimada da baqueta (opcional; o app também sabe calcular). */
  stickTip?: Point2D
  /** 0..1; use o mínimo entre a visibilidade de cotovelo e punho. */
  confidence: number
  /** performance.now() no instante da captura do frame. */
  timestampMs: number
  /** Velocidade em unidades normalizadas por ms, para extrapolação. */
  vx: number
  vy: number
}

export interface BodyAnchor {
  /** Centro do peito = ponto médio dos ombros (11 e 12). */
  chest: Point2D
  /** Distância normalizada entre os ombros; escala das zonas. */
  shoulderWidth: number
  confidence: number
}

export interface CameraFrame {
  timestampMs: number
  hands: HandSample[]
  /** null quando os ombros não estão visíveis. */
  body: BodyAnchor | null
  /** Tempo entre a captura do frame e o resultado, em ms. */
  latencyMs: number
  /** true se o frame está atrasado, escuro ou instável. */
  degraded: boolean
}

export interface CameraTracker {
  readonly ready: boolean
  readonly error: string | null

  start(video: HTMLVideoElement): Promise<void>
  stop(): void

  /** Frame mais recente, ou null antes do primeiro resultado. */
  getLatest(): CameraFrame | null

  /**
   * Frame mais próximo de timestampMs (mesma base de performance.now()).
   * Retorna null se não houver frame dentro de toleranceMs.
   */
  getFrameAt(timestampMs: number, toleranceMs?: number): CameraFrame | null

  /** Últimos durationMs de frames, em ordem cronológica. */
  getHistory(durationMs: number): CameraFrame[]

  /** Assina novos frames; retorna a função de cancelamento. */
  onFrame(listener: (frame: CameraFrame) => void): () => void
}

export interface CameraTrackerOptions {
  /** Caminho local do modelo (.task). */
  modelPath?: string
  /** Caminho local dos arquivos WASM do MediaPipe. */
  wasmPath?: string
  /** 'GPU' (padrão) ou 'CPU'. */
  delegate?: 'GPU' | 'CPU'
  /** Fator de extensão cotovelo→punho para estimar a ponta. Padrão: 1.5. */
  stickExtension?: number
}

export function createCameraTracker(
  options?: CameraTrackerOptions,
): CameraTracker
```

### Semântica obrigatória

- **Coordenadas:** normalizadas 0..1, **sem espelhamento**. Se o vídeo for exibido espelhado (selfie), espelhe apenas na hora de desenhar; os dados devem sair na coordenada crua da câmera.
- **Lados:** `left`/`right` são anatômicos (a mão esquerda da pessoa), não o lado da imagem. O app usa isso para casar com `d=left`/`d=right` do firmware.
- **Timestamp:** `performance.now()` do frame capturado. O app converte o timestamp do HIT do dispositivo para o mesmo relógio, então os dois se encontram.
- **`latencyMs`:** `performance.now()` depois da inferência menos o instante da captura. Reportar também p50/p95.
- **Buffer:** guardar pelo menos **500 ms** de frames, para o app buscar o frame do instante do golpe (a câmera chega atrasada).
- **Velocidade:** estimada com 2–3 frames; usada para extrapolar a posição até o instante do HIT. Um filtro One Euro é recomendado; EMA simples também serve.

---

## 4. O que extrair do MediaPipe

Usar **Pose Landmarker** (`PoseLandmarker`), não apenas Hand Landmarker, porque precisamos da âncora do corpo.

| Dado | Landmark | Uso |
|---|---|---|
| Ombro esquerdo/direito | 11 / 12 | centro do peito e largura dos ombros |
| Cotovelo esquerdo/direito | 13 / 14 | direção do braço |
| Punho esquerdo/direito | 15 / 16 | posição da mão |
| Quadril (opcional) | 23 / 24 | estabilidade do corpo |

- A **ponta da baqueta** não é um landmark. Estimar estendendo a linha cotovelo→punho por um fator configurável (sugestão: `1.5`, como na referência). O app também pode calcular; se calcular, documente.
- Usar `result.landmarks[0]` (normalizado) para 2D. `result.worldLandmarks[0]` (metros) é opcional.
- `numPoses: 1`, `runningMode: 'VIDEO'`, `delegate: 'GPU'`.
- Desligar `outputSegmentationMasks` para performance.

### Pipeline sugerido

1. `getUserMedia({ video: { width: 1280, height: 720, frameRate: { ideal: 60, max: 60 } }, audio: false })`.
2. `video.srcObject = stream`; aguardar `loadeddata`.
3. Loop com `video.requestVideoFrameCallback` (fallback `requestAnimationFrame`).
4. Em cada frame: `landmarker.detectForVideo(video, performance.now())`.
5. Converter landmarks em `CameraFrame`, calcular confiança, suavizar, atualizar o ring buffer e emitir `onFrame`.
6. `stop()`: cancelar o loop, `landmarker.close()`, parar todas as tracks.

### Exemplo de inicialização

```ts
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

const vision = await FilesetResolver.forVisionTasks('/wasm')
const landmarker = await PoseLandmarker.createFromOptions(vision, {
  baseOptions: {
    modelAssetPath: '/models/pose_landmarker_lite.task',
    delegate: 'GPU',
  },
  runningMode: 'VIDEO',
  numPoses: 1,
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
  outputSegmentationMasks: false,
})
```

> Os caminhos de modelo e WASM são configuráveis via `CameraTrackerOptions`. Inclua um script de download com versão fixa e checksum; não dependa de CDN em produção.

---

## 5. Zonas e calibração

O módulo **não precisa decidir a peça**. Ele entrega posições e âncoras; o app define as zonas e a calibração.

Para validar no demo, desenhe as zonas padrão sobre o vídeo usando a âncora do corpo:

```
chest = midpoint(ombroE, ombroD)
w = |ombroD.x - ombroE.x|

dx = (chest.x - ponta.x) / w                    // > 0 = lado direito do baterista (x cru invertido)
dy = ((ponta.y - chest.y) × aspect) / w - stickOffsetY
                                                // y para baixo; acima do peito = negativo
                                                // aspect = altura/largura do vídeo
```

Valores iniciais (ajustáveis pelos sliders; `DEFAULT_CAMERA_ZONES`):

| Parâmetro | Padrão | Faixa | Significado |
|---|---|---|---|
| `dxSide` | `0.6` | `[0.2, 1.0]` | Meia-largura do snare. Simétrico: o hi-hat encolhe junto com o tom. |
| `dyHigh` | `-0.6` | `[-1.5, 0.0]` | Linha da faixa alta. Maior (menos negativo) = linha mais baixa. |
| `stickOffsetY` | `0` | `[0, 1.0]` | Quanto a ponta da baqueta fica acima da mão (em ombros). |

| Zona | Regra | Peça |
|---|---|---|
| Hi-hat | `dx < -dxSide` e `dy >= dyHigh` | hi-hat |
| Caixa | `|dx| <= dxSide` e `dy >= dyHigh` | snare |
| Tom | `dx > dxSide` e `dy >= dyHigh` | tom |
| Crash | `dy < dyHigh` e `dx < 0` | crash |
| Ride | `dy < dyHigh` e `dx >= 0` | ride |

A faixa alta só tem crash e ride, separados por `dx = 0`. Os valores são estimativas a calibrar com
baquetas reais (os sliders do painel Câmera existem para isso).

- O bumbo **não** vem da câmera: é o dispositivo `pedal` (acelerômetro no pé).
- A calibração da câmera é implícita: o kit é ancorado no corpo. O app pode pedir “enquadre o tronco” e medir a qualidade.
- Se o módulo quiser entregar `piece` já classificado, tudo bem, mas ele precisa expor as regras e os limiares; a preferência é entregar **landmarks + body anchor** e deixar o app classificar.

---

## 6. Latência e sincronização (ponto mais crítico)

Fluxo real:

1. IMU detecta o golpe no dispositivo em `t_dev`.
2. O app converte `t_dev` para `performance.now()` (`t_hit`), usando o sincronismo PING/PONG que já existe.
3. A câmera, nesse instante, está **50–150 ms atrasada**.
4. O app chama `getFrameAt(t_hit, 120)`; se não achar, usa `getLatest()` e extrapola:

   ```
   x = latest.x + vx * (t_hit - latest.timestampMs)
   y = latest.y + vy * (t_hit - latest.timestampMs)
   ```

5. O app classifica a zona → peça → toca o áudio.

Por isso o módulo **precisa** de:

- timestamps no relógio `performance.now()`;
- ring buffer com busca por timestamp;
- velocidade por mão;
- `latencyMs` reportado.

**Metas:** pipeline de visão ≤ 100 ms; se passar de 150–200 ms, a experiência degrada. A predição por velocidade ajuda, mas não faz milagre.

---

## 7. Requisitos técnicos

- **Webcam:** 1280×720, 30–60 fps, tronco enquadrado, 1,5–2,5 m, câmera estável, luz frontal (evitar janela atrás).
- **Navegador:** Chrome/Edge desktop, `localhost` ou HTTPS (mesmo requisito do Web Serial).
- **Modelo/WASM:** locais; incluir script de download com versão fixa e checksum.
- **Performance:** ≥ 30 fps em notebook médio; `latencyMs` p95 ≤ 100 ms; sem travadas de main thread > 16 ms; sem crescimento de memória em 10 min.
- **Privacidade:** processamento 100% local; não gravar nem enviar vídeo/frames.
- **Erros:** câmera negada (`NotAllowedError`), não encontrada (`NotFoundError`), em uso (`NotReadableError`), falha do modelo, WebGL indisponível. Expor `ready=false` + `error` legível.
- **Cleanup:** parar tracks, fechar modelo, cancelar RAF/`requestVideoFrameCallback` no unmount.
- **TypeScript:** o projeto usa `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, `noUnusedParameters`; evitar `enum` e parameter properties.

---

## 8. Entregáveis

- [ ] Módulo `src/camera/` (ou `camera-service/`) implementando `CameraTracker`.
- [ ] `types.ts` exatamente igual ao contrato (não alterar sem alinhar).
- [ ] `poseTracker.ts` com MediaPipe Pose.
- [ ] Ring buffer + suavização + velocidade.
- [ ] Provider/hook React (`CameraProvider`, `useCamera`) se for no navegador.
- [ ] Página de demo `/camera-demo`: vídeo espelhado, landmarks, zonas, FPS, latência p50/p95, lados, aviso de baixa luz, botão “exportar JSON”.
- [ ] Fixture de 10 s em `public/fixtures/camera-session.json` (schema do Apêndice A), com frames reais.
- [ ] README do módulo: como rodar, modelo, navegador, limitações, arquitetura.
- [ ] Medições de latência e FPS na máquina de teste.
- [ ] GIF/vídeo curto da demo.
- [ ] PR/branch `feat/camera-tracking` com instruções de integração.

---

## 9. Critérios de aceitação

- Duas mãos rastreadas a **≥ 30 fps** em luz normal.
- `getFrameAt(t)` devolve o frame mais próximo dentro de ±16 ms.
- `side` correto mesmo com vídeo espelhado.
- `body=null` quando os ombros somem; o app não quebra.
- `degraded=true` quando o frame atrasa ou a confiança cai.
- Fixture reproduzida pelo harness do app sem erros.
- `npm run build` e `npm run lint` passam.
- Sem vazamento de memória/tracks em 10 min.
- Latência p95 reportada e ≤ 100 ms no notebook de teste.

---

## 10. Divisão de trabalho

| Item | Câmera | Nós |
|---|---|---|
| Modelo MediaPipe + captura | ✅ | |
| Landmarks, body anchor, confiança | ✅ | |
| Timestamps, buffer, velocidade | ✅ | |
| Demo + fixture + README | ✅ | |
| Contrato `types.ts` | revisão | ✅ |
| Zonas e calibração da UI | suporte | ✅ |
| Integração com HIT/áudio | | ✅ |
| Testes de contrato | ✅ | ✅ |
| Ajuste de latência no hardware | ✅ | ✅ |

**O que nós fornecemos:** o `types.ts`, um `FixtureCameraTracker` para replay do fixture e os pontos de integração (`useHitPlayback`, `MappingProvider`). **O que vocês fornecem:** a implementação real, a demo, o fixture e as medições.

---

## 11. Fora de escopo

- Backend, gravação de vídeo, treinamento de modelo, áudio, protocolo serial/IMU.
- Alterações no dashboard, áudio ou serial: manter o trabalho dentro de `src/camera/` (ou `camera-service/`) e, no máximo, adicionar a dependência no `package.json`.

---

## Apêndice A — Fixture e exemplo de frame

O fixture é um JSON com frames reais, usado para testar a integração sem câmera:

```json
{
  "version": "1.0",
  "fps": 30,
  "frames": [
    {
      "timestampMs": 12345.6,
      "latencyMs": 42.1,
      "degraded": false,
      "hands": [
        {
          "side": "left",
          "wrist": { "x": 0.32, "y": 0.54, "z": -0.1, "visibility": 0.98 },
          "elbow": { "x": 0.38, "y": 0.66, "visibility": 0.95 },
          "stickTip": { "x": 0.28, "y": 0.45 },
          "confidence": 0.95,
          "timestampMs": 12345.6,
          "vx": -0.0004,
          "vy": -0.0007
        }
      ],
      "body": {
        "chest": { "x": 0.5, "y": 0.55 },
        "shoulderWidth": 0.32,
        "confidence": 0.97
      }
    }
  ],
  "labels": [
    { "timestampMs": 12345.6, "piece": "snare" }
  ]
}
```

- `frames` é obrigatório; `labels` é opcional (ajuda nos testes de classificação).
- O app fornecerá um `FixtureCameraTracker` que lê esse arquivo e implementa `CameraTracker`.

---

## Apêndice B — Se for serviço Python

- WebSocket em `ws://localhost:8765`.
- Ao conectar, enviar:

  ```json
  {"type":"hello","version":"1.0","capabilities":["pose"]}
  ```

- Depois, um `frame` por inferência, no schema da interface `CameraFrame`:

  ```json
  {
    "type": "frame",
    "version": "1.0",
    "timestampMs": 12345.6,
    "latencyMs": 42.1,
    "degraded": false,
    "hands": [],
    "body": null
  }
  ```

- Em erro:

  ```json
  {"type":"error","message":"camera permission denied"}
  ```

- `timestampMs` em `time.perf_counter() * 1000`; incluir `latencyMs`.
- O app implementará um `WebSocketCameraTracker` que mapeia o relógio com ping/pong. A precisão será menor que a Opção A; por isso a recomendação é o navegador.

---

## Apêndice C — Checklist rápido de integração

1. [ ] Ler este documento e confirmar o contrato.
2. [ ] Criar a branch `feat/camera-tracking`.
3. [ ] Adicionar a dependência e o script de download do modelo/WASM.
4. [ ] Implementar `createCameraTracker` + `CameraTracker`.
5. [ ] Implementar a demo `/camera-demo`.
6. [ ] Gravar o fixture de 10 s.
7. [ ] Medir FPS e latência p50/p95.
8. [ ] Rodar `npm run build` e `npm run lint`.
9. [ ] Abrir o PR com README, GIF e medições.
10. [ ] Alinhar com o app o teste de replay do fixture e o ajuste das zonas.
