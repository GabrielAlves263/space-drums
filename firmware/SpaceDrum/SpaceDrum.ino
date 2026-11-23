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
// ±2000 dps. Um golpe de baqueta passa fácil de 250 dps (o rebote já chega a
// ~400 dps no pulso), e com o giroscópio saturado tanto o yaw quanto a taxa de
// inclinação ficam errados justamente no golpe.
const float GYR_LSB_PER_DPS = 16.4f; // ±2000 dps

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

// Diagnóstico (comando DIAG): mede cada "episódio" de movimento acima do piso,
// mesmo que não vire HIT, para ver qual critério (limiar ou jerk) barrou.
const float DIAG_FLOOR_G = 0.15f;
const uint32_t DIAG_QUIET_US = 30000UL;   // abaixo do piso por 30 ms fecha o episódio
const uint32_t DIAG_MAX_US = 500000UL;    // episódio longo é fechado à força

// Plot (comando PLOT): imprime o sinal no formato do Serial Plotter da Arduino
// IDE. A cada PLOT_DEFAULT_DECIM amostras sai uma linha com o MÁXIMO do bloco,
// para não perder picos curtos e caber na janela do plotter.
const uint8_t PLOT_DEFAULT_DECIM = 4;     // 400 Hz / 4 = 100 linhas/s
const uint8_t PLOT_MAX_DECIM = 20;

// ---------------------------------------------------------------------------
// Orientação (yaw/pitch) — modo A temporário, até a câmera entrar
// ---------------------------------------------------------------------------

// Eixo físico ao longo da baqueta, usado para pitch, taxa de inclinação e yaw:
// -1 desliga o pitch, 0 = X, 1 = Y, 2 = Z (eixos do MPU-6500).
// Na montagem atual o X do módulo aponta para a lateral da baqueta, então o
// eixo ao longo dela é o Y.
#define STICK_AXIS 1

// Sentido do eixo acima: +1 se ele aponta para a PONTA da baqueta, -1 se
// aponta para o cabo. Confira no PLOT: levantar a ponta deve dar pr > 0.
#define STICK_DIR -1.0f // na montagem atual o +Y aponta para a mão

// Inverta se a placa for montada "ao contrário": o yaw deve crescer para a
// direita do baterista quando ele gira a baqueta em torno do eixo vertical.
#define YAW_SIGN -1.0f // MPU: +Y aponta para a mão, +X para a esquerda => +Z para cima; girar à direita dá ωz < 0

// Movimento tolerado durante o CAL. O critério é a *estabilidade* do sinal,
// não o valor absoluto: o giroscópio pode ter um bias grande (é justamente o
// que o CAL mede), então comparar a leitura crua com zero abortaria o CAL de
// qualquer sensor com offset. Usamos desvio-padrão e deslocamento entre as
// metades da janela.
const float CAL_MAX_GYRO_STD_DPS = 0.8f;
const float CAL_MAX_HALF_SHIFT_DPS = 1.0f;
const float CAL_MAX_ACC_STD_G = 0.03f;
const float CAL_MAX_ACC_DEV_G = 0.10f;

const float ORI_RAD_TO_DEG = 57.2957795f;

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
    imuWrite(0x1B, 0x18); // GYRO_CONFIG:  ±2000 dps (FS_SEL = 3 -> 16.4 LSB/dps)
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

struct DiagResult
{
    float peakG;     // maior |a_linear| do episódio
    float maxRise;   // maior subida entre amostras (g/amostra)
    uint16_t durMs;
    bool thrOk;      // alguma amostra passou do limiar
    bool jerkOk;     // alguma amostra passou do jerk mínimo
    bool bothOk;     // limiar e jerk na mesma amostra (condição de disparo)
    bool hit;        // o detector realmente disparou
};

struct Hit
{
    uint32_t t_us; // instante interpolado do cruzamento do limiar
    float peakG;   // pico de |a_linear| na janela
    float yaw;     // orientação no cruzamento do limiar (graus)
    float pitch;   // inclinação no cruzamento (graus, relativa ao CAL)
    uint8_t vel;   // 0..127
};

class HitDetector
{
public:
    bool update(const ImuSample &s, float yaw, float pitch, Hit &out)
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
                // Guarda a orientação no instante do impacto: no fim da janela
                // a baqueta já girou e o yaw teria mudado.
                crossYaw_ = yaw;
                crossPitch_ = pitch;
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
                out.yaw = crossYaw_;
                out.pitch = crossPitch_;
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

        if (diagOn_)
        {
            diagStep(mag, rise, s.t_us, fired);
        }

