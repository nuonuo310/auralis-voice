# 架构与调用线路

本文描述 Auralis Voice V1 的真实运行线路、信任边界和播放就绪条件。代码与本文
不一致时，以测试覆盖的代码行为为准。

## 组件

| 组件 | 职责 | 不负责 |
| --- | --- | --- |
| `src/server.js` | HTTP 路由、静态白名单、REST 请求验证 | 保存用户账号或音频 |
| `src/tts-gate.js` | Bearer 校验、6 次/60 秒限流、单并发 | 分布式配额 |
| `src/adapters/minimax.js` | 调用 MiniMax 中国区并规范化响应 | 接受客户端覆盖模型参数 |
| `src/adapters/custom-loader.js` | 按部署者绝对路径加载自定义 provider | 自动发现或下载本地模型 |
| `src/adapters/breeze.js` | 保留 Breeze 专用占位 | 在 V1 中执行真实 Breeze 生成 |
| `src/wav.js` | 校验 16 kHz、单声道、PCM16 WAV | 转码任意音频格式 |
| `src/oauth.js` | OAuth 发现、PKCE、授权码与令牌 | 持久化令牌存储 |
| `src/mcp.js` | MCP 工具、私有音频元数据、ChatGPT 气泡宿主 | 把音频写进普通模型文本 |
| `cat-ear-player.js` | 锁定视觉、五态与基础播放控制 | 服务端鉴权与计费保护 |

## Provider 扩展边界

V1 默认使用 MiniMax。部署者也可以显式设置 `AURALIS_PROVIDER=custom`，并通过
`AURALIS_CUSTOM_ADAPTER_PATH` 加载自己的服务端 adapter。加载路径必须是绝对路径，
模块必须满足固定工厂与 provider 名称约束。当前 `breeze.js` 仍是 fail-closed 占位：
调用时只返回 `ADAPTER_NOT_IMPLEMENTED`，不会静默切换、自动重试或回退到付费 provider。

自定义 adapter 进入运行链路时必须满足：

- 接受服务端已经验证过的文本；不得从请求体读取模型路径、端点或密钥。
- 返回 16 kHz、单声道、PCM16 WAV，或在进入播放器前完成同等严格的规范化。
- 复用现有鉴权、限流、单并发、错误脱敏和真实音频校验。
- 由部署者明确选择 provider；失败时不自动改走另一条可能计费的线路。

`POST /api/tts` 是本地应用接口，provider adapter 是生成引擎接口。两者彼此独立，
因此选择本地引擎不会改变现有 REST 或 ChatGPT MCP 的稳定契约。完整步骤见
[`LOCAL-PROVIDER.md`](LOCAL-PROVIDER.md)。

## REST 线路

```mermaid
sequenceDiagram
    participant H as 本地宿主
    participant S as Auralis HTTP
    participant G as TTS Gate
    participant M as MiniMax China
    participant P as 猫耳播放器

    H->>S: POST /api/tts + Bearer + text
    S->>S: 校验方法、JSON、字段和长度
    S->>G: 校验令牌、频率与并发
    G->>M: 单次 t2a_v2 请求
    M-->>G: hex WAV 响应
    G->>G: 规范化并严格校验 PCM WAV
    G-->>H: audio/wav
    H->>P: setAudioBlob(blob)
    P-->>H: statechange / playererror
```

只要鉴权、限流、并发或输入校验失败，当前选择的 provider 就不会收到请求。图中
MiniMax 表示默认线路；选择 `custom` 时只替换生成节点。

## ChatGPT MCP 线路

```mermaid
sequenceDiagram
    participant U as 用户
    participant C as ChatGPT
    participant O as Auralis OAuth/MCP
    participant M as MiniMax China
    participant W as MCP 猫耳气泡

    U->>C: 明确要求生成语音
    C->>O: OAuth Bearer + speak_with_auralis
    O->>M: 单次 t2a_v2 请求
    M-->>O: hex WAV 响应
    O->>O: 校验 WAV 结构和时长
    O-->>C: audio_ready + 私有组件元数据
    C-->>W: 组件专用 tool-result
    W->>W: 再次校验 WAV 后解锁播放键
    U->>W: 点击播放
    W->>W: Web Audio 解码并播放
```

音频 Base64 只位于组件专用元数据中，不进入普通文本内容。工具发现、OAuth 授权、
健康检查和静态页面访问都不会自动触发真实 TTS。

## 播放就绪不变量

```mermaid
stateDiagram-v2
    [*] --> Loading: 等待工具结果
    Loading --> Idle: WAV 结构与时长通过
    Loading --> Unavailable: 音频缺失或无效
    Idle --> Playing: 用户点击且 Web Audio 解码成功
    Playing --> Paused: 用户暂停
    Paused --> Playing: 用户继续
    Playing --> Ended: 音频播放完成
    Idle --> Unavailable: 解码或播放失败
```

- 音频未通过结构校验时，按钮保持禁用。
- `00:00` 不能作为“音频已就绪”的证明；就绪时必须显示校验得到的真实时长。
- Web Audio 解码和 `source.start()` 均发生在用户点击手势内。
- 播放失败会禁用按钮并显示错误，不会自动重试或再产生一次付费请求。
- 播放状态切换不插入瞬时布局占位，因此气泡不会因点击发生上下跳动。

## 信任边界

1. MiniMax 密钥、GroupId、`voice_id`、模型和自定义 provider 配置只存在于服务端环境。
2. REST Bearer token 不得写进公开前端；由受控宿主在当前会话提供。
3. MCP OAuth client secret 只存在于服务端和 ChatGPT 私有连接配置。
4. OAuth 默认使用内存，部署重启后失效。可选 PostgreSQL 或 Cloudflare D1 在独立数据库中保存摘要，按 origin、client、callback 与 secret 的配置摘要分区。刷新轮换使用同一事务。D1 由独立 Worker 提供固定存储操作。数据库故障返回固定 503。
5. 限流也是单实例内存状态，不适合多实例或面向陌生用户的公共服务。

## 固定路由

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/health` | GET | 无副作用健康检查 |
| `/api/tts` | POST | Bearer 保护的 WAV 合成 |
| `/mcp` | POST/GET/DELETE | OAuth 保护的 MCP transport |
| `/.well-known/*` | GET | OAuth / MCP 发现 |
| `/oauth/authorize` | GET | PKCE 授权码入口 |
| `/oauth/token` | POST | 授权码或刷新令牌交换 |
| `/player/preview.html` | GET | 离线五态预览 |
| `/player/smoke.html` | GET | 部署者单次真实验收 |

除固定静态白名单外，项目文件、目录列表、`.env` 和源码均不通过 HTTP 服务公开。
