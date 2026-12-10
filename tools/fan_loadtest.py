#!/usr/bin/env python3
"""Spec v9 load test: the same 180 s of load, before and after the fan change.

Waits for AC, an open lid and a package temperature below 60 C, then runs one
`sha256sum /dev/zero` per CPU and samples once a second. Reads sysfs only.
Stops early if the package holds 100 C for 30 s, or AC is pulled.

    python3 tools/fan_loadtest.py OUT_PREFIX [--wait-minutes N]
"""
import argparse, csv, glob, json, os, subprocess, sys, time

DURATION_S, START_BELOW_C, ABORT_C, ABORT_S = 180, 60, 100, 30


def read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return None


def hwmon(name):
    for d in glob.glob("/sys/class/hwmon/hwmon*"):
        if read(d + "/name") == name:
            return d
        if read(d + "/device/name") == name:
            return d + "/device"
    sys.exit("no hwmon device " + name)


CORE, SMC = hwmon("coretemp"), hwmon("applesmc")


def sample():
    return {
        "ts": round(time.time(), 1),
        "package_c": int(read(CORE + "/temp1_input")) / 1000,
        "rpm": int(read(SMC + "/fan1_input")),
        "target": int(read(SMC + "/fan1_target") or read(SMC + "/fan1_output") or 0),
        "mode": read(SMC + "/pwm1_enable") or read(SMC + "/fan1_manual"),
    }


def ready():
    ac = read("/sys/class/power_supply/ADP1/online") == "1"
    lid = all("open" in (read(p) or "") for p in glob.glob("/proc/acpi/button/lid/*/state"))
    return ac, lid, sample()["package_c"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("prefix")
    ap.add_argument("--wait-minutes", type=float, default=15)
    args = ap.parse_args()

    deadline, last = time.time() + args.wait_minutes * 60, 0
    while True:
        ac, lid, temp = ready()
        if ac and lid and temp < START_BELOW_C:
            break
        if time.time() - last >= 60:
            print(f"waiting: ac={ac} lid_open={lid} package={temp}", flush=True)
            last = time.time()
        if time.time() > deadline:
            sys.exit(f"gave up: ac={ac} lid_open={lid} package={temp}")
        time.sleep(2)

    start = sample()
    print("starting load", start, flush=True)
    rows, hot, why = [], 0, "complete"
    procs = [subprocess.Popen(["sha256sum", "/dev/zero"]) for _ in range(os.cpu_count())]
    try:
        began = time.monotonic()
        while time.monotonic() - began < DURATION_S:
            time.sleep(1)
            row = sample()
            rows.append(row)
            hot = hot + 1 if row["package_c"] >= ABORT_C else 0
            if hot >= ABORT_S:
                why = "stopped: 100 C for 30 s"
                break
            if read("/sys/class/power_supply/ADP1/online") != "1":
                why = "stopped: AC unplugged"
                break
    finally:
        for p in procs:
            p.kill()
            p.wait()

    with open(args.prefix + ".csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(start))
        w.writeheader()
        w.writerows(rows)
    temps, rpms = [r["package_c"] for r in rows], [r["rpm"] for r in rows]
    full = next((i + 1 for i, r in enumerate(rows) if r["rpm"] >= 5500), None)
    summary = {
        "result": why, "seconds": len(rows), "start_c": start["package_c"],
        "peak_c": max(temps), "seconds_ge95": sum(t >= 95 for t in temps),
        "avg_rpm": round(sum(rpms) / len(rpms)), "max_rpm": max(rpms),
        "second_reaching_5500rpm": full, "mode": sorted({r["mode"] for r in rows}),
    }
    with open(args.prefix + ".json", "w") as f:
        json.dump(summary, f, indent=1)
    print(json.dumps(summary), flush=True)


if __name__ == "__main__":
    main()
