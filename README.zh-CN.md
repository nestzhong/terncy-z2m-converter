# Terncy/小燕 Zigbee2MQTT 与 Home Assistant 支持

适用于部分 Terncy/小燕设备的社区支持文件。

**语言：** [English](README.md) | 简体中文

## 包含文件

```text
zigbee2mqtt/terncy-ws07-d3.mjs
  TERNCY-WS07-D3 三开零火（带零线）墙壁开关的 Zigbee2MQTT 外部转换器。

zigbee2mqtt/terncy-sp01.mjs
  TERNCY-SP01 智能插座。

zigbee2mqtt/terncy-ws04-d1.mjs
  TERNCY-WS04-D1 单开墙壁开关。

zigbee2mqtt/terncy-ws04-d2.mjs
  TERNCY-WS04-D2 双开墙壁开关。

zigbee2mqtt/terncy-ws04-d3.mjs
  TERNCY-WS04-D3 三开墙壁开关。

zigbee2mqtt/terncy-ws10-d1.mjs
  TERNCY-WS10-D1 单开墙壁开关。

zigbee2mqtt/terncy-ws10-d3.mjs
  TERNCY-WS10-D3 三开墙壁开关。

zigbee2mqtt/terncy-ws10-d4.mjs
  TERNCY-WS10-D4 四开墙壁开关。

zigbee2mqtt/terncy-vg01.mjs
  TERNCY-VG01 多联机（VRV）空调网关，支持各室内机状态与控制的
  Zigbee2MQTT 外部转换器（见下文 TERNCY-VG01 一节）。

zigbee2mqtt/terncy-dim001.mjs / terncy-dim003.mjs / terncy-dl002.mjs /
terncy-lb001.mjs / terncy-mt001.mjs
  DIM001/DIM003/DL002/LB001/MT001 双色温（CCT）灯具的 Zigbee2MQTT
  外部转换器。

zigbee2mqtt/terncy-st01-cv.mjs
  TERNCY-ST01-CV RGB+CCT 灯带控制器的 Zigbee2MQTT 外部转换器。

zigbee2mqtt/terncy-cm01.mjs / terncy-cm07.mjs / terncy-rm02.mjs
  TERNCY-CM01/CM07 窗帘电机与 TERNCY-RM02 卷帘控制器的
  Zigbee2MQTT 外部转换器。

zigbee2mqtt/terncy-sl02.mjs
  TERNCY-SL02 门锁的 Zigbee2MQTT 外部转换器。

homeassistant/blueprints/automation/terncy/ws07_d3_action_events.yaml
  主要的 Home Assistant 自动化蓝图，支持 1-7 次单击与长按。

homeassistant/blueprints/automation/terncy/ws07_d3_wireless_switch.deprecated.yaml
  早期基于状态变化的蓝图，仅作参考保留。

homeassistant/packages/ws07_d3_helpers.yaml
  可选的 Home Assistant 帮助程序包（中文模板实体）。

docs/
  测试记录、功能映射，以及逆向得到的协议对照表。
```

## 验证状态

> **警告：** `terncy-ws07-d3.mjs`、`terncy-sp01.mjs`、`terncy-cm01.mjs`、
> `terncy-rm02.mjs` 和 `terncy-vg01.mjs` 已在真实设备上验证。本仓库中其余
> 转换器均来自网关固件逆向（node-struct、反汇编以及 App 交叉验证），
> **尚未**在真实硬件上测试。它们可能无法工作，或出现异常行为（例如窗帘
> 方向相反、负载字节序未确认）。**请自行承担风险使用**，并欢迎反馈测试
> 结果，以便修正并标记为已验证。

- `terncy-ws07-d3.mjs`、`terncy-sp01.mjs`、`terncy-cm01.mjs`、
  `terncy-rm02.mjs` 和 `terncy-vg01.mjs` 已在真实设备上验证。
- `terncy-ws04-d1/d2/d3.mjs` 与 `terncy-ws10-d1/d3/d4.mjs` 基于网关固件
  node-struct（端点/簇布局）以及已在 WS07-D3 上验证的私有簇协议推导而来，
  尚未在真实设备上重新验证；完整的「逆向 vs. 已验证转换器」对照见
  `docs/protocol-comparison.md`。其中 WS10-D1 的 LED 行为本身已在
  2026-11-21 通过硬件验证。
