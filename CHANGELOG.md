# Changelog

Semver. The version lives in three places that must agree:
`hwmon/__init__.py` (`__version__`), `plugin/techno.hwmon/manifest.json`
(`version`), and this file.

## 1.6.0 — 2026-12-12

A switch for the optional pet widget `techno.pet` (spec v10). Widget only; no
schema or CLI change.

- When the pet is installed, the popup has a footer button showing whether it is
  on, which turns it on or off. Without it the popup is unchanged. That widget is
  not part of this repository, so for most installs nothing changes.

## 1.5.0 — 2026-12-09

Linux 7.3 renamed the `applesmc` fan files (backported by some 7.2 kernels);
fan mode and target read as unknown and nothing said so (spec v9). Schema
unchanged.

- The collector reads `pwm1_enable` / `fan1_target`, falling back to
  `fan1_manual` / `fan1_output`.
- New warning when mbpfan is not controlling the fan (after 60 s), and a
  critical one when the fan is left in manual mode with nothing driving it
  (after 10 s). Widget setting `fanControlWarning: false` silences the first.
- `omarchy-shell techno.hwmon state` also reports `fan_control_level`.
- `systemd/mbpfan-restore-auto.conf`: optional root drop-in that returns the
  fan to the firmware however mbpfan ends. Not installed by `install.sh`.
- `tools/fan_loadtest.py`: the before/after load test.

## 1.4.1 — 2026-09-26

Header icon placement fix (owner feedback on 1.4.0's v8.1 icon; spec v8.1.1
amendment). Widget only; no schema or CLI change.

- The icon and its "Nm"/"on" caption now sit side by side on the same
  vertical centre as the header's title block and big value, instead of the
  icon floating above the value with the caption dangling in empty space
  below. The caption sits immediately left of the icon.
- The icon's control reserves a fixed width (icon + spacing + room for the
  widest expected caption) instead of sizing to the caption's current text,
  so the big value's position and the header's height no longer move as the
  companion goes idle → lit → paused.
- No visible change with no companion (Flipper.js `visible: false`): the
  popup is still exactly 1.3.1's header.

## 1.4.0 — 2026-09-26

Optional companion control (spec v8, icon redesign v8.1). Widget only; the
collector, snapshot schema (4) and CLI are unchanged. 797 widget tests.

