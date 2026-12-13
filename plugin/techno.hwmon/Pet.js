.pragma library

// v10: the optional pet widget's switch. Pure; input is `omarchy plugin list` output.

var ID = "techno.pet"

// "on", "off", or "" when the pet is not installed (the row is then hidden).
function state(list) {
  var lines = String(list || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var f = lines[i].trim().split(/\s+/)
    if (f[0] === ID) return f[1] === "enabled" ? "on" : f[1] === "disabled" ? "off" : ""
  }
  return ""
}

function command(current) {
  return current === "on" ? ["omarchy", "plugin", "disable", ID]
    : ["omarchy", "plugin", "enable", ID, "--section", "right", "--before", "techno.hwmon"]
}
