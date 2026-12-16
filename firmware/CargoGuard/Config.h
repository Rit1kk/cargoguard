#pragma once
#include <Arduino.h>
#include <DHT.h>

#if CONFIG_IDF_TARGET_ESP32S2
constexpr int SDA_PIN = 8, SCL_PIN = 9, DHT_PIN = 7, LID_PIN = 6;
constexpr bool DEFAULT_VIRTUAL = true;
#elif CONFIG_IDF_TARGET_ESP32
constexpr int SDA_PIN = 21, SCL_PIN = 22, DHT_PIN = 25, LID_PIN = 27;
constexpr bool DEFAULT_VIRTUAL = false;
#else
#error Select ESP32 Dev Module or ESP32S2 Dev Module
#endif

#ifndef CG_DHT_TYPE
#define CG_DHT_TYPE DHT22
#endif
static_assert(CG_DHT_TYPE == DHT11 || CG_DHT_TYPE == DHT22, "Select DHT11 or DHT22");
// Panel driver: 0 = disabled, 1 = SSD1306, 2 = SH1106G (128 x 64 I2C).
#ifndef CG_OLED
#define CG_OLED 0
#endif
#if CG_OLED < 0 || CG_OLED > 2
#error Unsupported CG_OLED selection
#endif
#ifndef CG_DEVICE_ID
#define CG_DEVICE_ID "CG-001"
#endif
#ifndef CG_VIRTUAL
#define CG_VIRTUAL DEFAULT_VIRTUAL
#endif
constexpr uint8_t IMU_ADDRESS = 0x68, OLED_ADDRESS = 0x3C;
constexpr uint32_t PERIOD_MS = 10000;

