#include <Wire.h>
#include <math.h>
#include <string.h>

#define DEVICE_ID "left" // "left" | "right" | "pedal"

const int SDA_PIN = 4;
const int SCL_PIN = 5;
const uint8_t SENSOR_ADDR = 0x68;

// Pacing absoluto de amostragem: 2500 us = 400 Hz.
const uint32_t PERIOD_US = 2500;

// Escala de ±8 g. Golpes de baqueta passam de 2 g com facilidade, e a ±2 g o
// sensor satura: a velocity ficaria limitada a ~73 e o pico seria achatado.
const float ACC_LSB_PER_G = 4096.0f; // ±8 g
const float GYR_LSB_PER_DPS = 131.0f; // ±250 dps

// Ajustes de detecção
const float HIT_THRESHOLD = 0.65f;  // g — aplicado sobre |a - gravidade|
const float RELEASE_RATIO = 0.40f;  // rearma abaixo de 0.26 g (equivalente ao 0.25 antigo)
const float JERK_MIN = 0.06f;       // g por amostra (400 Hz) — rejeita gesto lento
const float GRAVITY_TAU_S = 0.25f;  // constante de tempo do filtro de gravidade
const float V_MAX_G = 6.0f;         // teto da curva de velocity

const unsigned long MIN_HIT_INTERVAL_MS = 45; // era 160 → até ~22 golpes/s
const uint32_t MIN_HIT_INTERVAL_US = MIN_HIT_INTERVAL_MS * 1000UL;
const uint32_t HIT_WINDOW_US = 120000UL;      // janela de busca do pico
const uint32_t REARM_STABLE_US = 20000UL;     // 20 ms abaixo do release para rearmar

uint32_t hits = 0;
uint32_t i2cErrors = 0;
uint32_t serialDrops = 0;

struct ImuSample
{
    float ax, ay, az; // g
    float gx, gy, gz; // dps
    uint32_t t_us;
};

// ---------------------------------------------------------------------------
// Driver IMU (MPU-6500 / MPU-6050) — acesso direto aos registradores
// ---------------------------------------------------------------------------

static bool imuWrite(uint8_t reg, uint8_t value)
{
    Wire.beginTransmission(SENSOR_ADDR);
    Wire.write(reg);
    Wire.write(value);
    return Wire.endTransmission() == 0;
}

static bool imuReadRaw(uint8_t reg, uint8_t *buf, uint8_t n)
{
    Wire.beginTransmission(SENSOR_ADDR);
    Wire.write(reg);

    if (Wire.endTransmission(false) != 0)
    {
        return false;
    }

    const uint8_t got = (uint8_t)Wire.requestFrom(SENSOR_ADDR, n);
    if (got != n)
    {
        return false;
    }

    for (uint8_t i = 0; i < n; i++)
    {
        buf[i] = (uint8_t)Wire.read();
    }

    return true;
}

// Lê os dois bytes em variáveis separadas: a ordem de avaliação dos operandos
// de "|" não é especificada, então encadear dois Wire.read() pode inverter os
// bytes dependendo do compilador.
static int16_t be16(const uint8_t *p)
{
    const uint8_t hi = p[0];
    const uint8_t lo = p[1];
    return (int16_t)(((uint16_t)hi << 8) | lo);
}

static uint8_t imuWho = 0;

static bool imuInit()
{
    if (!imuWrite(0x6B, 0x80)) // PWR_MGMT_1: reset
    {
        return false;
    }

    delay(100);

    imuWrite(0x6B, 0x01); // clock = PLL do giroscópio X (era 0x00)
    imuWrite(0x1C, 0x10); // ACCEL_CONFIG: ±8 g  (AFS_SEL = 2 -> 4096 LSB/g)
    imuWrite(0x1B, 0x00); // GYRO_CONFIG:  ±250 dps (131 LSB/dps)
    imuWrite(0x1A, 0x03); // CONFIG: DLPF ~44 Hz

    if (!imuReadRaw(0x75, &imuWho, 1)) // WHO_AM_I
    {
        return false;
    }

    return imuWho == 0x70 || imuWho == 0x68;
}

