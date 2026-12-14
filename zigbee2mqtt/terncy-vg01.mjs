// Terncy/Xiaoyan TERNCY-VG01 VRV air conditioner gateway.
//
// Derived from gateway firmware reverse engineering (node-struct + Zhh/VRV
// protocol reconstruction in XYAN_PROTOCOL_MAP.md section 8):
//   modelID: TERNCY-VG01
//   manufacturerName: Xiaoyan
//   manufacturerCode: 0x1228
//   endpoint 1: profile 260, deviceID 0x01f3
//     server clusters: Basic, Identify, Groups, Scenes, 0xfccc, 0xfddd
//     client clusters: OTA
//
// The VG01 is not an IR blaster: it is a VRV central-AC gateway. Multiple
// indoor units ("ZhhUnit", up to 5 in the gateway backup sample) hang off one
// VG01. All HVAC traffic uses private cluster 0xfddd:
//
//   downlink (coordinator -> VG01):
//     cmd 0x01 VrvZhhGeneralControl [subcmd, value, 1, addr_hi, addr_lo]
//       sub-command 0x31 = zhh-running (on/off)
//       sub-command 0x32 = ac-target-temp (degrees C, integer)
//       sub-command 0x33 = ac-work-mode
//       sub-command 0x34 = ac-fan-speed
//     cmd 0x07 VrvGetZhhUnits [index, count]  (gateway asks for the unit list)
//
//   uplink (VG01 -> coordinator):
//     cmd 0x09 UpdateZhhUnit (single unit, pushed on change)
//       payload: [0]=addr_hi [1]=addr_lo [2]=online [3]=running
//                [4]=targetTemp [5]=currentTemp [6]=fanSpeed
//                [7]=workMode [8]=errorCode
//     cmd 0x08 Read Attributes Response = the answer to the cmd 0x07 poll.
//       payload: [0]=0 [1]=0 [2]=unit count, then count * 9 bytes with the
//       SAME layout as 0x09 (verified live 2026-11-28):
//       [group, unit, online, running, target, current, fan, mode, error]
//       Example (5 units): 00 00 05 | 01 01 01 01 17 17 01 08 00 | ...
//     cmd 0x0A Report Attributes (standard ZCL command id 0x0A) with
//       attribute id 1; only used by the gateway as a "refresh" trigger.
//
// The 5-byte GeneralControl layout is statically CONFIRMED (2026-11-28):
//   EzspZclVrvZhhGeneralControlRequest(nodeId, ep, a, b, len, data*) appends
//   a, b, len, then 2*len bytes of data (libEzspEngine.so 0x20f9a..0x20fbc);
//   WriteAttrTask::createEzspZhhRequest (libZigbeeService.so 0xb4adc) sets
//   a = 0x31..0x34, b = the raw app int, len = 1, data = {unit addr hi, lo}.
// Unit addressing is also CONFIRMED: to_zhh_unit_address (0xe43d0) parses the
// last 4 hex chars of the 24-char unit uuid as a big-endian u16
// (hi = (v >> 8) & 0xff, lo = v & 0xff), e.g. "…-01-0103" -> {0x01, 0x03}.
//
// Polling: the gateway firmware sends cmd 0x07 every ~10s with args
// (index=0, count=6) and the VG01 answers with a cmd 0x08 snapshot.
// This converter mirrors that with a 15s poll, so state is refreshed even
// when no unit changes.
//
// Work-mode / fan-speed vocabulary (EMPIRICAL, 2026-11-28 live test):
//   Writing a value makes the unit echo it back in the next 0x08 snapshot,
//   so the wire accepts plain codes, but the exact meaning is only partly
//   established:
//     running   0/1                                  verified
//     target    16..30 (deg C)                       verified
//     mode      1 = idle/default, 2 = cool, 8 = fan   observed/plausible
//               16 is clamped to 15 by the unit (field width or model limit),
//               so "heat" is sent as 15 here.
//     fan       2 = high, 4 = medium (idle default); 8 is clamped to 7,
//               so "low" is sent as 7 here.
// Next step: confirm cool/heat/low physically once, then adjust the tables.

