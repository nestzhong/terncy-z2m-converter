// Upstream candidate definition for Zigbee2MQTT:
// Terncy/Xiaoyan TERNCY-CM07 curtain motor (sheer/dream curtain, with tilt).
//
// Derived from gateway firmware reverse engineering (node-struct + disassembly)
// and cross-validated against the CM01/RM02 family, which shares the same
// private curtain protocol and was verified on air (see terncy-cm01.mjs):
//   modelID: TERNCY-CM07
//   manufacturerName: Xiaoyan
//   manufacturerCode: 0x1228
//   endpoint 1: profile 0x0104, deviceId 0x0202 (Window Covering)
//   clusters: Basic, WindowCovering 0x0102, 0xfccc, OTA
//
// Lift position/state (same convention as CM01, confirmed on air):
//   * The app drives lift with standard WindowCovering GoToLiftPercentage
//     (ID 0x05), one byte, where 0 = fully closed and 100 = fully open.
//   * attr 8 CurrentPositionLiftPercentage is also percent OPEN (100 = open),
//     the opposite of the ZCL spec. zigbee2mqtt's stock cover converters
//     assume the spec convention and would publish 100 - value, i.e. an
//     inverted cover. Local converters are used instead, exactly like
//     terncy-cm01.mjs. Do NOT set invert_cover: it would additionally swap
//     UpOpen/DownClose, which are already correct on this device.
//   * Movement pushes arrive on private cluster 0xfccc, mfg 0x1228, cluster
//     command 0x26: [motorStatus(u8), position(u8)] where motorStatus
//     0=stopped 1=opening 2=closing. On air 2026-11-28 the second byte was
//     the position at the START of the movement being reported, so it is NOT
//     used for `position` (attr 8 is authoritative).
//
// Tilt (CM07-only):
//   * GoToTiltValue is WindowCovering command 0x07 (u16 payload). The app
//     slider is a signed -90..90 degree angle (source:
//     app_extract/asm/xlive/widget/curtain_detail_view.dart rangeSlider
//     labels '-90˚ / 0˚ / 90˚').
//   * ENCODING IS (angle + 90) * 10, NOT two's complement. Confirmed on air
//     2026-11-28 with three commands and their attr 0x0004 readbacks:
//       cmd 0x07 0x0000 (-90) -> attr4 0
//       cmd 0x07 0x0384 (900, 0) -> attr4 900
//       cmd 0x07 0x0708 (1800, +90) -> attr4 1800
//     The earlier static reading held at the firmware boundary (ldrh copies
//     the raw u16), but the app already sends the offset value, so the wire
//     value is 0..1800 in 0.1 degree steps.
//   * attr 0x0004 currentPositionTilt is reported as
//     currentPositionTiltDdegree with the same 0..1800 encoding.
//   * Hardware constraint: tilt may only be changed while the curtain is fully
//     closed (lift 0%). convertSet reads attr 8 first and refuses otherwise,
//     so HA shows a clear error instead of a silently ignored command.
//
// Private 0xfccc curtain attribute block (disassembly-confirmed):
//   0x11 motorDirection, 0x12 motorStatus, 0x14 tripConfigured,
//   0x15 motorType, 0x18 ledIndicator. Attrs 0x13/0x16 are unknown and
//   stay unexposed (there is no getter/setter; CM07 node-struct defaults are
//   0xff and 0x00).
// Private curtain commands (mfg code 0x1228 unless noted):
//   9 DeleteAllTrip, 10 FactoryRecovery, 12 SetDirection (clears trip
//   positions, same behavior as the Terncy app), 22 ConfigIndicatorLed
//   (command ID 0x16, no manufacturer code). Not exposed yet: 17 SetDragging,
//   25/26/27 trip positions, 36 boundary, 37 timeout control, 40 startMoving.
//
// WindowCovering attr 16..19 in the node-struct are the standard installed
// limits (InstalledOpenLimitLift=0, InstalledClosedLimitLift=0xffff,
// InstalledOpenLimitTilt=0, InstalledClosedLimitTilt=0xffff); 0xffff means
// "not configured", so they are not exposed.
//
// Trip calibration (verified on air 2026-11-28): DeleteAllTrip (0xfccc cmd 9)
// -> DownClose (WC cmd 1). The device then runs the full open/close learning
// pass by itself (about 30 s) and returns to full open; no UpOpen is sent and
// manual control is ignored while it calibrates. Done is signalled by
// attr 0x14 curtainTripConfigured 0 -> 1 (attr 8 goes 255 -> 100).

