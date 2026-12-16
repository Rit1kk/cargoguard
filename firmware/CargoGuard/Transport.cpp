#include "Config.h"
#include "Packet.h"
#include "SipTrust.h"
#include "secrets.h"
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <sys/time.h>
#include <tuple>

namespace {
QueueHandle_t events, periodic;
char bootId[33];
uint32_t droppedEvents;
bool uploadWorkerReady;

// Some ESP32 core builds verify the chain and hostname but omit the optional
// mbedTLS date check. Check every presented certificate before HTTP sends data.
class CollectorTlsClient : public WiFiClientSecure {
 public:
  int connect(const char* host, uint16_t port, int32_t timeout) override {
    if (!WiFiClientSecure::connect(host, port, timeout)) return 0;
    time_t now = time(nullptr);
    tm utc;
    const mbedtls_x509_crt* cert = getPeerCertificate();
    if (cert && gmtime_r(&now, &utc)) {
      const auto today = std::make_tuple(utc.tm_year + 1900, utc.tm_mon + 1, utc.tm_mday,
                                         utc.tm_hour, utc.tm_min, utc.tm_sec);
      const auto date = [](const mbedtls_x509_time& t) {
        return std::make_tuple(t.year, t.mon, t.day, t.hour, t.min, t.sec);
      };
      while (cert && date(cert->valid_from) <= today && today <= date(cert->valid_to)) {
        cert = cert->next;
        if (!cert) return 1;
      }
    }
    stop();
    Serial.println("TLS peer certificate date check failed");
    return 0;
  }
};

bool acceptStatus(int code) { return code >= 200 && code < 300; }

int64_t clockMs() {
  timeval tv;
  gettimeofday(&tv, nullptr);
  return int64_t(tv.tv_sec) * 1000 + tv.tv_usec / 1000;
}

int postPacket(const Packet& p, int64_t bootEpoch, uint32_t& retryMs) {
  JsonDocument doc;
  doc["device_id"] = CG_DEVICE_ID;
  doc["test"] = CG_VIRTUAL;
  doc["boot_id"] = bootId;
  doc["packet_seq"] = p.seq;
  doc["uptime_ms"] = p.uptimeMs;
  const int64_t capture = bootEpoch + p.uptimeMs;
  time_t seconds = capture / 1000;
  tm utc;
  gmtime_r(&seconds, &utc);
  char stamp[32];
  strftime(stamp, sizeof(stamp), "%Y-%m-%dT%H:%M:%S", &utc);
  char timestamp[40];
  snprintf(timestamp, sizeof(timestamp), "%s.%03uZ", stamp, unsigned(capture % 1000));
  doc["sampled_at"] = timestamp;
  doc["event"] = p.event;
  doc["lid_changed"] = p.lidChanged;
  doc["shock_event"] = p.impact;
  doc["events_dropped"] = p.dropped;
  doc["temperature"] = p.temperature;
  doc["humidity"] = p.humidity;
  doc["accel_x"] = p.x; doc["accel_y"] = p.y; doc["accel_z"] = p.z;
  doc["acceleration"] = p.acceleration;
  doc["tilt"] = p.tilt; doc["pitch"] = p.pitch; doc["roll"] = p.roll;
  doc["lid_open"] = p.lidOpen;
  if (p.countKnown) doc["shock_count"] = p.shocks;
  else doc["shock_count"] = nullptr;
  doc["shock_count_saved"] = p.countSaved;
  const bool alarm = p.lidOpen || p.impact || p.temperature >= 30 || p.humidity >= 75 || p.tilt >= 30;
  doc["status"] = alarm ? "ALERT" : (!isfinite(p.acceleration) || !isfinite(p.temperature) ||
                    !isfinite(p.humidity) || !p.countSaved ? "FAULT" : "SECURE");
  String body;
  if (doc.overflowed() || !body.reserve(measureJson(doc) + 1) ||
      serializeJson(doc, body) != measureJson(doc)) return -1;

  CollectorTlsClient tls;
  tls.setCACert(SIP_CA);
  tls.setHandshakeTimeout(8);
  HTTPClient http;
  http.setConnectTimeout(6000);
  http.setTimeout(6000);
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  if (!http.begin(tls, CG_POST_URL)) return -1;
  const char* headers[] = {"Retry-After"};
  http.collectHeaders(headers, 1);
  http.addHeader("Content-Type", "application/json");
  const int code = http.POST(body);
  if (code == 429 || code == 503) {
    const String value = http.header("Retry-After");
    long secondsToWait = value.toInt();
    if (secondsToWait > 0) retryMs = uint32_t(min(secondsToWait, 86400L)) * 1000;
  }
  http.end();
  return code;
}

void networkTask(void*) {
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(CG_WIFI_SSID, CG_WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
  uint64_t reconnectAt = uptimeMs() + 15000, retryAt = 0, lastSent = 0;
  int64_t bootEpoch = 0;
  uint32_t backoff = 2000;
  for (;;) {
    const uint64_t now = uptimeMs();
    if (WiFi.status() != WL_CONNECTED) {
      if (now >= reconnectAt) {
        WiFi.reconnect();
        reconnectAt = now + 15000;
      }
    } else if (now >= retryAt && clockMs() > 1704067200000LL) {
      if (!bootEpoch) bootEpoch = clockMs() - int64_t(now);
      Packet p;
      const bool important = xQueuePeek(events, &p, 0) == pdTRUE;
      // Periodic packets are replaceable. The event head stays queued until ACK.
      if (important || xQueueReceive(periodic, &p, 0) == pdTRUE) {
        if (p.seq > lastSent || important) {
          uint32_t requestedDelay = 0;
          const int code = postPacket(p, bootEpoch, requestedDelay);
          if (acceptStatus(code)) {
            if (important) xQueueReceive(events, &p, 0);
            lastSent = max(lastSent, p.seq);
            backoff = 2000;
            retryAt = uptimeMs() + 250;
          } else {
            // A rejected event retains its identity for a safe retry.
            Serial.printf("SIP upload failed (%d); monitoring continues\n", code);
            retryAt = uptimeMs() + max(requestedDelay, backoff);
            backoff = min(60000U, backoff * 2);
          }
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}
} // namespace

uint64_t uptimeMs() { return uint64_t(esp_timer_get_time()) / 1000; }

void startTransport() {
  if (!CG_WIFI_SSID[0] || strncmp(CG_POST_URL, "https://", 8) != 0 || !CG_POST_URL[8]) {
    Serial.println("Upload disabled: configure Wi-Fi and an HTTPS ingestion URL in secrets.h");
    return;
  }
  WiFi.mode(WIFI_STA);  // Enable RF entropy before generating the session ID.
  uint8_t bytes[16];
  esp_fill_random(bytes, sizeof(bytes));
  for (unsigned i = 0; i < sizeof(bytes); ++i) snprintf(bootId + 2*i, 3, "%02x", bytes[i]);
  events = xQueueCreate(32, sizeof(Packet));
  periodic = xQueueCreate(1, sizeof(Packet));
  if (events && periodic)
    uploadWorkerReady = xTaskCreate(networkTask, "sip-upload", 12288, nullptr, 1, nullptr) == pdPASS;
  if (!uploadWorkerReady) Serial.println("Network worker unavailable; monitoring locally");
}

void enqueuePacket(Packet packet, bool important) {
  if (!uploadWorkerReady) return;
  packet.dropped = droppedEvents;
  if (!important) xQueueOverwrite(periodic, &packet);
  else if (xQueueSend(events, &packet, 0) != pdTRUE) {
    ++droppedEvents;
    Serial.println("Event buffer full; newest event dropped");
  }
}

