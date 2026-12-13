// Node tests for the pure JS half of techno.hwmon (Format.js, Thresholds.js,
// Flipper.js)
// against the schema-4 contract, tests/fixtures/latest.example.json.
//
//   node plugin/js_tests.mjs            # exit 0 = all pass
//
// The QML ".pragma library" line is stripped and each file is evaluated in its
// own vm context, the same isolation QML gives a library script.
import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.join(here, "techno.hwmon")
const fixturePath = path.join(here, "..", "tests", "fixtures", "latest.example.json")

function load(name) {
  const src = fs.readFileSync(path.join(pluginDir, name), "utf8").replace(/^\s*\.pragma library\s*$/m, "")
  const ctx = vm.createContext({})
  vm.runInContext(src, ctx, { filename: name })
  return ctx
}

const F = load("Format.js")
const T = load("Thresholds.js")
const FL = load("Flipper.js")
const P = load("Pet.js")
const FIXTURE_TEXT = fs.readFileSync(fixturePath, "utf8")
const fixture = () => JSON.parse(FIXTURE_TEXT)

let passed = 0
const failures = []
function check(name, cond, detail) {
  if (cond) passed++
  else failures.push(name + (detail === undefined ? "" : "  -> " + JSON.stringify(detail)))
}
function eq(name, got, want) { check(name, got === want, { got, want }) }

// A snapshot with overrides applied at dotted paths.
function snap(overrides, base) {
  const s = base || fixture()
  for (const [k, v] of Object.entries(overrides || {})) {
    const parts = k.split(".")
    let cur = s
    for (let i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] === null || typeof cur[parts[i]] !== "object") cur[parts[i]] = {}
      cur = cur[parts[i]]
    }
    if (v === undefined) delete cur[parts[parts.length - 1]]
    else cur[parts[parts.length - 1]] = v
  }
  return s
}

// Everything a render touches, for the "no TypeError" sweeps.
function renderAll(s, tracker) {
  const st = F.status(s, s === null ? "missing" : "loaded", 1790179200500, T.STALE_AFTER_S, "")
  return [
    F.compactLabel(s, false), F.compactLabel(s, true), F.barLabel(st, s, false), F.stateJson(st, s),
    F.fanSpeed(s), F.fanControl(F.get(s, "fan.control")), JSON.stringify(F.guardBanner(s)),
    F.blockerLines(s).join("|"), F.throttleRecent(s), F.homeSnapshots(s), F.upowerCheck(s), F.nasBackup(s), T.recoveryLevel(s),
    F.intText(F.get(s, "cpu.throttle.core_count")), F.intText(F.get(s, "cpu.throttle.package_count")),
    F.bool(F.get(s, "power_guard.sleep_blocked"), "yes", "no"),
    JSON.stringify(F.tempRows(F.get(s, "cpu.cores_c"))), JSON.stringify(F.tempRows(F.get(s, "temps"))),
    JSON.stringify(F.perCoreRows(s)), F.invalidCountText(s), F.loadAvg(s), String(F.fanFraction(s)),
    T.worstLevel(s, tracker), T.guardLevel(s), T.throttleLevel(s), T.saturationLevel(tracker, s),
    T.levelIn(s, "cpu_package"), T.levelIn(s, "battery_temp"),
    JSON.stringify(T.trackSaturation(tracker, s, true)), JSON.stringify(T.trackSaturation(tracker, s, false))
  ]
}

// Feed a sequence of 1 Hz samples through the tracker, as the widget does.
function runSustain(overrides, seconds, startTs) {
  let tr = T.newTracker()
  let s = null
  for (let i = 0; i <= seconds; i++) {
    s = snap(Object.assign({ ts: startTs + i }, overrides))
    tr = T.trackSaturation(tr, s, true)
  }
  return { tr, s, level: T.worstLevel(s, tr), sat: T.saturationLevel(tr, s) }
}

