# Keyper C integration handoff

Target: the Windows C adapter at team revision `befe4dcb28894a3d4cf6da1704bf4f2a4aba2060`. This package contains a portable C reference and tests. Wire the Windows event sources in the team application and run the acceptance checks below.

## Model ABI

The production path is entirely native: C event collection → ONNX Runtime C API → C alert policy. No browser, HTTP server, JavaScript or WASM is required. `dist/model/inspector.onnx` is an optional visualization artifact with extra outputs; do not use it in the fixed single-output C adapter.

- Load `dist/model/keyper-context-timing.onnx` with the adjacent INI.
- Input `events`, float32 `[1,32,2]`. Channels are `[(delta_us / 1000.0) / 100.0, key_action]`. Per window, the first delta is zero. Down is 1, up is 0. Use window 32, stride 16, reset for gaps greater than 3 s.
- Output `risk_score`, float32 `[1,1]`, finite [0,1]. Use the INI threshold for the selected sensitivity. Keep the ONNX score an advisory timing score.
- The model is stateless. Load one ORT session for the app and reuse it on the analysis worker. Preserve the current fixed-shape adapter and do not add Windows evidence to the ONNX input. Use immutable per-job tensors or a serialized worker.

## Device and event routing

1. Enable keyboard Raw Input device notifications with `RIDEV_DEVNOTIFY`. Use the device handle only as an active connection reference, with a new generation on arrival/reconnection. At startup enumerate already present devices and mark arrival as unknown. Build per-device monotonic sequence numbers.
2. The Raw Input path enqueues device/generation, event timestamp from a monotonic clock, action, and only the transient data required to derive a coarse modifier/chord observation. Derive modifier state per device, clear on loss or disconnect, and do not match a specific command or shortcut. Window or alert logs can retain the coarse observation.
3. The worker owns per-device input state. Reuse the existing app's per-device queue and ring where available. The portable `keyper_context.c` is a preprocessing reference and policy helper, not a second queue to place in front of the current one. Validate session/generation and sequence. Never populate a window with two devices. Reset on device removal, session change, overflow, clock reversal, invalid event or long gap. Discard in-flight scores if the generation no longer matches.
4. Observe process creation through Security event 4688 or Sysmon event 1 when available. Persist only needed process class and creation time for this feature. Classify the basename of the process image into a small reviewed list of shells; retain provider record key to deduplicate. Do not add command-line collection. Missing permissions, disabled auditing or delayed telemetry are explicit unavailable states.
5. Correlate at event time using a monotonic/UTC clock anchor for the active session. Bound age and uncertainty of either clock. The input of `kp_decide` is prevalidated, recent evidence. Mark `association_unique` true only when exactly one active device has recent relevant evidence in the same interactive session; it means one candidate, with no causal attribution. Require a short, tunable correlation interval and do not escalate when two devices qualify. Restart or remap after a detected clock jump. Separate event ingestion from the scoring loop so delayed shell records can be joined to a bounded recent cache without stalling scoring.

## Rule order

| Candidate evidence | Alert |
| --- | --- |
| One candidate + nearby shell start + same-device chord + recent arrival or elevated timing | Combined |
| Recent arrival + same-device chord | Context |
| Timing score at or above threshold | Timing |
| Remaining cases | Observe |

The first two rules may run during timing warmup. A normal shell start alone remains an observation. Use these labels to show evidence, not a confirmed attack or device identity. Keep actions advisory. The browser checkboxes represent simulated Windows evidence.

## Acceptance checks

- Test two keyboards with interleaved timestamps and different rates, each starting at sequence 1. Confirm distinct tensors, timestamps, and scores. Remove one during inference, reconnect under the same handle, overflow its queue, and verify the other device's scores continue.
- Compare C tensors to the numeric fixtures in `dist/data/examples.json`. Compare adapter output with the included expected score using tolerance `3e-6`. Repeat on Windows with the team's ONNX Runtime build.
- Replay sanitized Windows event records for shell only, a unique candidate, two candidates, missing logs, a delayed shell event, and a shell event across sign-out. Check no cross-device or cross-session joins, and no duplicate escalation on the same record.
- Record inference p50/p95 after model warmup, end-to-end queue delay, warmup duration, dropped events, and per-device false-alert counts. Evaluate normal long-hold input separately before enabling alerts by default.

Primary Windows references: [Raw Input device notifications](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-input-device-change), [Security process creation 4688](https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4688), [Sysmon](https://learn.microsoft.com/en-us/sysinternals/downloads/sysmon).
