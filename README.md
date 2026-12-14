# Terncy/Xiaoyan Zigbee2MQTT and Home Assistant Support

Community support files for selected Terncy/Xiaoyan devices.

**Language:** English | [简体中文](README.zh-CN.md)

## Included Files

```text
zigbee2mqtt/terncy-ws07-d3.mjs
  Zigbee2MQTT external converter for the TERNCY-WS07-D3 3-gang neutral wall switch.

zigbee2mqtt/terncy-sp01.mjs
  Zigbee2MQTT external converter for the TERNCY-SP01 smart plug.

zigbee2mqtt/terncy-ws04-d1.mjs
  Zigbee2MQTT external converter for the TERNCY-WS04-D1 1-gang wall switch.

zigbee2mqtt/terncy-ws04-d2.mjs
  Zigbee2MQTT external converter for the TERNCY-WS04-D2 2-gang wall switch.

zigbee2mqtt/terncy-ws04-d3.mjs
  Zigbee2MQTT external converter for the TERNCY-WS04-D3 3-gang wall switch.

zigbee2mqtt/terncy-ws10-d1.mjs
  Zigbee2MQTT external converter for the TERNCY-WS10-D1 1-gang wall switch.

zigbee2mqtt/terncy-ws10-d3.mjs
  Zigbee2MQTT external converter for the TERNCY-WS10-D3 3-gang wall switch.

zigbee2mqtt/terncy-ws10-d4.mjs
  Zigbee2MQTT external converter for the TERNCY-WS10-D4 4-gang wall switch.

zigbee2mqtt/terncy-vg01.mjs
  Zigbee2MQTT external converter for the TERNCY-VG01 VRV air conditioner
  gateway (per-unit state and control, see the TERNCY-VG01 section).

zigbee2mqtt/terncy-dim001.mjs / terncy-dim003.mjs / terncy-dl002.mjs /
terncy-lb001.mjs / terncy-mt001.mjs
  Zigbee2MQTT external converters for the DIM001/DIM003/DL002/LB001/MT001
  tunable white (CCT) lights.

zigbee2mqtt/terncy-st01-cv.mjs
  Zigbee2MQTT external converter for the TERNCY-ST01-CV RGB+CCT LED strip
  controller.

zigbee2mqtt/terncy-cm01.mjs / terncy-cm07.mjs / terncy-rm02.mjs
  Zigbee2MQTT external converters for the TERNCY-CM01/CM07 curtain motors
  and the TERNCY-RM02 roller blind controller.

zigbee2mqtt/terncy-sl02.mjs
  Zigbee2MQTT external converter for the TERNCY-SL02 door lock.

homeassistant/blueprints/automation/terncy/ws07_d3_action_events.yaml
  Main Home Assistant blueprint for 1-7 clicks and long press automation.

homeassistant/blueprints/automation/terncy/ws07_d3_wireless_switch.deprecated.yaml
  Earlier state-change based blueprint. Kept for reference only.

homeassistant/packages/ws07_d3_helpers.yaml
  Optional Chinese Home Assistant helper package.

docs/
  Test notes, feature mapping, and the reverse-engineered protocol comparison.
```

## Verification Status

> **WARNING:** `terncy-ws07-d3.mjs`, `terncy-sp01.mjs`, `terncy-cm01.mjs`,
> `terncy-rm02.mjs` and `terncy-vg01.mjs` have been verified on physical
> devices. Every other converter in this repository is derived from gateway
> firmware reverse engineering (node-struct, disassembly, and App
> cross-validation) and has **NOT** been tested on real hardware.
> They may not work, or could misbehave (for example, inverted curtain
> positions or unconfirmed payload byte order). **Use them at your own
> risk**, and please report your findings so they can be corrected and marked
> as verified.

- `terncy-ws07-d3.mjs`, `terncy-sp01.mjs`, `terncy-cm01.mjs`,
  `terncy-rm02.mjs` and `terncy-vg01.mjs` are verified on physical devices.
- `terncy-ws04-d1/d2/d3.mjs` and `terncy-ws10-d1/d3/d4.mjs` are derived from the
  gateway firmware node-struct (endpoint/cluster layout) plus the same private
  cluster protocol verified on the WS07-D3. They have not yet been re-verified
  on physical devices; see `docs/protocol-comparison.md` for the full
  reverse-engineering vs. verified-converter comparison. The WS10-D1 LED
  behaviour itself was verified on hardware on 2026-11-21.