const HOT = { "fan.max_rpm": 6199, "cpu.package_c": 84, "cpu.throttle.recent": false,
              "battery.pct": 81, "power_guard.sleep_blocked": false, "power_guard.blockers": [] }

// ------------------------------------------------ contract / A9 schema rule
{
  const r = F.parse(FIXTURE_TEXT)
  eq("fixture parses as loaded", r.state, "loaded")
  eq("fixture schema is 4", r.snapshot.schema, 4)
  const st = F.status(r.snapshot, r.state, (r.snapshot.ts + 0.4) * 1000, T.STALE_AFTER_S, r.error)
  eq("fixture is live", st.kind, "ok")
  eq("fixture label", F.barLabel(st, r.snapshot, false), "59° 1.3k")

  for (const bad of [1, 2, 3, "4", null, undefined]) {
    const o = fixture(); if (bad === undefined) delete o.schema; else o.schema = bad
    const p = F.parse(JSON.stringify(o))
    eq("schema " + String(bad) + " -> invalid", p.state, "invalid")
    const s2 = F.status(p.snapshot, p.state, Date.now(), T.STALE_AFTER_S, p.error)
    eq("schema " + String(bad) + " -> not live label", F.barLabel(s2, p.snapshot, false), "hwmon —")
    check("schema " + String(bad) + " -> stateJson stale", JSON.parse(F.stateJson(s2, p.snapshot)).stale === true)
  }
}

// ------------------------------------------------ fixture renders (v3 surfaces)
{
  const s = fixture()
  eq("A14 control mbpfan", F.fanControl(s.fan.control), "mbpfan")
  eq("A14 control smc", F.fanControl("smc"), "SMC auto")
  eq("A14 control manual", F.fanControl("manual"), "manual")
  eq("A14 control null", F.fanControl(null), "–")
  eq("A14 speed + target", F.fanSpeed(s), "1292 rpm · target 2272 rpm")
  eq("A14 target null", F.fanSpeed(snap({ "fan.target_rpm": null })), "1292 rpm · target –")
  const b = F.guardBanner(s)
  eq("A13 banner visible on fixture", b.visible, true)
  eq("A13 banner title is a fact", b.title, "Sleep is blocked by:")
  eq("A13 banner line", b.lines.join("|"), "omarchy-update — Omarchy update in progress")
  check("A13 banner makes no causal claim", !/caus|because|prevent|will|led to|kill/i.test(b.title + b.lines.join(" ")))
  eq("A13 banner hidden when not blocked", F.guardBanner(snap({ "power_guard.sleep_blocked": false, "power_guard.blockers": [] })).visible, false)
  eq("A13 banner hidden when null", F.guardBanner(snap({ "power_guard.sleep_blocked": null })).visible, false)
  eq("A13 blocked but empty list", F.guardBanner(snap({ "power_guard.blockers": [] })).title, "Sleep is blocked (no inhibitor listed).")
  eq("A13 null element / fields", F.blockerLines(snap({ "power_guard.blockers": [null, { who: null, why: "x" }, {}] })).join("|"), "– — –|– — x|– — –")
  eq("A15 throttle recent false", F.throttleRecent(s), "no")
  eq("A15 throttle recent null (first sample)", F.throttleRecent(snap({ "cpu.throttle.recent": null })), "–")
  eq("A15 core count", F.intText(s.cpu.throttle.core_count), "3")
  // Fixture: pct 81, Discharging, sleep_blocked, recent false, 59 °C -> normal.
  eq("fixture worst level normal", T.worstLevel(s, T.newTracker()), "normal")
}

