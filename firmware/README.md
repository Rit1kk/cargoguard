# CargoGuard ESP32 setup

This sketch targets a classic ESP32 DevKit and a Wokwi ESP32-S2. It assumes an MPU6050 accelerometer, a contact switch for the lid, and a DHT11 or DHT22. Check the part numbers and switch polarity against the actual assembly before powering it.

## Wiring

Disconnect power while wiring. Use a common ground and 3.3 V sensor power and logic. Check the pin labels on each breakout. Some modules have onboard pull-ups connected to their supply.

| Connection | Classic ESP32 GPIO | Wokwi ESP32-S2 GPIO |
| --- | ---: | ---: |
| I²C SDA, shared by MPU6050 and optional OLED | 21 | 8 |
| I²C SCL, shared by MPU6050 and optional OLED | 22 | 9 |
| DHT data | 25 | 7 |
| Lid switch to GND | 27 | 6 |

- Tie MPU6050 AD0 low for address 0x68. Mount the sensor rigidly with +Z up in the case's level position. Mark X and Y and verify pitch and roll against the twin after installation.
- Use pull-ups to 3.3 V on SDA and SCL if the modules lack them. For a bare DHT, fit a 4.7–10 kΩ pull-up between data and 3.3 V. Follow the sensor's pinout.
- The lid input uses the internal pull-up. The contact must close to ground with the lid shut. An open contact or disconnected wire reads as an open lid.
- For a display, connect a 128 × 64 I²C SSD1306 or SH1106G at 0x3C. Change `OLED_ADDRESS` in `Config.h` for a different address. Headless operation is the default.

## Build and configure

1. Install the Espressif ESP32 Arduino board package (2.0.17) and select **ESP32 Dev Module** for classic hardware or **ESP32S2 Dev Module** for Wokwi. The board selection selects the GPIO profile. Set flash size and USB/serial options to match your board.
2. Install **DHT sensor library** 1.4.7 by Adafruit and **ArduinoJson** 7.4.2. Accept the library manager's dependencies, including Adafruit Unified Sensor. For a display, install **Adafruit SSD1306** 2.5.18 or **Adafruit SH110X** 2.1.15 with Adafruit GFX and BusIO. Wire, Wi-Fi, HTTPClient, TLS, FreeRTOS and NVS come with the board package. The sketch reads the MPU6050 over Wire.
3. In `CargoGuard/Config.h`, set `CG_DHT_TYPE` to `DHT11` or `DHT22` (default). Set `CG_OLED` to 0 for headless, 1 for SSD1306, or 2 for SH1106G. The display is probed at boot. A missing display allows monitoring to continue. Set `CG_DEVICE_ID` per unit. `CG_VIRTUAL` defaults to false for the classic board and true for the Wokwi S2 profile. Override it when using a physical S2.
4. Copy `CargoGuard/secrets.example.h` to `CargoGuard/secrets.h` if needed. Fill in the 2.4 GHz network name, password and the **HTTPS POST ingestion URL** provisioned for your collector. Confirm write access with the collector owner. Configure the frontend separately with its public GET URL. Keep the local header and compiled binary private. Use Wokwi-GUEST with an empty password only in Wokwi, and use presentation credentials appropriate for the simulator's visibility.
5. Open `CargoGuard/CargoGuard.ino` and compile for the selected board. Flash using the correct serial port. Open Serial Monitor at 115200 baud. Missing upload configuration produces a serial message and still permits local monitoring.

From the repository root, with the board package and libraries installed:

```sh
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/CargoGuard
arduino-cli compile --fqbn esp32:esp32:esp32s2 --build-property "compiler.cpp.extra_flags=-DCG_OLED=1 -DCG_DHT_TYPE=DHT11" firmware/CargoGuard
arduino-cli compile --fqbn esp32:esp32:esp32 --build-property "compiler.cpp.extra_flags=-DCG_OLED=2 -DCG_DHT_TYPE=DHT22" firmware/CargoGuard
```

All three configurations cross-compiled with ESP32 Arduino 2.0.17. On Windows the S2 toolchain needed a short toolchain and build path for a clean exit. If the compiler reports a missing `bits/c++config.h` or exits abnormally after printing the image size, use a short Arduino data and build directory and repeat the build. Physical and Wokwi runtime acceptance is pending.

## Sampling, replay and security