static bool imuReadSample(ImuSample &s)
{
    uint8_t b[14];

    // 0x3B..0x48: accel X/Y/Z (6) + temp (2) + gyro X/Y/Z (6)
    if (!imuReadRaw(0x3B, b, 14))
    {
        return false;
    }

    s.ax = be16(b + 0) / ACC_LSB_PER_G;
    s.ay = be16(b + 2) / ACC_LSB_PER_G;
    s.az = be16(b + 4) / ACC_LSB_PER_G;

    s.gx = be16(b + 8) / GYR_LSB_PER_DPS;
    s.gy = be16(b + 10) / GYR_LSB_PER_DPS;
    s.gz = be16(b + 12) / GYR_LSB_PER_DPS;

    s.t_us = micros();
    return true;
}

// ---------------------------------------------------------------------------
// Detector de golpe
// ---------------------------------------------------------------------------

struct Hit
{
    uint32_t t_us; // instante interpolado do cruzamento do limiar
    float peakG;   // pico de |a_linear| na janela
    uint8_t vel;   // 0..127
};

class HitDetector
{
public:
    bool update(const ImuSample &s, Hit &out)
    {
        const float dt = PERIOD_US * 1e-6f;

        // 1) Gravidade estimada como VETOR, não como módulo: |a| continua ~1 g
        // quando a baqueta gira, então a versão antiga perdia esses golpes.
        if (!primed_)
        {
            gx_ = s.ax;
            gy_ = s.ay;
            gz_ = s.az;
            primed_ = true;
        }

        // A gravidade é congelada apenas durante o golpe (ARMED). Em QUIET ela
        // volta a convergir: se ficasse congelada até o detector rearmar, uma
        // mudança real de orientação deixaria o residual alto para sempre.
        if (state_ != ARMED)
        {
            const float a = expf(-dt / GRAVITY_TAU_S);
            gx_ = a * gx_ + (1.0f - a) * s.ax;
            gy_ = a * gy_ + (1.0f - a) * s.ay;
            gz_ = a * gz_ + (1.0f - a) * s.az;
        }

        // 2) Aceleração linear: impacto + resultante de rotação
        const float lx = s.ax - gx_;
        const float ly = s.ay - gy_;
        const float lz = s.az - gz_;
        const float mag = sqrtf(lx * lx + ly * ly + lz * lz);
        const float rise = mag - prevMag_;

        bool fired = false;

        switch (state_)
        {
        case IDLE:
        {
            if ((int32_t)(s.t_us - blockUntil_) < 0)
            {
                break;
            }

            // Amplitude E derivada: levantar a baqueta devagar não dispara, e a
            // cauda de um golpe forte (rise negativo) não redispara. Um impacto
            // real sempre tem rise alto, então o gate de jerk não custa golpes.
            if (mag > thr_ && rise > jerk_)
            {
                // Cruzamento do limiar entre duas amostras: dá resolução
                // sub-amostra e é o que permite timing musical preciso.
                const float f = (rise > 1e-4f) ? (mag - thr_) / rise : 1.0f;
                tCross_ = s.t_us - (uint32_t)(f * PERIOD_US);
                peak_ = mag;
                state_ = ARMED;
            }
            break;
        }

        case ARMED:
            if (mag > peak_)
            {
                peak_ = mag; // a força é o pico, não o instante do cruzamento
            }

            if (mag < thr_ * RELEASE_RATIO ||
                (s.t_us - tCross_) > windowUs_)
            {
                out.t_us = tCross_;
                out.peakG = peak_;
                out.vel = velocity(peak_);
                // Refratário medido do INÍCIO do golpe, não do fim da janela:
                // assim 45 ms significa 45 ms entre ataques, não entre caudas.
                blockUntil_ = tCross_ + refrUs_;
                quietSince_ = s.t_us;
                state_ = QUIET;
                fired = true;
            }
            break;

        // O sinal precisa ficar abaixo do release por 20 ms antes de rearmar.
        // Sem isso, uma mudança brusca e sustentada de orientação (giro de 90°
        // em 40 ms) rearmava na hora e disparava uma rajada de "golpes".
        case QUIET:
            if (mag < thr_ * RELEASE_RATIO)
            {
                if ((s.t_us - quietSince_) >= REARM_STABLE_US &&
                    (int32_t)(s.t_us - blockUntil_) >= 0)
                {
                    state_ = IDLE;
                }
            }
            else
            {
                quietSince_ = s.t_us;
            }
            break;
        }

        prevMag_ = mag;
        return fired;
    }

    // Ajustáveis em runtime via CFG
    void setThreshold(float g) { thr_ = g; }
    void setJerk(float g) { jerk_ = g; }
    void setRefractoryMs(uint16_t ms) { refrUs_ = (uint32_t)ms * 1000UL; }
    void setWindowMs(uint16_t ms) { windowUs_ = (uint32_t)ms * 1000UL; }

