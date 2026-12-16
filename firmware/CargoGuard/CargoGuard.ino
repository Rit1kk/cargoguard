#include "Config.h"
#include "Packet.h"
#include <Wire.h>
#include <nvs.h>
#if CG_OLED == 1
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
#elif CG_OLED == 2
#include <Adafruit_SH110X.h>
Adafruit_SH1106G oled(128, 64, &Wire, -1);
#endif

DHT climate(DHT_PIN, CG_DHT_TYPE);
Packet sample = {};
bool displayReady, imuReady, impactArmed = true;
bool rawLid, stableLid, startup = true;
uint64_t edgeAt, nextClimate, nextImu, nextDisplay, nextPeriodic, nextSave;
uint64_t nextSequence = 1;
nvs_handle_t counterHandle;
bool counterLoaded, dirtyCounter;
uint32_t shockCount;

void saveCount() {
  if (!counterLoaded) {
    if (nvs_open("cargoguard", NVS_READWRITE, &counterHandle) != ESP_OK) return;
    uint32_t stored = 0;
    const esp_err_t result = nvs_get_u32(counterHandle, "shocks", &stored);
    if (result != ESP_OK && result != ESP_ERR_NVS_NOT_FOUND) {
      nvs_close(counterHandle);
      return;
    }
    // Include any impacts observed while NVS was unavailable.
    shockCount = UINT32_MAX - stored < shockCount ? UINT32_MAX : stored + shockCount;
    counterLoaded = true;
  }
  if (dirtyCounter && nvs_set_u32(counterHandle, "shocks", shockCount) == ESP_OK &&
      nvs_commit(counterHandle) == ESP_OK) dirtyCounter = false;
}

bool readRegisters(uint8_t reg, uint8_t* out, uint8_t length) {
  Wire.beginTransmission(IMU_ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(IMU_ADDRESS, length) != length) return false;
  for (uint8_t i = 0; i < length; ++i) out[i] = Wire.read();
  return true;
}

bool setRegister(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(IMU_ADDRESS);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool beginImu() {
  uint8_t id = 0;
  return readRegisters(0x75, &id, 1) && id == 0x68 &&
         setRegister(0x6B, 1) && setRegister(0x1A, 3) && setRegister(0x1C, 0x10);
}

float axisG(const uint8_t* bytes) {
  return int16_t((uint16_t(bytes[0]) << 8) | bytes[1]) / 4096.0f; // MPU6050 +/-8 g
}

bool pollImu(uint64_t now) {
  if (now < nextImu) return false;
  if (!imuReady) imuReady = beginImu();
  uint8_t bytes[6];
  if (!imuReady || !readRegisters(0x3B, bytes, sizeof(bytes))) {
    sample.x = sample.y = sample.z = sample.acceleration = sample.tilt = sample.pitch = sample.roll = NAN;
    imuReady = false;
    nextImu = now + 2000;
    return false;
  }
  nextImu = now + 20;
  const float x = axisG(bytes), y = axisG(bytes+2), z = axisG(bytes+4);
  sample.x = x; sample.y = y; sample.z = z;
  sample.acceleration = sqrtf(x*x + y*y + z*z);
  if (sample.acceleration > 0.05f) {
    sample.pitch = atan2f(-x, hypotf(y, z)) * RAD_TO_DEG;
    sample.roll = atan2f(y, z) * RAD_TO_DEG;
    sample.tilt = atan2f(hypotf(x, y), z) * RAD_TO_DEG;
  } else sample.pitch = sample.roll = sample.tilt = NAN;
  if (sample.acceleration < 1.5f) impactArmed = true;
  if (!impactArmed || sample.acceleration < 2.0f) return false;
  impactArmed = false;
  if (shockCount < UINT32_MAX) ++shockCount;
  dirtyCounter = true;
  saveCount();
  return true;
}

bool pollLid(uint64_t now) {
  const bool open = digitalRead(LID_PIN) == HIGH;
  if (open != rawLid) { rawLid = open; edgeAt = now; }
  if (stableLid == rawLid || now - edgeAt < 30) return false;
  stableLid = rawLid;
  return true;
}

void beginDisplay() {
#if CG_OLED != 0
  Wire.beginTransmission(OLED_ADDRESS);
  if (Wire.endTransmission() != 0) return;
#if CG_OLED == 1
  displayReady = oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS, false, false);
#else
  displayReady = oled.begin(OLED_ADDRESS, false);
#endif
  if (displayReady) { oled.setTextSize(1); oled.setTextColor(1); }
#endif
}

void updateDisplay() {
#if CG_OLED != 0
  if (!displayReady) return;
  oled.clearDisplay();
  oled.setCursor(0, 0);
  oled.println(CG_DEVICE_ID);
  oled.println(stableLid ? "Lid open" : "Lid closed");
  oled.printf("Temp %.1f C\nRH %.1f %%\n", sample.temperature, sample.humidity);
  oled.printf("Shocks %lu\n", (unsigned long)shockCount);
  if (!imuReady || !isfinite(sample.temperature) || !counterLoaded || dirtyCounter)
    oled.println("Check sensors/NVS");
  oled.display();
#endif
}

void setup() {
  Serial.begin(115200);
  pinMode(LID_PIN, INPUT_PULLUP);
  stableLid = rawLid = digitalRead(LID_PIN) == HIGH;
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setTimeOut(25);
  climate.begin();
  sample.temperature = sample.humidity = NAN;
  saveCount();
  beginDisplay();
  startTransport();
}

void loop() {
  const uint64_t now = uptimeMs();
  const bool changed = pollLid(now);
  const bool shock = pollImu(now);
  if (now >= nextClimate) {
    sample.humidity = climate.readHumidity();
    sample.temperature = climate.readTemperature();
    nextClimate = now + 2200;
  }
  if ((!counterLoaded || dirtyCounter) && now >= nextSave) {
    saveCount();
    nextSave = now + 5000;
    if (!counterLoaded || dirtyCounter) Serial.println("Shock count persistence unavailable");
  }
  if (startup || changed || shock || now >= nextPeriodic) {
    sample.seq = nextSequence++;
    sample.uptimeMs = now;
    sample.lidOpen = stableLid;
    sample.shocks = shockCount;
    sample.countKnown = counterLoaded;
    sample.countSaved = counterLoaded && !dirtyCounter;
    sample.lidChanged = changed;
    sample.impact = shock;
    sample.event = changed && shock ? "lid_shock" : shock ? "shock" : changed ? "lid" : startup ? "boot" : "periodic";
    enqueuePacket(sample, startup || shock || changed);
    Serial.printf("seq=%llu event=%s lid=%d shocks=%lu\n", (unsigned long long)sample.seq,
                  sample.event, stableLid, (unsigned long)shockCount);
    if (startup || now >= nextPeriodic) nextPeriodic = now + PERIOD_MS;
    startup = false;
  }
  if (now >= nextDisplay) { updateDisplay(); nextDisplay = now + 500; }
  delay(2);
}