- `terncy-vg01.mjs` 已在 GW2 网关（连接 5 台室内机）上实测验证
  （2026-11-28）：各室内机状态、轮询刷新与全部写入路径均正常。室内机地址
  在转换器中固定；新增或更换室内机需要修改 `UNITS` 表。
- `terncy-cm07.mjs` 现已改用与 CM01/RM02 相同的「开度百分比」本地 cover
  转换器（早期「标准 cover + `invert_cover`」版本会把位置反过来）。行程、
  电机上报与倾斜角为静态验证；其开合/倾斜写入**尚未在真实 CM07 上抓包
  验证**。
- `terncy-dim001/dim003/dl002/lb001/mt001.mjs`、`terncy-st01-cv.mjs` 与
  `terncy-sl02.mjs` 基于网关固件 node-struct，以及反汇编确认的命令/属性
  语义（见 `docs/fingerprints-missing-models.md`）。**它们尚未在真实设备上
  验证，请谨慎使用。** 未单独反汇编或空口验证的窗帘校准命令（SetDragging、
  行程位置、startMoving）刻意未暴露；RM02 的校准会话命令
  （ConfigBoundary/TimeoutControl）已经空口验证，因此已暴露。

## 支持的功能

### TERNCY-WS07-D3

- 通过 `genOnOff` 控制三路继电器输出。
- 每路独立的「继电器控制 / 无线」模式。
- 每路独立常电（继电器常开）模式。
- 每路无线模式的 LED 状态。
- 每路继电器模式的 LED 反馈方式。
- 无线按键动作：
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

- 通过 `genOnOff` 的标准开关控制。
- 功率与电压传感器。
- 计算得出的电流传感器。

SP01 暴露 `state`、`power`、`voltage` 与 `current`。实测发现，设备上报的
`activePower` 与 `rmsVoltage` 原始值需要除以 100。设备不能可靠上报
`rmsCurrent`，因此电流由 `power / voltage` 计算得到。

转换器避免主动读取 `activePower` 和 `rmsCurrent`，因为实测固件对这些读取
可能返回 `0`，从而污染 Zigbee2MQTT 的缓存状态。小燕私有的功率校准命令
刻意未暴露。手动加载与故障排查请见
[`docs/sp01-zigbee2mqtt-manual-load-guide.md`](docs/sp01-zigbee2mqtt-manual-load-guide.md)。

### TERNCY-WS04-D1 / TERNCY-WS04-D2 / TERNCY-WS04-D3

功能与 WS07-D3 相同，分别对应单开（端点 1）、双开（端点 1-2）、
三开（端点 1-3）墙壁开关：

- 每路通过 `genOnOff` 控制继电器通断。
- 每路独立的 `operation_mode` / `relay_enabled` / `relay_constant_power`。
- 每路独立的 `wireless_led_status` 与 `led_feedback_mode`。
- 每个端点各自的无线按键动作（`single`…`7_click`、`hold`、`release`、
  `action_duration`）。

端点布局来自网关 node-struct：每个端点都带 OnOff 服务端簇以及私有
`0xfccc` 簇。WS04-D1 端点 1 的 `0xfccc` 属性默认值与 WS04-D3 端点 1
逐字节一致，因此它是同一固件家族的单开版本。

### TERNCY-WS10-D1 / D3 / D4

功能与 WS07-D3 相同。node-struct 显示各型号的继电器（OnOff 服务端）端点
分布不同：

| 型号 | 继电器端点 | 仅 0xfccc 的端点 |
| --- | --- | --- |
| WS10-D1 | 4 | 1, 2, 3 |
| WS10-D3 | 1, 2, 4 | 3 |
| WS10-D4 | 1, 2, 3, 4 | — |

开关类以及继电器相关配置（`operation_mode`、`relay_enabled`、
`relay_constant_power`、`led_feedback_mode`）仅对继电器端点暴露。
`wireless_led_status` 对**所有**按键端点暴露，因为即使某路没有继电器，
白色反馈 LED 依然存在。动作解析覆盖所有端点，因为无线按键帧可能从任意
端点发出。WS10 系列还列出 0xfccc 属性 0x22（`numberOfTimeoutControls`）
与 0x28（`turnOffDelayMs`），在确认其 App 层语义之前暂不暴露。

