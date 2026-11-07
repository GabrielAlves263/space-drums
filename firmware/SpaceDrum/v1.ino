
#include <Wire.h>
#include <math.h>

const int SDA_PIN = 4;
const int SCL_PIN = 5;
const uint8_t SENSOR_ADDR = 0x68;

// Ajustes de detecção
const float HIT_THRESHOLD = 0.65f;    // Sensibilidade do golpe
const float RELEASE_THRESHOLD = 0.25f; // Limite para rearmar

const unsigned long MIN_HIT_INTERVAL_MS = 160;
const unsigned long STABLE_TIME_MS = 60;

bool armed = true;
unsigned long lastHitTime = 0;
unsigned long belowThresholdSince = 0;

float readAccelMagnitudeG() {
  Wire.beginTransmission(SENSOR_ADDR);
  Wire.write(0x3B); // Registrador inicial do acelerômetro

  if (Wire.endTransmission(false) != 0) {
    return -1.0f;
  }

  if (Wire.requestFrom(SENSOR_ADDR, (uint8_t)6) != 6) {
    return -1.0f;
  }

  int16_t ax = (Wire.read() << 8) | Wire.read();
  int16_t ay = (Wire.read() << 8) | Wire.read();
  int16_t az = (Wire.read() << 8) | Wire.read();

  // Pressupõe escala de ±2 g: 16384 LSB/g
  float x = ax / 16384.0f;
  float y = ay / 16384.0f;
  float z = az / 16384.0f;

  return sqrtf(x * x + y * y + z * z);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(400000);

  // Acorda o sensor
  Wire.beginTransmission(SENSOR_ADDR);
  Wire.write(0x6B);
  Wire.write(0x00);
  Wire.endTransmission();

  delay(100);

  Serial.println("SPACEDRUM_READY");
}

void loop() {
  unsigned long now = millis();

  float magnitudeG = readAccelMagnitudeG();

  if (magnitudeG < 0.0f) {
    delay(2);
    return;
  }

  // Remove aproximadamente a gravidade estática.
  float dynamicG = fabsf(magnitudeG - 1.0f);

  if (armed) {
    if (dynamicG >= HIT_THRESHOLD &&
        now - lastHitTime >= MIN_HIT_INTERVAL_MS) {

      // Converte a intensidade em uma faixa de 1 a 127.
      int velocity = (int)(
        1.0f + (dynamicG - HIT_THRESHOLD) * 50.0f
      );

      velocity = constrain(velocity, 1, 127);

      Serial.printf("HIT,%d,%lu\n", velocity, now);

      lastHitTime = now;
      armed = false;
      belowThresholdSince = 0;
    }
  } else {
    // Só rearma depois de o movimento se acalmar.
    if (dynamicG < RELEASE_THRESHOLD) {
      if (belowThresholdSince == 0) {
        belowThresholdSince = now;
      }

      bool stable =
        now - belowThresholdSince >= STABLE_TIME_MS;

      bool cooldownPassed =
        now - lastHitTime >= MIN_HIT_INTERVAL_MS;

      if (stable && cooldownPassed) {
        armed = true;
      }
    } else {
      // O movimento voltou a ficar intenso.
      belowThresholdSince = 0;
    }
  }

  delay(2);
}
