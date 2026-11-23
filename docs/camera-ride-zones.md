# SpaceDrums — Ride e ajuste das zonas da câmera

**Versão:** 1.0
**Data:** 2026-11-20
**Público:** dev que vai implementar as mudanças (front, sem backend)
**Status:** implementado na branch `feat/ride-zones` (um commit por mudança, ver seção 7). Valores iniciais ainda a calibrar com hardware.

> Fonte da verdade: o código do front. Os números de linha abaixo são aproximados (commit `367f699`). Se divergirem do código, o código vence e este documento deve ser atualizado.

## Sumário

1. [Objetivo e escopo](#1-objetivo-e-escopo)
2. [Estado atual](#2-estado-atual)
3. [Mudança 1 — Peça ride](#3-mudança-1--peça-ride)
4. [Mudança 2 — Compensação da ponta da baqueta](#4-mudança-2--compensação-da-ponta-da-baqueta)
5. [Mudança 3 — Snare maior, tom menor](#5-mudança-3--snare-maior-tom-menor)
6. [Mudança 4 — Sliders de ajuste manual](#6-mudança-4--sliders-de-ajuste-manual)
7. [Plano de commits](#7-plano-de-commits)
8. [Testes e critérios de aceite](#8-testes-e-critérios-de-aceite)
9. [Documentação a atualizar](#9-documentação-a-atualizar)
10. [Riscos e pontos em aberto](#10-riscos-e-pontos-em-aberto)

---

## 1. Objetivo e escopo

| # | Mudança | Resumo |
|---|---|---|
| 1 | **Ride** | Nova peça `ride`, à **direita do crash**, na câmera e no restante do app (áudio, UI, yaw, pedal/simulação). |
| 2 | **Ponta da baqueta** | A câmera continua rastreando a mão, mas as zonas devem considerar que a ponta da baqueta está **acima** da mão. Ex.: baixar a linha que separa a faixa alta (crash/ride) do resto. Deve ser ajustável manualmente. |
| 3 | **Snare maior** | Aumentar a zona do snare e diminuir a do tom. |
| 4 | **Sliders** | Controles na UI para ajustar as zonas ao vivo, com persistência. Vem por último. |

Também faz parte do escopo corrigir o overlay: a **faixa alta deve mostrar só crash e ride** (hoje parece ter três colunas, ver 2.3).

**Fora de escopo:** firmware (ele só conhece `left`, `right` e `pedal`, não peças), backend (apenas atualizar a documentação, seção 9), troca do modelo de pose.

---

## 2. Estado atual

### 2.1 Pipeline (resumo)

`src/camera/poseTracker.ts` (MediaPipe Pose) → `src/camera/poseMath.ts` (landmarks 11–16 viram mãos e corpo; a ponta da baqueta é `cotovelo + (punho − cotovelo) × 1.5`) → `src/mapping/cameraZones.ts` (decide a zona e a peça) → `MappingProvider.tsx` (decide uma vez por HIT e guarda em `WeakMap`, descartando a decisão quando as settings mudam).

O módulo de câmera só entrega posições. Quem decide a peça é `src/mapping/cameraZones.ts`.

### 2.2 Zonas hoje

Config: `DEFAULT_CAMERA_ZONES = { dxSide: 0.45, dyHigh: -0.9 }` (`cameraZones.ts:37`). As unidades são **larguras de ombro**, relativas ao peito:

- `dx = (chest.x − p.x) / shoulderWidth`. `dx > 0` é o lado **direito do baterista**.
- `dy = (p.y − chest.y) × aspect / shoulderWidth`. `dy` **maior = mais baixo** na tela; `dy` negativo fica acima do peito.

| Zona | Regra (`classifyZone`, linhas ~81–89) | Peça (`ZONE_PIECE`, linhas ~22–28) |
|---|---|---|
| crash | `dy < dyHigh` e `dx < 0` | crash |
| **ride** | `dy < dyHigh` e `dx >= 0` | **crash** (a zona já existe, mas toca crash) |
| hihat | `dy >= dyHigh` e `dx < −dxSide` | hihat |
| snare | `dy >= dyHigh` e `|dx| <= dxSide` | snare |
| tom | `dy >= dyHigh` e `dx > dxSide` | tom |

O kick vem só do pedal (`yawZones.ts`, `classifyHit`) e nunca da câmera.

`classifyCameraHit` (linhas ~171–214) classifica `hand.stickTip ?? hand.wrist`, extrapolado pela velocidade até o instante do golpe, e calcula a confiança por `zoneMargin` (distância até a borda mais próxima).

### 2.3 Por que a faixa alta parece ter três zonas

A classificação já tem só duas zonas acima de `dyHigh` (crash e ride). Mas `src/camera/overlay.ts:50-55` desenha as linhas verticais `±dxSide` na **altura inteira** do vídeo (`moveTo(x, 0)` até `lineTo(x, h)`). Visualmente, a faixa alta aparece dividida em três colunas, e a divisória `dx = 0` entre crash e ride **não é desenhada**. Os rótulos mostram "CRASH 1" duas vezes, porque `ride` mapeia para crash.

### 2.4 Quem usa a config de zonas

`MappingProvider.tsx:76`, `CameraPanel.tsx:52` e `overlay.ts:23` usam `DEFAULT_CAMERA_ZONES` direto. `drawCameraOverlay` é chamada em `CameraDock.tsx:24` e `CameraDemo.tsx:52`, sem o 4º argumento. Hoje não existe nenhum override.

---

## 3. Mudança 1 — Peça ride

Cria a peça completa. Os `DrumKitView`, o select de peças do dashboard, o select do pedal e os botões de simulação do `MappingPanel` iteram `PIECES` e passam a listar o ride sozinhos.

### 3.1 Passos

1. **Tipo e registro** — `src/settings/pieces.ts`
   - Adicionar `'ride'` ao union `PieceId` (linha 1).
   - Adicionar a `PIECES` (linhas ~10–16) `{ id: 'ride', label: 'RIDE 1', hotspot: { x: 81, y: 28, r: 10 } }`. O hotspot é em % sobre `public/bateria.png`.
   - **A imagem já tem o ride:** é o prato grande no canto superior direito, acima do tom, e hoje ele não tem hotspot. Não é preciso alterar a imagem. Os valores acima são uma estimativa (centro do prato ≈ 81% x 28%); confira o flash da peça em `DrumKitView` e ajuste `x`, `y` e `r`.
2. **Sample**
   - `scripts/gen-samples.mjs`: criar a função `ride()` (a `crash()` está na linha ~133 e serve de modelo, mas o ride é mais curto e metálico, com sustain menor), registrar `'ride.wav': normalize(ride())` no mapa `samples` (linhas ~170–179) e rodar o script para gerar `public/samples/ride.wav`.
   - `src/audio/samples.ts`: adicionar em `SAMPLES` (linha ~16) `{ id: 'ride', label: 'Ride_01.wav', piece: 'ride', file: '/samples/ride.wav', gain: ~0.6 }`.
   - **Atenção:** sem sample para a peça, `defaultSampleId` cai em silêncio em `SAMPLES[0]` (o kick).
3. **Câmera** — `src/mapping/cameraZones.ts`
   - Trocar `ride: 'crash'` por `ride: 'ride'` em `ZONE_PIECE` e remover o comentário "O kit atual não tem ride" (linhas ~18–21).
   - A classificação, o overlay e o `CameraPanel` já usam `pieceLabel(ZONE_PIECE[zone])` e passam a mostrar "RIDE 1".
4. **UI** — `src/components/mapping/MappingPanel.tsx`
   - `PIECE_COLORS` (linhas ~36–42) é `Record<PieceId, string>`: **o `tsc` quebra se faltar `ride`**. Escolher uma cor distinta do crash.
   - `ZONE_TEXT.ride` (linha ~56) hoje diz `'crash (alto, dir.)'`. Trocar por `'ride (alto, dir.)'`.
5. **Yaw (modo A, temporário)** — `src/mapping/yawZones.ts:31-36`
   - Hoje: crash `[-180,-60)`, hihat `[-60,-20)`, snare `[-20,20)`, tom `[20,180)`.
   - Dividir o setor do tom e dar a parte final ao ride. Sugestão inicial: tom `[20,80)` e ride `[80,180)`. Calibrar com o hardware.
   - Atualizar o comentário das linhas ~27–30 ("sem ride...").
6. **Persistência** — `src/mapping/mappingConfig.ts`
   - A chave é `spacedrums:mapping:v1`. Um usuário com setores salvos (`tom [20,180)`) **continuaria sem ride** no yaw. Subir para `spacedrums:mapping:v2` (descarta o salvo, usa o default) ou migrar.
   - `src/settings/sampleSettings.ts`: `loadSettings` itera `PIECES` e preenche a peça nova com o default. Não precisa de migração.
7. **Áudio** — `src/audio/audioEngine.ts:201`: só o hihat tem tratamento especial (choke). O ride não precisa de mudança.

### 3.2 Posição do ride na zona da câmera

O ride fica na faixa alta, à direita (`dx >= 0`), exatamente como a zona já existente. O crash fica à esquerda (`dx < 0`). Isso casa com a imagem do kit (crash à esquerda do ride).

---

## 4. Mudança 2 — Compensação da ponta da baqueta

### 4.1 Conceito

Quem toca é a ponta da baqueta, mas o corpo "tem" mãos, não baquetas. A baqueta fica acima da mão, então uma mão que parece estar na zona do snare pode ter a ponta já na faixa alta, e o contrário.

Antes de mexer, **verifique o que está sendo classificado**: `classifyCameraHit` já usa `hand.stickTip ?? hand.wrist`, e `stickTip` é uma estimativa (`cotovelo + (punho − cotovelo) × 1.5`). Grave uma sessão (`/camera-demo`) e confira se a posição classificada realmente representa a ponta. Independente do resultado, a mudança abaixo dá ao dev um controle manual para corrigir o viés residual.

### 4.2 Novos parâmetros

Em `CameraZoneConfig` (`cameraZones.ts:30-35`):

| Campo | Significado | Padrão atual | Padrão sugerido |
|---|---|---|---|
| `dyHigh` | Linha que separa a faixa alta (crash/ride) do resto. Mais **alto** (menos negativo) = linha mais **baixa** na tela. | `-0.9` | `-0.6` (a calibrar) |
| `stickOffsetY` | **Novo.** Quanto a ponta da baqueta fica acima da mão, em larguras de ombro. É subtraído do `dy` do ponto classificado. | — | `0` (a calibrar) |

> Atenção ao sentido: **baixar a linha** significa `dyHigh` ir de `-0.9` para um valor **maior** (ex.: `-0.6`), porque `dy` cresce para baixo.

### 4.3 Onde aplicar

- `classifyCameraHit` (linha ~201): depois de `relativeToBody`, aplicar `rel.dy -= cfg.stickOffsetY` antes de `classifyZone` e `zoneMargin`. Assim, a compensação vale para classificação e confiança juntas.
- Para o overlay e o `CameraPanel` mostrarem a mesma coisa que a classificação, extrair uma função pura, por exemplo `compensate(rel, cfg)`, usada nos dois lados. **Não duplique a conta.** O `CameraPanel` (linhas ~50–53) também classifica a mão ao vivo e precisa receber o mesmo `cfg`.
- Atualizar `ZONE_ANCHOR` (linhas ~102–108) se os rótulos da faixa alta ficarem fora da faixa depois de baixar `dyHigh` (hoje `dy = -1.4`; com `dyHigh = -0.6`, `-1.0` fica no meio da faixa).

### 4.4 Overlay: faixa alta só com crash e ride (`src/camera/overlay.ts`)

Corrige o problema descrito em 2.3:

- As verticais `±dxSide` passam a ir **só de `yHigh` até a base** (`h`), não da altura 0.
- Acima de `yHigh`, desenhar apenas a divisória `dx = 0` (crash | ride), de `0` até `yHigh`.
- `zoneMargin` (linhas ~92–99) já usa só `|dx|` acima de `dyHigh`. Conferir que continua assim.
- Se o desenho do ponto classificado for útil para depurar, desenhar a ponta com o offset aplicado.

---

## 5. Mudança 3 — Snare maior, tom menor

Decisão do produto: manter `dxSide` **simétrico** e aumentá-lo.

- `DEFAULT_CAMERA_ZONES.dxSide`: de `0.45` para ~`0.6` (a calibrar com o baterista de frente para a câmera).
- **Efeito colateral aceito:** como o `dxSide` é simétrico, o hihat (esquerda) encolhe junto com o tom. Se isso incomodar, a alternativa é separar em `dxLeft` e `dxRight` (fica para outra iteração).
- Conferir `FULL_CONFIDENCE_MARGIN = 0.3` (`cameraZones.ts:40`): com o snare mais largo, a margem de 0.3 fica proporcionalmente menor. Se a confiança cair demais perto das bordas, reduzir o valor.

---

## 6. Mudança 4 — Sliders de ajuste manual

**Esta mudança vem por último** (ver seção 7), depois que os valores padrão das seções 4 e 5 já estão nas constantes.

### 6.1 Estado e persistência

- `MappingSettings` (`src/mapping/yawZones.ts:40-47`): adicionar `cameraZones: CameraZoneConfig`.
- `src/mapping/mappingConfig.ts`: validar e **limitar (clamp)** cada campo na leitura do `localStorage`, caindo no padrão se for inválido. Faixas sugeridas: `dxSide` `[0.2, 1.0]`, `dyHigh` `[-1.5, 0.0]`, `stickOffsetY` `[0, 1.0]`. Subir a `STORAGE_KEY` se mudar o schema (se a chave já foi subida no commit do ride, reaproveitar essa).
- `MappingProvider.tsx` e `mappingContext.ts`: expor `setCameraZones(partial)` e `resetCameraZones()`. Passar `settings.cameraZones` em vez de `DEFAULT_CAMERA_ZONES` (linha ~76). A decisão por HIT é cacheada em `WeakMap` e **já é descartada quando as settings mudam**, então não precisa invalidar nada à mão.

### 6.2 UI

- Três sliders (`dxSide`, `dyHigh`, `stickOffsetY`) com o valor numérico ao lado e um botão **"Restaurar padrão"**. Local: `CameraPanel` (fica junto do vídeo e do overlay, onde o dev enxerga o efeito) ou a seção da fonte `camera` no `MappingPanel`.
- O `cfg` deve chegar a todos os consumidores: `CameraPanel.tsx:52`, `CameraDock.tsx:24` e `CameraDemo.tsx:52` (4º argumento de `drawCameraOverlay`). Hoje esses dois últimos não passam nada e usariam o padrão, divergindo da classificação.
- Ao arrastar um slider, as linhas do overlay e os rótulos devem se mover imediatamente.

---

## 7. Plano de commits

Faça **um commit por mudança**, nesta ordem. Os sliders vão por último. Cada commit deve deixar `tsc`, o lint e os testes verdes e funcionar sozinho.

| # | Commit (sugestão) | Conteúdo |
|---|---|---|
| 1 | `feat(ride): adiciona a peça ride ao kit` | Seção 3 inteira: tipo, hotspot, sample, `ZONE_PIECE`, `PIECE_COLORS`, `ZONE_TEXT`, setor de yaw, chave do localStorage e testes. |
| 2 | `feat(camera): compensa a ponta da baqueta nas zonas` | Seção 4: `stickOffsetY`, `dyHigh` mais baixo, função `compensate`, overlay com a faixa alta só crash/ride e divisória `dx = 0`. Constantes no código, sem UI. |
| 3 | `feat(camera): aumenta a zona do snare e reduz a do tom` | Seção 5: novo `dxSide` e ajuste de `FULL_CONFIDENCE_MARGIN` se necessário, com testes. |
| 4 | `feat(camera): sliders de ajuste manual das zonas` | Seção 6: estado, persistência com clamp, sliders, restaurar padrão e repasse do `cfg` a todos os consumidores. |
| 5 | `docs: atualiza documentação para o ride e as novas zonas` | Seção 9. |

> Os commits 2 e 3 mexem na mesma constante (`DEFAULT_CAMERA_ZONES`) e nos mesmos testes. Se der conflito, resolva na ordem acima.

---

## 8. Testes e critérios de aceite

### 8.1 Testes automatizados

Em `src/mapping/__tests__/cameraZones.test.ts` (nenhum teste cobre o ride hoje):

- [ ] `classifyZone({ dx: 0.2, dy: -1.2 })` → `ride`; `classifyZone({ dx: -0.2, dy: -1.2 })` → `crash`.
- [ ] `classifyCameraHit` com ponto na faixa alta e `dx > 0` devolve `piece: 'ride'`.
- [ ] **Faixa alta só tem crash e ride:** para qualquer `dx` (inclusive `±dxSide`, `±2`) com `dy < dyHigh`, a zona é `crash` ou `ride`, nunca hihat/snare/tom.
- [ ] Com `stickOffsetY > 0`, um ponto que estava logo abaixo de `dyHigh` passa a cair na faixa alta (e a confiança usa o ponto compensado).
- [ ] Com o novo `dxSide`, um ponto em `dx = 0.55` é `snare`, não `tom`.
- [ ] Se o yaw mudou: atualizar os testes de `classifyYaw`; `dx` na região do ride devolve `ride`.
- [ ] (commit 4) leitura do `localStorage` com valores fora da faixa ou inválidos faz clamp e cai no padrão; "restaurar padrão" volta aos valores do código.

Rodar também `src/camera/__tests__/camera.test.ts` e `fixtureReplay.test.ts` (fixture `public/fixtures/camera-session.json`) para garantir que nada regrediu.

### 8.2 Verificação manual

- [ ] `/camera-demo` e dashboard: a faixa alta mostra **só duas** zonas (CRASH 1 e RIDE 1), separadas por uma linha vertical central; as linhas `±dxSide` começam na linha `dyHigh` e vão até a base.
- [ ] Bater com a baqueta em cada zona (hardware real) toca o sample certo, incluindo o ride.
- [ ] O snare cobre mais área que antes e o tom, menos.
- [ ] Com as baquetas na mão, ajustar `dyHigh` e `stickOffsetY` até a ponta cair onde o dev espera.
- [ ] (commit 4) recarregar a página mantém os valores dos sliders.

---

## 9. Documentação a atualizar

| Arquivo | O que mudar |
|---|---|
| `README.md` (linhas ~107, ~171–172, ~201–202) | Setores do yaw com ride, remover "sem ride" das limitações, zonas da câmera. |
| `src/camera/README.md` (linha ~51, decisão 3) | Ride deixa de tocar crash. |
| `docs/camera-integration.md` (linha ~25 e seção 5, linhas ~211–237) | Remover "kit sem ride", atualizar a tabela de zonas e os valores iniciais, documentar `stickOffsetY`. |
| `docs/backend-requirements.md` | Tipo `PieceId` (linha ~75), setores default do yaw (~92), tabela de samples (~103–112, agora 9 samples), RF-21 e "exatamente 5 peças" (~148, ~331–332 → 6), RF-52 "8 samples do sistema" (~179), `CREATE TYPE piece AS ENUM` (~273), `MappingSettings` com `cameraZones` (~88–95, RF-13). |

---

## 10. Riscos e pontos em aberto

- **Hotspot do ride.** A imagem já tem o prato, mas o valor sugerido (`x: 81, y: 28, r: 10`) é estimado a olho e precisa ser conferido na tela.
- **Valores iniciais são chutes.** `dyHigh = -0.6`, `dxSide = 0.6` e `stickOffsetY = 0` precisam ser calibrados com baquetas reais e o baterista na posição de uso. Os sliders (commit 4) existem justamente para isso; depois de calibrar, copie os valores de volta para `DEFAULT_CAMERA_ZONES`.
- **Hihat encolhe junto com o tom** por causa do `dxSide` simétrico (seção 5).
- **Salvos antigos.** Quem já tem `spacedrums:mapping:v1` no navegador não recebe os novos setores de yaw; por isso a chave sobe de versão.
- **Ponta da baqueta estimada.** `stickTip` é uma extrapolação do cotovelo/punho e oscila com a pose. Se a estimativa for ruim, o offset manual compensa só o viés médio, não o ruído.
- **Extrapolação por velocidade** (até 200 ms) com a ponta mais alta pode empurrar o ponto para fora da faixa durante golpes rápidos. Observar nos testes manuais.
- **Divisão do yaw** (tom `[20,80)` / ride `[80,180)`) é só uma sugestão. O modo yaw é temporário e sofre drift.