> **LED 行为（WS10-D1，2026-11-21 验证）：** 按键 LED 为双色。琥珀色是
> 硬连线的电源指示灯，无法关闭；白色是反馈 LED，完全由每个按键端点上的
> `wireless_led_status`（命令 `0x1f`）控制。`indicator_led`（命令 `0x16`）
> 无可见效果，属性 `0x001f` / `0x0020` 写入会被拒绝并返回 `NOT_AUTHORIZED`
> —— App 中的「LED 反馈」设置是在网关侧实现的。详见
> `docs/working-features-app-mapping.md` →「WS10 LED behaviour」。

### TERNCY-VG01

私有簇 `0xfddd` 上的多联机（VRV）空调网关。已于 2026-11-28 在一台 GW2
VG01（连接 5 台室内机）上实测验证。

- 两条上行路径都会解析为每机状态键（`unit_<addr>_online`、`_running`、
  `_target_temperature`、`_local_temperature`、`_fan_speed`、`_work_mode`、
  `_error_code`）：
  - 命令 `0x09` —— 状态变化时推送的单机更新；
  - 命令 `0x08` —— 轮询应答，所有室内机的完整快照
    （`00 00 <count>` 后跟 `<count>` 条 9 字节记录，布局与 `0x09` 相同：
    `group, unit, online, running, target, current, fan, mode, error`）。
  `<addr>` 是两字节室内机地址（高字节 = 组，低字节 = 机号），以十六进制
  表示，例如 `unit_0101_running`。
- 可写：`unit_<addr>_running`、`unit_<addr>_target_temperature`（16–30 °C）、
  `unit_<addr>_work_mode`（`auto/cool/heat/dry/fan`）与
  `unit_<addr>_fan_speed`（`auto/high/medium/low`）。每次写入发送命令
  `0x01` GeneralControl，确认后的布局为
  `[subCommand, value, 0x01, addr_hi, addr_lo]`，厂商码 `0x1228`。
- 每 15 秒轮询一次命令 `0x07`（`index=0, count=6`），与网关固件保持一致；
  正是这个轮询触发了 `0x08` 快照。已验证：即使没有任何变化，5 台室内机也会
  每次轮询都刷新。
- 5 个室内机地址按网关备份固定（`-01-0101` … `-01-0105`：次卧/餐厅/书房/
  客厅/主卧）。新增或更换室内机需要修改 `UNITS` 表。
- 枚举值采用 App 的真实枚举码，取自其图标切换逻辑
  （`_DeviceViewState::airCondModeImageUrl` / `airCondWindSpeedImageUrl`）：
  `mode: 0=auto, 1=cool, 2=dry, 4=fan, 8=heat`，
  `fan: 0=auto, 1=high, 2=medium, 4=low`。
  **不要**使用 App 同时保存的能力位掩码
  （`heat=0x10, cool=0x02, dry=0x04, fan=0x08, low=0x08`）：它会把每个
  条目整体错位一位，导致模式错误（症状：`cool` 变成除湿、`heat` 被拒绝、
  `low` 约 15 秒后回落到 auto）。已在 0101 与 0102 两台室内机上逐个写入
  验证。
- 需要了解的设备行为：当 `work_mode` 为 `auto` 时，室内机接管风速，并会在
  一两次轮询内覆盖手动设置的 `low`/`medium`。这是设备行为，不是写入失败。
- 命令顺序很重要：室内机会忽略紧跟 `0x31 running=1` 之后到达的
  `0x33 work_mode`，继续运行之前保存的模式。因此写 `work_mode` 时总是先发
  模式，再以严格顺序补发一次 `running=1`。不要把 `running` 与 `work_mode`
  放进同一个 set 载荷（z2m 会分别派发这些键，模式会丢失）。
- 每种模式各自保存目标温度：cool → heat → cool 会恢复各自记忆的设定值
  （例如 26 → 24 → 26）。MQTT 只携带 `work_mode` 写入，目标温度变化由
  室内机自己上报。
