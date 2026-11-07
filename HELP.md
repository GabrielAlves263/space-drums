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
5. Um golpe é confirmado por amplitude **e** derivada (jerk gate), com pico medido numa janela de 120 ms. Movimentar a baqueta devagar não dispara.
6. O instante do golpe é interpolado entre as duas amostras do cruzamento do limiar, e o firmware envia `HIT d=left v=112 t=503563 peak=4.98`.
7. O software no computador converte o timestamp do firmware para o relógio do host e agenda o som no `AudioContext`.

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
| `HELLO` | `HELLO id=left fw=0.1.0` + `IMU …` + `CFG ok …` + `SPACEDRUM_READY` | estado completo |
| `CFG thr=0.650 refr=45 win=120 jerk=0.060` | `CFG ok …` | ajuste em runtime |
| `CAL` | `CAL start n=400` → `CAL ok g=… \|g\|=…` | adota a pose atual como referência |
| `STAT?` | `STAT up=… hits=… txdrop=… i2c=…` | diagnóstico |

Placa → host: `HIT d=<device> v=<0..127> t=<µs desde o boot> peak=<g>`. O timestamp é `uint32` e dá a volta a cada ~71 min; o host desembrulha.

## Aplicação web

- `src/hardware/` — parser do protocolo, sessão do dispositivo (handshake, clock, calibração) e transportes (`webSerial`, `mock`).
- `src/audio/` — AudioContext único, banco de amostras, agendamento por timestamp e playback com velocity/pitch/pan.
- `src/settings/` — ajustes por peça (sample, volume, threshold, pitch, pan), persistidos em `localStorage`.
- O slider **Threshold** é invertido em relação ao firmware: slider alto = mais sensível. `thr_g = 3,0 − (slider/100)·2,5`, ou seja, slider 94 reproduz o padrão de 0,65 g.
- As amostras em `public/samples/` são sintéticas, geradas por `node scripts/gen-samples.mjs`.

## Arquitetura atual

**Sensor de movimento → I²C → ESP32-C3 Super Mini → USB serial → Software no computador → Sistema de áudio → Alto-falantes ou fones de ouvido.**

Ao sugerir modificações, priorize soluções compatíveis com o hardware existente, mantenha a alimentação do sensor em 3,3 V e considere a necessidade de baixa latência na detecção e reprodução dos golpes.