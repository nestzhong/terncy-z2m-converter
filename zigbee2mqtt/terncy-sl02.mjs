// Upstream candidate definition for Zigbee2MQTT:
// Terncy/Xiaoyan TERNCY-SL02 door lock (Odin).
//
// Derived from gateway firmware reverse engineering (symbols + disassembly),
// the gateway's own protobuf definitions (protos/const.proto) and the Terncy
// app bundle (blutter decompilation):
//   modelID: TERNCY-SL02
//   manufacturerName: Xiaoyan
//   manufacturerCode: 0x1228
//   endpoint 1: profile 0x0104, deviceId 0x000a (Door Lock)
//   nodeType: sleeping end device (PollCtrl server, checkin interval 0x3840)
//   clusters: Basic, PowerCfg, DoorLock 0x0101, 0xfe03 (E19 key table),
//             PollCtrl
//
// Standard DoorLock control is used: Lock/Unlock commands 0/1, lockState
// attr 0, doorState attr 3, autoRelockTime attr 35, soundVolume attr 36.
// Battery comes from PowerCfg batteryPercentageRemaining (attr 33).
//
// 2026-11-28 findings (see GW1-UNIQUE-DEVICE-STATIC-ANALYSIS.md §9 and
// CM07-SL02-MINING.md):
//  - OperationEventNotification (cmd 0x20) is turned into
//    SystemDoorLockOperationEvent in
//    ProxyNode::onZclDoorLockOperationEventNotification (0x122c14).
//  - Event code names come from libLiveConsts.so get_door_lock_op_event_name
//    (0xb4b0) and match ZCL 1..15. The vendor adds ONE extension:
//    door bell = 100 (0x64), NOT 16 as suggested by protos/const.proto
//    (const.proto's CODE_DOOR_BELL=16 is the app-side enum; the firmware
//    lookup maps 0x64 to EVENT_CODE_DOOR_BELL). Both are accepted below for
//    forward/backward compatibility.
//  - Event source names come from get_door_lock_event_source (0xb428):
//    0 keypad, 1 RF, 2 manual, 3 RFID, 16 fingerprint, 17 indoor button,
//    18 auto lock, 19 outdoor close button, 0xff indeterminate.
//  - Lock state per event code is authoritative via
//    is_door_lock_event_code_locked/unlocked (0xb604/0xb626 bitmasks):
//      locked   = {1,3,4,7,8,10,11,13}
//      unlocked = {2,5,6,9,12,14}
//    This is emitted as `state` so HA updates immediately even before the
//    device checks in with a fresh lockState attribute (it is a sleeping
//    end device, so attribute reports can be minutes late).
//  - ProgrammingEventNotification (cmd 0x21) exposes key management:
//    1 master code changed, 2 PIN added, 3 PIN deleted, 4 PIN changed,
//    5 RFID added, 6 RFID deleted (ZCL standard numbering; the firmware's
//    own get_door_lock_prog_event_name uses a different vendor numbering,
//    so the ZCL order is used here).
//  - E19 key table: request is 0xfe03 cmd 1, manufacturer code 0x1228,
//    payload [u8, u8]. Response entries are u16 where bits 15..14 are the
//    key type/flags and bits 13..0 the user id. attrs 8 (u16 key table
//    length) and 9 (u8 table state) are readable. Only those two attributes
//    are exposed: full key management (add/delete PIN or card) is not
//    exposed because it needs a dedicated UX and more verification, and a
//    mistake locks people out.
//
// The official LAN integration only exposed lockState + battery; talking
// Zigbee directly means z2m can expose the unlock method as well, which is
// an improvement over the gateway app.
//
// This is a sleeping end device, so no periodic reporting bindings are
// configured; state arrives via check-in polling handled by Zigbee2MQTT.

import * as fz from "zigbee-herdsman-converters/converters/fromZigbee";
import * as tz from "zigbee-herdsman-converters/converters/toZigbee";
import * as exposes from "zigbee-herdsman-converters/lib/exposes";
import * as m from "zigbee-herdsman-converters/lib/modernExtend";

const e = exposes.presets;
const ea = exposes.access;

const XIAOYAN_MANUFACTURER_CODE = 0x1228;
const E19_CLUSTER = "terncyDoorLockExt";

