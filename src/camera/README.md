# Módulo de câmera — SpaceDrum

Implementa o contrato de `camera-integration.md` (v1.0), **Opção A**: MediaPipe Pose Landmarker rodando no navegador, no mesmo relógio (`performance.now()`) do app. Sem backend, sem rede em produção, nenhum frame é gravado ou enviado.

## Como rodar

```bash
npm install
npm run camera:assets             # baixa o modelo, confere o SHA-256 do lock e copia o WASM
npm run dev                       # Chrome/Edge, localhost ou HTTPS
```

- Dashboard: ícone de câmera na barra superior (painel **Câmera**) e fonte **Câmera (C)** no painel **Mapeamento**.
- Página de teste isolada: `/camera-demo` (zonas, FPS, latência, gravação de fixture).
- O checksum do modelo já está em `scripts/camera-assets.lock.json`. Para trocar de modelo/versão, use `npm run camera:assets:first-run` e versione o lock. `public/models/` e `public/wasm/` ficam no `.gitignore`: **rode `npm run camera:assets` em todo clone novo e no passo de build/deploy**.
- Testes: `npm test` (usa `--root .` e `vitest.config.mjs`; no Windows, o cwd com drive em maiúscula quebrava o runner).

## Arquitetura

| Arquivo | Papel |
|---|---|
| `types.ts` | Contrato (só tipos). Não alterar sem alinhar. |
| `poseTracker.ts` | getUserMedia → `requestVideoFrameCallback` → `detectForVideo` → `CameraFrame`. |
| `poseMath.ts` | Landmarks 11–16 → mãos/corpo, confiança, ponta da baqueta. |
| `smoothing.ts` / `oneEuro.ts` | One Euro por eixo + velocidade com 2–3 frames. |
| `timeBuffer.ts` | Buffer de 1000 ms com busca binária por timestamp. |
| `overlay.ts` | Desenho de landmarks e zonas sobre o vídeo. |
| `fixtureTracker.ts` | Reproduz um fixture como se fosse a câmera (dev/testes). |
| `fixture.ts` | Schema do Apêndice A, validação e exportação. |
| `CameraProvider.tsx`, `useCamera.ts` | Integração React; cleanup no unmount. |
| `CameraDemo.tsx` | Página `/camera-demo`. |

O app decide as zonas em `src/mapping/cameraZones.ts`; o preview persistente fica em `src/components/camera/CameraDock.tsx`.

Decisões:

- **Timestamp** = `metadata.captureTime` do `requestVideoFrameCallback` (instante real da captura). Se o navegador não informar, usa o instante da chamada e a latência fica **subestimada**.
- **Latência** = `performance.now()` após a inferência − captura. Janela de 300 frames para p50/p95.
- **Coordenadas cruas**: o vídeo é espelhado só por CSS e o canvas espelha `x` só ao desenhar. `side` é anatômico (landmark 15/13 = esquerda).
- **Mãos** com confiança < 0,2 são omitidas; **`body = null`** se algum ombro tiver visibilidade < 0,5.
- **`degraded = true`** se: latência > 150 ms, intervalo entre frames > 120 ms, luminância média < 45/255, nenhuma mão, ou melhor confiança < 0,4.
- **Erros de inferência**: até 4 falhas seguidas são ignoradas (log); a 5ª desliga a câmera e expõe `error`.
- **Delegate**: tenta GPU; se falhar (WebGL/modelo), tenta CPU. O delegate efetivo aparece no diagnóstico.
- **Buffer**: 1000 ms (contrato exige ≥ 500). `getFrameAt` usa tolerância padrão de 50 ms; o app passa o valor que quiser (ex.: 120).
- **Ponta da baqueta**: `cotovelo + (punho − cotovelo) × stickExtension` (1,5). O módulo já entrega `stickTip`.

## Decisões do app sobre o contrato

1. **Sinal do eixo x.** O contrato descrevia as zonas em x cru, o que colocaria o hi-hat à direita do baterista. O app usa `dx > 0` = lado direito do baterista (x cru invertido), igual à imagem do kit: hi-hat à esquerda, tom à direita.
2. **Escala de `dy`.** A diferença vertical é multiplicada por `altura/largura` do vídeo antes de dividir pela largura dos ombros. Assim os limiares são em larguras de ombro de verdade.
3. **Ride.** A faixa alta tem só duas zonas: crash (esquerda) e ride (direita), cada uma tocando a sua peça (`ZONE_PIECE`).
4. **Pedal** é sempre bumbo; a câmera não participa.
5. A zona é classificada pela **ponta estimada da baqueta**, extrapolada pela velocidade até o instante do HIT.
6. **Ajuste manual** (`CameraZoneConfig`): `dxSide` (meia-largura do snare, padrão 0,6), `dyHigh` (linha crash/ride, padrão −0,6; maior = linha mais baixa) e `stickOffsetY` (quanto a ponta fica acima da mão, padrão 0, subtraído do `dy`). A conta fica em `compensate()`/`zoneOfPoint()` e vale para classificação, confiança, painel e overlay. Os sliders do painel Câmera (e da `/camera-demo`) salvam os valores no `localStorage`; depois de calibrar, copie-os para `DEFAULT_CAMERA_ZONES`.

## Gravar o fixture (`public/fixtures/camera-session.json`)

Na `/camera-demo`: **Iniciar câmera** → **Gravar 10 s (fixture)**. O download já sai no schema do Apêndice A (`version`, `fps`, `frames`). `labels` é opcional e pode ser adicionado à mão. Valide com `validateFixture(JSON.parse(texto))`.

## Medições (preencher na máquina de teste)

| Item | Meta | Medido |
|---|---|---|
| Máquina / webcam / navegador | — | |
| FPS (luz normal) | ≥ 30 | |
| Latência p50 | — | |
| Latência p95 | ≤ 100 ms | |
| Delegate | GPU | |
| Memória/tracks após 10 min | sem crescimento | |

## Limitações

- Precisão do `lite` pode não bastar em golpes rápidos; teste `pose_landmarker_full.task` (`modelPath`).
- Baqueta estimada por geometria do antebraço, não detectada. Pegada muito diferente de "baqueta alinhada ao antebraço" erra a ponta.
- Sem luz frontal ou com tronco cortado, o rastreamento degrada (`degraded`, `body = null`).
- Só um corpo (`numPoses: 1`).
