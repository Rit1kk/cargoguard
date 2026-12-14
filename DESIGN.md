# CargoGuard visual system

CargoGuard monitors transport conditions for sensitive shipments. Use a graphite shell, softly raised panels, and one-pixel separators. Muted amber marks selection and degraded conditions. Reserve green for fresh or confirmed healthy states and red for incidents or connection failure. Include plain-language labels with each status.

| Role | Value |
| --- | --- |
| Shell and canvas | `#111416`, `#15191b` |
| Surface and separator | `#1a1e21`, `#31373a` |
| Primary and secondary text | `#edf0ee`, `#a6afae` |
| Amber, green and red | `#e4b268`, `#87c6a4`, `#f08e85` |
| Type | System sans for labels and headings, system mono for measurements, timestamps and source states |

## Command Center

- Use a persistent navigation rail on desktop and wrap navigation into a compact grid on small screens. Route pages have a clear heading and planned-work status where applicable.
- Lead with feed state and source controls. Give the transport case the dominant viewport and place the compact sensor inspector beside it. Stack panels at narrower widths. Keep the incident timeline below the workspace.
- Model a molded transport case with reinforced corners, recessed panels, handles, latches, hinges, and a lid that pivots at the rear. The case is an illustrative model for the reusable black box.
- Support drag and touch orbit, wheel and pinch zoom, and keyboard-accessible orbit, zoom and reset buttons. Keep the lid and inclination readout available in the WebGL fallback.
- Display the binary lid state and the total inclination. Drive the lid toward the representative open or closed pose. When both pitch and roll are provided, interpolate to the reported two-axis orientation. Use the neutral reference pose when the pair is absent. Respect reduced motion.
- Keep warnings next to the twin. Report the condition and measured value when available. Preserve simultaneous impact, environmental, lid, tilt and firmware warnings. Label conditions from simulated or retained readings using their source context.
- Show all existing sensor fields with their units or labels. Use an em dash for unavailable numbers. Keep the collector receipt time visible when data is retained after a failed poll.
- Put concurrent incidents on separate rows, ordered by collector receipt time. Label the configured alert thresholds and make the timeline history scope explicit.
- Use compact spacing and visible keyboard focus. Render again when input, animation, or viewport size changes.