// protos/const.proto enum DoorLockEventCode + firmware get_door_lock_op_event_name
const EVENT_CODES = {
    0: "unknown",
    1: "lock",
    2: "unlock",
    3: "lock_failure_invalid_pin_or_id",
    4: "lock_failure_invalid_schedule",
    5: "unlock_failure_invalid_pin_or_id",
    6: "unlock_failure_invalid_schedule",
    7: "one_touch_lock",
    8: "key_lock",
    9: "key_unlock",
    10: "auto_lock",
    11: "schedule_lock",
    12: "schedule_unlock",
    13: "manual_lock",
    14: "manual_unlock",
    15: "non_access_user_operational_event",
    // protos/const.proto CODE_DOOR_BELL (app-side enum)
    16: "doorbell",
    // firmware get_door_lock_op_event_name: 0x64 -> EVENT_CODE_DOOR_BELL
    100: "doorbell",
};

// protos/const.proto enum DoorLockEventSource + firmware get_door_lock_event_source
const EVENT_SOURCES = {
    0: "keypad",
    1: "rf",
    2: "manual",
    3: "rfid",
    4: "fingerprint", // standard ZCL value used by some locks
    16: "fingerprint", // Xiaoyan extension (SOURCE_FINGERPRINT = 16)
    17: "indoor_button",
    18: "auto_lock",
    19: "outdoor_close_button",
    0xff: "indeterminate",
};

// libLiveConsts.so is_door_lock_event_code_locked (0xb604, mask 0x16cd)
const LOCKED_EVENT_CODES = new Set([1, 3, 4, 7, 8, 10, 11, 13]);
// libLiveConsts.so is_door_lock_event_code_unlocked (0xb626, mask 0x1499)
const UNLOCKED_EVENT_CODES = new Set([2, 5, 6, 9, 12, 14]);

// ZCL ProgrammingEventNotification codes (cmd 0x21)
const PROGRAMMING_EVENT_CODES = {
    0: "unknown",
    1: "master_code_changed",
    2: "pin_code_added",
    3: "pin_code_deleted",
    4: "pin_code_changed",
    5: "rfid_code_added",
    6: "rfid_code_deleted",
};

const fzLocal = {
    // The Terncy SL02 reports genPowerCfg.batteryPercentageRemaining
    // directly as a 0..100 percentage (verified 2026-11-28: raw 80 matches
    // the 80% shown in the Terncy app), not the ZCL 0..200 half-percent
    // convention. The stock fz.battery divides by 2 and would report 40%.
    terncyBattery: {
        cluster: "genPowerCfg",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const raw = msg.data.batteryPercentageRemaining;
            if (typeof raw !== "number") {
                return;
            }
            const percent = Math.max(0, Math.min(100, Math.round(raw)));
            return {battery: percent, battery_low: percent <= 20};
        },
    },
    terncyLockOperationEvent: {
        cluster: "closuresDoorLock",
        type: "commandOperationEventNotification",
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.opereventcode === undefined) {
                return;
            }

            const code = msg.data.opereventcode;
            const result = {
                action: EVENT_CODES[code] ?? "unknown",
            };

            // Update lock state immediately from the event code. The device
            // is a sleepy end device, so waiting for a lockState attribute
            // report can take minutes.
            if (LOCKED_EVENT_CODES.has(code)) {
                result.state = "LOCK";
            } else if (UNLOCKED_EVENT_CODES.has(code)) {
                result.state = "UNLOCK";
            }

            // zhc parses userid=0xffff (no user) as null; don't publish a null.
            if (msg.data.userid != null) {
                result.action_user = msg.data.userid;
            }

            if (msg.data.opereventsrc !== undefined) {
                result.action_source = msg.data.opereventsrc;
                result.action_source_name = EVENT_SOURCES[msg.data.opereventsrc] ?? "unknown";
            }

            return result;
        },
    },
    terncyLockProgrammingEvent: {
        cluster: "closuresDoorLock",
        type: "commandProgrammingEventNotification",
        convert: (model, msg, publish, options, meta) => {
            if (msg.data.programeventcode === undefined) {
                return;
            }

            const result = {
                programming_action: PROGRAMMING_EVENT_CODES[msg.data.programeventcode] ?? "unknown",
            };

            if (msg.data.userid != null) {
                result.programming_user = msg.data.userid;
            }

            if (msg.data.programeventsrc !== undefined) {
                result.programming_source = msg.data.programeventsrc;
                result.programming_source_name = EVENT_SOURCES[msg.data.programeventsrc] ?? "unknown";
            }

            return result;
        },
    },
    terncyLockKeyTable: {
        cluster: E19_CLUSTER,
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result = {};
            if (msg.data.e19KeyTableLength !== undefined) {
                result.e19_key_table_length = msg.data.e19KeyTableLength;
            }
            if (msg.data.e19TableState !== undefined) {
                result.e19_table_state = msg.data.e19TableState;
            }
            return result;
        },
    },
};