The sensor loop debounces lid changes for 30 ms, targets a 20 ms accelerometer sample interval and reads the DHT every 2.2 seconds. Motion at or above 2 g increments the counter once until a reading below 1.5 g rearms it. Short impulses can fall between samples. Pitch and roll are gravity estimates and can be inaccurate during motion. Missing sensor values serialize as JSON null. The committed shock count survives normal restarts. A failed NVS commit is retried and exposed in `shock_count_saved`. Power loss before a successful commit can lose the last increment.

The uploader sends a boot snapshot, a periodic snapshot every 10 seconds, and priority snapshots for debounced lid transitions and shocks. Both events can share one packet. During a Wi-Fi, clock or HTTPS outage it retains up to 32 priority packets in RAM, including an unacknowledged head. A new priority packet arriving at capacity is dropped and increments `events_dropped`. Only the newest periodic snapshot is retained while queued. Reset or power loss clears the queues. An ambiguous HTTP acknowledgement can cause retransmission.

The device reconnects to Wi-Fi and waits for a plausible SNTP clock before HTTPS. Allow DNS, outbound NTP and HTTPS on the deployment network. The client checks the hostname and certificate chain using the bundled ISRG roots in `SipTrust.h`, checks the presented certificates’ validity periods before sending the HTTP body, disables redirects and retries failed uploads with backoff. A persistent rejection of the queue head needs operator attention. If the collector's trust chain changes, verify the replacement certificate authority and update the bundle before deployment. [ISRG root certificates](https://letsencrypt.org/certificates/)

The POST body retains `device_id`, environmental and motion fields, `lid_open`, `shock_count`, `status` and `test`. Capture time is UTC derived from boot uptime and synchronized wall time. The collector supplies its own receipt timestamp. These additional fields are optional to the frontend.

| Field | Meaning |
| --- | --- |
| `boot_id`, `packet_seq` | Random session per boot and sequence starting at 1. Retries keep the same identity. Gaps are possible. |
| `uptime_ms`, `sampled_at` | Uptime at sampling and reconstructed UTC capture time, including events buffered before clock sync. |
| `event`, `lid_changed`, `shock_event` | Boot, periodic, lid, shock or combined lid/shock snapshot and its independent event flags. |
| `events_dropped`, `shock_count_saved` | Full-queue losses since boot, and whether the count was available and committed at capture. |

## Bench acceptance procedure

Record the board, sensor and display models, sketch configuration, serial trace and corresponding collector packet IDs for each run. Use an empty case or a sensor fixture for motion tests.

1. **Headless boot.** Leave the OLED disconnected with each OLED driver selected in turn. Confirm periodic serial packets, working lid detection and collector updates. Repeat with each matching display connected, and with each supported DHT selected. Check room readings against a reference. Disconnect the DHT or IMU and verify the affected values become unavailable while the lid continues to report.
2. **Lid and orientation.** Shut, open, shut and reopen the lid, holding each state past debounce. Check sequence order, binary lid values and twin positions. With the sensor level, check acceleration near 1 g and tilt near zero. Tilt one marked axis at a time and confirm direction against the model.
3. **Shock persistence.** Use controlled movement on the fixture to cross the configured threshold. Confirm one increment, allow the sensor to settle below the rearm threshold, and repeat. Confirm `shock_count_saved: true`, then power-cycle. Verify a new boot ID, sequence restarting at 1 and the previous shock total.
4. **Outage and replay.** Disconnect the access point while the board remains powered. Make several identifiable lid changes and shock events. Confirm serial sampling continues. Restore connectivity and compare sequence IDs and capture times with the trace. Check that replayed packets appear once in history, preserve simultaneous flags and do not roll the current case pose backward. Repeat with more than 32 pending events and verify the drop count in a subsequent snapshot.
5. **Trust and recovery.** On a test network, temporarily block NTP from cold boot or configure a staging endpoint with an untrusted certificate. Repeat with an expired staging certificate. Confirm local monitoring continues and that the staging server receives no accepted JSON upload. Restore a trusted endpoint and time service and verify reception. With a staging receiver, return a temporary HTTP 429 or 503, then a 2xx, and check that the same event identity is retried.
6. **Simulator and collector.** Run the S2 profile in Wokwi with its matching pin map and virtual flag. Confirm the collector wraps the flat payload as `{receivedAt, data}` and the frontend labels it virtual hardware. Repeat using the physical board with `test: false`. Inspect raw payload, capture time, receipt time and boot/session fields in diagnostics. A successful simulator run or compilation does not establish physical sensor accuracy.
