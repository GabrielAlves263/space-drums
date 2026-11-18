# SpaceDrum — Descrição do circuito e hardware

## Objetivo do projeto

O SpaceDrum é um projeto de bateria virtual que utiliza um sensor de movimento conectado a um microcontrolador ESP32-C3 Super Mini para detectar golpes simulados no ar. Quando um golpe é detectado, o microcontrolador envia um evento ao computador, que reproduz o som correspondente.

A implementação atual utiliza comunicação USB serial entre o microcontrolador e o computador. A reprodução de áudio é realizada pelo software no computador, não pelo próprio ESP32.

## Componentes utilizados

- **Microcontrolador:** ESP32-C3 Super Mini.
- **Sensor de movimento:** módulo com acelerômetro e giroscópio MPU-6500 (compatível com MPU6050 no acesso a acelerômetro/giroscópio, sem DMP). `WHO_AM_I` retorna `0x70`.
- **Conexão com o computador:** USB da própria placa ESP32-C3.
- **Computador:** executa o software responsável por receber os eventos e reproduzir os sons da bateria.

## Ligações elétricas

O sensor está conectado ao ESP32-C3 por meio do barramento I²C.

| Pino do sensor | Pino do ESP32-C3 Super Mini |
|---|---|
| VCC | 3V3 |
| GND | GND |
| SDA | GPIO4 |
| SCL | GPIO5 |

O sensor é alimentado com 3,3 V. Os pinos GPIO4 e GPIO5 são utilizados, respectivamente, para os sinais SDA e SCL do barramento I²C.

A placa ESP32-C3 é conectada ao computador por USB, que fornece alimentação à placa e permite a comunicação serial com o software.

Não há conexão de áudio física entre o sensor e o computador: os sons são reproduzidos pelo sistema de áudio do computador.

## Funcionamento do circuito

1. O ESP32-C3 inicializa o barramento I²C utilizando GPIO4 como SDA e GPIO5 como SCL.
2. O firmware acessa o sensor no endereço I²C `0x68`.
3. O microcontrolador lê acelerômetro e giroscópio a 400 Hz por leitura em rajada (14 bytes).
4. A gravidade é estimada como vetor (média exponencial, τ = 250 ms) e subtraída da leitura. Assim o detector mede aceleração linear de verdade, e não `|a| − 1 g`, que falha quando a baqueta gira.
5. **Detector padrão (giroscópio, golpe no ar):** o golpe é a ponta descendo rápido e freando de repente. O firmware calcula a taxa de inclinação da baqueta e arma quando ela desce mais rápido que `down` (150 °/s). Dispara quando a velocidade cai abaixo de `stop` × pico (30%), desde que a freada venha até `slow` (80 ms) depois do pico. Levantar a baqueta, o rebote e abaixar devagar não disparam. A velocity vem da velocidade máxima da descida (até `vmax`, 1200 °/s → v=127). Ajuste com `GYRO`.
   **Detector alternativo (aceleração, `GYRO off`):** um golpe é confirmado por amplitude **e** derivada (jerk gate), com pico medido numa janela de 120 ms. Serve para impacto em superfície; no ar ele dispara com o movimento da baqueta e só envia o `HIT` no fim da janela.
6. O instante do golpe é interpolado entre as duas amostras do cruzamento (da freada ou do limiar), e o firmware envia `HIT d=left v=112 t=503563 peak=4.98 yaw=-12.4 pitch=3.1`.
7. O software no computador converte o timestamp do firmware para o relógio do host e agenda o som no `AudioContext`.
8. Em paralelo, o firmware estima a orientação: o **yaw** integra a componente do giroscópio no eixo vertical (gravidade) e o **pitch** é a inclinação do eixo da baqueta. O `CAL` zera o yaw e grava o bias do giroscópio; `ORI?` devolve a leitura ao vivo.

A mensagem `SPACEDRUM_READY` é enviada durante a inicialização para indicar que o firmware está pronto.

## Detalhes técnicos e limitações conhecidas