export default {
    zigbeeModel: ["TERNCY-SL02"],
    fingerprint: [{modelID: "TERNCY-SL02", manufacturerName: "Xiaoyan"}],
    model: "TERNCY-SL02",
    vendor: "Terncy",
    description: "Door lock",
    extend: [
        m.deviceAddCustomCluster(E19_CLUSTER, {
            name: E19_CLUSTER,
            ID: 0xfe03,
            manufacturerCode: XIAOYAN_MANUFACTURER_CODE,
            attributes: {
                e19KeyTableLength: {name: "e19KeyTableLength", ID: 0x0008, type: 0x21},
                e19TableState: {name: "e19TableState", ID: 0x0009, type: 0x20},
            },
            commands: {},
            commandsResponse: {},
        }),
    ],
    fromZigbee: [
        fz.lock,
        fzLocal.terncyLockOperationEvent,
        fzLocal.terncyLockProgrammingEvent,
        fzLocal.terncyLockKeyTable,
        fzLocal.terncyBattery,
    ],
    toZigbee: [tz.lock, tz.lock_auto_relock_time, tz.lock_sound_volume],
    exposes: [
        e.lock(),
        e.battery(),
        e.door_state(),
        e.auto_relock_time(),
        e.sound_volume(),
        exposes
            .enum("action", ea.STATE, [...new Set(Object.values(EVENT_CODES))])
            .withDescription("Last door lock operation event (doorbell is code 100 on the wire, 16 is the app-side enum)"),
        exposes.numeric("action_user", ea.STATE).withDescription("User id that triggered the event"),
        exposes.numeric("action_source", ea.STATE).withDescription("Raw event source value"),
        exposes
            .enum("action_source_name", ea.STATE, [...new Set(Object.values(EVENT_SOURCES))])
            .withDescription("How the lock was operated (fingerprint/indoor button/auto lock/...)"),
        exposes
            .enum("programming_action", ea.STATE, [...new Set(Object.values(PROGRAMMING_EVENT_CODES))])
            .withDescription("Last key management event (PIN/card/master code added, deleted or changed)"),
        exposes.numeric("programming_user", ea.STATE).withDescription("User id of the key management event"),
        exposes.numeric("programming_source", ea.STATE).withDescription("Raw source of the key management event"),
        exposes
            .enum("programming_source_name", ea.STATE, [...new Set(Object.values(EVENT_SOURCES))])
            .withDescription("Source of the key management event"),
        exposes.numeric("e19_key_table_length", ea.STATE_GET)
            .withDescription("Number of keys stored in the lock (0xfe03 attr 8)")
            .withCategory("diagnostic"),
        exposes.numeric("e19_table_state", ea.STATE_GET)
            .withDescription("Key table state reported by the lock (0xfe03 attr 9)")
            .withCategory("diagnostic"),
    ],
    configure: async (device, coordinatorEndpoint) => {
        const endpoint = device.getEndpoint(1);
        if (!endpoint) {
            return;
        }

        // Sleeping end device: reads are queued and may fail while it is
        // asleep. Never let a failure break interview/configure.
        try {
            await endpoint.read("closuresDoorLock", ["lockState", "doorState", "autoRelockTime", "soundVolume"]);
        } catch (error) {
            console.warn(`TERNCY-SL02: skipped DoorLock state read: ${error.message}`);
        }

        try {
            await endpoint.read("genPowerCfg", ["batteryPercentageRemaining"]);
        } catch (error) {
            console.warn(`TERNCY-SL02: skipped battery read: ${error.message}`);
        }

        try {
            await endpoint.read(
                E19_CLUSTER,
                ["e19KeyTableLength", "e19TableState"],
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE},
            );
        } catch (error) {
            console.warn(`TERNCY-SL02: skipped E19 key table read: ${error.message}`);
        }
    },
};
