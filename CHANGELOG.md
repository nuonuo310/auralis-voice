# Changelog

本项目使用语义化版本说明源码基线；发布包和标签以 GitHub Releases 的实际条目为准。

## 0.3.0 - 2026-12-11

- 新增可选 Cloudflare D1 OAuth 存储，包含 Worker、迁移和 Render 配置指南。
- 本机 Workers 和持久 D1 模拟库通过重启、并发刷新及不计费提示音回归。独立 Render Free 服务和托管 Cloudflare D1 的手动重启验证通过，原 ChatGPT 连接在重启后取到的新提示音卡已在 iPhone 确认可听。

## 0.2.0 - 2026-12-11

### Added

- 可选 PostgreSQL OAuth 存储；默认 memory，显式配置及迁移后启用。
- 凭据摘要与配置分区，一次性授权码、事务式刷新轮换和固定数据库错误。
- 数据库迁移、配置／回退指南与 `npm run test:postgres` 独立验证命令。

### Verified

- 离线回归 `88/88`；现有模拟播放器检查 6 项通过。
- PostgreSQL 18.7 真实 TCP/TLS、应用进程退出重建、强制行锁刷新竞争、连续六次合成替身请求及限流／存储故障关闭通过。
- 真实托管数据库和 Render 冷启动仍需各部署者验收；本轮没有真实语音或托管资源消费。

### Preserved

- 猫耳播放器、静音行为、MiniMax 配置、每分钟六次和单并发保护不变。
- 不引入跨轮 T2A WebSocket 会话、自动合成重试或付费 fallback。

## 0.1.2 - 2026-12-11

### Added

- OAuth 保护的 `auralis_ios_tone_check`：固定 0.8 秒 PCM WAV，零 provider 请求。
- 独立测试资源 URI，沿用现有猫耳气泡与私有音频传输。
- iPhone 静音排查和先免费试听再选择真实合成的说明。

### Verified

- 离线回归 `82/82`，模拟播放检查 6 项通过。
- 维护者确认 iPhone 固定提示音关闭静音后可听；未修改播放实现。
- 该次不代表全部 iOS 客户端或通用版付费人声均已验收。

## 0.1.1 - 2026-11-21

### Added

- `AURALIS_PLAYER_COLOR`：直接配置 ChatGPT 猫耳气泡主色。
- 显式 `custom` provider 模块入口、绝对路径门禁和可复制的本地 adapter 模板。
- 中性播放器换皮模板，以及自定义播放器与本地 provider 的完整说明。

### Changed

- REST 与 MCP 统一验证所有 provider 返回的 16 kHz 单声道 PCM16 WAV 和真实时长。
- 健康检查显示当前 adapter 的安全 provider 名称。
- 离线回归扩展为 `81/81`。

## 0.1.0 - 2026-11-20

首个公开可用基线。

### Included

- MiniMax 中国区 `t2a_v2` 服务端适配与 GroupId 新旧平台兼容。
- 本地 TTS provider adapter 扩展位；Breeze 占位保持 fail-closed，不进入 V1 运行链路。
- 16 kHz 单声道 PCM16 WAV 转换、结构校验和真实时长解析。
- Bearer 保护的 `POST /api/tts`，包含 6 次/60 秒内存限流与单并发保护。
- OAuth 2.0 + PKCE 保护的 ChatGPT MCP，工具名为 `speak_with_auralis`。
- 锁定的猫耳播放器、双耳错峰状态动画、动态声波、字幕和 ChatGPT 内嵌气泡。
- 音频未就绪时禁止播放；通过 WAV 校验后才显示可用按钮与真实时长。
- 默认 loopback 监听、固定静态白名单和敏感路径拒绝。
- MIT License、部署说明、架构线路和稳定接入契约。

### Verified

- 完整离线测试 `77/77` 通过，0 失败。
- MiniMax 中国区真实生成、REST 播放和 ChatGPT MCP 猫耳气泡均完成单次人工验收。
- 播放、暂停、继续与播完状态可用；点击播放不会改变气泡外层高度。

### Known limitations

- OAuth 授权码、access token、refresh token 与限流状态保存在单进程内存中。
- 服务重启或重新部署后，ChatGPT 连接可能需要重新授权并刷新工具。
- V1 面向个人自用或小范围受控接入，不是公开多用户语音平台。
