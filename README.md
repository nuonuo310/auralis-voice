# Auralis Voice

> A self-hosted MiniMax China TTS bridge for local apps and ChatGPT, with a
> secure API, OAuth-protected MCP integration, and an animated cat-ear player.

Auralis Voice 是一套可自行部署的轻量语音系统。它把 MiniMax 中国区 TTS、
服务端安全门禁、ChatGPT 私有 MCP 接入和猫耳播放界面整理成一个通用仓库。

每位部署者使用自己的 MiniMax API Key、`voice_id`、模型和访问令牌。仓库不提供
共享付费实例，也不包含真实密钥、私人音色、私人域名或私人项目资产。

已经部署过？查看 [v0.3.0 更新与升级指南](docs/UPGRADE-0.3.0.md)。

## 已验证使用范围

电脑端 ChatGPT 网页版已完成真实语音生成与猫耳气泡播放验收。

2026-12-11，维护者在 iPhone 端对同一张免费提示音卡进行人工对照：静音开启时卡片可播放、显示时长但无声；关闭静音后明确听到声音。该次测试沿用现有 Web Audio 播放实现，没有修改音频播放代码。

这补充了 iPhone 上固定 WAV 的交付与手动播放证据，不能扩展为所有 iOS 版本、所有客户端或通用版付费人声已逐项验收。手机浏览器尚未单独验收。具体步骤与证据边界见 [iPhone 播放与静音排查](docs/IOS-PLAYBACK.md)。


## 重启后保留 OAuth 登录

`0.3.0` 支持选择 PostgreSQL 或 Cloudflare D1 保存 OAuth 登录，默认仍为内存。部署者准备自己的持久数据库并按指南配置后，登录凭据可跨应用进程重启保留。Render Free 仍会按平台规则休眠。

已通过 88 项离线回归、真实 PostgreSQL 18.7 的本机验证，以及本机 Workers 运行环境的 D1 重启与并发刷新验证。D1 也已通过独立 Render Free 服务的手动重启验证。原 ChatGPT 连接在重启后直接拿到新的免费提示音卡，维护者在 iPhone 确认有声。见 [OAuth 持久化](docs/OAUTH-PERSISTENCE.md) 和 [Cloudflare D1 配置](docs/OAUTH-D1.md)。

## 特性

- 默认调用 MiniMax 中国区 `t2a_v2`；所有 provider 输出都严格校验为 16 kHz 单声道 PCM WAV。
- 提供不计费的 `auralis_ios_tone_check`：先验证猫耳卡片能否出声，再决定是否使用付费语音。
- 提供两条接入线路：Bearer 保护的 REST API，以及 OAuth 保护的 ChatGPT MCP。
- 在鉴权、限流或并发门禁失败时，不调用上游 provider。
- 猫耳播放器包含 `idle`、`loading`、`playing`、`paused`、`ended` 五态。
- MCP 气泡只有在 WAV 结构和时长通过校验后才允许播放；失败不会伪装成可播放。
- 单实例默认限制为 6 次/60 秒、同时最多 1 项真实合成。
- 默认只监听 `127.0.0.1`；非 loopback 启动时强制要求访问令牌。
- 可选 PostgreSQL 或 Cloudflare D1 持久化 OAuth 登录；默认内存模式保持轻量。
- 提供显式自定义 provider 模块入口；默认真实生成引擎仍是 MiniMax。
- 猫耳气泡主色可由环境变量配置，并附带不改音频链路的换皮模板。

## 系统线路

```mermaid
flowchart LR
    U["用户或本地宿主"] --> C["ChatGPT MCP / REST 客户端"]
    C --> A["OAuth 或 Bearer 鉴权"]
    A --> G["限流与单并发门禁"]
    G --> M["MiniMax 中国区 TTS"]
    M --> V["PCM WAV 严格校验"]
    V --> P["猫耳播放器"]
```

更完整的请求、音频和播放状态线路见
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 接口与生成引擎

“本地接口”和“本地生成引擎”是两件不同的事：

| 能力 | 当前状态 | 说明 |
| --- | --- | --- |
| 本地应用接口 | 已实现 | 桌面应用或自建前端通过 `POST /api/tts` 调用 Auralis |
| ChatGPT 接口 | 已实现 | ChatGPT 通过 OAuth MCP 调用同一套服务端门禁 |
| MiniMax 生成引擎 | 已实现 | V1 默认内置的真实 TTS provider |
| 本地 TTS 引擎 | 通用接入已实现 | 可按 adapter 契约加载部署者模块；仓库未附可直接运行的 Breeze 成品 |

因此，通用版不会删除本地扩展能力，也不会把尚未实现的本地 TTS 宣传成可用功能。
新增 provider 时必须继续经过同一套 WAV 校验、安全门禁和错误脱敏，不得绕过现有契约。