    float threshold() const { return thr_; }
    float jerk() const { return jerk_; }
    uint16_t refractoryMs() const { return (uint16_t)(refrUs_ / 1000UL); }
    uint16_t windowMs() const { return (uint16_t)(windowUs_ / 1000UL); }

    // Adota o vetor informado como referência de gravidade e rearma limpo.
    // É o que o comando CAL faz: "esta pose é o repouso".
    void prime(float ax, float ay, float az)
    {
        gx_ = ax;
        gy_ = ay;
        gz_ = az;
        primed_ = true;
        state_ = IDLE;
        peak_ = 0.0f;
        prevMag_ = 0.0f;
        tCross_ = 0;
        blockUntil_ = 0;
        quietSince_ = 0;
    }

private:
    static const uint8_t IDLE = 0;
    static const uint8_t ARMED = 1;
    static const uint8_t QUIET = 2;

    // Curva perceptual: expande a faixa útil de dinâmica em vez de saturar
    // tudo em 127 no primeiro golpe firme.
    uint8_t velocity(float peak) const
    {
        float t = (peak - thr_) / (vMax_ - thr_);
        if (t < 0.0f)
        {
            t = 0.0f;
        }
        if (t > 1.0f)
        {
            t = 1.0f;
        }
        return (uint8_t)(127.0f * powf(t, 0.6f) + 0.5f);
    }

    bool primed_ = false;
    uint8_t state_ = IDLE;
    float gx_ = 0.0f, gy_ = 0.0f, gz_ = 0.0f;
    float prevMag_ = 0.0f, peak_ = 0.0f;
    uint32_t tCross_ = 0, blockUntil_ = 0, quietSince_ = 0;

    float thr_ = HIT_THRESHOLD;
    float jerk_ = JERK_MIN;
    float vMax_ = V_MAX_G;
    uint32_t refrUs_ = MIN_HIT_INTERVAL_US;
    uint32_t windowUs_ = HIT_WINDOW_US;
};

HitDetector detector;

// ---------------------------------------------------------------------------
// Saída serial
// ---------------------------------------------------------------------------

// Não bloqueia quando o host não está drenando o buffer CDC: um write travado
// aqui atrasaria a amostragem e o golpe seria perdido.
static void sendLine(const char *buf, int len)
{
    if (len <= 0)
    {
        return;
    }

    if (Serial.availableForWrite() < len)
    {
        serialDrops++;
        return;
    }

    Serial.write((const uint8_t *)buf, len);
}

// Só para o setup. Tenta por até ~100 ms e desiste: bloquear aqui (sem host)
// travaria o boot, e escrever num CDC sem host pode bloquear no core.
static void sendLineBoot(const char *buf, int len)
{
    for (uint8_t i = 0; i < 20; i++)
    {
        if (Serial.availableForWrite() >= len)
        {
            Serial.write((const uint8_t *)buf, len);
            return;
        }
        delay(5);
    }
    serialDrops++;
}

static void sendReady()
{
    static const char msg[] = "SPACEDRUM_READY\r\n";
    sendLineBoot(msg, sizeof(msg) - 1);
}

// ---------------------------------------------------------------------------
// Protocolo (host -> device)
// ---------------------------------------------------------------------------

const uint32_t CAL_SAMPLES = 400; // 1 s a 400 Hz

bool calActive = false;
uint32_t calCount = 0;
uint32_t calStartMs = 0;
double calSumX = 0.0, calSumY = 0.0, calSumZ = 0.0;

char cmdBuf[64];
uint8_t cmdLen = 0;

static void copyToken(char *dst, size_t cap, const char *src)
{
    size_t i = 0;
    while (src[i] != 0 && src[i] != ' ' && i + 1 < cap)
    {
        dst[i] = src[i];
        i++;
    }
    dst[i] = 0;
}

// PING n=<seq> -> PONG n=<seq> t=<us>
// É o handshake E a base do sincronismo de relógio do host.
static void sendPong(const char *args)
{
    const char *n = strstr(args, "n=");
    char seq[16];
    copyToken(seq, sizeof seq, n ? n + 2 : "0");

    char b[56];
    int len = snprintf(b, sizeof b, "PONG n=%s t=%lu\r\n", seq, (unsigned long)micros());
    sendLine(b, len);
}

