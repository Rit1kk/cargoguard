#pragma once
#include <Arduino.h>

struct Packet {
  uint64_t seq, uptimeMs;
  float temperature, humidity, x, y, z, acceleration, tilt, pitch, roll;
  uint32_t shocks, dropped;
  bool lidOpen, countKnown, countSaved, lidChanged, impact;
  const char* event;  // Only string literals enter the queues.
};

uint64_t uptimeMs();
void startTransport();
void enqueuePacket(Packet packet, bool important);