- The popup header shows a monitoring-glyph icon at its far right when an
  optional companion writes `$XDG_RUNTIME_DIR/flipper-hwmon/status.json`
  (`schema 1`, < 5 s old, `link: "up"`): idle/lit is a monitor-dashboard
  glyph, paused a monitor-off glyph (both in the bar's Nerd Font). Lit shows a
  caption under the icon (`Nm` or `on`); a tooltip names every state
  ("Light Flipper (5 min)", "Lit · Nm left — click to extend", "Paused —
  click to resume"). Click always runs `flipper-hwmon wake` (argv, no shell)
  and dips the icon's opacity briefly for feedback. Reachable from the
  keyboard: ← past the first page tab selects it, → returns, Enter/Space
  activates.
- No file, an unparseable file, another schema, a stale or far-future `ts`, or
  link down → no icon and an unchanged header: without the companion the
  popup is exactly 1.3.1's.
- `plugin/techno.hwmon/Flipper.js` is pure and covers every state
  (`{visible, label, state, caption, tooltip}`), tested in `js_tests.mjs`.
- v8.1 amendment replaces the original v8 F3 full-width "Light Flipper"
  button (owner: an icon control reads better than a full-width row; see
  `specs/spec.md`).

## 1.3.1 — 2026-09-25

Layout only (owner feedback on 1.3.0): the System page's RECOVERY section
becomes **BACKUPS** with Home snapshots then NAS backup together, and the
**UPower check** moves to the Hardware page's BATTERY section (full width),
beside the battery it compares. No schema, logic or text change.

## 1.3.0 — 2026-09-25

NAS-backup freshness and clearer recovery wording (spec v5, v5 amendment, v6).
Specialist reviews (UX, monitoring) and a Fable advisor APPROVE-WITH-CHANGES;
pre-committed live acceptance. 474 Python tests + 660 widget tests.

- **Snapshot schema 3 → 4**: `recovery.nas_backup = {state, age_s, reason}`,
  read (at most once per 60 s, never the network or a mount) from the
  companion backup job's status file. States: `fresh` (≤ 72 h), `stale`,
  `failed` (from the last non-skipped attempt, so a failure survives later
  skipped runs), `never`, `not_configured`, `unknown`. The bar warns on
  stale, failed and never.
- **Home snapshots** gain `empty` ("configured, none yet") instead of reading
  as "could not check" before the first snapshot exists.
- **Wording**: "agrees · UPower x % / battery y %" names its numbers; NAS
  `never` reads "configured, never completed"; NAS `unknown` reads "couldn't
  check (not a backup failure)"; the row label is now "UPower check" (the
  longer value had squeezed "UPower vs battery" to "UPower vs ba…", caught in
  the live screenshot).
- **RUNBOOK.md**: install/update, every widget state, CLI, events, fan,
  troubleshooting. README: model year corrected to Mid 2014.

## 1.2.0 — 2026-09-24

Recovery v4: the hwmon half of the omarchy hard-power-loss recovery spec
(deliverables `omarchy-power-loss-recovery/SPEC.md`, §10 + §11 R). Spec,
advisor review, two build agents, three code-review rounds (one BLOCK), a
pre-deploy Fable advisor GO-WITH-CONDITIONS and a live isolated smoke test.
425 Python tests + 615 widget tests.

- **Snapshot schema 2 → 3**: adds `recovery` = `home_snapshot_state`,
  `home_snapshot_age_s`, `upower {state, upower_pct, sysfs_pct}`. The widget
  accepts schema 3 only.
- **Critical-battery marker**: at `Discharging && capacity <= 5`, one
  warning-priority journal line and a journal sync, once per boot.
- **Hibernate backstop** (off unless `~/.config/hwmon/config.json` sets
  `hibernate_backstop: true` and a valid `backstop_action_pct`): sysfs
  `capacity <= action - 2` held 20 samples, `PreparingForSleep` guard, refuses
  on a block inhibitor or `CanHibernate != yes`; records `backstop_hibernate`
  only when the logind call succeeds. Never reads UPower.
- **UPower divergence check**: UPower's percentage vs sysfs
  `charge_now/charge_full`, plus `EnergyFull/EnergyFullDesign > 1.2`; a
  sustained mismatch records `upower_divergent` once per boot and warns the bar.
- **Post-crash triage**: after a `hard_poweroff`/`unclean_shutdown` event, one
  read-only report (interrupted pacman transaction, stale lock, ESP fsck and
  btrfs lines quoted) and one notification; `journal_unavailable` when the
  journal cannot be read (never reported as clean).
- **Home snapshot age**: `snapper -c home list`, `not_configured` until a
  home config exists.
- Widget: System page RECOVERY rows; the bar warns on stale home snapshots
  or UPower divergence.
- Also unreleased before this: public release on GitHub (below).

## Unreleased (folded into 1.2.0)

- Public release on GitHub (`technobenja/omarchy-macbook-hwmon`): MIT
  license, README install/requirements for GitHub, mbpfan note; lab-specific
  references and the fixture's machine-id removed. No code changes.

## 1.1.0 — 2026-09-23

Spec v3 delta (items 1–6) as amended by two Fable advisor reviews (spec
review, then a pre-deploy review of the battery pieces: SHIP-WITH-FIXES, all
six fixes applied). Deployed and verified live on omarchy — see the spec's
*v3 AS EXECUTED* note. 224 Python tests + 555 widget tests.

- **Snapshot schema 1 → 2**: adds `power_guard`, `cpu.throttle`,
  `fan.target_rpm`, `fan.control`. The embedded shape reference
  (`snapshot._REFERENCE_SNAPSHOT`) and the shape check (`power_guard.blockers`
  checked per element; `cpu.throttle` exact-key; `temps`/`cores_c` unchanged
  as dynamic label maps) were updated together with the fixture.
- **A13 sleep-block guard**: `power_guard` from logind's `ListInhibitors`
  over `busctl --system -j` (`hwmon/inhibitors.py`), only `mode=="block"`
  entries whose colon-split `what` contains `"sleep"`; cached at most every
  10 s across ticks (`InhibitorCache`), `null`/`[]` on any busctl failure.
- **A14 fan control + target**: `fan.target_rpm` (`fan1_output`) and
  `fan.control` (`smc` / `mbpfan` / `manual`, the latter two disambiguated
  by `/run/mbpfan.pid` + a live `/proc/<pid>/comm` check).
- **A15 throttle tracking**: `cpu.throttle` (`core_count`, `package_count`,
  `recent`) aggregated per S3 — `package_count` is a **max** across logical
  CPUs (each carries a copy of the one package counter) and `core_count` is
  a **sum of per-core maxes** (each core's sibling threads carry a copy of
  that core's counter), not a naive sum of all four counters. `recent` is
  `null` on the first sample, else true if either count rose in the
  trailing 60 s.
- **A16 `hwmon fancurve`**: fan RPM vs CPU-package-temperature bins
  (`--hours <= 24`, `--bin`, default 5 °C), grouped by `fan.control` — a
  pre-v3 row with no `control` key is derived from `fan.manual`. `raw` gets
  a `fan_target_rpm` column, migrated with `ALTER TABLE ... ADD COLUMN`
  onto an existing DB.
- **A17/B1/B2 power-loss events**: new `events` table
  (`UNIQUE(ts_start)`, kept 30 days). `hwmon/events.py` classifies a
  `raw`-table gap as `hard_poweroff` / `unclean_shutdown` / `off_or_stopped`
  by whether it crosses a boot boundary (B1: compared against the boot list
  from `journalctl --list-boots`, never the running process's own `-b 0`)
  and, only for a boundary-crossing gap, that boot's `systemd-fsck` /
  `systemd-journald` evidence. Runs once at daemon start (covering both a
  fresh gap and any older not-yet-backfilled one) and again, read-only, in
  `hwmon events`. Reproduces the real 2026-09-23 hard power-off
  (`tests/fixtures/poweroff_2026-09-23/`) exactly: `hard_poweroff`,
  `last_pct 2`, `ts_start` = the 09:37:02 PDT row, `detail` = the fsck
  "Dirty bit" line.
- **M7/S5 cooling-saturated threshold**: `fan >= 5000 RPM` warn removed
  (mbpfan legitimately reaches ~5300 RPM); the sustained ≥60s
  `fan >= 0.95*max` check lives in the QML half (not this package).
- **B3 install ordering**: `install.sh` now always `restart`s
  `hwmon.service` after copying the package (`enable --now` alone doesn't
  restart an already-active unit) and waits up to 10 s for `latest.json` to
  report the new schema before staging the plugin.
- 8 new test files (`test_throttle`, `test_power_guard`, `test_events`,
  `test_store_events`, `test_cli_v3`, `test_daemon_v3`, `test_procutil`)
  plus 5 extended ones, 224 tests total (up from 105). Mutation-tested: the
  S3 aggregation, the A13 busctl block/delay filter, the B1
  btime/boot-crossing rule, and the B2 dedupe (both the Python filter and
  the SQL `UNIQUE` constraint).
- **Second advisor pass (SHIP-WITH-FIXES), applied:**
  - **B1 tightened**: `find_crossed_boot` now bounds the candidate boot by
    `ts_before < first_entry_s <= ts_after`, not just `> ts_before` — the
    original form could walk past a rotated-out intervening boot and
    borrow a LATER boot's fsck line for an unrelated crash.
  - **`raw_points_for_events` sped up**: `json_extract(snapshot,
    '$.battery.status')` in SQL instead of a per-row `json.loads` in
    Python (measured 0.19 s @ 86,400 rows, was ~2.5 s extrapolated); logs
    a line if the scan still takes > 1 s.
  - **`install.sh`**: wait extended 3 s → 10 s; the schema-probe's command
    substitution is now `|| true`-guarded so it can't abort the script
    mid-loop under `set -e`; the timeout message states the machine is
    half-upgraded and says to re-run.
  - **`hwmon events` dedupe** now checks every recorded event
    (`existing_event_ts_starts()`), not just the ones inside `--days` —
    a short display window could otherwise let an already-recorded gap
    resurface via the live re-scan.
  - **`InhibitorCache`** keys its TTL off `time.monotonic()` (injectable
    via a `clock` field), never the wall clock, and `DEFAULT_TIMEOUT_S`
    dropped 5.0 s → 1.0 s (busctl measured ~3 ms; 5 s equalled the bar
    widget's own staleness bound).

## 1.0.0 — 2026-09-23

First release, built to spec v2 and verified live on omarchy.

- Collector (`hwmon daemon`, systemd user unit): 1 s sysfs/procfs sampling,
  Python stdlib only; atomic `$XDG_RUNTIME_DIR/hwmon/latest.json`; SQLite
  history (24 h per-second, 30 d per-minute). Measured ~0.87 % of one core.
- Bar widget `techno.hwmon`, placed before the battery: CPU package °C + fan
  RPM, threshold colours, `hwmon —` when stale, two-page popup
  (Hardware / System), IPC `state` for checks.
- CLI: `hwmon`, `--json`, `history`, `peaks`, `daemon`.
- `install.sh` with `--uninstall` / `--purge`.
- Fixed during install: invalid-sensor cutoff −40 → 0 °C (SMC TH0F drifted to
  −34.75 °C and spammed the journal); shape check made structural for sensor
  maps and logged on change only; popup clipped at 16 of 24 sensors.