## 猫耳动态设计

猫耳不是贴在普通进度条上的装饰，而是播放器状态本身的一部分。耳朵、耳芯、外壳和
声波使用同一套几何与配色关系，并随真实音频事件切换：

| 状态 | 动态表现 |
| --- | --- |
| `idle` | 双耳与外壳自然衔接，保持安静待命 |
| `loading` | 左右耳错峰轻轻竖起，声波呼吸，生成图标旋转 |
| `playing` | 双耳以不同相位小幅回应，18 根声波依次起伏 |
| `paused` | 双耳压低，声波冻结并淡下去 |
| `ended` | 双耳缓慢收落，声波收平，按钮切换为重新播放 |

五态由真实音频事件驱动，不用计时器假装播放。MCP 气泡在音频未验证完成时按钮不可
点击；播放、暂停和播完不会改变气泡外层高度。系统开启“减少动态效果”时，动画会
自动收敛。

## 当前状态

- 源码版本：`0.3.0`
- 离线测试：`88/88` 通过
- JavaScript 语法检查与视觉哈希锁：通过
- REST、OAuth MCP、MiniMax 中国区真实生成和电脑端 ChatGPT 网页版猫耳气泡播放：已验收
- iPhone 固定提示音：维护者人工确认，关闭静音后听到；该次未改播放实现
- 播放键仅在音频就绪后可用；播放时布局保持稳定

默认配置的限制：OAuth 授权码、访问令牌和刷新令牌只保存在单个服务进程内存中。
服务重新部署或重启后，ChatGPT 连接需要重新授权。需要多实例或无感重启时，
应先替换为受保护的持久化令牌存储。

## 快速开始

环境要求：Node.js 20 或更高版本，以及部署者自己的 MiniMax 中国区配置。

```text
npm install
npm test
```

复制 `.env.example` 为 `.env`，至少填写：

```dotenv
MINIMAX_API_KEY=
MINIMAX_GROUP_ID=
MINIMAX_VOICE_ID=
MINIMAX_MODEL=
AURALIS_PROVIDER=minimax
```

`MINIMAX_GROUP_ID` 在新版平台通常留空；旧账号只有在平台明确提供时才填写。

本地启动：

```text
node --env-file=.env src/server.js
```

默认地址：

- 健康检查：`http://127.0.0.1:3000/health`
- 播放器预览：`http://127.0.0.1:3000/player/preview.html`
- 受控 smoke：`http://127.0.0.1:3000/player/smoke.html`

`smoke.html` 只用于部署者进行单次真实验收，不是产品入口。不要提交、上传或
公开 `.env`。

## 选择接入方式

| 方式 | 入口 | 适用场景 | 鉴权 |
| --- | --- | --- | --- |
| REST | `POST /api/tts` | 本地应用、桌面宿主、自建前端 | Bearer token |
| ChatGPT MCP | `/mcp` | ChatGPT 私有插件与猫耳气泡 | OAuth 2.0 + PKCE |
| 免费提示音 | MCP `auralis_ios_tone_check`，参数 `{}` | 检查实际音频交付与手动播放，不调用 TTS | OAuth 2.0 + PKCE |
| 视觉预览 | `/player/preview.html` | 不调用 TTS 的五态检查 | 无 |

REST 的请求、错误码和播放器方法见
[`docs/PLAYER-CONTRACT.md`](docs/PLAYER-CONTRACT.md)。部署与 ChatGPT 连接步骤见
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)。

## 服务端配置

