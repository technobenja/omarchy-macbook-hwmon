.pragma library

// Optional companion icon control (spec v8 F1-F3, v8.1 icon amendment). An
// optional companion service may write
// $XDG_RUNTIME_DIR/flipper-hwmon/status.json about once a second:
//
//   {"schema": 1, "version": "0.1.0", "ts": <epoch s>, "link": "up" | "down",
//    "lit_until": 0 | -1 | <epoch s>, "paused_until": 0 | <epoch s>}
//
// button(text, nowMs) is the whole decision: whether the popup shows the
// icon and what it says (state for the glyph/colour, caption under the
// icon, tooltip, and the legacy `label`). Pure, so it is tested outside the
// shell (plugin/js_tests.mjs). Anything unexpected hides the control: users
// without the companion must see exactly the popup they had before (an
// unchanged header, v8.1 F1).
//
// `state` is one of "hidden" | "idle" | "lit" | "paused" — the view picks
// glyph + colour from this, never from re-deriving lit/paused itself.

var SCHEMA = 1
var FRESH_S = 5          // older than this = absent (the companion's contract)
var HIDDEN = { visible: false, label: "", state: "hidden", caption: "", tooltip: "" }

function isNum(v) { return typeof v === "number" && isFinite(v) }

function button(text, nowMs) {
  var raw = String(text || "")
  if (raw.replace(/\s+/g, "") === "" || !isNum(nowMs)) return HIDDEN
  var s
  try { s = JSON.parse(raw) } catch (e) { return HIDDEN }
  if (s === null || typeof s !== "object" || Array.isArray(s)) return HIDDEN
  if (s.schema !== SCHEMA || !isNum(s.ts)) return HIDDEN
  var now = nowMs / 1000
  var age = now - s.ts
  // A ts well in the future (clock step) is not "fresh" either.
  if (!(age < FRESH_S) || age <= -FRESH_S) return HIDDEN
  if (s.link !== "up") return HIDDEN
  if (!isNum(s.lit_until) || !isNum(s.paused_until)) return HIDDEN

  if (s.paused_until > now)
    return { visible: true, label: "Paused", state: "paused", caption: "", tooltip: "Paused — click to resume" }
  if (s.lit_until === -1)
    return { visible: true, label: "Lit · on", state: "lit", caption: "on", tooltip: "Lit · on — click to extend" }
  if (s.lit_until > now) {
    var mins = Math.max(1, Math.floor((s.lit_until - now) / 60))
    return { visible: true, label: "Lit · " + mins + "m", state: "lit", caption: mins + "m",
             tooltip: "Lit · " + mins + "m left — click to extend" }
  }
  return { visible: true, label: "Light Flipper", state: "idle", caption: "", tooltip: "Light Flipper (5 min)" }
}