        lastMag_ = mag;
        prevMag_ = mag;
        return fired;
    }

    // Diagnóstico: liga/desliga e entrega o último episódio fechado.
    void setDiag(bool on)
    {
        diagOn_ = on;
        diagOpen_ = false;
        diagReady_ = false;
    }

    bool takeDiag(DiagResult &out)
    {
        if (!diagReady_)
        {
            return false;
        }
        out = diagRes_;
        diagReady_ = false;
        return true;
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
        crossYaw_ = 0.0f;
        crossPitch_ = 0.0f;
    }

    // Gravidade estimada (EMA), usada pelo integrador de yaw para saber qual é
    // o eixo vertical do mundo.
    void gravity(float &x, float &y, float &z) const
    {
        x = gx_;
        y = gy_;
        z = gz_;
    }

    // Durante um golpe o acelerômetro satura; o bias não deve ser atualizado
    // nem o yaw congelado com base nesse intervalo.
    bool isArmed() const { return state_ == ARMED; }

    // |a_linear| da última amostra, para o PLOT.
    float lastMag() const { return lastMag_; }

private:
    void diagStep(float mag, float rise, uint32_t t, bool fired)
    {
        if (!diagOpen_)
        {
            if (mag <= DIAG_FLOOR_G)
            {
                return;
            }
            diagOpen_ = true;
            diagStart_ = t;
            diagLastAbove_ = t;
            diagRes_ = DiagResult{0.0f, 0.0f, 0, false, false, false, false};
        }

        if (mag > DIAG_FLOOR_G)
        {
            diagLastAbove_ = t;
        }
        if (mag > diagRes_.peakG)
        {
            diagRes_.peakG = mag;
        }
        if (rise > diagRes_.maxRise)
        {
            diagRes_.maxRise = rise;
        }
        const bool thrNow = mag > thr_;
        const bool jerkNow = rise > jerk_;
        diagRes_.thrOk = diagRes_.thrOk || thrNow;
        diagRes_.jerkOk = diagRes_.jerkOk || jerkNow;
        diagRes_.bothOk = diagRes_.bothOk || (thrNow && jerkNow);
        diagRes_.hit = diagRes_.hit || fired;

        const bool quiet = (t - diagLastAbove_) >= DIAG_QUIET_US;
        const bool tooLong = (t - diagStart_) >= DIAG_MAX_US;
        if (quiet || tooLong)
        {
            diagRes_.durMs = (uint16_t)((diagLastAbove_ - diagStart_) / 1000UL);
            diagReady_ = true;
            diagOpen_ = false;
        }
    }

    bool diagOn_ = false, diagOpen_ = false, diagReady_ = false;
    uint32_t diagStart_ = 0, diagLastAbove_ = 0;
    DiagResult diagRes_{};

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
    float prevMag_ = 0.0f, peak_ = 0.0f, lastMag_ = 0.0f;
    float crossYaw_ = 0.0f, crossPitch_ = 0.0f;
    uint32_t tCross_ = 0, blockUntil_ = 0, quietSince_ = 0;

    float thr_ = HIT_THRESHOLD;
    float jerk_ = JERK_MIN;
    float vMax_ = V_MAX_G;
    uint32_t refrUs_ = MIN_HIT_INTERVAL_US;
    uint32_t windowUs_ = HIT_WINDOW_US;
};

HitDetector detector;

// ---------------------------------------------------------------------------
// Estimador de orientação (modo A)
// ---------------------------------------------------------------------------

float yawDeg = 0.0f;           // relativo ao último CAL
float pitchDeg = 0.0f;         // relativo ao último CAL
float pitchOffsetDeg = 0.0f;   // pitch absoluto no instante do CAL
float gyroBiasX = 0.0f, gyroBiasY = 0.0f, gyroBiasZ = 0.0f;
uint32_t lastOrientationUs = 0;
bool orientationPrimed = false;

// Zero-rate: com a baqueta parada, o yaw fica congelado e o bias é reajustado
// lentamente para compensar temperatura. A histerese evita alternar com ruído.
const float STILL_ENTER_DPS = 3.0f;
const float STILL_EXIT_DPS = 5.0f;
const uint32_t STILL_CONFIRM_US = 250000UL;
const float STILL_BIAS_TAU_S = 2.0f;

bool yawStill = false;
uint32_t yawStillSinceUs = 0;

// Taxa de inclinação da baqueta (dps), com sinal: positiva quando a ponta
// sobe, negativa quando desce (depende de STICK_AXIS/STICK_DIR corretos).
// Base do detector de golpe por giroscópio.
float pitchRateDps = 0.0f;

static float normalizeAngle(float deg)
{
    while (deg >= 180.0f)
    {
        deg -= 360.0f;
    }
    while (deg < -180.0f)
    {
        deg += 360.0f;
    }
    return deg;
}

// Eixo físico da baqueta em coordenadas do corpo. STICK_AXIS=-1 desliga o
// pitch, mas o yaw ainda precisa de um eixo; nesse caso usa X.
static void stickAxis(float &ex, float &ey, float &ez)
{
#if STICK_AXIS == 1
    ex = 0.0f;
    ey = STICK_DIR;
    ez = 0.0f;
#elif STICK_AXIS == 2
    ex = 0.0f;
    ey = 0.0f;
    ez = STICK_DIR;
#else
    ex = STICK_DIR;
    ey = 0.0f;
    ez = 0.0f;
#endif
}

