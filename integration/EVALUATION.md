# Evaluation

## External human-only dataset

Source: human PROSODY subset of [González and Calot, Mendeley Data version 2](https://data.mendeley.com/datasets/mzm86rcxxd/2), DOI 10.17632/mzm86rcxxd.2, CC BY-NC 3.0. Original study: [Banerjee, Feng, Kang and Choi, EMNLP 2014](https://aclanthology.org/D14-1155/). Timing field definitions are documented in the [dataset article](https://doi.org/10.1016/j.dib.2023.109125).

The fixed model and thresholds were scored on an external human-only source. Deterministic metadata selection chose one original member in each of 48 task/subject groups. The parser used measured down-to-down flight time and hold duration, broke at unavailable intervals and did not join original members. It retained 458 timing segments and 3,866 overlapping windows. Bounded ZIP ranges, published metadata, and per-member CRC were checked. Models and thresholds were frozen before any external scores. Raw keys and external timing records are excluded from deployment and repository contents.

| Timing model | Low sensitivity alerts | Medium sensitivity alerts | High sensitivity alerts |
| --- | ---: | ---: | ---: |
| Previous Keyper regularity | 0 / 3,866 | 9 / 3,866 | 27 / 3,866 |
| HID research candidate | 0 / 3,866 | 1 / 3,866 | 17 / 3,866 |
| Public synthetic-only model | 0 / 3,866 | 0 / 3,866 | 4 / 3,866 |

The source supports normal-window false alert counts only. Physical devices were unidentified and windows overlap. The dataset supplies no Flipper Zero sessions or Windows process-start telemetry. The context rule was verified separately using deterministic reference cases.

## Other checks

- Public timing model, medium: 959/1,020 alerts on held-out synthetic positives. The combined scenario was reserved for test and contributed 204/255. Synthetic normal controls had 34/510 alerts.
- Previously inspected team Windows inputs, medium: 0/177 normal typing alerts, 11/23 long-hold/repeat alerts. This is a recheck on previously seen evaluation data.
- The browser uses the public model. The other model rows are comparisons from research checkpoints.

See [external-source receipt](../dist/data/evaluation.json) and [synthetic scores](../dist/data/simulation-evaluation.json) for hashes and counts.