// ------------------------------------------------ acceptance 14
{
  // M7: 5300 RPM @ 72 °C is NOT warn, even held 120 s.
  const a = runSustain(Object.assign({}, HOT, { "fan.rpm": 5300, "cpu.package_c": 72 }), 120, 1790179200)
  eq("acc14 5300rpm@72C sustained 120s -> normal", a.level, "normal")
  // The v2 rule would have warned on 5300 alone; prove it is gone.
  eq("acc14 fan_rpm table entry removed", T.TABLE.fan_rpm, undefined)

  for (const rpm of [5950, 6199]) {
    const w = runSustain(Object.assign({}, HOT, { "fan.rpm": rpm }), 60, 1790179200)
    // 84 °C also trips the separate package >= 80 warn; isolate the sustain rule.
    eq(`acc14 ${rpm}/6199@84C sustained 60s -> saturation warn`, w.sat, "warn")
    eq(`acc14 ${rpm}/6199@84C sustained 60s -> label warn`, w.level, "warn")
    const n = runSustain(Object.assign({}, HOT, { "fan.rpm": rpm }), 30, 1790179200)
    eq(`acc14 ${rpm}/6199@84C only 30s -> saturation NOT warn`, n.sat, "normal")
    const one = T.trackSaturation(T.newTracker(), snap(Object.assign({ ts: 5 }, HOT, { "fan.rpm": rpm })), true)
    eq(`acc14 ${rpm} single sample -> NOT warn`, T.saturationLevel(one, snap(Object.assign({ ts: 5 }, HOT, { "fan.rpm": rpm }))), "normal")
    const edge = runSustain(Object.assign({}, HOT, { "fan.rpm": rpm }), 59, 1790179200)
    eq(`acc14 ${rpm} 59s -> NOT warn`, edge.sat, "normal")
  }
  // The label's own "warn" at 84 °C comes from cpu_package too; with the
  // package rule neutralised the sustain rule is what makes it warn:
  eq("package 84 alone is warn (unchanged A8)", T.levelIn(snap({ "cpu.package_c": 84 }), "cpu_package"), "warn")

  const crit = snap({ "battery.pct": 8, "battery.status": "Discharging", "power_guard.sleep_blocked": true })
  eq("acc14 pct8 Discharging sleep_blocked -> critical", T.worstLevel(crit, T.newTracker()), "critical")
  eq("acc14 pct8 Charging sleep_blocked -> not critical", T.worstLevel(snap({ "battery.pct": 8, "battery.status": "Charging", "power_guard.sleep_blocked": true }), T.newTracker()), "normal")
  eq("acc14 pct8 Discharging sleep_blocked false -> not critical", T.worstLevel(snap({ "battery.pct": 8, "battery.status": "Discharging", "power_guard.sleep_blocked": false, "power_guard.blockers": [] }), T.newTracker()), "normal")
  eq("A13 boundary pct 10 -> critical", T.guardLevel(snap({ "battery.pct": 10 })), "critical")
  eq("A13 pct 11 -> normal", T.guardLevel(snap({ "battery.pct": 11 })), "normal")
  eq("A13 sleep_blocked null -> normal", T.guardLevel(snap({ "battery.pct": 8, "power_guard.sleep_blocked": null })), "normal")
  eq("A13 sleep_blocked truthy non-bool -> normal", T.guardLevel(snap({ "battery.pct": 8, "power_guard.sleep_blocked": 1 })), "normal")
  eq("A13 pct null -> normal", T.guardLevel(snap({ "battery.pct": null })), "normal")
}

// ------------------------------------------------ A15 throttle warn
{
  eq("A15 recent true -> warn", T.worstLevel(snap({ "cpu.throttle.recent": true }), null), "warn")
  eq("A15 recent false -> normal", T.worstLevel(snap({ "cpu.throttle.recent": false }), null), "normal")
  eq("A15 recent null -> normal", T.worstLevel(snap({ "cpu.throttle.recent": null }), null), "normal")
  eq("worst = critical over warn", T.worstLevel(snap({ "cpu.throttle.recent": true, "battery.pct": 5 }), null), "critical")
  eq("package 95 still critical", T.worstLevel(snap({ "cpu.package_c": 95 }), null), "critical")
  eq("battery temp 45 still warn", T.worstLevel(snap({ "battery.temp_c": 45 }), null), "warn")
}