| 环境变量 | 是否必填 | 用途 |
| --- | --- | --- |
| `MINIMAX_API_KEY` | 使用 MiniMax 时必填 | 部署者自己的 MiniMax 中国区 API Key |
| `MINIMAX_GROUP_ID` | 否 | 新版平台通常留空；旧账号按平台提供值填写 |
| `MINIMAX_VOICE_ID` | 使用 MiniMax 时必填 | 部署者自己的音色 ID |
| `MINIMAX_MODEL` | 使用 MiniMax 时必填 | MiniMax 模型名称 |
| `AURALIS_PROVIDER` | 否 | 默认 `minimax`；自定义本地模块设为 `custom` |
| `AURALIS_CUSTOM_ADAPTER_PATH` | 使用 custom 时必填 | 自定义 adapter 的服务端绝对路径 |
| `PUBLIC_V1_ACCESS_TOKEN` | 生产必填 | 非 loopback 时至少 32 字符且不含空白 |
| `AURALIS_PUBLIC_ORIGIN` | 启用 MCP 时必填 | 部署服务的精确 HTTPS origin |
| `AURALIS_OAUTH_CLIENT_ID` | 启用 MCP 时必填 | OAuth 客户端标识，8 至 128 个无空白字符 |
| `AURALIS_OAUTH_CLIENT_SECRET` | 启用 MCP 时必填 | 至少 32 字符的服务端密钥 |
| `AURALIS_OAUTH_REDIRECT_URI` | 启用 MCP 时建议填写 | ChatGPT 显示的精确 Callback URL |
| `AURALIS_OAUTH_STORE` | 否 | 默认 `memory`；可选 `postgres` 或 `d1` |
| `AURALIS_OAUTH_DATABASE_URL` | postgres 模式必填 | 服务端秘密 PostgreSQL URL，启用前须独立迁移与验收 |
| `AURALIS_OAUTH_D1_ORIGIN` | d1 模式必填 | 专用 Cloudflare Worker 的 HTTPS origin |
| `AURALIS_OAUTH_D1_SECRET` | d1 模式必填 | 与 Worker 配置相同的 64 位十六进制密钥 |
| `AURALIS_PLAYER_COLOR` | 否 | ChatGPT 猫耳气泡主色，默认 `#D8CEF2` |
| `HOST` | 否 | 默认 `127.0.0.1`；云部署通常设为 `0.0.0.0` |
| `PORT` | 否 | 默认 `3000`；云平台使用其注入值 |

API Key、GroupId、`voice_id`、模型和上游端点只来自服务端环境，客户端不能覆盖。

## 安全边界

- loopback 本地开发可以不配置 `PUBLIC_V1_ACCESS_TOKEN`。
- 非 loopback 部署缺少合格令牌时，服务拒绝启动。
- `POST /api/tts` 只接受 `{ "text": "..." }`，未知字段会被拒绝。
- 静态文件使用固定白名单；`.env`、源码和目录列表不会被服务端公开。
- 错误响应不会包含密钥、令牌、GroupId、`voice_id`、堆栈或上游完整响应。
- 共享浏览器令牌不是多用户账号系统。本 V1 适合个人自用或小范围受控接入。

若要向不受信任的陌生用户开放，必须另行设计正式身份、持久化配额、计费保护和
审计，不应直接复用本 V1 的共享令牌模型。

## 项目结构

```text
src/                    HTTP、OAuth、MCP、安全门禁与 provider adapters
public/player/          锁定的猫耳播放器、视觉母版与预览页
examples/               自定义本地 provider 模板
test/                   离线回归、安全负例、MCP 与视觉锁测试
test-support/           测试用 WAV 构造工具
docs/ARCHITECTURE.md    两条接入线路与状态不变量
docs/DEPLOYMENT.md      本地、Render 与 ChatGPT MCP 部署步骤
docs/PLAYER-CONTRACT.md REST 与播放器稳定契约
docs/CUSTOM-PLAYER.md   改主色、换成小狗等外观时必须保留的契约
docs/LOCAL-PROVIDER.md  接入自定义本地 TTS provider 的步骤
STATUS.md               当前验收事实与已知限制
```

`player.config.json` 只是颜色示例，不会被组件自动读取。运行时颜色通过元素属性设置：

```html
<cat-ear-player color="#D8CEF2"></cat-ear-player>
```

ChatGPT MCP 气泡通过 `AURALIS_PLAYER_COLOR` 设置同一主色。若要把猫耳换成小狗、
小狐狸或自己的角色，请从
[`public/player/custom-player-template.js`](public/player/custom-player-template.js) 开始，并遵守
[`docs/CUSTOM-PLAYER.md`](docs/CUSTOM-PLAYER.md) 的五态与事件契约。

## 文档

- [架构与调用线路](docs/ARCHITECTURE.md)
- [部署与 ChatGPT 连接](docs/DEPLOYMENT.md)
- [播放器与 REST 契约](docs/PLAYER-CONTRACT.md)
- [自定义播放器外观](docs/CUSTOM-PLAYER.md)
- [接入本地或自定义 TTS](docs/LOCAL-PROVIDER.md)
- [iPhone 播放与静音排查](docs/IOS-PLAYBACK.md)
- [OAuth 持久化](docs/OAUTH-PERSISTENCE.md)
- [Cloudflare D1 配置](docs/OAUTH-D1.md)
- [当前状态](STATUS.md)
- [版本记录](CHANGELOG.md)

## 范围外功能

V1 不包含账号、收藏、声音馆、长期记忆、Dashboard、多用户后台、完整主题系统。
自定义 provider 的加载契约已经实现；Breeze 等具体本地模型仍需部署者自行实现 adapter，
不属于当前仓库已附带的可运行引擎。

## License

本项目使用 [MIT License](LICENSE)。部署者仍须自行遵守 MiniMax 等第三方服务的
条款，并保护自己的密钥、音色、访问令牌与使用额度。
