import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Format.js" as Format
import "Thresholds.js" as Thresholds
import "Flipper.js" as Flipper
import "Pet.js" as Pet

// techno.hwmon — bar label "<cpu package °> <fan krpm>" plus a two-page popup
// (Hardware, System). Reads the snapshot hwmon.service writes to
// $XDG_RUNTIME_DIR/hwmon/latest.json; contract = tests/fixtures/latest.example.json.
//
// Spec: specs/spec.md A6 (widget), A7 (popup), A8 (Thresholds.js), A9 (staleness),
// v8 F1-F3 (optional companion), v8.1 (icon control amendment).
Panel {
  id: root
  moduleName: "techno.hwmon"
  ipcTarget: "techno.hwmon"
  // This widget owns the single IpcHandler its target permits (it adds
  // state()), so the base class's handler is switched off — same as
  // omarchy.power / omarchy.agents.
  manageIpc: false

  // ---------------------------------------------------------------- theme
  // No hard-coded colours (A6): everything is the bar's or the theme's.
  readonly property color foreground: bar ? bar.foreground : Color.foreground
  readonly property color urgentColor: bar ? bar.urgent : Color.urgent
  readonly property color warnColor: Color.accent
  readonly property color mutedColor: Color.muted
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property bool vertical: bar ? bar.vertical === true : false

  function levelColor(level) {
    if (level === "muted") return mutedColor
    if (level === "critical") return urgentColor
    if (level === "warn") return warnColor
    return foreground
  }

  // ---------------------------------------------------------------- data
  // $XDG_RUNTIME_DIR, else /run/user/<uid> (uid from `id -u`, run only when
  // the variable is absent).
  readonly property string envRuntimeDir: String(Quickshell.env("XDG_RUNTIME_DIR") || "")
  property string uid: ""
  readonly property string runtimeDir: envRuntimeDir !== "" ? envRuntimeDir : (uid !== "" ? "/run/user/" + uid : "")
  readonly property string snapshotPath: runtimeDir !== "" ? runtimeDir + "/hwmon/latest.json" : ""

  property var snapshot: null
  property string loadState: "pending"   // pending | missing | invalid | loaded
  property string loadError: ""
  property double nowMs: Date.now()

  readonly property var status: Format.status(snapshot, loadState, nowMs, Thresholds.STALE_AFTER_S, loadError)
  readonly property bool stale: status.kind !== "ok"
  readonly property string label: Format.barLabel(status, snapshot, vertical)
  // v3 M7/S5: "cooling saturated" must hold for 60 s of snapshot time, so the
  // run is tracked here, sample by sample ({since, lastTs}, Thresholds.js).
  property var saturation: Thresholds.newTracker()
  readonly property string saturationLevel: stale ? "normal" : Thresholds.saturationLevel(saturation, snapshot)
  // v9 F1: lost fan control, sustained like the rule above.
  readonly property bool expectFanDaemon: String(setting("fanControlWarning", true)) !== "false"
  property var fanTracker: Thresholds.newFanTracker()
  readonly property string fanControlLevel: stale ? "normal" : Thresholds.fanControlLevel(fanTracker)
  readonly property string level: stale ? "muted" : Thresholds.worstLevel(snapshot, saturation, fanTracker)

  function ingest(text) {
    var r = Format.parse(text)
    var now = Date.now()
    var live = Format.status(r.snapshot, r.state, now, Thresholds.STALE_AFTER_S, r.error).kind === "ok"
    root.saturation = Thresholds.trackSaturation(root.saturation, r.snapshot, live)
    root.fanTracker = Thresholds.trackFanControl(root.fanTracker, r.snapshot, live, root.expectFanDaemon)
    root.snapshot = r.snapshot
    root.loadState = r.state
    root.loadError = r.error
    root.nowMs = now
  }

  function resetSaturation() {
    if (root.fanTracker.since !== null) root.fanTracker = Thresholds.newFanTracker()
    if (root.saturation.since !== null || root.saturation.lastTs !== null)
      root.saturation = Thresholds.newTracker()
  }

  function markMissing() {
    root.resetSaturation()
    root.snapshot = null
    root.loadState = "missing"
    root.loadError = ""
    root.nowMs = Date.now()
  }

  // v8 F1: optional companion icon control. Hidden unless status.json is
  // fresh, schema 1 and link up (Flipper.js); without the companion, nothing
  // changes (v8.1 moved the control from a full-width button to the header
  // icon; the visibility contract is unchanged).
  readonly property string flipperStatusPath: runtimeDir !== "" ? runtimeDir + "/flipper-hwmon/status.json" : ""
  property string flipperText: ""
  readonly property var flipper: Flipper.button(flipperText, nowMs)

  // A6 IPC: {label, stale, age_s} as JSON text (IPC returns are strings).
  function stateJson() {
    root.nowMs = Date.now()
    var state = JSON.parse(Format.stateJson(root.status, root.snapshot))
    state.fan_control_level = root.fanControlLevel
    return JSON.stringify(state)
  }

  FileView {
    id: snapshotFile
    path: root.snapshotPath
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.ingest(text())
    onLoadFailed: function(error) { root.markMissing() }
  }

  FileView {
    id: flipperFile
    path: root.flipperStatusPath
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.flipperText = text()
    onLoadFailed: function(error) { root.flipperText = "" }
  }

  // F2: argv array, no shell. One run at a time; a click while it runs is ignored.
  Process {
    id: flipperWake
    command: ["flipper-hwmon", "wake"]
    running: false
  }

  // v10: the optional pet widget's switch. Asked only when the popup opens and
  // just after a click; nothing runs while it is closed.
  property string petState: ""

  Process {
    id: petList
    command: ["omarchy", "plugin", "list"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.petState = Pet.state(text)
    }
  }

  Timer { id: petRecheck; interval: 1000; onTriggered: if (!petList.running) petList.running = true }

  function switchPet() {
    if (root.petState === "" || petRecheck.running) return
    // detached: switching reflows the bar, which may rebuild this widget
    Quickshell.execDetached(Pet.command(root.petState))
    petRecheck.restart()
  }

  Process {
    id: uidProc
    command: ["id", "-u"]
    running: root.envRuntimeDir === ""
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var v = String(text || "").trim()
        if (/^\d+$/.test(v)) root.uid = v
      }
    }
  }

  // A9: a dead collector produces no file events, so staleness is re-judged
  // on a clock of its own. While not live it also re-reads the file, which
  // re-arms the watch if the runtime dir was removed and recreated (systemd
  // RuntimeDirectory= cleans it on stop).
  Timer {
    interval: 1000
    running: true
    repeat: true
    triggeredOnStart: true
    onTriggered: {
      root.nowMs = Date.now()
      // Stale data breaks a "cooling saturated" run (S5): it restarts from
      // the next live saturated sample.
      if (root.stale) root.resetSaturation()
      if (root.stale && root.snapshotPath !== "") snapshotFile.reload()
      // Same re-arm for the companion file (atomic renames, removal on stop).
      if (!root.flipper.visible && root.flipperStatusPath !== "") flipperFile.reload()
    }
  }

  IpcHandler {
    target: root.ipcTarget

    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.toggle() }
    function state(): string { return root.stateJson() }
  }

  // ---------------------------------------------------------------- pages
  readonly property var pages: ["Hardware", "System"]
  property int pageIndex: 0
  property bool cursorActive: false
  // v8.1: the header icon is a keyboard stop of its own, folded into the
  // same cursor as the page tabs (Left from tab 0 selects it, Right returns).
  property bool iconFocused: false

  function selectPage(index) {
    var n = pages.length
    pageIndex = ((index % n) + n) % n
    if (panelFlick) panelFlick.contentY = 0
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)) }

  onOpenedChanged: if (opened) {
    if (!petList.running) petList.running = true
    cursorActive = false
    pageIndex = 0
    iconFocused = false
    nowMs = Date.now()
    if (panelFlick) panelFlick.contentY = 0
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  // Shown on the bar as the open-panel mark's width (like omarchy.clock).
  readonly property real openPanelIndicatorWidth: button.labelWidth

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  // ---------------------------------------------------------------- bar
  // WidgetButton (BarIconButton's base) because this is a text label, not a
  // glyph in a fixed icon slot — the same choice omarchy.clock makes.
  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.label
    foreground: root.levelColor(root.level)
    useActiveColor: false
    fontSize: root.vertical ? Style.font.caption : Style.font.body
    horizontalMargin: 7.5
    tooltipText: "hwmon · " + root.status.headline
      + (root.fanControlLevel === "critical" ? " · fan stuck in manual mode"
        : root.fanControlLevel === "warn" ? " · mbpfan is not controlling the fan" : "")
    onPressed: function(b) { root.toggle() }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(400))
    // No fixed cap (power/network/bluetooth pattern): the panel grows to its
    // content and stops at the screen's available height; beyond that the
    // Flickable below scrolls, so every row stays reachable.
    contentHeight: panel.fittedContentHeight(column.implicitHeight)

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent

      onMoveRequested: function(dx, dy) {
        if (dx !== 0) {
          root.cursorActive = true
          // v8.1: the icon is a stop to the left of tab 0, not a page —
          // Left from tab 0 selects it, Right returns to tab 0. When it is
          // hidden (no companion) this block never runs (root.flipper.visible
          // is false), so Left/Right behave exactly as before.
          if (root.flipper.visible && root.iconFocused) {
            if (dx > 0) { root.iconFocused = false; root.selectPage(0) }
            // dx < 0 while already on the icon: nothing further left, no-op.
          } else if (root.flipper.visible && dx < 0 && root.pageIndex === 0) {
            root.iconFocused = true
          } else {
            root.iconFocused = false
            root.selectPage(root.pageIndex + dx)
          }
        }
        if (dy !== 0)
          panelFlick.contentY = root.clamp(panelFlick.contentY + dy * Style.space(56), 0,
                                           Math.max(0, panelFlick.contentHeight - panelFlick.height))
      }
      onActivateRequested: {
        if (root.iconFocused && root.flipper.visible) {
          if (!flipperWake.running) { flipperWake.running = true; flipperIcon.pulseClick() }
        } else {
          root.selectPage(root.pageIndex + 1)
        }
      }
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }

      Flickable {
        id: panelFlick
        anchors.fill: parent
        contentWidth: width
        contentHeight: column.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        flickableDirection: Flickable.VerticalFlick
        interactive: contentHeight > height
        // Shown whenever there is more below, so clipped content is visible as such.
        ScrollBar.vertical: ScrollBar { policy: panelFlick.interactive ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff }

        Column {
          id: column
          width: panelFlick.width
          spacing: Style.space(12)

          // ---------- Header: title · snapshot age · current label · icon ----------
          Item {
            width: parent.width
            // v8.1.1: flipperControl's height is fixed to the icon alone
            // (the caption sits beside it, not below), so it never grows
            // taller as state changes — no reserved slot needed for height.
            implicitHeight: Math.max(headerLabels.implicitHeight, headerValue.implicitHeight,
                                      root.flipper.visible ? flipperControl.height : 0)

            Column {
              id: headerLabels
              anchors.left: parent.left
              anchors.right: headerValue.left
              anchors.rightMargin: Style.space(10)
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(2)

              Text {
                textFormat: Text.PlainText
                width: parent.width
                text: "Hardware monitor"
                color: root.foreground
                font.family: root.fontFamily
                font.pixelSize: Style.font.title
                font.bold: true
                elide: Text.ElideRight
              }

              // A7/A9: snapshot age always; stale / missing is shown, never hidden.
              Text {
                textFormat: Text.PlainText
                width: parent.width
                text: root.status.headline.toUpperCase()
                color: root.stale ? root.urgentColor : Qt.darker(root.foreground, 1.4)
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
                font.bold: true
                font.letterSpacing: 1.2
                elide: Text.ElideRight
              }
            }

            Text {
              id: headerValue
              textFormat: Text.PlainText
              // v8.1.1: flipperControl has a fixed width (icon + reserved
              // caption slot), so this anchor never moves as state changes —
              // only what's drawn inside flipperControl changes. A user
              // without the companion gets exactly today's anchor
              // (parent.right, no margin) — an unchanged header (v8.1 F1).
              anchors.right: root.flipper.visible ? flipperControl.left : parent.right
              anchors.rightMargin: root.flipper.visible ? Style.space(8) : 0
              anchors.verticalCenter: parent.verticalCenter
              text: Format.barLabel(root.status, root.snapshot, false)
              color: root.levelColor(root.level)
              font.family: root.fontFamily
              font.pixelSize: Style.font.display
              font.bold: true
            }

            // ---------- v8.1.1: header icon control (replaces the F3
            // full-width button; v8.1.1 fixes its placement) ----------
            // A monitoring glyph (nf-md-monitor_dashboard U+F0A07 idle/lit,
            // nf-md-monitor_off U+F0D90 paused — both present in the bar's
            // resolved font, JetBrainsMono Nerd Font; proven with fc-list and
            // fontTools, not guessed). `visible: false` collapses this
            // control to nothing rendered, and headerValue's anchor + the
            // header Item's implicitHeight both branch on the same
            // `root.flipper.visible` above, so a user without the companion
            // gets exactly the 1.3.1 header layout.
            //
            // v8.1.1: the icon and its caption sit side by side, both on
            // flipperControl's anchors.verticalCenter — the same vertical
            // centre headerLabels and headerValue share — so the icon lines
            // up against the big value instead of floating above it, and the
            // caption reads as belonging to the icon instead of dangling in
            // the header's empty space below. flipperControl's width is a
            // fixed reserve (icon + spacing + the widest expected caption,
            // "999m"), not the children's implicit width, so the control
            // neither shifts headerValue sideways nor changes the header's
            // height as the caption appears/disappears between idle, lit and
            // paused (v8.1 F4, now held by a constant instead of a slot).
            Item {
              id: flipperControl
              visible: root.flipper.visible
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              width: flipperIcon.width + Style.space(6) + captionReserve.width
              height: flipperIcon.height

              // Invisible — measures the reserve only, never rendered.
              Text {
                id: captionReserve
                visible: false
                textFormat: Text.PlainText
                text: "999m"
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
              }

              // "Nm"/"on" while lit, empty idle/paused — right-aligned
              // against a fixed-width slot so it grows toward the icon
              // rather than moving it, and elided in the unreached case of a
              // caption wider than the reserve.
              Text {
                id: flipperCaption
                anchors.right: flipperIcon.left
                anchors.rightMargin: Style.space(6)
                anchors.verticalCenter: parent.verticalCenter
                width: captionReserve.width
                horizontalAlignment: Text.AlignRight
                elide: Text.ElideRight
                textFormat: Text.PlainText
                text: root.flipper.state === "lit" ? root.flipper.caption : ""
                color: root.mutedColor
                font.family: root.fontFamily
                font.pixelSize: Style.font.caption
              }

              PanelActionButton {
                id: flipperIcon
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                iconText: root.flipper.state === "paused" ? "󰶐" : "󰨇"
                tooltipText: root.flipper.tooltip
                foreground: root.flipper.state === "lit" ? root.warnColor
                          : (root.flipper.state === "paused" ? root.mutedColor : root.foreground)
                hoverColor: foreground
                fontFamily: root.fontFamily
                fontSize: Style.font.subtitle * 1.5
                hasCursor: root.cursorActive && root.iconFocused

                // Idle reads at reduced opacity (lit/paused are full); a
                // brief independent dip on click (clickPulse) gives feedback
                // during the ~1 s before status.json updates, without
                // fighting the state-driven opacity above.
                property real clickPulse: 1.0
                opacity: (root.flipper.state === "idle" ? 0.6 : 1.0) * clickPulse
                function pulseClick() { clickAnim.restart() }

                SequentialAnimation {
                  id: clickAnim
                  NumberAnimation { target: flipperIcon; property: "clickPulse"; to: 0.45; duration: 90 }
                  NumberAnimation { target: flipperIcon; property: "clickPulse"; to: 1.0; duration: 160 }
                }

                onClicked: if (!flipperWake.running) { flipperWake.running = true; pulseClick() }
                onHovered: function(isHovered) { if (isHovered) { root.cursorActive = true; root.iconFocused = true } }
              }
            }
          }

          Text {
            visible: root.stale
            textFormat: Text.PlainText
            width: parent.width
            wrapMode: Text.WordWrap
            text: root.status.detail + (root.snapshot ? " Values below are the last snapshot, not current." : "")
            color: root.foreground
            opacity: 0.6
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
          }

          // ---------- Page switch (agents pattern) ----------
          Row {
            id: pageSwitch
            width: parent.width
            spacing: Style.spacing.md

            readonly property real cellWidth: (width - spacing * (root.pages.length - 1)) / root.pages.length

            Repeater {
              model: root.pages

              Button {
                required property var modelData
                required property int index

                width: pageSwitch.cellWidth
                text: modelData
                selected: index === root.pageIndex
                hasCursor: root.cursorActive && index === root.pageIndex
                bordered: true
                foreground: root.foreground
                fontFamily: root.fontFamily
                fontSize: Style.font.bodySmall
                verticalPadding: Style.spacing.controlPaddingY
                onClicked: {
                  root.cursorActive = true
                  root.iconFocused = false
                  root.selectPage(index)
                }
                onHovered: function(isHovered) { if (isHovered) { root.cursorActive = true; root.iconFocused = false } }
              }
            }
          }

          // Last-known values are dimmed while stale so an old number never
          // reads as current (A9).
          HardwarePage {
            visible: root.pageIndex === 0
            width: parent.width
            opacity: root.stale ? 0.45 : 1
            snapshot: root.snapshot
            saturationLevel: root.saturationLevel
            fanControlLevel: root.fanControlLevel
            foreground: root.foreground
            warnColor: root.warnColor
            urgentColor: root.urgentColor
            fontFamily: root.fontFamily
          }

          SystemPage {
            visible: root.pageIndex === 1
            width: parent.width
            opacity: root.stale ? 0.45 : 1
            snapshot: root.snapshot
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          // ---------- v10: pet switch (only when the pet is installed) ----------
          PanelSeparator {
            visible: root.petState !== ""
            foreground: root.foreground
          }

          Button {
            visible: root.petState !== ""
            width: parent.width
            text: root.petState === "on" ? "Ridge: on  —  turn off" : "Ridge: off  —  turn on"
            selected: root.petState === "on"
            bordered: true
            foreground: root.foreground
            fontFamily: root.fontFamily
            fontSize: Style.font.bodySmall
            verticalPadding: Style.spacing.controlPaddingY
            onClicked: root.switchPet()
          }
        }
      }
    }
  }
}