// ------------------------------------------------ sustain resets
{
  const sat = Object.assign({}, HOT, { "fan.rpm": 6000 })
  // Condition breaks at t=40 for one sample -> run restarts; 60 s after t=0 is not enough.
  let tr = T.newTracker(), s
  for (let i = 0; i <= 101; i++) {
    s = snap(Object.assign({ ts: 1000 + i }, sat, i === 40 ? { "fan.rpm": 5000 } : {}))
    tr = T.trackSaturation(tr, s, true)
    if (i === 70) eq("break at 40 -> not warn at 70", T.saturationLevel(tr, s), "normal")
  }
  eq("break at 40 -> warn at 101 (61 s after restart)", T.saturationLevel(tr, s), "warn")

  // Stale (live=false) in the middle resets.
  tr = T.newTracker()
  for (let i = 0; i <= 70; i++) {
    s = snap(Object.assign({ ts: 2000 + i }, sat))
    tr = T.trackSaturation(tr, s, i !== 30)
  }
  eq("not-live sample at 30 resets the run", T.saturationLevel(tr, s), "normal")

  // Observation gap > STALE_AFTER_S resets even if both ends are saturated.
  tr = T.newTracker()
  s = snap(Object.assign({ ts: 3000 }, sat)); tr = T.trackSaturation(tr, s, true)
  s = snap(Object.assign({ ts: 3070 }, sat)); tr = T.trackSaturation(tr, s, true)
  eq("two samples 70 s apart -> not warn", T.saturationLevel(tr, s), "normal")

  // ts going backwards resets.
  tr = runSustain(sat, 65, 4000).tr
  s = snap(Object.assign({ ts: 3990 }, sat)); tr = T.trackSaturation(tr, s, true)
  eq("ts backwards resets", T.saturationLevel(tr, s), "normal")

  // Re-reading the same snapshot keeps the run (same ts).
  const r = runSustain(sat, 60, 5000)
  const again = T.trackSaturation(r.tr, r.s, true)
  eq("re-ingest same ts keeps warn", T.saturationLevel(again, r.s), "warn")
  // The level is read from the tracker alone (no flicker between the widget's
  // two assignments); a sample that breaks the run clears it in the tracker.
  eq("tracker alone carries the level", T.saturationLevel(r.tr, null), "warn")
  eq("breaking sample clears the run", T.saturationLevel(T.trackSaturation(r.tr, snap(Object.assign({ ts: 5061 }, sat, { "fan.rpm": 1000 })), true), null), "normal")
  // Null readings: rpm / max / package null -> never saturated.
  for (const k of ["fan.rpm", "fan.max_rpm", "cpu.package_c", "fan"]) {
    const rr = runSustain(Object.assign({}, sat, { [k]: null }), 70, 6000)
    eq(`null ${k} -> saturation never fires`, rr.sat, "normal")
  }
  // Boundary: exactly 0.95 × 6199 = 5889.05; 5889 below, 5890 at/above.
  eq("5889 < 0.95×max", runSustain(Object.assign({}, sat, { "fan.rpm": 5889 }), 70, 7000).sat, "normal")
  eq("5890 >= 0.95×max", runSustain(Object.assign({}, sat, { "fan.rpm": 5890 }), 70, 7000).sat, "warn")
  eq("package 79.9 -> no saturation", runSustain(Object.assign({}, sat, { "cpu.package_c": 79.9 }), 70, 7000).sat, "normal")
}