// Inclinação do eixo da baqueta em relação ao plano horizontal. É um ângulo
// absoluto (a gravidade é a referência); o CAL guarda o offset para o host
// receber um pitch relativo, coerente com o yaw zerado.
static float rawPitchDeg(float ax, float ay, float az)
{
#if STICK_AXIS < 0
    (void)ax;
    (void)ay;
    (void)az;
    return 0.0f;
#elif STICK_AXIS == 0
    const float along = ax;
    const float offA = ay;
    const float offB = az;
#elif STICK_AXIS == 1
    const float along = ay;
    const float offA = ax;
    const float offB = az;
#else
    const float along = az;
    const float offA = ax;
    const float offB = ay;
#endif

    return atan2f(along * STICK_DIR, sqrtf(offA * offA + offB * offB)) * ORI_RAD_TO_DEG;
}

// Taxa de azimute da baqueta. Não é simplesmente a componente do giroscópio
// na vertical: com a baqueta inclinada, girar o punho em torno dela (roll)
// geraria yaw falso. A projeção correta é
//   ψ̇ = [ĝ·ω - (e·ĝ)(e·ω)] / (1 - (e·ĝ)²)
// onde e é o eixo da baqueta e ĝ é o vetor "para cima" medido pelo acelerômetro.
static void updateOrientation(const ImuSample &s)
{
    float gx, gy, gz;
    detector.gravity(gx, gy, gz);

    const float gnorm = sqrtf(gx * gx + gy * gy + gz * gz);
    if (gnorm < 0.1f)
    {
        return;
    }

    const float ux = gx / gnorm;
    const float uy = gy / gnorm;
    const float uz = gz / gnorm;

    const float dt = orientationPrimed
                         ? constrain((s.t_us - lastOrientationUs) * 1e-6f, 0.0f, 0.02f)
                         : (PERIOD_US * 1e-6f);
    orientationPrimed = true;
    lastOrientationUs = s.t_us;

    float wx = s.gx - gyroBiasX;
    float wy = s.gy - gyroBiasY;
    float wz = s.gz - gyroBiasZ;
    const float rateMag = sqrtf(wx * wx + wy * wy + wz * wz);

    float ex, ey, ez;
    stickAxis(ex, ey, ez);
    const float axisDotUp = ex * ux + ey * uy + ez * uz;
    const float h2 = 1.0f - axisDotUp * axisDotUp;

    // pitch = asin(e·û). No referencial da placa, û gira como -ω×û, então
    //   d(e·û)/dt = ω·(e×û)   e   pitch' = ω·(e×û) / sqrt(1 - (e·û)²).
    // Com a baqueta quase vertical a inclinação é mal definida: zera.
    if (h2 > 0.04f)
    {
        const float cx = ey * uz - ez * uy;
        const float cy = ez * ux - ex * uz;
        const float cz = ex * uy - ey * ux;
        pitchRateDps = (wx * cx + wy * cy + wz * cz) / sqrtf(h2);
    }
    else
    {
        pitchRateDps = 0.0f;
    }

    // Parado = giroscópio corrigido pequeno e gravidade próxima de 1 g.
    // Não usa o estado do detector durante o golpe: o acelerômetro satura.
    const float accNorm = sqrtf(s.ax * s.ax + s.ay * s.ay + s.az * s.az);
    const bool accelQuiet = fabsf(accNorm - 1.0f) < 0.08f;

    if (!detector.isArmed() && accelQuiet && rateMag < STILL_ENTER_DPS)
    {
        if (yawStillSinceUs == 0)
        {
            yawStillSinceUs = s.t_us;
        }
        else if ((uint32_t)(s.t_us - yawStillSinceUs) >= STILL_CONFIRM_US)
        {
            yawStill = true;
        }
    }
    else
    {
        yawStillSinceUs = 0;
        if (rateMag > STILL_EXIT_DPS)
        {
            yawStill = false;
        }
    }

    if (yawStill)
    {
        // Congela o yaw. O bias só é absorvido quando a baqueta está
        // realmente parada; na faixa de histerese (movimento lento) ele fica
        // intocado para não confundir movimento real com offset.
        if (rateMag < STILL_ENTER_DPS)
        {
            const float alpha = constrain(dt / STILL_BIAS_TAU_S, 0.0f, 1.0f);
            gyroBiasX += alpha * (s.gx - gyroBiasX);
            gyroBiasY += alpha * (s.gy - gyroBiasY);
            gyroBiasZ += alpha * (s.gz - gyroBiasZ);
        }
    }
    else if (h2 > 0.04f)
    {
        const float axisRate = ex * wx + ey * wy + ez * wz;
        const float upRate = ux * wx + uy * wy + uz * wz;
        const float yawRate = ((upRate - axisDotUp * axisRate) / h2) * YAW_SIGN;
        yawDeg = normalizeAngle(yawDeg + yawRate * dt);
    }

    pitchDeg = rawPitchDeg(gx, gy, gz) - pitchOffsetDeg;
}

