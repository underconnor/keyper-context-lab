# Supplied v1/v2 C contracts

Both originals are unmodified logistic-regression models. Use matching `dist/models/<version>/model.onnx` and `model.ini`; do not use the multi-output inspector copy in the C adapter.

| Property | v1 | v2 |
| --- | --- | --- |
| Model version | keyper-regularity-1 | keyper-regularity-2 |
| Input | events float32 [1,32,2] | events float32 [1,16,2] |
| Output | risk_score float32 [1,1] | risk_score float32 [1,1] |
| Stride | 16 | 8 |
| Reset gap | >3,000,000 us | >10,000,000 us |
| Features | 3 | 6 |
| Thresholds low/medium/high | .85 / .70 / .55 | .85 / .70 / .55 |

Each window's first delta is zero. Channels: `(timestamp_us[i] - timestamp_us[i-1]) / 100000.0`, action down=1/up=0. External state is unsupported; model calls are stateless. Reuse the ORT session, keep windows isolated per device/session, and reset on lifecycle/sequence discontinuity. Current source adapters load shape, stride, gap and thresholds from the contract.

V2 removes intervals shorter than 10 ms when the current and preceding action agree from features 1–5. It partitions remaining intervals by ending action, uses sorted quantile endpoints and MAD, and retains all actions for imbalance. These are interval proxies, not true per-key dwell times. Missing groups and groups with fewer than three members have explicit fallbacks in the supplied graph.

The inherited thresholds are example settings, not independently calibrated real-device performance claims. There is no GRU, command-string understanding, device-arrival channel or process-start channel. Windows semantic context requires separate event collection and correlation; website checkboxes simulate a proposed rule only.

Model and input provenance, hashes and numerical reference-check scope are in each version's `config.json`, `examples.json` and `validation.json`. The older five-feature website research model and `integration/HANDOFF.md` describe a separate experimental artifact, not either supplied v1/v2 pair. No Windows source integration or live telemetry test was performed for this website update.