// ------------------------------------------------ null / missing sweeps
{
  const ok = (name, fn) => { try { fn(); passed++ } catch (e) { failures.push(name + "  -> " + e) } }
  ok("render null snapshot", () => renderAll(null, null))
  ok("render {} snapshot", () => renderAll({}, T.newTracker()))
  ok("render with junk tracker", () => renderAll(fixture(), { since: "x", lastTs: {} }))

  // Leaf-null and missing-key for every leaf; branch-null for every branch.
  const leaves = [], branches = []
  ;(function walk(o, p) {
    for (const [k, v] of Object.entries(o)) {
      const q = p ? p + "." + k : k
      if (v !== null && typeof v === "object" && !Array.isArray(v)) { branches.push(q); walk(v, q) }
      else leaves.push(q)
    }
  })(fixture(), "")
  check("sweep found v3 leaves", leaves.includes("power_guard.sleep_blocked") && leaves.includes("fan.target_rpm")
        && leaves.includes("fan.control") && leaves.includes("cpu.throttle.recent") && leaves.includes("power_guard.blockers"), leaves)
  check("sweep found v3 branches", branches.includes("power_guard") && branches.includes("cpu.throttle"), branches)
  for (const k of leaves.concat(branches)) {
    for (const v of [null, undefined, "junk", 7, [], {}]) {
      ok(`${k}=${String(v === undefined ? "<missing>" : JSON.stringify(v))}`, () => {
        const s = snap({ [k]: v })
        const tr = runSustain({}, 3, 1790179200).tr
        renderAll(s, tr); renderAll(s, T.trackSaturation(tr, s, true))
      })
    }
  }
  ok("blockers array of junk", () => renderAll(snap({ "power_guard.blockers": [1, "a", null, [], { who: 5 }] }), null))
  eq("sleep_blocked null -> row –", F.bool(F.get(snap({ "power_guard.sleep_blocked": null }), "power_guard.sleep_blocked"), "yes", "no"), "–")
  eq("throttle branch null -> counts –", F.intText(F.get(snap({ "cpu.throttle": null }), "cpu.throttle.core_count")), "–")
}

// ------------------------------------------------ v4 recovery
{
  eq("fixture recovery -> normal", T.recoveryLevel(fixture()), "normal")
  eq("fixture home -> age", F.homeSnapshots(fixture()), "30 min 0 s ago")
  eq("fixture upower -> agrees", F.upowerCheck(fixture()), "agrees · UPower 47.3 % / battery 49.0 %")
  // positive controls: each signal alone raises the bar to warn
  eq("home stale -> warn", T.recoveryLevel(snap({ "recovery.home_snapshot_state": "stale", "recovery.home_snapshot_age_s": 9000 })), "warn")
  eq("home stale text", F.homeSnapshots(snap({ "recovery.home_snapshot_state": "stale", "recovery.home_snapshot_age_s": 9000 })), "STALE · 2 h 30 min ago")
  eq("upower divergent -> warn", T.recoveryLevel(snap({ "recovery.upower.state": "divergent", "recovery.upower.upower_pct": 3.27, "recovery.upower.sysfs_pct": 31.34 })), "warn")
  eq("upower divergent text", F.upowerCheck(snap({ "recovery.upower.state": "divergent", "recovery.upower.upower_pct": 3.27, "recovery.upower.sysfs_pct": 31.34 })), "DISAGREES · UPower 3.3 % / battery 31.3 %")
  eq("divergent reaches worstLevel", T.worstLevel(snap({ "recovery.upower.state": "divergent" }), null) !== "normal", true)
  // three states: could-not-check and not-set-up are shown, never raised, never "fresh"
  for (const st of ["unknown", "not_configured"]) eq("home " + st + " -> normal", T.recoveryLevel(snap({ "recovery.home_snapshot_state": st })), "normal")
  eq("home unknown text", F.homeSnapshots(snap({ "recovery.home_snapshot_state": "unknown", "recovery.home_snapshot_age_s": null })), "could not check")
  eq("home not_configured text", F.homeSnapshots(snap({ "recovery.home_snapshot_state": "not_configured", "recovery.home_snapshot_age_s": null })), "not set up")
  eq("upower unknown text", F.upowerCheck(snap({ "recovery.upower.state": "unknown" })), "could not check")
  eq("recovery null -> dashes", F.homeSnapshots(snap({ "recovery": null })) + "|" + F.upowerCheck(snap({ "recovery": null })), "–|–")
  eq("recovery null -> normal", T.recoveryLevel(snap({ "recovery": null })), "normal")

  // v5: home_snapshot_state "empty" -- set up, no snapshot taken yet.
  eq("home empty -> normal", T.recoveryLevel(snap({ "recovery.home_snapshot_state": "empty", "recovery.home_snapshot_age_s": null })), "normal")
  eq("home empty text", F.homeSnapshots(snap({ "recovery.home_snapshot_state": "empty", "recovery.home_snapshot_age_s": null })), "configured, none yet")
}