import * as exposes from "zigbee-herdsman-converters/lib/exposes";
import * as m from "zigbee-herdsman-converters/lib/modernExtend";

const e = exposes.presets;
const ea = exposes.access;

const MFR_CODE = 0x1228;
const CLUSTER = "terncyVrvAirConditioner";
const POLL_INTERVAL_MS = 15000;
const timers = new Map();

// Unit addresses come from the last 4 hex chars of the unit uuid:
//   000d6f00184cc5ad-01-0101 .. -01-0105
const UNITS = [
    {addr: 0x0101, name: "次卧空调"},
    {addr: 0x0102, name: "餐厅空调"},
    {addr: 0x0103, name: "书房空调"},
    {addr: 0x0104, name: "客厅空调"},
    {addr: 0x0105, name: "主卧空调"},
];

// Wire vocabulary, taken from the App's own icon switch
// (`_DeviceViewState::airCondModeImageUrl` / `airCondWindSpeedImageUrl` in
// app_extract/asm/xlive/widget/device_view.dart): the values are plain enum
// codes, NOT the capability bitmask the App stores next to them.
//   mode: 1=cool, 2=dry, 4=fan, 8=heat   (0 assumed auto, to be verified)
//   fan:  1=high, 2=medium, 4=low         (0 assumed auto, to be verified)
// The old table (auto=1, cool=2, dry=4, fan=8, heat=0x0f; low=0x07) shifted
// every entry by one, which is why writes were accepted but the unit fell back
// or ran the wrong mode. Do not reintroduce the bitmask.
const WORK_MODE_TO_RAW = {auto: 0x00, cool: 0x01, dry: 0x02, fan: 0x04, heat: 0x08};
const WORK_MODE_FROM_RAW = {0: "auto", 1: "cool", 2: "dry", 4: "fan", 8: "heat"};
const FAN_TO_RAW = {auto: 0x00, high: 0x01, medium: 0x02, low: 0x04};
const FAN_FROM_RAW = {0: "auto", 1: "high", 2: "medium", 4: "low"};

const WRITABLE_FIELDS = ["running", "target_temperature", "work_mode", "fan_speed"];

function unitPrefix(addr) {
    return `unit_${addr.toString(16).padStart(4, "0")}`;
}

function unitByPrefix(hex) {
    return UNITS.find((u) => u.addr === Number.parseInt(hex, 16));
}

function parseFrame(data) {
    // Two ZCL layouts are possible on Xiaoyan manufacturer traffic.
    if (data.length >= 5 && data[0] & 0x04 && data[1] === 0x28 && data[2] === 0x12) {
        return {command: data[4], payload: data.slice(5)};
    }
    if (data.length >= 3) {
        return {command: data[2], payload: data.slice(3)};
    }
    return undefined;
}

const fzLocal = {
    terncyVg01UnitReport: {
        cluster: CLUSTER,
        type: "raw",
        convert: (model, msg, publish, options, meta) => {
            const frame = parseFrame([...msg.data]);
            if (!frame) {
                return;
            }

            // cmd 0x09 = unsolicited single-unit update (sent on change):
            // [addr_hi, addr_lo, online, running, target, current, fan, mode, error]
            if (frame.command === 0x09) {
                const p = frame.payload;
                if (p.length < 9) {
                    return;
                }
                const prefix = unitPrefix((p[0] << 8) | p[1]);
                return {
                    [`${prefix}_online`]: p[2] === 1,
                    [`${prefix}_running`]: p[3] === 1,
                    [`${prefix}_target_temperature`]: p[4],
                    [`${prefix}_local_temperature`]: p[5],
                    [`${prefix}_fan_speed`]: FAN_FROM_RAW[p[6]] ?? p[6],
                    [`${prefix}_work_mode`]: WORK_MODE_FROM_RAW[p[7]] ?? p[7],
                    [`${prefix}_error_code`]: p[8],
                };
            }

            // cmd 0x08 = answer to the cmd 0x07 poll: a full snapshot.
            // [0]=0 [1]=0 [2]=unit count, then count records of 9 bytes with
            // exactly the same layout as 0x09:
            // [group, unit, online, running, target, current, fan, mode, error]
            if (frame.command === 0x08) {
                const p = frame.payload;
                if (p.length < 3) {
                    return;
                }
                const count = p[2];
                const out = {};
                for (let i = 0; i < count; i++) {
                    const o = 3 + i * 9;
                    if (o + 9 > p.length) {
                        break;
                    }
                    const prefix = unitPrefix((p[o] << 8) | p[o + 1]);
                    out[`${prefix}_online`] = p[o + 2] === 1;
                    out[`${prefix}_running`] = p[o + 3] === 1;
                    out[`${prefix}_target_temperature`] = p[o + 4];
                    out[`${prefix}_local_temperature`] = p[o + 5];
                    out[`${prefix}_fan_speed`] = FAN_FROM_RAW[p[o + 6]] ?? p[o + 6];
                    out[`${prefix}_work_mode`] = WORK_MODE_FROM_RAW[p[o + 7]] ?? p[o + 7];
                    out[`${prefix}_error_code`] = p[o + 8];
                }
                return out;
            }
        },
    },
};