- Home Assistant 建模：z2m 对每个 IEEE 地址只能创建**一个** HA 设备，因此
  所有 `unit_*` 实体都挂在同一个「空调网关」设备上，转换器无法把 5 台
  室内机暴露为子设备。若需要，可在 HA 侧用 `tools/vg01_ha_units.py`
  （主仓库中的 `show|publish|verify|remove`）发布每机 MQTT discovery：
  每台室内机获得各自的 `climate`，带独立的 `device.identifiers` 与
  `via_device: zigbee2mqtt_0x000d6f00184cc5ad`，这样 HA 会在网关下显示
  「次卧空调」…「主卧空调」。原生 `unit_*` 实体仍保留作诊断用途。
- 运维注意事项：
  - 每次 `bridge/request/converter/save` 重载都会创建新的模块实例，
    旧的 15 秒轮询定时器不会被清除。修改转换器后请重启 Zigbee2MQTT，
    避免轮询定时器叠加。
  - `onEvent`/`configure`/轮询定时器中出现被拒绝的 Promise 属于
    **未处理拒绝**，Node 会因此终止 Zigbee2MQTT（曾观察到：
    `bridge/state` 反复离线形成崩溃循环）。因此轮询被包在 `try/catch`
    中；后续修改请保持这一结构。

### DIM001 / DIM003 / DL002 / LB001 / MT001（双色温灯具）

通过标准 OnOff/LevelCtrl/ColorCtrl 簇驱动的双色温灯具：

- 通过标准灯具状态控制开关、亮度与 `color_temp`。
- 各型号的 mired 范围来自 node-struct 的 ColorCtrl 属性 0x400B/0x400C：
  DIM001 100–500、DIM003 142–625、DL002 151–500、LB001 142–625、
  MT001 142–625。
- 设备上报的 `colorCapabilities` 是厂商占位值，缺少色温能力位，因此绕过
  能力检测，显式暴露 `color_temp`。
- 私有灯光调校（色温范围页、灯光曲线、mA 校准、断电记忆——`0xfccc`
  属性 0x19）暂未暴露。

### TERNCY-ST01-CV（RGB+CCT 灯带）

仅使用标准簇的扩展色灯具（无私有簇）：

- 开关、亮度、`color_xy`、`color_hs` 与 `color_temp`（150–500 mireds）。

### TERNCY-CM01 / TERNCY-CM07 / TERNCY-RM02（窗帘）

基于标准 WindowCovering 簇以及私有 `0xfccc` 配置的窗帘电机：

- `state` OPEN/CLOSE/STOP 与 `position`。CM01 与 RM02 已抓包验证：
  小燕 App 对两者都使用 GoToLiftPercentage（命令 0x05），载荷为「开度
  百分比」（0 = 全关，100 = 全开），转换器沿用这一约定（无需也不支持
  `invert_cover`）。运动与位置更新通过私有 `0xfccc` 电机上报命令 0x26
  到达（`motor_state`：stopped/opening/closing，外加 `position`）；
  标准 CurrentPositionLiftPercentage 属性同样会被采纳。
- `motor_status`、`trip_configured`、`motor_type`（只读 `0xfccc` 属性
  0x12/0x14/0x15）以及 `motor_direction`（`0xfccc` 属性 0x11，通过
  SetDirection 命令 0x0c 设置，会清除已保存的行程位置，与小燕 App 一致）。
- 通过 ConfigIndicatorLed 命令 0x16 控制 `indicator_led`。
- `delete_all_trip` 与 `factory_recovery` 校准触发（命令 0x09/0x0a）。
- TERNCY-CM07 额外暴露 `tilt_angle`（-90..90 度，通过 GoToTiltValue 命令
  0x07 发送）。角度编码为**二补码**（网关静态证据：
  `WriteAttrTask::createEzspRequest` 将原始 int32 原样传入，因此
  -90 = `0xFFA6`）。属性 0x0004（`currentPositionTiltDdegree`）会被解码回
  `tilt_angle`，因此倾斜位置现在既可设置也可上报。CM07 的开合同样使用与
  CM01 相同的开度百分比转换器与 `0xfccc` 0x26 电机上报。