// ---------------------------------------------------------------------------
// Detector de golpe por giroscópio (padrão para golpes no ar)
// ---------------------------------------------------------------------------
//
// No ar não há impacto: o golpe é a baqueta DESCENDO rápido e FREANDO de
// repente. O detector por aceleração confunde isso com qualquer movimento
// (girar a baqueta já gera aceleração na ponta) e só envia o HIT no fim da
// janela. Aqui o critério é a taxa de inclinação (pitchRateDps):
//   1. armar quando a ponta desce mais rápido que `down` dps;
//   2. acompanhar a velocidade máxima da descida;
//   3. disparar quando ela cai abaixo de `stop` × pico — a freada;
//   4. só vale se a freada vier até `slow` ms depois do pico: abaixar a
//      baqueta devagar desacelera aos poucos e não vira golpe.
// Levantar a baqueta (pr > 0) e o rebote nunca armam o detector.

const float GYRO_DOWN_DPS = 150.0f;          // descida mínima para armar
const float GYRO_STOP_FRAC = 0.30f;          // fração do pico que marca a freada
const uint32_t GYRO_SLOW_US = 80000UL;       // pico → freada mais lento que isso não é golpe
const float GYRO_V_MAX_DPS = 1200.0f;        // velocidade de descida que dá v=127
const float GYRO_REARM_FRAC = 0.5f;          // rearma abaixo de down × 0,5

class GyroStrikeDetector
{
public:
    bool update(float pr, float lin, uint32_t t, float yaw, float pitch, Hit &out)
    {
        const float speed = -pr; // velocidade de descida (positiva descendo)
        bool fired = false;

        switch (state_)
        {
        case IDLE:
            if ((int32_t)(t - blockUntil_) >= 0 && speed > down_)
            {
                state_ = DOWN;
                peakDps_ = speed;
                tPeak_ = t;
                maxLin_ = lin;
            }
            break;

        case DOWN:
        {
            if (lin > maxLin_)
            {
                maxLin_ = lin;
            }
            if (speed > peakDps_)
            {
                peakDps_ = speed;
                tPeak_ = t;
            }

            const float stopAt = peakDps_ * stopFrac_;
            if (speed < stopAt)
            {
                if ((uint32_t)(t - tPeak_) <= slowUs_)
                {
                    // Cruzamento da freada entre duas amostras.
                    const float drop = prevSpeed_ - speed;
                    float f = (drop > 1e-3f) ? (stopAt - speed) / drop : 0.0f;
                    f = constrain(f, 0.0f, 1.0f);

                    out.t_us = t - (uint32_t)(f * PERIOD_US);
                    out.peakG = maxLin_;
                    out.yaw = yaw;
                    out.pitch = pitch;
                    out.vel = velocity(peakDps_);
                    blockUntil_ = out.t_us + refrUs_;
                    fired = true;
                    state_ = REARM;
                }
                else
                {
                    state_ = IDLE; // desaceleração lenta: só abaixou a baqueta
                }
            }
            break;
        }

        // Histerese: com pico alto, a freada (30% do pico) ainda pode estar
        // acima de `down`; sem esperar a descida acabar, redispararia.
        case REARM:
            if (speed < down_ * GYRO_REARM_FRAC &&
                (int32_t)(t - blockUntil_) >= 0)
            {
                state_ = IDLE;
            }
            break;
        }

        prevSpeed_ = speed;
        return fired;
    }

    void reset()
    {
        state_ = IDLE;
        blockUntil_ = 0;
        prevSpeed_ = 0.0f;
    }

    bool isDown() const { return state_ == DOWN; }

    bool enabled = true; // false = usa o detector por aceleração
    float down_ = GYRO_DOWN_DPS;
    float stopFrac_ = GYRO_STOP_FRAC;
    uint32_t slowUs_ = GYRO_SLOW_US;
    float vMaxDps_ = GYRO_V_MAX_DPS;
    uint32_t refrUs_ = MIN_HIT_INTERVAL_US;

private:
    static const uint8_t IDLE = 0;
    static const uint8_t DOWN = 1;
    static const uint8_t REARM = 2;

    // Mesma curva perceptual do detector por aceleração, sobre a velocidade
    // de descida. Mínimo 1: v=0 seria um golpe mudo no app.
    uint8_t velocity(float peakDps) const
    {
        float t = (peakDps - down_) / (vMaxDps_ - down_);
        t = constrain(t, 0.0f, 1.0f);
        const uint8_t v = (uint8_t)(127.0f * powf(t, 0.6f) + 0.5f);
        return v < 1 ? 1 : v;
    }