const toZigbee = [
    {
        key: UNITS.flatMap((u) => WRITABLE_FIELDS.map((f) => `${unitPrefix(u.addr)}_${f}`)),
        convertSet: async (entity, key, value, meta) => {
            const match = key.match(/^unit_([0-9a-f]{4})_(running|target_temperature|work_mode|fan_speed)$/);
            if (!match) {
                return;
            }

            const unit = unitByPrefix(match[1]);
            if (!unit) {
                return;
            }

            let subCommand;
            let raw;

            switch (match[2]) {
                case "running":
                    subCommand = 0x31;
                    raw = value ? 1 : 0;
                    break;
                case "target_temperature":
                    subCommand = 0x32;
                    raw = Math.round(Number(value));
                    break;
                case "work_mode":
                    subCommand = 0x33;
                    raw = WORK_MODE_TO_RAW[value];
                    break;
                case "fan_speed":
                    subCommand = 0x34;
                    raw = FAN_TO_RAW[value];
                    break;
                default:
                    return;
            }

            if (raw === undefined || Number.isNaN(raw)) {
                return;
            }

            await entity.command(
                CLUSTER,
                "generalControl",
                {
                    subCommand,
                    value: raw,
                    length: 1,
                    addrHi: (unit.addr >> 8) & 0xff,
                    addrLo: unit.addr & 0xff,
                },
                {manufacturerCode: MFR_CODE, disableDefaultResponse: true},
            );

            // A VRV indoor unit ignores a work-mode command that arrives right
            // after a "start" command: it boots into the previously stored mode
            // and drops the new one. HA sends "select mode" as one payload with
            // power-on, so it always lost. Always send the mode first, then make
            // sure the unit is running, in a strictly ordered sequence.
            if (match[2] === "work_mode") {
                try {
                    await entity.command(
                        CLUSTER,
                        "generalControl",
                        {
                            subCommand: 0x31,
                            value: 1,
                            length: 1,
                            addrHi: (unit.addr >> 8) & 0xff,
                            addrLo: unit.addr & 0xff,
                        },
                        {manufacturerCode: MFR_CODE, disableDefaultResponse: true},
                    );
                } catch {
                    // The mode is already stored; a failed power-on just means
                    // the unit stayed off, which the next report will show.
                }
            }

            // Optimistic echo; the 0x09 report will correct it within the poll
            // interval if the unit clamped or ignored the value.
            return {state: {[key]: value}};
        },
        convertGet: async (entity, key, meta) => {
            await queryUnits(entity);
        },
    },
];

async function queryUnits(entity) {
    // Best effort: a failed poll must never become an unhandled rejection,
    // Node would terminate Zigbee2MQTT on those.
    try {
        await entity.command(
            CLUSTER,
            "getZhhUnits",
            {index: 0, count: 6},
            {manufacturerCode: MFR_CODE, disableDefaultResponse: true},
        );
    } catch {
        // ignore, the next poll retries
    }
}

function stopPolling(ieeeAddr) {
    const timer = timers.get(ieeeAddr);
    if (timer) {
        clearInterval(timer);
        timers.delete(ieeeAddr);
    }
}

