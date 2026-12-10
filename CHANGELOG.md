# Changelog

本项目使用语义化版本说明公开基线。尚未发布的变更记录在 `Unreleased`。

## Unreleased

### 0.2.0-rc.1 — 隔离候选

- 可选 PostgreSQL OAuth 存储；默认 memory 保留，显式配置及迁移后才启用。
- 令牌只存摘要，按 origin／client／callback／secret 绑定命名空间；刷新一次性消费和新令牌写入处于同一事务。
- 数据库故障返回固定 503，不回退内存、不放行合成、不自动补发。
- 新增 6 项 PostgreSQL 引擎离线用例，总计 88/88；真实托管数据库/TLS 与 Render 重启尚待验收。
- 不改猫耳播放器、静音行为、每分钟六次／单并发门禁或语音会话模型。


### Added — 0.1.2 准备

- OAuth 保护的免费提示音工具 `auralis_ios_tone_check`，返回固定 0.8 秒 PCM WAV；不调用 provider，不收取 TTS 费用。
- 独立测试资源 URI，沿用现有猫耳气泡与私有音频传输路径。
- iPhone 静音排查、先免费试听再选择真实合成的说明。

### Verified

- 离线回归 `82/82`；另有 6 项模拟播放检查。
- 2026-12-11：维护者确认 iPhone 固定提示音关闭静音后可听；未修改 Web Audio 播放实现。
- 该次不证明所有客户端兼容，也未单独验收通用版 iPhone 付费人声。

### Unchanged

- 保留现有静音行为、猫耳外观与付费合成路径。
- 新资源 URI 用于隔离旧卡片缓存，不作为修通 iOS 的原因。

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