- `terncy-vg01.mjs` is live-verified on a GW2 gateway with 5 indoor units
  (2026-11-28): per-unit state, poll/refresh and all write paths work. The unit
  addresses are fixed in the converter; adding or replacing an indoor unit
  requires editing the `UNITS` table.
- `terncy-cm07.mjs` now uses the same percent-open local cover converters as
  CM01/RM02 (the earlier standard cover + `invert_cover` version inverted the
  position). Lift, motor report and tilt are static-verified; its own lift/tilt
  writes have **not yet been capture-verified on a physical CM07**.
- `terncy-dim001/dim003/dl002/lb001/mt001.mjs`, `terncy-st01-cv.mjs`, and
  `terncy-sl02.mjs` are derived from the gateway firmware node-struct plus
  disassembly-confirmed command/attribute semantics (see
  `docs/fingerprints-missing-models.md`). **They have NOT been verified on
  physical devices — use with caution.** Curtain calibration commands that
  were not individually disassembled or verified on air (SetDragging, trip
  positions, startMoving) are intentionally not exposed; the RM02 calibration
  session commands (ConfigBoundary/TimeoutControl) ARE exposed because they
  were verified on air.

## Supported Features

### TERNCY-WS07-D3

- Three relay outputs via `genOnOff`.
- Per-gang relay-control/wireless mode.
- Per-gang constant-power mode.
- Per-gang wireless-mode LED state.
- Per-gang relay-mode LED feedback mode.
- Wireless button actions:
  - `single_l1/l2/l3`
  - `double_l1/l2/l3`
  - `triple_l1/l2/l3`
  - `quadruple_l1/l2/l3`
  - `5_click_l1/l2/l3`
  - `6_click_l1/l2/l3`
  - `7_click_l1/l2/l3`
  - `hold_l1/l2/l3`
  - `release_l1/l2/l3`
  - `action_duration`

### TERNCY-SP01

- Standard on/off plug control via `genOnOff`.
- Power and voltage sensors.
- Computed current sensor.

SP01 exposes `state`, `power`, `voltage`, and `current`. Live testing showed
the device reports raw `activePower` and `rmsVoltage` values scaled by `/100`.
The device did not reliably report `rmsCurrent`, so current is calculated from
`power / voltage`.

The converter avoids active reads of `activePower` and `rmsCurrent` because
tested firmware can return `0` to those reads and pollute Zigbee2MQTT's cached
state. Xiaoyan private power calibration commands are intentionally not exposed.
For manual loading and troubleshooting, see
[`docs/sp01-zigbee2mqtt-manual-load-guide.md`](docs/sp01-zigbee2mqtt-manual-load-guide.md).

### TERNCY-WS04-D1 / TERNCY-WS04-D2 / TERNCY-WS04-D3

Same feature set as the WS07-D3, for 1-gang (endpoint 1), 2-gang (endpoints 1-2)
and 3-gang (endpoints 1-3) wall switches:

- Per-gang relay on/off via `genOnOff`.
- Per-gang `operation_mode` / `relay_enabled` / `relay_constant_power`.
- Per-gang `wireless_led_status` and `led_feedback_mode`.
- Wireless button actions (`single`...`7_click`, `hold`, `release`,
  `action_duration`) per endpoint.

Endpoint layout comes from the gateway node-struct: every endpoint carries an
OnOff server cluster plus the private `0xfccc` cluster. The WS04-D1 endpoint-1
`0xfccc` attribute defaults are byte-for-byte identical to WS04-D3 endpoint 1,
so it is the single-gang variant of the same firmware family.

### TERNCY-WS10-D1 / D3 / D4

Same feature set as the WS07-D3. The node-struct shows the relay (OnOff
server) endpoints differ per model:

| Model | Relay endpoints | 0xfccc-only endpoints |
| --- | --- | --- |
| WS10-D1 | 4 | 1, 2, 3 |
| WS10-D3 | 1, 2, 4 | 3 |
| WS10-D4 | 1, 2, 3, 4 | — |

Switches and relay-related configuration (`operation_mode`, `relay_enabled`,
`relay_constant_power`, `led_feedback_mode`) are exposed only for relay
endpoints. `wireless_led_status` is exposed for **every** button endpoint,
because the white feedback LED exists even on gangs without a relay. Action
decoding covers all endpoints because wireless button frames can arrive from
any endpoint. The WS10 family also lists 0xfccc attrs 0x22
(`numberOfTimeoutControls`) and 0x28 (`turnOffDelayMs`); these stay unexposed
until their App-level meaning is verified.