// ------------------------------------------------ v5 nas backup (R-N7/A-S5)
{
  eq("fixture nas backup -> normal", T.recoveryLevel(fixture()), "normal")
  eq("fixture nas backup -> fresh text", F.nasBackup(fixture()), "2 h 0 min ago")

  // positive controls: each nas_backup signal alone raises the bar to warn
  eq("nas backup stale -> warn", T.recoveryLevel(snap({ "recovery.nas_backup.state": "stale", "recovery.nas_backup.age_s": 4 * 86400, "recovery.nas_backup.reason": null })), "warn")
  eq("nas backup stale text", F.nasBackup(snap({ "recovery.nas_backup.state": "stale", "recovery.nas_backup.age_s": 4 * 86400, "recovery.nas_backup.reason": null })), "STALE · 4 d 0 h ago")
  eq("nas backup failed -> warn", T.recoveryLevel(snap({ "recovery.nas_backup.state": "failed", "recovery.nas_backup.reason": "no-fresh-source" })), "warn")
  eq("nas backup failed text with reason", F.nasBackup(snap({ "recovery.nas_backup.state": "failed", "recovery.nas_backup.reason": "no-fresh-source" })), "FAILED · no-fresh-source")
  eq("nas backup failed text no reason", F.nasBackup(snap({ "recovery.nas_backup.state": "failed", "recovery.nas_backup.reason": null })), "FAILED")
  eq("nas backup failed reaches worstLevel", T.worstLevel(snap({ "recovery.nas_backup.state": "failed" }), null) !== "normal", true)

  // could-not-check / not-set-up are shown, never raised, never "fresh"
  for (const st of ["unknown", "not_configured"]) eq("nas backup " + st + " -> normal", T.recoveryLevel(snap({ "recovery.nas_backup.state": st })), "normal")
  eq("nas backup unknown text", F.nasBackup(snap({ "recovery.nas_backup.state": "unknown", "recovery.nas_backup.age_s": null })), "couldn't check (not a backup failure)")
  eq("nas backup not_configured text", F.nasBackup(snap({ "recovery.nas_backup.state": "not_configured", "recovery.nas_backup.age_s": null })), "not set up")
  eq("nas backup null -> dash", F.nasBackup(snap({ "recovery": null })), "–")
  eq("nas backup null -> normal", T.recoveryLevel(snap({ "recovery": null })), "normal")

  // skipped is a WRITER-side result never reaching this formatter as "failed"
  // (compute_nas_backup_state's job); the widget only ever sees state/age_s/reason.
  eq("nas backup fresh (post-skip, age still low) -> normal text", F.nasBackup(snap({ "recovery.nas_backup.state": "fresh", "recovery.nas_backup.age_s": 3600 })), "1 h 0 min ago")

  // "never" (v2 contract): no ok EVER recorded, and no failed attempt behind
  // it either (e.g. every run so far skipped on-battery) -- a real risk,
  // warned like stale/failed, but its own text: never "STALE · –".
  eq("nas backup never -> warn", T.recoveryLevel(snap({ "recovery.nas_backup.state": "never", "recovery.nas_backup.age_s": null, "recovery.nas_backup.reason": null })), "warn")
  eq("nas backup never text", F.nasBackup(snap({ "recovery.nas_backup.state": "never", "recovery.nas_backup.age_s": null, "recovery.nas_backup.reason": null })), "configured, never completed")
  check("nas backup never text is not a bare stale dash", F.nasBackup(snap({ "recovery.nas_backup.state": "never" })).indexOf("STALE") === -1)
  eq("nas backup never reaches worstLevel", T.worstLevel(snap({ "recovery.nas_backup.state": "never" }), null) !== "normal", true)
}