- O endereço I²C detectado pelo scanner é `0x68`.
- Uma leitura direta do registrador WHO_AM_I (`0x75`) retornou `0x70`, que identifica o **MPU-6500**. O driver usa apenas os registradores de acelerômetro/giroscópio, comuns aos dois modelos; o DMP do MPU6050 não é usado.
- As leituras de acelerômetro, giroscópio e temperatura funcionaram por acesso direto aos registradores.
- Na Arduino IDE, **USB CDC On Boot = Enabled** é obrigatório no ESP32-C3 Super Mini. Sem isso o `Serial` sai pela UART0 (GPIO20/21) e a placa parece muda para o computador.
- O acelerômetro opera em **±8 g** (4096 LSB/g). Em ±2 g os golpes de baqueta saturam o sensor e a dinâmica fica achatada.
- O firmware realiza a detecção dos golpes no próprio microcontrolador e envia os eventos ao computador, reduzindo a quantidade de dados transmitidos.
- A aplicação web conversa com a placa via **Web Serial** (Chrome/Edge no desktop, em localhost ou HTTPS). O ESP32-C3 não faz USB-MIDI: o USB Serial/JTAG é uma função CDC fixa.
- O modo **Demo** simula o firmware no navegador, com o mesmo protocolo, para desenvolver a interface sem a placa.
- O projeto está em fase de prototipagem. A detecção de movimentos repetidos e a latência da reprodução de áudio ainda estão sendo aprimoradas.
- O objetivo é permitir a expansão futura para múltiplos sensores e diferentes sons de bateria.

## Protocolo serial

Host → placa (linhas terminadas em `\n`):

| Comando | Resposta | Função |
|---|---|---|
| `PING n=7` | `PONG n=7 t=503563` | handshake e sincronismo de clock |
| `HELLO` | `HELLO id=left fw=0.3.0` + `IMU …` + `CFG ok …` + `SPACEDRUM_READY` | estado completo |
| `CFG thr=0.650 refr=45 win=120 jerk=0.060` | `CFG ok …` | ajuste em runtime |
| `CAL` | `CAL start n=400` → `CAL ok g=… \|g\|=… yaw=0.0 pitch=0.0` | adota a pose atual, zera o yaw e grava o bias do giroscópio |
| `GYRO on` / `GYRO off` / `GYRO down=150 stop=0.30 slow=80 vmax=1200` | `GYRO ok on=1 down=150 stop=0.30 slow=80 vmax=1200` | escolhe o detector (giroscópio, padrão, ou aceleração) e ajusta o detector por giroscópio em runtime; `GYRO` sem argumentos só mostra os valores. Volta ao padrão no reboot |
| `ORI?` | `ORI yaw=-12.4 pitch=3.1 \|g\|=0.998 still=0` | leitura de orientação para o painel de mapeamento |
| `STAT?` | `STAT up=… hits=… txdrop=… i2c=…` | diagnóstico |
| `DIAG on` / `DIAG off` | `DIAG ok on` e, a cada movimento, `DIAG peak=… rise=… dur=… thr=ok\|no jerk=ok\|no hit=yes\|no` | mede o pico de cada episódio acima de 0,15 g e mostra qual critério (limiar ou jerk) barrou o golpe; desligado por padrão |
| `PLOT on` / `PLOT <n>` / `PLOT off` | `PLOT ok decim=4` e depois `lin:…,thr:…,arm:…,hit:…,gyr:…,pr:…` | gráfico para o Serial Plotter da Arduino IDE: `lin` = \|a − gravidade\| (g), `thr` = limiar do detector ativo (em g no modo aceleração; `-down/100` no modo giroscópio, para comparar com `pr`), `arm` = 0,5 enquanto o detector ativo está armado (no giroscópio: durante a descida), `hit` = 7 no disparo, `gyr` = \|ω\|/100, `pr` = taxa de inclinação da baqueta /100, com sinal (negativa = descendo). Cada linha é o máximo de `n` amostras (padrão 4 → 100 linhas/s). Silencia `HIT`/`DIAG` em texto enquanto ligado |