> **LED behaviour (WS10-D1, verified 2026-11-21):** the button LED is
> dual-colour. Amber is a hardwired power indicator that cannot be turned off;
> white is the feedback LED and is fully controlled by `wireless_led_status`
> (cmd `0x1f`) on every button endpoint. `indicator_led` (cmd `0x16`) had no
> visible effect, and attrs `0x001f` / `0x0020` reject writes with
> `NOT_AUTHORIZED` — the app's "LED feedback" setting is implemented
> gateway-side. See `docs/working-features-app-mapping.md` → "WS10 LED
> behaviour".

### TERNCY-VG01

VRV air conditioner gateway on private cluster `0xfddd`. Live-verified on a
GW2 VG01 (5 indoor units) on 2026-11-28.

- Parses both uplink paths into per-unit state keys
  (`unit_<addr>_online`, `_running`, `_target_temperature`,
  `_local_temperature`, `_fan_speed`, `_work_mode`, `_error_code`):
  - command `0x09` — single-unit update pushed when something changes;
  - command `0x08` — the answer to the poll, a full snapshot of all units
    (`00 00 <count>` followed by `<count>` × 9-byte records, same layout as
    `0x09`: `group, unit, online, running, target, current, fan, mode, error`).
  `<addr>` is the two-byte unit address (high byte = group, low byte = unit
  number) encoded as hex, e.g. `unit_0101_running`.
- Writable: `unit_<addr>_running`, `unit_<addr>_target_temperature` (16–30 °C),
  `unit_<addr>_work_mode` (`auto/cool/heat/dry/fan`) and
  `unit_<addr>_fan_speed` (`auto/high/medium/low`). Each write sends command
  `0x01` GeneralControl with the confirmed layout
  `[subCommand, value, 0x01, addr_hi, addr_lo]` and manufacturer code `0x1228`.
- Polls command `0x07` (`index=0, count=6`) every 15 s, mirroring the gateway
  firmware, which is what makes the `0x08` snapshot arrive. Verified: all five
  units refresh every poll even when nothing changes.
- The five unit addresses are hardcoded from the gateway backup
  (`-01-0101` … `-01-0105`: 次卧/餐厅/书房/客厅/主卧). Adding or replacing an
  indoor unit requires editing the `UNITS` table.
- Enum values are the App's real enum codes, taken from its icon switch
  (`_DeviceViewState::airCondModeImageUrl` / `airCondWindSpeedImageUrl`):
  `mode: 0=auto, 1=cool, 2=dry, 4=fan, 8=heat`,
  `fan: 0=auto, 1=high, 2=medium, 4=low`.
  Do **not** use the capability bitmask the App also stores
  (`heat=0x10, cool=0x02, dry=0x04, fan=0x08, low=0x08`): it shifted every
  entry by one and produced the wrong mode (symptom: `cool` ran dehumidify,
  `heat` was rejected, `low` fell back to auto after ~15 s). Verified by
  writing every value on units 0101 and 0102.
- Device behaviour to know: when `work_mode` is `auto`, the indoor unit takes
  over the fan speed and overwrites a manual `low`/`medium` within a poll or
  two. That is the unit, not a failed write.
- Command ordering matters: the unit ignores a `0x33 work_mode` that arrives
  right after `0x31 running=1`, and keeps running the previously stored mode.
  Writing `work_mode` therefore always sends the mode first and then a
  `running=1` follow-up in a strictly ordered sequence. Do not put
  `running` and `work_mode` in the same set payload (z2m dispatches the keys
  separately and the mode gets lost).
- Each mode keeps its own target temperature: switching cool → heat → cool
  restores the stored per-mode setpoint (e.g. 26 → 24 → 26). MQTT only carries
  the `work_mode` write; the target change comes from the indoor unit.
- Home Assistant modelling: z2m can only create **one** HA device per IEEE
  address, so all `unit_*` entities live on the single「空调网关」device and
  there is no way to expose the five indoor units as child devices from the
  converter. For that, publish per-unit MQTT discovery on the HA side with
  `tools/vg01_ha_units.py` (`show|publish|verify|remove` in the main repo):
  each unit gets a `climate` with its own `device.identifiers` and
  `via_device: zigbee2mqtt_0x000d6f00184cc5ad`, so HA shows「次卧空调」…
  「主卧空调」under the gateway. The native `unit_*` entities are left in
  place as diagnostics.
