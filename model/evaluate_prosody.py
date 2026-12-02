"""Bounded, human-only PROSODY evaluation. Raw key values stay inside ZIP reads."""

import csv
import hashlib
import io
import json
import math
from collections import OrderedDict, defaultdict
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

import numpy as np
import onnxruntime as ort

ROOT = Path(__file__).resolve().parents[1]
WINDOW, STRIDE, MAX_GAP, SCALE = 32, 16, 3_000_000, 100.0

def make_windows(events):
    """Reproduce the worker's per-device sequence and gap behavior."""
    buffer, windows = [], []
    for event in events:
        if buffer:
            previous = buffer[-1]
            if event[0] != previous[0] + 1 or event[1] < previous[1]:
                buffer.clear()
                continue
            if event[1] - previous[1] > MAX_GAP:
                buffer.clear()
        buffer.append(event)
        if len(buffer) == WINDOW:
            delta_us = np.diff([x[1] for x in buffer], prepend=buffer[0][1])
            normalized = delta_us.astype(np.float64) / 1000.0 / SCALE
            windows.append(np.stack((normalized, [x[2] for x in buffer]), axis=1).astype(np.float32))
            del buffer[:STRIDE]
    return np.asarray(windows, dtype=np.float32).reshape(-1, WINDOW, 2)




PAGE = "https://data.mendeley.com/datasets/mzm86rcxxd/2"
API = "https://data.mendeley.com/public-api/datasets/mzm86rcxxd"
FILE_ID = "34073bac-7929-4168-aa36-cda0c4e42724"
SHA = "c2a395d6e125843e1e94054ca1f68eb7df21c17645bd811f33bc236c42ccf6ae"
SIZE = 1_348_781_146


class RemoteZip(io.RawIOBase):
    def __init__(self, url):
        self.url, self.pos, self.bytes, self.cache, self.etag = url, 0, 0, OrderedDict(), None

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = (0, self.pos, SIZE)[whence] + offset
        return self.pos

    def fetch(self, start, stop):
        if self.bytes + stop - start > 110_000_000:
            raise ValueError("Bounded evaluation download limit reached")
        headers = {"Range": f"bytes={start}-{stop-1}", "User-Agent": "Keyper-research/1.0"}
        with urlopen(Request(self.url, headers=headers), timeout=45) as connection:
            if connection.status != 206 or connection.headers["Content-Range"] != f"bytes {start}-{stop-1}/{SIZE}":
                raise ValueError("Unexpected archive range")
            etag = connection.headers.get("ETag")
            if self.etag and self.etag != etag:
                raise ValueError("Source changed")
            self.etag = etag
            result = connection.read(stop - start + 1)
        if len(result) != stop - start:
            raise ValueError("Incomplete archive range")
        self.bytes += len(result)
        return result

    def read(self, count=-1):
        start = self.pos
        stop = SIZE if count < 0 else min(SIZE, start + count)
        if start >= stop:
            return b""
        step = 512 * 1024
        offset = start // step * step
        if stop - offset <= step:
            if offset not in self.cache:
                self.cache[offset] = self.fetch(offset, min(SIZE, offset + step))
                if len(self.cache) > 20:
                    self.cache.popitem(last=False)
            data = self.cache[offset][start - offset:stop - offset]
        else:
            data = self.fetch(start, stop)
        self.pos = stop
        return data


def segments(raw):
    rows = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    if set(rows.fieldnames or []) != {"VK", "HT", "FT"}:
        raise ValueError("Unexpected PROSODY schema")
    events, press = [], 0.0
    for row in rows:
        hold, flight = float(row["HT"]), float(row["FT"])
        held = math.isfinite(hold) and 0 <= hold < 1500
        known = math.isfinite(flight) and 0 <= flight < 1500
        if not held or not known:
            if len(events) >= 32:
                yield sorted(events, key=lambda item: item[0])
            events, press = [], 0.0
        if held:
            if events:
                press += flight
            events.extend(((round(press * 1000), 1), (round((press + hold) * 1000), 0)))
    if len(events) >= 32:
        yield sorted(events, key=lambda item: item[0])


def collect():
    request = Request(API, headers={"Accept": "application/json", "User-Agent": "Keyper-public-research/1.0"})
    with urlopen(request, timeout=45) as response:
        metadata = json.load(response)
    assert metadata["version"] == 2 and metadata["data_licence"]["short_name"] == "CC BY NC 3.0"
    source = next(f["content_details"] for f in metadata["files"] if f["id"] == FILE_ID)
    assert source["size"] == SIZE and source["sha256_hash"] == SHA
    remote = RemoteZip(source["download_url"])
    windows, people, members, segments_count = [], set(), 0, 0
    with ZipFile(remote) as pack:
        # Group before choosing. Select one eligible file per subject without reading timing.
        groups = defaultdict(list)
        for name in pack.namelist():
            if name.endswith("-HUMAN.csv") and name.split("/", 1)[0] in {"REVIEW", "GAY", "GUN"}:
                parts = Path(name).stem.split("-")
                if len(parts) == 4:
                    groups[(parts[0], parts[1])].append(name)
        def hash_order(value):
            return hashlib.sha256(("keyper-context-external-20261202:" + str(value)).encode()).digest()
        for group in sorted(groups, key=hash_order)[:48]:
            name = min(groups[group], key=hash_order)
            members += 1
            for fragment in segments(pack.read(name)):
                part = make_windows([(index, stamp, action) for index, (stamp, action) in enumerate(fragment, 1)])
                if len(part):
                    people.add(group)
                    segments_count += 1
                    windows.append(part)
    receipt = {"source": PAGE, "doi": "10.17632/mzm86rcxxd.2", "license": "CC BY-NC 3.0",
               "selected_members": members, "groups_with_windows": len(people),
               "timing_segments": segments_count, "windows": sum(map(len, windows)),
               "transferred_bytes": remote.bytes, "scope": "human-only, timing/action only, CRC-checked ZIP members"}

    return np.concatenate(windows), receipt


def main():
    model = ROOT / "dist" / "model" / "keyper-context-timing.onnx"
    ini = model.with_suffix(".ini")
    config = dict(line.split("=", 1) for line in ini.read_text().splitlines() if "=" in line)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(model), sess_options=options, providers=["CPUExecutionProvider"])
    windows, receipt = collect()
    scores = np.asarray([session.run(["risk_score"], {"events": row[None]})[0].item() for row in windows])
    summary = {mode: int(np.count_nonzero(scores >= float(config["threshold_" + mode])))
               for mode in ("low", "medium", "high")}
    print(json.dumps({"dataset": receipt, "false_windows_by_sensitivity": summary,
                      "model_sha256": hashlib.sha256(model.read_bytes()).hexdigest()}, indent=2))


if __name__ == "__main__":
    main()