Placa → host: `HIT d=<device> v=<0..127> t=<µs desde o boot> peak=<g> yaw=<graus> pitch=<graus>`.
`yaw`/`pitch` são opcionais no parser do host (firmware antigo continua funcionando). O timestamp
é `uint32` e dá a volta a cada ~71 min; o host desembrulha.

### Yaw, pitch e drift (modo A)

- `yaw` usa a taxa de azimute do eixo da baqueta: `ψ̇ = [ĝ·ω - (e·ĝ)(e·ω)] / (1 - (e·ĝ)²)`, onde `e` é o eixo da baqueta e `ĝ` é o vetor “para cima” medido. Assim, girar o punho em torno da própria baqueta (roll) não altera o yaw.
- `pitch` é `atan2(eixo da baqueta, plano horizontal)`, relativo ao instante do `CAL`.
- O eixo físico da baqueta é escolhido por `STICK_AXIS` no topo do sketch (`0` = X, `1` = Y, `2` = Z, `-1` desliga o pitch). `STICK_DIR` (`1.0f` ou `-1.0f`) indica se esse eixo aponta para a ponta ou para o cabo. Na montagem atual o X do módulo fica na lateral da baqueta, e o +Y aponta para a mão, então o padrão é `STICK_AXIS 1` (Y) com `STICK_DIR -1.0f`. Ajuste conforme a montagem no hardware.
- `YAW_SIGN` inverte o sentido do yaw se a placa estiver montada ao contrário.
- O `CAL` confirma a imobilidade com um bloco de 300 ms e mede o bias pela média de 1 s. O critério é a estabilidade (desvio-padrão, salto entre metades e acelerômetro firme), não o valor absoluto — um bias grande do sensor não impede a calibração. Movimento aborta com `ERR cal moving` e mantém a referência anterior. Outros erros: `ERR cal few samples` e `ERR cal timeout`. O `CAL ok` inclui `bias=…` para diagnóstico.
- Com a baqueta parada (giroscópio corrigido abaixo de 3 dps por 250 ms), o yaw é congelado e o bias é reajustado lentamente (τ ≈ 2 s). O `ORI` devolve `still=1` nesse estado; o painel mostra “parado”.
- **Limitação:** o giroscópio não tem referência absoluta; o yaw **deriva** com o tempo (minutos). Recalibre a cada 2–3 min. A solução definitiva do projeto é a câmera (modo C), descrita em `docs/camera-integration.md`.

## Aplicação web

- `src/hardware/` — parser do protocolo, sessão do dispositivo (handshake, clock, calibração) e transportes (`webSerial`, `mock`).
- `src/audio/` — AudioContext único, banco de amostras, agendamento por timestamp e playback com velocity/pitch/pan.
- `src/mapping/` — fonte de mapeamento (`selected`/`yaw`/`camera`), setores angulares do yaw, zonas da câmera (`cameraZones.ts`), classificação com confiança (decidida uma vez por golpe) e persistência em `localStorage`.
- `src/camera/` — módulo de câmera (MediaPipe Pose no navegador): tracker, suavização One Euro, buffer temporal, provider e demo. O preview persistente é `components/camera/CameraDock`.
- `src/settings/` — ajustes por peça (sample, volume, threshold, pitch, pan), persistidos em `localStorage`.
- O slider **Threshold** é invertido em relação ao firmware: slider alto = mais sensível. `thr_g = 3,0 − (slider/100)·2,5`, ou seja, slider 94 reproduz o padrão de 0,65 g.
- As amostras em `public/samples/` são sintéticas, geradas por `node scripts/gen-samples.mjs`.
- O painel **Mapeamento** (ícone de engrenagem) ativa o modo `yaw`, envia `CAL`, lê `ORI?` a 4 Hz e simula golpes no modo Demo. O pedal sempre toca bumbo.

## Arquitetura atual

**Sensor de movimento → I²C → ESP32-C3 Super Mini → USB serial → Software no computador → Sistema de áudio → Alto-falantes ou fones de ouvido.**

Ao sugerir modificações, priorize soluções compatíveis com o hardware existente, mantenha a alimentação do sensor em 3,3 V e considere a necessidade de baixa latência na detecção e reprodução dos golpes.