- Operational notes:
  - every `bridge/request/converter/save` reload creates a new module instance,
    so old 15 s poll timers are not cleared. Restart Zigbee2MQTT after editing
    the converter to avoid stacked polls.
  - a rejected promise in `onEvent`/`configure`/the poll timer is an
    **unhandled rejection** and Node terminates Zigbee2MQTT on those (observed:
    crash loop with `bridge/state` flapping offline). The poll is therefore
    wrapped in `try/catch`; keep it that way when editing.

### DIM001 / DIM003 / DL002 / LB001 / MT001 (CCT lights)

Tunable white lights driven through the standard OnOff/LevelCtrl/ColorCtrl
clusters:

- Light on/off, brightness, and `color_temp` via the standard light state.
- Per-model mired ranges come from the node-struct ColorCtrl attributes
  0x400B/0x400C: DIM001 100–500, DIM003 142–625, DL002 151–500,
  LB001 142–625, MT001 142–625.
- The device-reported `colorCapabilities` is a manufacturer placeholder
  missing the color-temperature bit, so capability detection is bypassed and
  `color_temp` is exposed explicitly.
- Private light tuning (color-temp range page, light curve, mA calibration,
  power-off memory via `0xfccc` attr 0x19) is not exposed yet.

### TERNCY-ST01-CV (RGB+CCT strip)

Extended color light on standard clusters only (no private clusters):

- Light on/off, brightness, `color_xy`, `color_hs`, and `color_temp`
  (150–500 mireds).

### TERNCY-CM01 / TERNCY-CM07 / TERNCY-RM02 (curtains)

Curtain motors on the standard WindowCovering cluster plus private `0xfccc`
configuration:

- `state` OPEN/CLOSE/STOP and `position`. CM01 and RM02 are
  capture-verified: the Terncy app drives both with GoToLiftPercentage
  (command 0x05) using a percent-open payload (0 = closed, 100 = open), and
  the converters mirror that convention (no `invert_cover` needed or
  supported). Movement and position updates arrive via the private `0xfccc`
  motor report command 0x26 (`motor_state`: stopped/opening/closing, plus
  `position`); the standard CurrentPositionLiftPercentage attribute is
  honored too.
- `motor_status`, `trip_configured`, `motor_type` (read-only `0xfccc`
  attrs 0x12/0x14/0x15) and `motor_direction` (`0xfccc` attr 0x11, set via
  SetDirection command 0x0c which clears saved trip positions, same as the
  Terncy app).
- `indicator_led` via ConfigIndicatorLed command 0x16.
- `delete_all_trip` and `factory_recovery` calibration triggers (commands
  0x09/0x0a).
- TERNCY-CM07 additionally exposes `tilt_angle` (-90..90 degrees, sent via
  GoToTiltValue command 0x07). The angle encoding is **two's complement**
  (gateway static proof: `WriteAttrTask::createEzspRequest` passes the raw
  int32 straight through, so -90 = `0xFFA6`). Attribute 0x0004
  (`currentPositionTiltDdegree`) is decoded back into `tilt_angle`, so tilt
  position is now both set and reported. CM07 lift uses the same percent-open
  converters and the same `0xfccc` 0x26 motor report as CM01.
- TERNCY-RM02 is a roller blind controller (earlier notes mislabeled it as a
  scene remote).
- Trip calibration differs between the motors: **CM01** re-learns its end
  stops with DeleteAllTrip, then WindowCovering DownClose and UpOpen (one-shot
  `trip_calibration = start`). **RM02** never uses DeleteAllTrip/UpOpen/
  DownClose on air — its app instead jogs the blind to each physical limit
  with the private commands `0xfccc` cmd 36 (ConfigBoundary) and cmd 37
  (TimeoutControl, dir + duration ms) and confirms each end. Because that flow
  needs physical eyes on the blind, RM02 exposes it as a step-by-step
  `trip_calibration` action enum instead of one auto command:
  `begin` (motor auto-runs to the close end as a lower reference and stops) →
  `jog_open` (repeat until the blind is fully open) → cover `stop` →
  `confirm_open` → `jog_close` (repeat until fully closed) → cover `stop` →
  `confirm_close` (device then reports `trip_configured` = 1). During a
  session the normal cover open/close/goToLift are not available; send a
  `stop` (or another jog) to halt the motor.

### TERNCY-SL02 (door lock)

Sleeping end device on the standard DoorLock cluster:

- `state` LOCK/UNLOCK via standard DoorLock commands 1/0.
- `battery` (PowerCfg batteryPercentageRemaining), `door_state`,
  `auto_relock_time`, and `sound_volume`.