import * as exposes from "zigbee-herdsman-converters/lib/exposes";
import * as m from "zigbee-herdsman-converters/lib/modernExtend";
import * as reporting from "zigbee-herdsman-converters/lib/reporting";

const e = exposes.presets;
const ea = exposes.access;

const XIAOYAN_CLUSTER = 0xfccc;
const XIAOYAN_MANUFACTURER_CODE = 0x1228;

const READABLE_ATTRIBUTES = {
    motor_status: "curtainMotorStatus",
    trip_configured: "curtainTripConfigured",
    motor_type: "curtainMotorType",
};

const MOTOR_STATE_LOOKUP = {0: "stopped", 1: "opening", 2: "closing"};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CALIBRATION_LEG_TIMEOUT_MS = 90000;

async function readMotorStatus(entity) {
    try {
        const result = await entity.read(
            "manuSpecificClusterAduroSmart",
            ["curtainMotorStatus"],
            {manufacturerCode: XIAOYAN_MANUFACTURER_CODE},
        );
        if (result !== undefined && result.curtainMotorStatus !== undefined) {
            return result.curtainMotorStatus;
        }
        if (result !== undefined && result[0x12] !== undefined) {
            return result[0x12];
        }
    } catch (error) {
        // transient read failure: keep polling
    }
    return undefined;
}

async function waitForMotorStatus(entity, status, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if ((await readMotorStatus(entity)) === status) {
            return true;
        }
        await sleep(400);
    }
    return false;
}

async function waitMotorStopped(entity, label) {
    const deadline = Date.now() + CALIBRATION_LEG_TIMEOUT_MS;
    while (Date.now() < deadline) {
        if ((await readMotorStatus(entity)) === 0) {
            return;
        }
        await sleep(400);
    }
    throw new Error(`TERNCY-CM07: motor did not stop during ${label}, trip calibration aborted`);
}

// Calibration completion is signalled by attr 0x0014 (curtainTripConfigured,
// private 0xfccc): 0 -> 1. On air 2026-11-28 it flipped to 1 together with
// attr 0x12=1 (device driving open) and attr 8=100. Poll it directly; fall
// back to attr 8 leaving the 255 sentinel in case 0x14 is not readable.
async function waitForTripLearned(entity, timeoutMs = 120000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        await sleep(2000);
        try {
            const configured = await entity.read(
                "manuSpecificClusterAduroSmart",
                ["curtainTripConfigured"],
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE},
            );
            if (configured?.curtainTripConfigured === 1) {
                return;
            }
        } catch (error) {
            // device is busy calibrating; keep polling
        }
        try {
            const position = await entity.read(
                "closuresWindowCovering",
                ["currentPositionLiftPercentage"],
            );
            const value = position?.currentPositionLiftPercentage;
            if (typeof value === "number" && value <= 100) {
                return;
            }
        } catch (error) {
            // same
        }
    }
    throw new Error("TERNCY-CM07: trip calibration did not finish within 120s");
}