// ------------------------------------------------ v8 optional companion button (F1-F3)
{
  const NOW = 1790400000000                 // ms
  const now = NOW / 1000
  const st = (o) => JSON.stringify(Object.assign({ schema: 1, version: "0.1.0", ts: now - 1, link: "up",
                                                   lit_until: 0, paused_until: 0 }, o || {}))
  const btn = (o, nowMs) => FL.button(st(o), nowMs === undefined ? NOW : nowMs)
  const hidden = (name, r) => {
    eq(name + " -> hidden", r.visible, false)
    eq(name + " -> no label", r.label, "")
    // v8.1: unchanged header for users without the companion — the state
    // sentinel and every view-facing field are the same fixed shape,
    // never re-derived from partial/garbage input.
    eq(name + " -> state hidden", r.state, "hidden")
    eq(name + " -> no caption", r.caption, "")
    eq(name + " -> no tooltip", r.tooltip, "")
  }

  eq("fresh idle -> visible", btn().visible, true)
  eq("fresh idle label", btn().label, "Light Flipper")
  eq("fresh idle state", btn().state, "idle")
  eq("fresh idle caption (nothing under the icon)", btn().caption, "")
  eq("fresh idle tooltip", btn().tooltip, "Light Flipper (5 min)")
  // absent / invalid: what users without the companion get
  hidden("no file (empty text)", FL.button("", NOW))
  hidden("null text", FL.button(null, NOW))
  hidden("whitespace", FL.button("  \n", NOW))
  hidden("not JSON", FL.button("{schema: 1", NOW))
  hidden("JSON array", FL.button("[1]", NOW))
  hidden("JSON null", FL.button("null", NOW))
  // wrong schema
  for (const bad of [0, 2, "1", null]) hidden("schema " + JSON.stringify(bad), btn({ schema: bad }))
  hidden("schema missing", FL.button(JSON.stringify({ ts: now, link: "up", lit_until: 0, paused_until: 0 }), NOW))
  // staleness: < 5 s fresh, 5 s and older absent
  eq("age 4.9 s -> visible", btn({ ts: now - 4.9 }).visible, true)
  hidden("age 5 s (stale)", btn({ ts: now - 5 }))
  hidden("age 60 s (stale)", btn({ ts: now - 60 }))
  hidden("ts in the future by 10 s", btn({ ts: now + 10 }))
  eq("ts ahead by 1 s (clock jitter) -> visible", btn({ ts: now + 1 }).visible, true)
  hidden("ts missing", btn({ ts: undefined }))
  hidden("ts string", btn({ ts: String(now) }))
  hidden("nowMs not a number", FL.button(st(), undefined))
  // link
  hidden("link down", btn({ link: "down" }))
  hidden("link missing", btn({ link: undefined }))
  hidden("link down while lit", btn({ link: "down", lit_until: -1 }))
  // labels
  eq("lit -1 -> Lit · on", btn({ lit_until: -1 }).label, "Lit · on")
  eq("lit 10 min -> 10m", btn({ lit_until: now + 600 }).label, "Lit · 10m")
  eq("lit 90 s -> whole minutes (1m)", btn({ lit_until: now + 90 }).label, "Lit · 1m")
  eq("lit 20 s -> min 1m", btn({ lit_until: now + 20 }).label, "Lit · 1m")
  eq("lit 179 s -> 2m", btn({ lit_until: now + 179 }).label, "Lit · 2m")
  eq("lit_until in the past -> not lit", btn({ lit_until: now - 30 }).label, "Light Flipper")
  eq("paused future -> Paused", btn({ paused_until: now + 30 }).label, "Paused")
  eq("paused wins over lit", btn({ paused_until: now + 30, lit_until: -1 }).label, "Paused")
  eq("paused in the past -> not paused", btn({ paused_until: now - 1, lit_until: -1 }).label, "Lit · on")
  hidden("lit_until null", btn({ lit_until: null }))
  hidden("paused_until string", btn({ paused_until: "0" }))

  // v8.1: state / caption / tooltip per state (the icon control's fields)
  eq("lit on -> state lit", btn({ lit_until: -1 }).state, "lit")
  eq("lit on -> caption 'on'", btn({ lit_until: -1 }).caption, "on")
  eq("lit on -> tooltip", btn({ lit_until: -1 }).tooltip, "Lit · on — click to extend")
  eq("lit 10m -> state lit", btn({ lit_until: now + 600 }).state, "lit")
  eq("lit 10m -> caption '10m'", btn({ lit_until: now + 600 }).caption, "10m")
  eq("lit 10m -> tooltip", btn({ lit_until: now + 600 }).tooltip, "Lit · 10m left — click to extend")
  eq("paused -> state paused", btn({ paused_until: now + 30 }).state, "paused")
  eq("paused -> no caption under the icon", btn({ paused_until: now + 30 }).caption, "")
  eq("paused -> tooltip", btn({ paused_until: now + 30 }).tooltip, "Paused — click to resume")
  eq("idle (lit_until in the past) -> state idle", btn({ lit_until: now - 30 }).state, "idle")
  eq("idle -> no caption under the icon", btn({ lit_until: now - 30 }).caption, "")
}