- Operation events via the standard DoorLock OperationEventNotification
  command: `action` (ZCL 1..15; **door bell is code 100 on the wire**, the
  app-side enum 16 is also accepted), `action_user`, and `action_source_name`
  (`keypad/rf/manual/rfid/fingerprint/indoor_button/auto_lock/outdoor_close_button/indeterminate`).
  The firmware's locked/unlocked bitmasks are applied to the event code, so
  `state` updates immediately instead of waiting for the next check-in.
- Key management events via ProgrammingEventNotification (cmd 0x21):
  `programming_action` (`master_code_changed/pin_code_added/pin_code_deleted/
  pin_code_changed/rfid_code_added/rfid_code_deleted`), `programming_user`,
  `programming_source_name`.
- The private `0xfe03` E19 key table is exposed read-only
  (`e19_key_table_length`, `e19_table_state`). Adding/removing keys and the
  standard PIN-code commands (Set/Get/ClearPinCode) are deliberately not
  exposed: they need a dedicated UX and a mistake can lock people out.
- This is richer than the original gateway LAN integration, which only pushed
  lock state and battery.

## Install Zigbee2MQTT External Converter

Replace `<RAW_BASE_URL>` with this repository's GitHub raw URL.

Example raw base URL format:

```text
https://raw.githubusercontent.com/<owner>/<repo>/main
```

On Home Assistant OS / add-on host:

```sh
mkdir -p /config/zigbee2mqtt/external_converters
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws07-d3.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws07-d3.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-sp01.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-sp01.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws04-d1.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws04-d1.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws04-d2.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws04-d2.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws04-d3.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws04-d3.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws10-d1.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws10-d1.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws10-d3.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws10-d3.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-ws10-d4.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-ws10-d4.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-vg01.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-vg01.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-dim001.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-dim001.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-dim003.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-dim003.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-dl002.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-dl002.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-lb001.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-lb001.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-mt001.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-mt001.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-st01-cv.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-st01-cv.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-cm01.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-cm01.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-cm07.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-cm07.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-rm02.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-rm02.mjs
curl -L \
  <RAW_BASE_URL>/zigbee2mqtt/terncy-sl02.mjs \
  -o /config/zigbee2mqtt/external_converters/terncy-sl02.mjs
```

Then add this to Zigbee2MQTT `configuration.yaml` (keep only the converters
for devices you actually own):

```yaml
external_converters:
  - terncy-ws07-d3.mjs
  - terncy-sp01.mjs
  - terncy-ws04-d1.mjs
  - terncy-ws04-d2.mjs
  - terncy-ws04-d3.mjs
  - terncy-ws10-d1.mjs
  - terncy-ws10-d3.mjs
  - terncy-ws10-d4.mjs
  - terncy-vg01.mjs
  - terncy-dim001.mjs
  - terncy-dim003.mjs
  - terncy-dl002.mjs
  - terncy-lb001.mjs
  - terncy-mt001.mjs
  - terncy-st01-cv.mjs
  - terncy-cm01.mjs
  - terncy-cm07.mjs
  - terncy-rm02.mjs
  - terncy-sl02.mjs
```

Restart Zigbee2MQTT.

## Install Home Assistant Blueprint

```sh
mkdir -p /config/blueprints/automation/terncy
curl -L \
  <RAW_BASE_URL>/homeassistant/blueprints/automation/terncy/ws07_d3_action_events.yaml \
  -o /config/blueprints/automation/terncy/ws07_d3_action_events.yaml
```

In Home Assistant, create an automation from:

```text
小燕/Terncy WS07-D3 多擊與長按自動化
```

Default MQTT topic:

```text
zigbee2mqtt/0x04e3e5fffea1fbb0
```

If you renamed the device in Zigbee2MQTT, change the blueprint topic to:

```text
zigbee2mqtt/<friendly_name>
```

## Usage Model

Configure device behavior in Zigbee2MQTT:

- `operation_mode = control_relay`: physical button controls the relay directly. Home Assistant sees the gang as a normal switch entity.
- `operation_mode = wireless`: physical button is detached from the relay and can trigger automations.
- `relay_constant_power = ON`: turns relay on, then detaches the button so smart bulbs or downstream loads stay powered.

Use the Home Assistant blueprint for wireless actions and long press automations.

## Notes

The deprecated blueprint watches switch `on/off` state transitions. It was useful before real `action` decoding was implemented, but the action blueprint should be preferred.

The optional helper package exposes Chinese template entities for easier manual setup inside Home Assistant. It is not required for the converter or blueprint.