// Tilt can only be changed while the curtain is fully closed (lift 0%).
// Read the live position first and refuse otherwise, so the user gets a clear
// error instead of a command that the device silently ignores.
async function assertFullyClosed(entity, label) {
    let position;
    try {
        const current = await entity.read(
            "closuresWindowCovering",
            ["currentPositionLiftPercentage"],
        );
        position = current?.currentPositionLiftPercentage;
    } catch (error) {
        throw new Error(
            `TERNCY-CM07: cannot verify curtain position before setting ${label} (${error.message})`,
        );
    }
    if (position !== 0) {
        throw new Error(
            `TERNCY-CM07: ${label} is only allowed when the curtain is fully closed, ` +
            `current position is ${position}%`,
        );
    }
}

const fzLocal = {
    // CurrentPositionLiftPercentage is percent OPEN (100 = open) on this
    // device family, unlike the ZCL spec. Publish it unchanged.
    terncyCoverPosition: {
        cluster: "closuresWindowCovering",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const value = msg.data.currentPositionLiftPercentage;
            if (value === undefined || value > 100) {
                return;
            }
            return {position: value, state: value > 0 ? "OPEN" : "CLOSE"};
        },
    },
    // Private motor report: 0xfccc cmd 0x26, payload [status, position(open%)].
    // On air 2026-11-28 the position byte was always the position at the START
    // of the movement that just finished, not the new position:
    //   stop at 32%  -> 0x26 [0,0],  attr8 report 32
    //   go to 50%    -> 0x26 [0,32], attr8 report 50
    //   go to 0%     -> 0x26 [0,50], attr8 report 0
    // Publishing it would bounce the HA position widget backwards. Only the
    // motor state is used here; attr 8 is the authoritative position.
    terncyMotorReport: {
        cluster: "manuSpecificClusterAduroSmart",
        type: ["commandMotorReport"],
        convert: (model, msg, publish, options, meta) => {
            const result = {};
            const {motorstatus} = msg.data;
            if (motorstatus !== undefined && MOTOR_STATE_LOOKUP[motorstatus] !== undefined) {
                result.motor_state = MOTOR_STATE_LOOKUP[motorstatus];
                // This frame only arrives when the motor has stopped, so it is
                // also the reliable "movement finished" signal: clear the raw
                // attr 0x12 value, which otherwise stays 1/2 after a move.
                result.motor_status = motorstatus;
            }
            return result;
        },
    },
    // attr 0x0004 currentPositionTiltDdegree: wire value is (angle + 90) * 10,
    // i.e. 0..1800 in 0.1 degree steps. Confirmed on air 2026-11-28:
    //   cmd 0x07 0x0000 -> attr4 0    (-90)
    //   cmd 0x07 0x0384 -> attr4 900  (  0)
    //   cmd 0x07 0x0708 -> attr4 1800 (+90)
    terncyCurtainTiltPosition: {
        cluster: "closuresWindowCovering",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            if (typeof msg.data.currentPositionTiltDdegree !== "number") {
                return;
            }
            const raw = msg.data.currentPositionTiltDdegree;
            // `tilt` is the standard 0..100 cover tilt (0 = -90 deg, 100 = +90
            // deg) so zigbee2mqtt generates tilt_command/status topics and Home
            // Assistant/HomeKit get a working tilt slider. `tilt_angle` is kept
            // as the exact -90..90 angle from the Terncy app.
            return {
                tilt_angle: Math.round(raw / 10) - 90,
                tilt: Math.round(raw / 18),
            };
        },
    },
    terncyCurtainAttributes: {
        cluster: "manuSpecificClusterAduroSmart",
        type: ["attributeReport", "readResponse"],
        convert: (model, msg, publish, options, meta) => {
            const result = {};

            if (msg.data.curtainMotorDirection !== undefined) {
                result.motor_direction = msg.data.curtainMotorDirection;
            }

            if (msg.data.curtainMotorStatus !== undefined) {
                result.motor_status = msg.data.curtainMotorStatus;
                // attr 0x12 is the real movement state: the device reports
                // 1/2 about 0.2-0.3 s after a GoTo command (confirmed on air
                // 2026-11-28). 0x26 only ever carried status 0, so this is
                // what makes motor_state show opening/closing in HA.
                const state = MOTOR_STATE_LOOKUP[msg.data.curtainMotorStatus];
                if (state !== undefined) {
                    result.motor_state = state;
                }
            }

            if (msg.data.curtainTripConfigured !== undefined) {
                result.trip_configured = msg.data.curtainTripConfigured;
            }

            if (msg.data.curtainMotorType !== undefined) {
                result.motor_type = msg.data.curtainMotorType;
            }

            return result;
        },
    },
};