    uint8_t state_ = IDLE;
    float peakDps_ = 0.0f, prevSpeed_ = 0.0f, maxLin_ = 0.0f;
    uint32_t tPeak_ = 0, blockUntil_ = 0;
};

GyroStrikeDetector gyroDet;

static void resetOrientationReference(float ax, float ay, float az)
{
    yawDeg = 0.0f;
    pitchOffsetDeg = rawPitchDeg(ax, ay, az);
    pitchDeg = 0.0f;
    orientationPrimed = false;
    lastOrientationUs = 0;
    yawStill = false;
    yawStillSinceUs = 0;
}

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

const uint32_t CAL_SAMPLES = 400;   // 1 s a 400 Hz
const uint32_t CAL_EVAL_SAMPLES = 120; // 300 ms para confirmar imobilidade
const float CAL_STILL_STD_DPS = 0.6f;
// Espera + amostragem precisa caber no watchdog do host (6 s).
const uint32_t CAL_TIMEOUT_MS = 4500;

bool calActive = false;
// Duas fases: confirmar imobilidade (bloco de 300 ms) e coletar o bias de
// fato. O gesto natural é apontar para a caixa e só então clicar.
bool calSampling = false;
bool calGotSample = false;
uint32_t calCount = 0;
uint32_t calEvalCount = 0;
uint32_t calStartMs = 0;

// Bloco de avaliação de imobilidade (média e variância por eixo).
double calEvalSumGx = 0.0, calEvalSumGy = 0.0, calEvalSumGz = 0.0;
double calEvalSumSqGx = 0.0, calEvalSumSqGy = 0.0, calEvalSumSqGz = 0.0;

// Amostragem do bias: médias, variâncias e metades para detectar movimento.
double calSumX = 0.0, calSumY = 0.0, calSumZ = 0.0;
double calSumSqX = 0.0, calSumSqY = 0.0, calSumSqZ = 0.0;
double calSumGx = 0.0, calSumGy = 0.0, calSumGz = 0.0;
double calSumSqGx = 0.0, calSumSqGy = 0.0, calSumSqGz = 0.0;
double calSumGx1 = 0.0, calSumGy1 = 0.0, calSumGz1 = 0.0;
double calSumGx2 = 0.0, calSumGy2 = 0.0, calSumGz2 = 0.0;

char cmdBuf[64];
uint8_t cmdLen = 0;

// Estado do PLOT. 0 = desligado; senão, quantas amostras por linha.
uint8_t plotDecim = 0;
uint8_t plotCount = 0;
float plotLin = 0.0f, plotGyr = 0.0f, plotPr = 0.0f;
bool plotArmed = false, plotHit = false;