// HELLO -> estado completo, para o host que conectou depois do boot
static void sendHello()
{
    char b[112];

    int len = snprintf(b, sizeof b, "HELLO id=%s fw=0.1.0\r\n", DEVICE_ID);
    sendLine(b, len);

    len = snprintf(b, sizeof b, "IMU who=0x%02X addr=0x%02X accel=8g gyro=250dps fs=%lu\r\n",
                   imuWho, SENSOR_ADDR, (unsigned long)(1000000UL / PERIOD_US));
    sendLine(b, len);

    len = snprintf(b, sizeof b, "CFG ok thr=%.3f refr=%u win=%u jerk=%.3f\r\n",
                   detector.threshold(),
                   (unsigned)detector.refractoryMs(),
                   (unsigned)detector.windowMs(),
                   detector.jerk());
    sendLine(b, len);

    // sendReady() usa o caminho de boot (com retry bloqueante), que não deve
    // rodar dentro do loop: aqui basta a linha normal.
    static const char ready[] = "SPACEDRUM_READY\r\n";
    sendLine(ready, sizeof(ready) - 1);
}

static void sendStat()
{
    char b[96];
    int len = snprintf(b, sizeof b, "STAT up=%lu hits=%lu txdrop=%lu i2c=%lu\r\n",
                       (unsigned long)(millis() / 1000UL),
                       (unsigned long)hits,
                       (unsigned long)serialDrops,
                       (unsigned long)i2cErrors);
    sendLine(b, len);
}

static void startCal()
{
    calActive = true;
    calCount = 0;
    calStartMs = millis();
    calSumX = calSumY = calSumZ = 0.0;

    char b[40];
    int len = snprintf(b, sizeof b, "CAL start n=%lu\r\n", (unsigned long)CAL_SAMPLES);
    sendLine(b, len);
}

static void finishCal()
{
    if (calCount < CAL_SAMPLES / 4)
    {
        static const char msg[] = "ERR cal few samples\r\n";
        sendLine(msg, sizeof(msg) - 1);
        calActive = false;
        return;
    }

    const float gx = (float)(calSumX / calCount);
    const float gy = (float)(calSumY / calCount);
    const float gz = (float)(calSumZ / calCount);

    detector.prime(gx, gy, gz);

    // |g| deveria ser ~1.000. Longe disso revela erro de escala ou de offset
    // do módulo — útil para saber se o clone está mentindo.
    const float gnorm = sqrtf(gx * gx + gy * gy + gz * gz);

    char b[80];
    int len = snprintf(b, sizeof b, "CAL ok g=%.3f,%.3f,%.3f |g|=%.3f\r\n",
                       gx, gy, gz, gnorm);
    sendLine(b, len);

    calActive = false;
}

// CFG thr=1.125 refr=45 win=120 jerk=0.060
static void applyCfg(char *args)
{
    for (char *tok = strtok(args, " "); tok != nullptr; tok = strtok(nullptr, " "))
    {
        char *eq = strchr(tok, '=');
        if (eq == nullptr)
        {
            continue;
        }
        *eq = 0;
        const float v = atof(eq + 1);

        if (!strcmp(tok, "thr"))
        {
            detector.setThreshold(constrain(v, 0.05f, 8.0f));
        }
        else if (!strcmp(tok, "jerk"))
        {
            detector.setJerk(constrain(v, 0.0f, 2.0f));
        }
        else if (!strcmp(tok, "refr"))
        {
            detector.setRefractoryMs((uint16_t)constrain(v, 0.0f, 1000.0f));
        }
        else if (!strcmp(tok, "win"))
        {
            detector.setWindowMs((uint16_t)constrain(v, 10.0f, 500.0f));
        }
    }

    char b[96];
    int len = snprintf(b, sizeof b, "CFG ok thr=%.3f refr=%u win=%u jerk=%.3f\r\n",
                       detector.threshold(),
                       (unsigned)detector.refractoryMs(),
                       (unsigned)detector.windowMs(),
                       detector.jerk());
    sendLine(b, len);
}