const tzLocal = {
    // Position/state use percent OPEN directly (0 = closed, 100 = open),
    // mirroring the Terncy app; no invert_cover involved.
    terncyCoverSet: {
        key: ["state", "position"],
        convertSet: async (entity, key, value, meta) => {
            if (key === "position") {
                const position = Math.max(0, Math.min(100, Math.round(Number(value))));
                await entity.command(
                    "closuresWindowCovering",
                    "goToLiftPercentage",
                    {percentageliftvalue: position},
                    {disableDefaultResponse: false},
                );
                return {state: {position, state: position > 0 ? "OPEN" : "CLOSE"}};
            }

            const state = String(value).toLowerCase();
            if (state === "stop") {
                await entity.command("closuresWindowCovering", "stop", {}, {disableDefaultResponse: false});
                return;
            }

            const position = state === "open" ? 100 : 0;
            await entity.command(
                "closuresWindowCovering",
                "goToLiftPercentage",
                {percentageliftvalue: position},
                {disableDefaultResponse: false},
            );
            return {state: {position, state: position > 0 ? "OPEN" : "CLOSE"}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read("closuresWindowCovering", ["currentPositionLiftPercentage"]);
        },
    },
    // Signed -90..90 degree angle; on the wire it is (angle + 90) * 10
    // (0..1800), confirmed on air 2026-11-28.
    //
    // Hardware constraint: the slats can only be rotated while the curtain is
    // fully closed (lift 0%). At any other position the device ignores the
    // command, so refuse early with a clear error instead of failing silently.
    terncyCurtainTiltAngle: {
        key: ["tilt_angle"],
        convertSet: async (entity, key, value, meta) => {
            const angle = Math.max(-90, Math.min(90, Math.round(Number(value))));
            await assertFullyClosed(entity, "tilt_angle");

            const tiltvalue = (angle + 90) * 10;
            await entity.command(
                "closuresWindowCovering",
                "goToTiltValue",
                {tiltvalue},
                {disableDefaultResponse: false},
            );
            return {state: {[key]: angle}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read("closuresWindowCovering", ["currentPositionTiltDdegree"]);
        },
    },
    // Standard 0..100 cover tilt, needed for zigbee2mqtt to publish
    // tilt_command/status topics (and therefore for Home Assistant + HomeKit
    // to show a tilt control). 0 = -90 deg, 100 = +90 deg, linear.
    terncyCurtainTilt: {
        key: ["tilt"],
        convertSet: async (entity, key, value, meta) => {
            const tilt = Math.max(0, Math.min(100, Math.round(Number(value))));
            await assertFullyClosed(entity, "tilt");

            await entity.command(
                "closuresWindowCovering",
                "goToTiltValue",
                {tiltvalue: tilt * 18},
                {disableDefaultResponse: false},
            );
            return {state: {tilt}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read("closuresWindowCovering", ["currentPositionTiltDdegree"]);
        },
    },
    terncyCurtainMotorDirection: {
        key: ["motor_direction"],
        convertSet: async (entity, key, value, meta) => {
            const direction = Number(value);
            await entity.command(
                "manuSpecificClusterAduroSmart",
                "setDirection",
                {direction},
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE, disableDefaultResponse: false},
            );
            return {state: {[key]: direction}};
        },
        convertGet: async (entity, key, meta) => {
            await entity.read(
                "manuSpecificClusterAduroSmart",
                ["curtainMotorDirection"],
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE},
            );
        },
    },
    terncyCurtainReadableAttributes: {
        key: Object.keys(READABLE_ATTRIBUTES),
        convertGet: async (entity, key, meta) => {
            await entity.read(
                "manuSpecificClusterAduroSmart",
                [READABLE_ATTRIBUTES[key]],
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE},
            );
        },
    },
    terncyCurtainDeleteAllTrip: {
        key: ["delete_all_trip"],
        convertSet: async (entity, key, value, meta) => {
            await entity.command(
                "manuSpecificClusterAduroSmart",
                "deleteAllTrip",
                {},
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE, disableDefaultResponse: false},
            );
        },
    },
    // Confirmed on air 2026-11-28 (see CM07-SL02-MINING.md §5.7):
    //   DeleteAllTrip -> attr8=255 -> DownClose -> device runs the whole
    //   calibration by itself (~30 s) -> attr8=100 (done, back at full open).
    // There is NO UpOpen command and the device refuses manual control while
    // calibrating, so the old CM01-style DownClose+UpOpen leg sequence was
    // wrong. Completion is detected by attr 0x14 (tripConfigured) turning 1.
    terncyCurtainTripCalibration: {
        key: ["trip_calibration"],
        convertSet: async (entity, key, value, meta) => {
            await entity.command(
                "manuSpecificClusterAduroSmart",
                "deleteAllTrip",
                {},
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE, disableDefaultResponse: false},
            );
            await sleep(500);

            await entity.command("closuresWindowCovering", "downClose", {}, {disableDefaultResponse: false});
            await waitForTripLearned(entity);
        },
    },
    terncyCurtainFactoryRecovery: {
        key: ["factory_recovery"],
        convertSet: async (entity, key, value, meta) => {
            await entity.command(
                "manuSpecificClusterAduroSmart",
                "factoryRecovery",
                {},
                {manufacturerCode: XIAOYAN_MANUFACTURER_CODE, disableDefaultResponse: false},
            );
        },
    },
    terncyCurtainIndicatorLed: {
        key: ["indicator_led"],
        convertSet: async (entity, key, value, meta) => {
            await entity.command(
                "manuSpecificClusterAduroSmart",
                "configIndicatorLed",
                {enabled: value === "on" ? 1 : 0},
                {disableDefaultResponse: false},
            );
            return {state: {[key]: value}};
        },
    },
};