// ---------------------------------------------------------------- v9 fan control
{
  const run = (control, seconds, expect = true, live = true, extra = {}) => {
    let tr = T.newFanTracker()
    for (let ts = 100; ts <= 100 + seconds; ts++)
      tr = T.trackFanControl(tr, snap(Object.assign({ ts, "fan.control": control }, extra)), live, expect)
    return T.fanControlLevel(tr)
  }
  eq("F1 smc 59 s -> normal", run("smc", 59), "normal")
  eq("F1 smc 60 s -> warn", run("smc", 60), "warn")
  eq("F1 unknown 60 s -> warn", run(null, 60), "warn")
  eq("F1 manual 9 s -> normal", run("manual", 9), "normal")
  eq("F1 manual 10 s -> critical", run("manual", 10), "critical")
  eq("F1 mbpfan stays normal", run("mbpfan", 120), "normal")
  eq("F1 stale never raises", run("manual", 120, true, false), "normal")
  eq("F1 daemon not expected: smc normal", run("smc", 120, false), "normal")
  eq("F1 daemon not expected: manual still critical", run("manual", 10, false), "critical")
  eq("F1 no fan reading -> normal", run("smc", 120, true, true, { "fan.rpm": null }), "normal")
  let gap = T.trackFanControl(T.newFanTracker(), snap({ ts: 1, "fan.control": "smc" }), true, true)
  gap = T.trackFanControl(gap, snap({ ts: 200, "fan.control": "smc" }), true, true)
  eq("F1 a gap does not count as sustained", T.fanControlLevel(gap), "normal")
  let tr = T.newFanTracker()
  for (let ts = 1; ts <= 70; ts++) tr = T.trackFanControl(tr, snap({ ts, "fan.control": "smc" }), true, true)
  eq("F1 reaches the bar's worst level", T.worstLevel(snap({ "fan.control": "smc" }), null, tr), "warn")
}

// v10 AP1: the pet switch
eq("pet on", P.state("techno.pet   enabled   third-party bar-widget   Hardware Pet\n"), "on")
eq("pet off", P.state("techno.vpn  enabled\ntechno.pet   disabled   third-party\n"), "off")
eq("pet not installed", P.state("techno.vpn  enabled\n"), "")
eq("pet: empty output", P.state(""), "")
eq("pet: a longer id is not it", P.state("techno.petrol  enabled\n"), "")
eq("pet switches off", P.command("on").join(" "), "omarchy plugin disable techno.pet")
eq("pet switches on", P.command("off")[2], "enable")

console.log(`${passed} passed, ${failures.length} failed`)
for (const f of failures) console.log("FAIL " + f)
process.exit(failures.length === 0 ? 0 : 1)
