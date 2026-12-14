# CargoGuard

CargoGuard is a reusable IoT black box for sensitive shipments. Its React and Vite Command Center monitors condition data from the college SIP Collector.

## Start locally

Install the locked dependencies with npm and run the dev server.

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
npm.cmd run dev
```

Set `VITE_SIP_COLLECTOR_URL` in `.env.local` to the supplied public SIP Collector GET endpoint and restart Vite. Set this variable before building for deployment. The collector must allow cross-origin GET requests from the frontend origin. Vite variables are visible in browser bundles and must contain only public configuration. Serve `index.html` for client route requests when deploying the built files.

Use **Simulation** to inspect the interface with an isolated set of three fixture readings. It starts off and returns to live mode when switched off. Live requests poll every 15 seconds with a 10-second timeout. Readings become stale after 90 seconds. Transport failures retain the last successful readings in memory.

## Digital twin

The Three.js viewport shows a rugged transport case. Drag to orbit, use the wheel or pinch to zoom, or use the camera buttons. With the viewport focused, use the arrow keys to orbit, plus or minus to zoom, and Home to reset. A 2D case view appears if WebGL is unavailable.

The reported `lid_open` value drives a representative open or closed position. The current firmware reports total inclination as `tilt`. The optional top-level sensor fields `pitch` and `roll` are angles in degrees. Both must be present for the model to orient. Positive pitch rotates about the case-local X axis and positive roll about Z using the right-hand rule. The two-axis transform uses pitch followed by roll from the neutral case pose. Firmware axis signs and the mounting alignment should be validated when those fields arrive. The lid sensor supplies no hinge angle.

Warnings show the displayed reading's conditions, including a shock counter increase compared with an earlier timestamped reading from the same device. Alert thresholds are provisional and listed below the incident timeline. Recent history is limited to 150 readings from the collector response.

The renderer draws on demand and caps the pixel ratio at 1.25 and the drawing buffer at about one million pixels. It uses batched meshes, flat-color materials, simple lighting, and reduced-motion support.

```powershell
npm.cmd run lint
npm.cmd run build
```