- TERNCY-RM02 是卷帘控制器（早期笔记误标为场景遥控器）。
- 行程校准因电机而异：**CM01** 使用 DeleteAllTrip 重新学习限位，然后依次
  WindowCovering DownClose 与 UpOpen（一次性 `trip_calibration = start`）。
  **RM02** 空口上从不使用 DeleteAllTrip/UpOpen/DownClose ——它的 App 改用
  私有命令 `0xfccc` cmd 36（ConfigBoundary）与 cmd 37（TimeoutControl，
  方向 + 毫秒时长）把卷帘点动到每个物理限位并逐端确认。由于该流程需要人眼
  观察卷帘，RM02 将其暴露为分步的 `trip_calibration` 动作枚举，而非一条
  自动命令：
  `begin`（电机自动跑到关闭端作为下限参考并停止）→
  `jog_open`（重复直到卷帘完全打开）→ cover `stop` →
  `confirm_open` → `jog_close`（重复直到完全关闭）→ cover `stop` →
  `confirm_close`（随后设备上报 `trip_configured` = 1）。会话期间正常的
  cover 开/关/goToLift 不可用；发送 `stop`（或另一次点动）可让电机停下。

### TERNCY-SL02（门锁）

基于标准 DoorLock 簇的休眠终端设备：

- 通过标准 DoorLock 命令 1/0 控制 `state` LOCK/UNLOCK。
- `battery`（PowerCfg batteryPercentageRemaining）、`door_state`、
  `auto_relock_time` 与 `sound_volume`。
- 通过标准 DoorLock OperationEventNotification 命令的操作事件：`action`
  （ZCL 1..15；**门铃在空口上是编码 100**，App 侧枚举 16 也会被接受）、
  `action_user` 与 `action_source_name`
  （`keypad/rf/manual/rfid/fingerprint/indoor_button/auto_lock/outdoor_close_button/indeterminate`）。
  固件的 locked/unlocked 位掩码会作用于事件码，因此 `state` 会立即更新，
  而不必等到下次唤醒上报。
- 通过 ProgrammingEventNotification（命令 0x21）的钥匙管理事件：
  `programming_action`（`master_code_changed/pin_code_added/pin_code_deleted/
  pin_code_changed/rfid_code_added/rfid_code_deleted`）、`programming_user`、
  `programming_source_name`。
- 私有 `0xfe03` E19 钥匙表以只读方式暴露（`e19_key_table_length`、
  `e19_table_state`）。增删钥匙以及标准 PIN 码命令（Set/Get/ClearPinCode）
  刻意未暴露：它们需要专门的 UX，误操作会将人锁在门外。
- 这比原网关的局域网集成更丰富——后者只推送锁状态与电量。

## 安装 Zigbee2MQTT 外部转换器

把 `<RAW_BASE_URL>` 替换为本仓库的 GitHub raw 地址。

raw 基础地址示例：

```text
https://raw.githubusercontent.com/<owner>/<repo>/main
```

在 Home Assistant OS / 加载项主机上：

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

然后在 Zigbee2MQTT 的 `configuration.yaml` 中加入以下内容（只保留你实际
拥有的设备对应的转换器）：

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

重启 Zigbee2MQTT。

## 安装 Home Assistant 蓝图

```sh
mkdir -p /config/blueprints/automation/terncy
curl -L \
  <RAW_BASE_URL>/homeassistant/blueprints/automation/terncy/ws07_d3_action_events.yaml \
  -o /config/blueprints/automation/terncy/ws07_d3_action_events.yaml
```

在 Home Assistant 中基于以下蓝图创建自动化：

```text
小燕/Terncy WS07-D3 多擊與長按自動化
```

默认 MQTT 主题：

```text
zigbee2mqtt/0x04e3e5fffea1fbb0
```

如果你在 Zigbee2MQTT 中重命名了设备，请把蓝图主题改为：

```text
zigbee2mqtt/<friendly_name>
```

## 使用模式

在 Zigbee2MQTT 中配置设备行为：

- `operation_mode = control_relay`：物理按键直接控制继电器。Home Assistant
  中该路显示为普通开关实体。
- `operation_mode = wireless`：物理按键与继电器解耦，可用于触发自动化。
- `relay_constant_power = ON`：继电器吸合后把按键解耦，使智能灯泡或下游
  负载持续供电。

无线动作与长按自动化请使用 Home Assistant 蓝图。

## 备注

已弃用的蓝图监听开关的 `on/off` 状态变化。在真正实现 `action` 解析之前它
很有用，但现在应优先使用动作蓝图。

可选的帮助程序包为在 Home Assistant 中手动配置提供了中文模板实体，转换器
和蓝图并不依赖它。