static void handleCommand(char *line)
{
    // Separa o verbo dos argumentos; evita casar "CFGX" com "CFG".
    char *args = line;
    while (*args != 0 && *args != ' ')
    {
        args++;
    }
    if (*args != 0)
    {
        *args = 0;
        args++;
    }

    if (!strcmp(line, "PING"))
    {
        sendPong(args);
        return;
    }
    if (!strcmp(line, "HELLO"))
    {
        sendHello();
        return;
    }
    if (!strcmp(line, "CFG"))
    {
        applyCfg(args);
        return;
    }
    if (!strcmp(line, "CAL"))
    {
        startCal();
        return;
    }
    if (!strcmp(line, "STAT?"))
    {
        sendStat();
        return;
    }

    char b[64];
    int len = snprintf(b, sizeof b, "ERR cmd %s\r\n", line);
    sendLine(b, len);
}

static void pollSerial()
{
    while (Serial.available() > 0)
    {
        const int c = Serial.read();
        if (c < 0)
        {
            break;
        }

        if (c == '\n' || c == '\r')
        {
            if (cmdLen > 0)
            {
                cmdBuf[cmdLen] = 0;
                handleCommand(cmdBuf);
                cmdLen = 0;
            }
            continue;
        }

        if (cmdLen < sizeof(cmdBuf) - 1)
        {
            cmdBuf[cmdLen++] = (char)c;
        }
        else
        {
            cmdLen = 0; // linha longa demais: descarta
        }
    }
}

// ---------------------------------------------------------------------------
// setup / loop
// ---------------------------------------------------------------------------

void setup()
{
    Serial.begin(115200);

    Wire.begin(SDA_PIN, SCL_PIN);
    Wire.setClock(400000);

    const bool imuOk = imuInit();

    char b[112];
    int n = snprintf(b, sizeof b, "BOOT SPACEDRUM fw=0.1.0 id=%s\r\n", DEVICE_ID);
    sendLineBoot(b, n);

    if (!imuOk)
    {
        n = snprintf(b, sizeof b, "ERR imu who=0x%02X addr=0x%02X\r\n",
                     imuWho, SENSOR_ADDR);
        sendLineBoot(b, n);
        sendReady();
        return; // segue no loop para diagnóstico, apenas sem amostrar
    }

    n = snprintf(b, sizeof b, "IMU who=0x%02X addr=0x%02X accel=8g gyro=250dps fs=%lu\r\n",
                 imuWho, SENSOR_ADDR, (unsigned long)(1000000UL / PERIOD_US));
    sendLineBoot(b, n);

    sendReady();
}

void loop()
{
    static uint32_t nextSample = 0;
    static bool started = false;

    if (!started)
    {
        nextSample = micros();
        started = true;
    }

    if ((int32_t)(micros() - nextSample) >= 0)
    {
        nextSample += PERIOD_US;

        // Se atrasou mais de um período inteiro, reancora em vez de disparar
        // uma rajada de amostras para "alcançar" o calendário perdido.
        if ((int32_t)(micros() - nextSample) >= (int32_t)PERIOD_US)
        {
            nextSample = micros() + PERIOD_US;
        }

        ImuSample sample;
        if (imuReadSample(sample))
        {
            if (calActive)
            {
                // Calibração não bloqueia: usa as amostras que já estão sendo lidas.
                calSumX += sample.ax;
                calSumY += sample.ay;
                calSumZ += sample.az;
                calCount++;

                if (calCount >= CAL_SAMPLES)
                {
                    finishCal();
                }
            }
            else
            {
                Hit hit;
                if (detector.update(sample, hit))
                {
                    char b[80];
                    int n = snprintf(b, sizeof b, "HIT d=%s v=%u t=%lu peak=%.2f\r\n",
                                     DEVICE_ID, (unsigned)hit.vel,
                                     (unsigned long)hit.t_us, hit.peakG);
                    sendLine(b, n);
                    hits++;
                }
            }
        }
        else
        {
            i2cErrors++;
            if (i2cErrors % 50 == 0)
            {
                static const char err[] = "ERR i2c\r\n";
                sendLine(err, sizeof(err) - 1);
            }
        }
    }

    pollSerial();

    // Calibração sem I2C suficiente nunca completaria: aborta.
    if (calActive && (millis() - calStartMs) > 3000UL)
    {
        static const char msg[] = "ERR cal timeout\r\n";
        sendLine(msg, sizeof(msg) - 1);
        calActive = false;
    }

    // Dorme o resto do período em vez de girar em loop: o agendamento é
    // absoluto, então o atraso curto do delayMicroseconds não se acumula.
    const int32_t remain = (int32_t)(nextSample - micros());
    if (remain > 700)
    {
        delayMicroseconds((unsigned)remain - 500);
    }
}