// Acumula o máximo do bloco e imprime uma linha a cada plotDecim amostras.
// Séries: lin = |a - gravidade| (g), thr = limiar do detector ativo (em g no
// modo aceleração; -down/100 no modo giroscópio, para comparar com pr),
// arm = detector ativo armado, hit = marcador no instante do disparo,
// gyr = |ω| / 100 (centenas de dps), pr = taxa de inclinação / 100, com sinal
// (negativa = ponta descendo).
static void plotSample(float lin, float gyrDps, float prDps, bool armed, bool hit)
{
    if (lin > plotLin)
    {
        plotLin = lin;
    }
    if (gyrDps > plotGyr)
    {
        plotGyr = gyrDps;
    }
    // Com sinal: guarda o valor de maior módulo do bloco.
    if (fabsf(prDps) > fabsf(plotPr))
    {
        plotPr = prDps;
    }
    plotArmed = plotArmed || armed;
    plotHit = plotHit || hit;

    if (++plotCount < plotDecim)
    {
        return;
    }

    char b[112];
    int len = snprintf(b, sizeof b,
                       "lin:%.2f,thr:%.2f,arm:%.1f,hit:%.1f,gyr:%.2f,pr:%.2f\r\n",
                       plotLin,
                       gyroDet.enabled ? -gyroDet.down_ / 100.0f : detector.threshold(),
                       plotArmed ? 0.5f : 0.0f,
                       plotHit ? 7.0f : 0.0f,
                       plotGyr / 100.0f,
                       plotPr / 100.0f);
    sendLine(b, len);

    plotCount = 0;
    plotLin = 0.0f;
    plotGyr = 0.0f;
    plotPr = 0.0f;
    plotArmed = false;
    plotHit = false;
}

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

    int len = snprintf(b, sizeof b, "HELLO id=%s fw=0.3.0\r\n", DEVICE_ID);
    sendLine(b, len);

    len = snprintf(b, sizeof b, "IMU who=0x%02X addr=0x%02X accel=8g gyro=2000dps fs=%lu\r\n",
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

// ORI? -> leitura de orientação para o painel de mapeamento.
static void sendOrientation()
{
    float gx, gy, gz;
    detector.gravity(gx, gy, gz);
    const float gnorm = sqrtf(gx * gx + gy * gy + gz * gz);

    char b[96];
    int len = snprintf(b, sizeof b, "ORI yaw=%.1f pitch=%.1f |g|=%.3f still=%u\r\n",
                       yawDeg, pitchDeg, gnorm, yawStill ? 1U : 0U);
    sendLine(b, len);
}

static float calStd(double sum, double sumSq, uint32_t n)
{
    if (n == 0)
    {
        return 0.0f;
    }
    const double mean = sum / n;
    const double var = sumSq / n - mean * mean;
    return var > 0.0 ? sqrtf((float)var) : 0.0f;
}

static void resetCalEval()
{
    calEvalCount = 0;
    calEvalSumGx = calEvalSumGy = calEvalSumGz = 0.0;
    calEvalSumSqGx = calEvalSumSqGy = calEvalSumSqGz = 0.0;
}

static void resetCalSums()
{
    calCount = 0;
    calSumX = calSumY = calSumZ = 0.0;
    calSumSqX = calSumSqY = calSumSqZ = 0.0;
    calSumGx = calSumGy = calSumGz = 0.0;
    calSumSqGx = calSumSqGy = calSumSqGz = 0.0;
    calSumGx1 = calSumGy1 = calSumGz1 = 0.0;
    calSumGx2 = calSumGy2 = calSumGz2 = 0.0;
}

static void startCal()
{
    calActive = true;
    calSampling = false;
    calGotSample = false;
    calStartMs = millis();
    resetCalEval();
    resetCalSums();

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
        calSampling = false;
        orientationPrimed = false;
        return;
    }

    const uint32_t n = calCount;
    const float gx = (float)(calSumX / n);
    const float gy = (float)(calSumY / n);
    const float gz = (float)(calSumZ / n);

    // Movimento contamina o bias. Como o bias pode ser grande, o critério é a
    // estabilidade: desvio-padrão baixo, sem salto entre as metades da janela
    // e acelerômetro com direção/módulo firmes.
    const float stdGx = calStd(calSumGx, calSumSqGx, n);
    const float stdGy = calStd(calSumGy, calSumSqGy, n);
    const float stdGz = calStd(calSumGz, calSumSqGz, n);
    const float stdG = sqrtf(stdGx * stdGx + stdGy * stdGy + stdGz * stdGz);

    const float stdAx = calStd(calSumX, calSumSqX, n);
    const float stdAy = calStd(calSumY, calSumSqY, n);
    const float stdAz = calStd(calSumZ, calSumSqZ, n);
    const float stdA = sqrtf(stdAx * stdAx + stdAy * stdAy + stdAz * stdAz);

    const uint32_t half = CAL_SAMPLES / 2;
    const uint32_t half2 = CAL_SAMPLES - half;
    const float shiftX = (float)(calSumGx1 / half - calSumGx2 / half2);
    const float shiftY = (float)(calSumGy1 / half - calSumGy2 / half2);
    const float shiftZ = (float)(calSumGz1 / half - calSumGz2 / half2);
    const float halfShift = sqrtf(shiftX * shiftX + shiftY * shiftY + shiftZ * shiftZ);

    const float accNorm = sqrtf(gx * gx + gy * gy + gz * gz);
    if (stdG > CAL_MAX_GYRO_STD_DPS ||
        halfShift > CAL_MAX_HALF_SHIFT_DPS ||
        stdA > CAL_MAX_ACC_STD_G ||
        fabsf(accNorm - 1.0f) > CAL_MAX_ACC_DEV_G)
    {
        static const char msg[] = "ERR cal moving\r\n";
        sendLine(msg, sizeof(msg) - 1);
        calActive = false;
        calSampling = false;
        orientationPrimed = false;
        return;
    }

    gyroBiasX = (float)(calSumGx / n);
    gyroBiasY = (float)(calSumGy / n);
    gyroBiasZ = (float)(calSumGz / n);

    detector.prime(gx, gy, gz);
    gyroDet.reset();
    resetOrientationReference(gx, gy, gz);

    // |g| deveria ser ~1.000. Longe disso revela erro de escala ou de offset
    // do módulo — útil para saber se o clone está mentindo. O bias vai junto
    // porque é o principal suspeito quando o yaw anda sozinho.
    char b[160];
    int len = snprintf(b, sizeof b,
                       "CAL ok g=%.3f,%.3f,%.3f |g|=%.3f yaw=0.0 pitch=0.0 "
                       "bias=%.3f,%.3f,%.3f\r\n",
                       gx, gy, gz, accNorm, gyroBiasX, gyroBiasY, gyroBiasZ);
    sendLine(b, len);

    calActive = false;
    calSampling = false;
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
            gyroDet.refrUs_ = (uint32_t)constrain(v, 0.0f, 1000.0f) * 1000UL;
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

// GYRO [on|off] [down=150] [stop=0.30] [slow=80] [vmax=1200]
// on = detector por giroscópio (golpe no ar), off = detector por aceleração.
static void applyGyro(char *args)
{
    for (char *tok = strtok(args, " "); tok != nullptr; tok = strtok(nullptr, " "))
    {
        if (!strcmp(tok, "on"))
        {
            gyroDet.enabled = true;
            gyroDet.reset();
            continue;
        }
        if (!strcmp(tok, "off"))
        {
            gyroDet.enabled = false;
            continue;
        }

        char *eq = strchr(tok, '=');
        if (eq == nullptr)
        {
            continue;
        }
        *eq = 0;
        const float v = atof(eq + 1);

        if (!strcmp(tok, "down"))
        {
            gyroDet.down_ = constrain(v, 20.0f, 1500.0f);
        }
        else if (!strcmp(tok, "stop"))
        {
            gyroDet.stopFrac_ = constrain(v, 0.05f, 0.9f);
        }
        else if (!strcmp(tok, "slow"))
        {
            gyroDet.slowUs_ = (uint32_t)constrain(v, 10.0f, 500.0f) * 1000UL;
        }
        else if (!strcmp(tok, "vmax"))
        {
            gyroDet.vMaxDps_ = constrain(v, 100.0f, 2000.0f);
        }
    }

    // vmax precisa ficar acima de down, senão a curva de velocity divide por ~0.
    if (gyroDet.vMaxDps_ < gyroDet.down_ + 50.0f)
    {
        gyroDet.vMaxDps_ = gyroDet.down_ + 50.0f;
    }

    char b[96];
    int len = snprintf(b, sizeof b, "GYRO ok on=%u down=%.0f stop=%.2f slow=%lu vmax=%.0f\r\n",
                       gyroDet.enabled ? 1U : 0U, gyroDet.down_, gyroDet.stopFrac_,
                       (unsigned long)(gyroDet.slowUs_ / 1000UL), gyroDet.vMaxDps_);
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
    if (!strcmp(line, "GYRO"))
    {
        applyGyro(args);
        return;
    }
    if (!strcmp(line, "STAT?"))
    {
        sendStat();
        return;
    }
    if (!strcmp(line, "DIAG"))
    {
        const bool on = !strcmp(args, "on");
        detector.setDiag(on);
        char b[32];
        int len = snprintf(b, sizeof b, "DIAG ok %s\r\n", on ? "on" : "off");
        sendLine(b, len);
        return;
    }
    // PLOT on | PLOT off | PLOT <n> (n amostras por linha, 1..20)
    if (!strcmp(line, "PLOT"))
    {
        if (!strcmp(args, "on"))
        {
            plotDecim = PLOT_DEFAULT_DECIM;
        }
        else if (!strcmp(args, "off") || *args == 0)
        {
            plotDecim = 0;
        }
        else
        {
            plotDecim = (uint8_t)constrain(atoi(args), 1, (int)PLOT_MAX_DECIM);
        }
        plotCount = 0;
        plotLin = plotGyr = plotPr = 0.0f;
        plotArmed = plotHit = false;

        char b[40];
        int len = snprintf(b, sizeof b, "PLOT ok decim=%u\r\n", (unsigned)plotDecim);
        sendLine(b, len);
        return;
    }
    if (!strcmp(line, "ORI?"))
    {
        sendOrientation();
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
    int n = snprintf(b, sizeof b, "BOOT SPACEDRUM fw=0.3.0 id=%s\r\n", DEVICE_ID);
    sendLineBoot(b, n);

    if (!imuOk)
    {
        n = snprintf(b, sizeof b, "ERR imu who=0x%02X addr=0x%02X\r\n",
                     imuWho, SENSOR_ADDR);
        sendLineBoot(b, n);
        sendReady();
        return; // segue no loop para diagnóstico, apenas sem amostrar
    }

    n = snprintf(b, sizeof b, "IMU who=0x%02X addr=0x%02X accel=8g gyro=2000dps fs=%lu\r\n",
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
                calGotSample = true;

                if (!calSampling)
                {
                    // Fase 1: bloco de 300 ms para confirmar que o sinal está
                    // estável. Não compara com zero: o bias pode ser grande
                    // (é justamente o que o CAL mede).
                    calEvalSumGx += sample.gx;
                    calEvalSumGy += sample.gy;
                    calEvalSumGz += sample.gz;
                    calEvalSumSqGx += sample.gx * sample.gx;
                    calEvalSumSqGy += sample.gy * sample.gy;
                    calEvalSumSqGz += sample.gz * sample.gz;
                    calEvalCount++;

                    if (calEvalCount >= CAL_EVAL_SAMPLES)
                    {
                        const float sx = calStd(calEvalSumGx, calEvalSumSqGx, calEvalCount);
                        const float sy = calStd(calEvalSumGy, calEvalSumSqGy, calEvalCount);
                        const float sz = calStd(calEvalSumGz, calEvalSumSqGz, calEvalCount);
                        const float stdTotal = sqrtf(sx * sx + sy * sy + sz * sz);

                        if (stdTotal <= CAL_STILL_STD_DPS)
                        {
                            calSampling = true;
                            resetCalSums();
                        }
                        else
                        {
                            // Ainda se mexendo: recomeça o bloco.
                            resetCalEval();
                        }
                    }
                }
                else
                {
                    // Fase 2: coleta o bias de verdade.
                    calSumX += sample.ax;
                    calSumY += sample.ay;
                    calSumZ += sample.az;
                    calSumSqX += sample.ax * sample.ax;
                    calSumSqY += sample.ay * sample.ay;
                    calSumSqZ += sample.az * sample.az;

                    calSumGx += sample.gx;
                    calSumGy += sample.gy;
                    calSumGz += sample.gz;
                    calSumSqGx += sample.gx * sample.gx;
                    calSumSqGy += sample.gy * sample.gy;
                    calSumSqGz += sample.gz * sample.gz;

                    if (calCount < CAL_SAMPLES / 2)
                    {
                        calSumGx1 += sample.gx;
                        calSumGy1 += sample.gy;
                        calSumGz1 += sample.gz;
                    }
                    else
                    {
                        calSumGx2 += sample.gx;
                        calSumGy2 += sample.gy;
                        calSumGz2 += sample.gz;
                    }

                    calCount++;

                    if (calCount >= CAL_SAMPLES)
                    {
                        finishCal();
                    }
                }
            }
            else
            {
                updateOrientation(sample);

                // O detector por aceleração roda sempre: ele mantém a
                // estimativa de gravidade usada pela orientação. Só o
                // detector ativo gera HIT.
                Hit accHit;
                const bool accFired = detector.update(sample, yawDeg, pitchDeg, accHit);

                Hit gyroHit;
                const bool gyroFired = gyroDet.update(pitchRateDps, detector.lastMag(),
                                                      sample.t_us, yawDeg, pitchDeg, gyroHit);

                const bool fired = gyroDet.enabled ? gyroFired : accFired;
                const Hit &hit = gyroDet.enabled ? gyroHit : accHit;
                const bool armed = gyroDet.enabled ? gyroDet.isDown() : detector.isArmed();

                // Com PLOT ligado, só sai o gráfico: linhas de texto HIT/DIAG
                // atrapalham o Serial Plotter. O disparo aparece na série "hit".
                if (plotDecim > 0)
                {
                    const float wx = sample.gx - gyroBiasX;
                    const float wy = sample.gy - gyroBiasY;
                    const float wz = sample.gz - gyroBiasZ;
                    plotSample(detector.lastMag(),
                               sqrtf(wx * wx + wy * wy + wz * wz),
                               pitchRateDps,
                               armed, fired);
                    if (fired)
                    {
                        hits++;
                    }
                    DiagResult discard;
                    detector.takeDiag(discard);
                }
                else if (fired)
                {
                    char b[96];
                    int n = snprintf(b, sizeof b,
                                     "HIT d=%s v=%u t=%lu peak=%.2f yaw=%.1f pitch=%.1f\r\n",
                                     DEVICE_ID, (unsigned)hit.vel,
                                     (unsigned long)hit.t_us, hit.peakG,
                                     hit.yaw, hit.pitch);
                    sendLine(b, n);
                    hits++;
                }

                DiagResult d;
                if (detector.takeDiag(d))
                {
                    char b[112];
                    int n = snprintf(b, sizeof b,
                                     "DIAG peak=%.2f rise=%.3f dur=%u thr=%s jerk=%s hit=%s\r\n",
                                     d.peakG, d.maxRise, (unsigned)d.durMs,
                                     d.thrOk ? "ok" : "no", d.jerkOk ? "ok" : "no",
                                     d.hit ? "yes" : "no");
                    sendLine(b, n);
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

    // Espera por imobilidade + amostragem precisam terminar dentro do timeout.
    // Se nunca veio amostra, o IMU não respondeu; se veio mas o sinal nunca
    // estabilizou, o problema foi movimento.
    if (calActive && (millis() - calStartMs) > CAL_TIMEOUT_MS)
    {
        static const char moving[] = "ERR cal moving\r\n";
        static const char timeout[] = "ERR cal timeout\r\n";
        const bool neverStill = calGotSample && !calSampling;
        const char *msg = neverStill ? moving : timeout;
        sendLine(msg, (int)strlen(msg));
        calActive = false;
        calSampling = false;
        orientationPrimed = false;
    }

    // Dorme o resto do período em vez de girar em loop: o agendamento é
    // absoluto, então o atraso curto do delayMicroseconds não se acumula.
    const int32_t remain = (int32_t)(nextSample - micros());
    if (remain > 700)
    {
        delayMicroseconds((unsigned)remain - 500);
    }
}
