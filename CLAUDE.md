# RealHome（家族总规则见上级 CLAUDE.md）

WebXR PWA：替代 Quest 被砍掉的自定义家——丢一个 glb/glTF（1m=1m，原点出生）就能走进去；Blender→OneDrive→Quest 美术闭环；桌面平面模式兼容。

- 数据：glb 世界 = 内置官方世界 + 本地上传 + OneDrive AppFolder 递归扫描；IDB 缓存 800M–1G；缩略图 sidecar（404-proof）。文件名 = `YYYYMMDD 名字.glb`，封面同名（png / jpg / webp），细则 = `docs/20261224-world-file-naming.md`。
- 云姿态：只读镜像，**LWW 可接受**（"冲突直接上传时间覆盖就行，和写作不同"——冲突策略是 per-domain 的）。本项目是家族同步约束优先级排序的发源地（零账号第一公民 → 无 consent 不删 → 断网可用 cache）。
- **物理方案以 repo 内 docs 为准**（3 层 Unity 式 rig、fixed-update、高 dt 鲁棒算法）——聊天里的闲聊版本会误导，用户明确警告过。
- 悬而未决：第三方公共世界源（github repo 作 source）；多云 provider 接口（留接缝不实现）；研发成果将来复用做 VR metaverse games。

## PC 屏幕（2026-12-22 起；工单 = `ai-docs/workorders/pc-stream.md`）

把家里一台 Windows 电脑的画面放进 RealHome：全屏看（二维）和房间里的屏幕（三维）。主机包在 `host/`（见 `host/README.md`）。
user 2026-12-22 派工：「接手 RealHome 远程 PC 串流项目……独立审查并施工……目标是尽快实际用起来」。

- **这个功能会连的地方**：只有用户自己在本设备的设置里填的那一个地址（家里局域网或 tailnet 里自己的电脑），一次 WHEP 握手（HTTP POST）加之后的 WebRTC。不连任何第三方，不配 STUN / TURN。地址和口令只存在本机、不同步，不由 glb、世界名或云端数据指定。
- **只收不发**：`src/pcScreen*.js` 里没有数据通道、没有本地轨、没有任何输入通道（`test/pc-screen-guard.test.mjs` 守着）。
- 只有有地方在显示画面时才连主机；画面不动不算断线。改这两条之前先读工单里的原因。

added by Claude Fable 5.2 2026-12-22
