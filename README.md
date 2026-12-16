# CargoGuard

CargoGuard is a reusable IoT black box for sensitive shipments. Its React and Vite Command Center monitors condition data from the college SIP Collector.

For board selection, pin assignments, upload configuration and bench acceptance tests, see the [firmware guide](firmware/README.md).

## Start locally

Install the locked dependencies with npm and run the dev server.

```powershell
npm.cmd ci
npm.cmd run dev
```

The Command Center defaults to the public SIP Collector. To use a different public GET endpoint, set `VITE_SIP_COLLECTOR_URL` in `.env.local`, then restart Vite or rebuild for deployment. The collector must allow cross-origin GET requests from the frontend origin. Vite variables are visible in browser bundles and must contain only public configuration. Serve `index.html` for client route requests when deploying the built files.

Use **Data source** to select **Live API** or **Local Demo**. **Refresh** requests the collector immediately in Live API, which also polls every 5 seconds with a 10-second timeout. Concurrent refreshes share one request. Selecting Live API or reconnecting requests the collector immediately when its rate limit permits. HTTP 429 pauses polling and manual refresh for the server’s Retry-After interval or an exponential delay starting at 10 seconds, whichever is longer. Device freshness uses capture and receipt times when both are available. Legacy packets use their collector receipt time. Readings become stale after 90 seconds. Receipt and incident timestamps use Asia/Kolkata (IST). Transport failures retain only the last successful collector readings in memory. Collector records with `test: true` are labeled virtual hardware and stay in Live API mode. Local Demo displays its isolated fixture readings only when selected.

## SIP-hosted build

Run `npm.cmd run build:sip` and upload only `dist-sip/index.html` to SIP. The file contains the dashboard JavaScript, CSS, and Three.js. The sandbox must permit inline scripts and HTTPS requests to the public collector. The build uses the same `VITE_SIP_COLLECTOR_URL` override as the standard build. If you change the feed, its CORS policy needs to allow the sandbox’s opaque `null` origin. The SIP sidebar keeps route state in memory, so reopening the dashboard starts at the Command Center.

## Capstone history

Telemetry, Black Box and Reports use up to 1,200 timestamped collector packets per feed in this browser. Local Demo packets stay out of the archive. When browser storage is blocked, including in an opaque-origin SIP iframe, history lasts for the current page visit. Historical charts leave missing sensor readings and reception gaps blank. Black Box searches observed incidents and opens their packets in the digital twin. Reports group packets by device and boot ID when available. Legacy groups can span device restarts. CSV downloads use UTC timestamps. The SIP build exposes copyable CSV text when its sandbox restricts downloads.

## Telemetry diagnostics

Expand **Telemetry diagnostics** below the incident timeline to inspect API health, device packet freshness, successful fetch time, collector receipt time, successful request latency and the original accepted sensor payload. New firmware also exposes the boot ID, packet sequence, capture time, event type and buffer loss count. Local Demo has its own snapshot and pauses the API connection.

All subscribers share one poller and a tab-local cache of up to 150 distinct readings. Network requests bypass the browser HTTP cache. Failed, invalid and timed-out responses preserve the accepted live snapshot. Automatic network-error retries back off to one minute, and a browser reconnect triggers a retry. A repeated collector response can update fetch diagnostics while the device receipt continues to age.

Wokwi and physical ESP32 firmware use the same collector envelope and sensor names. Collector receipt time orders packets across device restarts. A reset shock counter establishes a new baseline. Conflicting packets for the same device, hardware mode and receipt time retain the first accepted state. The collector contract provides no independent heartbeat or device sampling sequence. The UI can verify receipt freshness only. Reloading the tab clears its cache.

## Digital twin

The Three.js viewport shows a rugged transport case. Drag to orbit, use the wheel or pinch to zoom, or use the camera buttons. With the viewport focused, use the arrow keys to orbit, plus or minus to zoom, and Home to reset. A 2D case view appears if WebGL is unavailable.

The reported `lid_open` value drives a representative open or closed position. The collector reports total inclination as `tilt`. The optional sensor fields `pitch` and `roll` are angles in degrees. Both must be present for the model to orient. Positive pitch rotates about the case-local X axis and positive roll about Z using the right-hand rule. The two-axis transform uses pitch followed by roll from the neutral case pose. Firmware axis signs and the mounting alignment should be validated when those fields arrive. The lid sensor supplies no hinge angle.

Warnings show the displayed reading's conditions, including a shock counter increase compared with an earlier timestamped reading from the same device. Alert thresholds are provisional and listed below the incident timeline. Recent history is limited to 150 accepted readings in memory.

The renderer draws on demand and caps the pixel ratio at 1.25 and the drawing buffer at about one million pixels. It uses batched meshes, flat-color materials, simple lighting, and reduced-motion support.

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
```