export default {
    zigbeeModel: ["TERNCY-CM07"],
    fingerprint: [{modelID: "TERNCY-CM07", manufacturerName: "Xiaoyan"}],
    model: "TERNCY-CM07",
    vendor: "Terncy",
    description: "Curtain motor with tilt (sheer/dream curtain)",
    extend: [
        m.deviceAddCustomCluster("manuSpecificClusterAduroSmart", {
            name: "manuSpecificClusterAduroSmart",
            ID: XIAOYAN_CLUSTER,
            attributes: {
                curtainMotorDirection: {name: "curtainMotorDirection", ID: 0x0011, type: 0x20},
                curtainMotorStatus: {name: "curtainMotorStatus", ID: 0x0012, type: 0x20},
                curtainTripConfigured: {name: "curtainTripConfigured", ID: 0x0014, type: 0x20},
                curtainMotorType: {name: "curtainMotorType", ID: 0x0015, type: 0x20},
                curtainLedIndicator: {name: "curtainLedIndicator", ID: 0x0018, type: 0x20},
            },
            commands: {
                deleteAllTrip: {name: "deleteAllTrip", ID: 0x09, parameters: []},
                factoryRecovery: {name: "factoryRecovery", ID: 0x0a, parameters: []},
                setDirection: {name: "setDirection", ID: 0x0c, parameters: [{name: "direction", type: 0x20}]},
                configIndicatorLed: {name: "configIndicatorLed", ID: 0x16, parameters: [{name: "enabled", type: 0x10}]},
            },
            commandsResponse: {
                // Motor status/position push report (same as CM01):
                // motorStatus 0=stopped 1=opening 2=closing,
                // currentPosition percent open (255 = trip not configured).
                motorReport: {
                    name: "motorReport",
                    ID: 0x26,
                    parameters: [
                        {name: "motorstatus", type: 0x20},
                        {name: "currentposition", type: 0x20},
                    ],
                },
            },
        }),
    ],
    fromZigbee: [
        fzLocal.terncyCoverPosition,
        fzLocal.terncyMotorReport,
        fzLocal.terncyCurtainTiltPosition,
        fzLocal.terncyCurtainAttributes,
    ],
    toZigbee: [
        tzLocal.terncyCoverSet,
        tzLocal.terncyCurtainTiltAngle,
        tzLocal.terncyCurtainTilt,
        tzLocal.terncyCurtainMotorDirection,
        tzLocal.terncyCurtainReadableAttributes,
        tzLocal.terncyCurtainDeleteAllTrip,
        tzLocal.terncyCurtainTripCalibration,
        tzLocal.terncyCurtainFactoryRecovery,
        tzLocal.terncyCurtainIndicatorLed,
    ],
    exposes: [
        e.cover_position_tilt(),
        exposes.numeric("tilt_angle", ea.STATE_SET)
            .withUnit("°").withValueMin(-90).withValueMax(90)
            .withDescription("Venetian tilt angle in degrees (-90..90); same slider range as the Terncy app. " +
                "Can only be set while the curtain is fully closed (position 0%)"),
        exposes.enum("motor_state", ea.STATE, ["stopped", "opening", "closing"])
            .withDescription("Current motor movement state reported by the device"),
        exposes.numeric("motor_direction", ea.STATE_SET)
            .withValueMin(0).withValueMax(1)
            .withDescription("Motor direction (0=normal, 1=reversed); setting it re-anchors the stored " +
                "position to the new open end and clears saved trip positions, same as the Terncy app")
            .withCategory("config"),
        exposes.numeric("motor_status", ea.STATE_GET)
            .withDescription("Motor status attribute reported by the device (raw value)"),
        exposes.numeric("trip_configured", ea.STATE_GET)
            .withDescription("Trip calibration complete flag (raw value)"),
        exposes.numeric("motor_type", ea.STATE_GET)
            .withDescription("Motor type as configured in the Terncy app (raw value)"),
        exposes.binary("delete_all_trip", ea.SET, "ON", "OFF")
            .withDescription("Delete all saved trip positions").withCategory("config"),
        exposes.enum("trip_calibration", ea.SET, ["start"])
            .withDescription("Calibrate the trip positions: sends DeleteAllTrip + DownClose, then the motor learns " +
                "both ends on its own (about 30 s, returns to full open; verified on a physical CM07 2026-11-28)")
            .withCategory("config"),
        exposes.binary("factory_recovery", ea.SET, "ON", "OFF")
            .withDescription("Factory-recover the curtain controller").withCategory("config"),
        exposes.enum("indicator_led", ea.STATE_SET, ["off", "on"])
            .withDescription("Indicator LED state").withCategory("config"),
    ],
    configure: async (device, coordinatorEndpoint) => {
        const endpoint = device.getEndpoint(1);
        if (!endpoint) {
            return;
        }

        try {
            await reporting.bind(endpoint, coordinatorEndpoint, ["closuresWindowCovering", "manuSpecificClusterAduroSmart"]);
            await reporting.currentPositionLiftPercentage(endpoint);
            await endpoint.read("closuresWindowCovering", ["currentPositionTiltDdegree"]).catch(() => {});
        } catch (error) {
            console.warn(`TERNCY-CM07: skipped reporting setup: ${error.message}`);
        }
    },
};