function startPolling(device) {
    stopPolling(device.ieeeAddr);
    const endpoint = device.endpoints[0];
    if (!endpoint) {
        return;
    }

    queryUnits(endpoint);
    const timer = setInterval(() => queryUnits(endpoint), POLL_INTERVAL_MS);
    if (typeof timer.unref === "function") {
        timer.unref();
    }
    timers.set(device.ieeeAddr, timer);
}

const exposesList = UNITS.flatMap((u) => {
    const prefix = unitPrefix(u.addr);
    const suffix = u.name;
    return [
        e.binary(`${prefix}_running`, ea.STATE_SET, true, false).withDescription(`${suffix}: power on/off`),
        e
            .numeric(`${prefix}_target_temperature`, ea.STATE_SET)
            .withUnit("°C")
            .withValueMin(16)
            .withValueMax(30)
            .withValueStep(1)
            .withDescription(`${suffix}: target temperature`),
        e
            .numeric(`${prefix}_local_temperature`, ea.STATE)
            .withUnit("°C")
            .withDescription(`${suffix}: measured room temperature`),
        e
            .enum(`${prefix}_work_mode`, ea.STATE_SET, ["auto", "cool", "heat", "dry", "fan"])
            .withDescription(`${suffix}: work mode`),
        e
            .enum(`${prefix}_fan_speed`, ea.STATE_SET, ["auto", "high", "medium", "low"])
            .withDescription(`${suffix}: fan speed`),
        e.binary(`${prefix}_online`, ea.STATE, true, false).withDescription(`${suffix}: indoor unit online`),
        e.numeric(`${prefix}_error_code`, ea.STATE).withDescription(`${suffix}: error code (0 = none)`),
    ];
});

export default {
    zigbeeModel: ["TERNCY-VG01"],
    fingerprint: [{modelID: "TERNCY-VG01", manufacturerName: "Xiaoyan"}],
    model: "TERNCY-VG01",
    vendor: "Terncy",
    description: "VRV air conditioner gateway",
    fromZigbee: [fzLocal.terncyVg01UnitReport],
    toZigbee,
    exposes: exposesList,
    extend: [
        m.deviceAddCustomCluster(CLUSTER, {
            name: CLUSTER,
            ID: 0xfddd,
            attributes: {
                state: {name: "state", ID: 0x0000, type: 0x20},
                zhhQueryState: {name: "zhhQueryState", ID: 0x0001, type: 0x20},
            },
            commands: {
                // [subCommand, value, 1, addr_hi, addr_lo] - byte layout is
                // fixed by the firmware; the last three args are encoded as
                // separate u8 fields because ZCL has no fixed-length buffer.
                generalControl: {
                    name: "generalControl",
                    ID: 0x01,
                    parameters: [
                        {name: "subCommand", type: 0x20},
                        {name: "value", type: 0x20},
                        {name: "length", type: 0x20},
                        {name: "addrHi", type: 0x20},
                        {name: "addrLo", type: 0x20},
                    ],
                },
                getZhhUnits: {
                    name: "getZhhUnits",
                    ID: 0x07,
                    parameters: [
                        {name: "index", type: 0x20},
                        {name: "count", type: 0x20},
                    ],
                },
            },
            commandsResponse: {},
        }),
    ],
    onEvent: async (event, maybeData) => {
        // zhc changed this hook from (type, data) to a single event object;
        // support both so the converter works on older and newer releases.
        try {
            const type = typeof event === "string" ? event : event.type;
            const data = typeof event === "string" ? maybeData : event.data;
            if (type === "start") {
                startPolling(data.device);
            } else if (type === "stop") {
                stopPolling(data.ieeeAddr);
            }
        } catch {
            // Never throw from onEvent: an unhandled rejection would make
            // Node terminate Zigbee2MQTT and put the whole network in a loop.
        }
    },
    configure: async (device, coordinatorEndpoint, logger) => {
        // Nothing to bind: the VG01 answers cmd 0x07 with a cmd 0x08 snapshot.
        // Start the poll here as well as in onEvent, so the converter also
        // works when it is installed after the device has already joined.
        try {
            startPolling(device);
        } catch {
            // Same reasoning as onEvent: keep configure non-throwing.
        }
    },
    meta: {},
};
