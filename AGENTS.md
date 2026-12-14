# CargoGuard engineering standards

CargoGuard is a reusable IoT black box for high-value and sensitive shipments, including electronics, precision instruments and fragile equipment. Use a rugged transport case as the Command Center reference model.

- Build the current roadmap phase only. Keep later-phase navigation visibly marked as planned.
- Use React, JavaScript, Vite, React Router and custom CSS. Reuse installed libraries where the feature needs them. Add dependencies only with a documented reason.
- Keep telemetry normalization, freshness and incident derivation separate from presentation. Preserve valid zero and false values, units, and collector timestamps. Render unavailable values explicitly.
- Use a configurable public GET feed. Keep secrets and private service credentials outside Git and browser bundles. Treat every Vite environment variable as public.
- Distinguish confirmed collector readings, cached readings, firmware test markers and simulation in every relevant view. Preserve independent alerts from the same reading.
- Treat total inclination as a scalar. Animate rigid-body orientation only with a valid, device-aligned pitch and roll pair. Treat the lid sensor as binary. Model dimensions, the open pose and rendered hardware placement are visual references.
- Keep the transport case viewer functional with and without WebGL. Cap GPU resolution, render on demand, honor reduced motion, and release event listeners, controls and GPU resources on unmount.
- Target Intel Pentium Silver, integrated graphics and 8 GB RAM. Prefer bounded in-memory history, single-flight polling and event-driven drawing. Profile before adding continuous rendering, expensive effects or large bundles.
- Follow `DESIGN.md`. Use keyboard-accessible controls, visible focus, text alongside semantic colors, and layouts that support narrow screens.
- Run ESLint and the production build before handing off changes. For feed changes, exercise loading, empty, stale, offline, error, recovery and multiple incidents.
