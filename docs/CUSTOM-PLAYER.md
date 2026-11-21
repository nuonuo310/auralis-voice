# 自定义播放器外观

Auralis 默认附带蓝紫色猫耳播放器。V1 把音频安全链路和视觉层分开：普通部署者可以
只改主色；希望做成小狗、小狐狸或自己的角色时，可以替换视觉层，但应保留稳定的
播放器状态与方法。

## 只改主色

普通网页直接设置元素属性：

```html
<cat-ear-player color="#BFD9C4"></cat-ear-player>
```

ChatGPT MCP 气泡通过服务端环境变量设置：

```dotenv
AURALIS_PLAYER_COLOR=#BFD9C4
```

颜色必须是六位十六进制值。修改后重启或重新部署服务，并重新打开 ChatGPT 连接。

## 换成自己的造型

仓库提供 [`public/player/custom-player-template.js`](../public/player/custom-player-template.js)
作为中性空白模板。推荐流程：

1. 备份现有 `public/player/cat-ear-player.js`。
2. 把模板复制为 `public/player/cat-ear-player.js`。
3. 只改文件中 `VISUAL LAYER` 标记内的 HTML、CSS、SVG 和动画。
4. 保持自定义元素名为 `cat-ear-player`。
5. 运行 `npm test`，再用 `/player/preview.html` 检查五种状态。
6. 重新部署后，在 ChatGPT 里断开并重新连接 MCP，以免继续使用旧组件缓存。

默认 MCP 会读取 `public/player/cat-ear-player.js` 并嵌入气泡，因此只要保持元素名和
行为契约，猫耳、小狗或其他外观都可以共用同一套 OAuth、TTS、WAV 校验与失败保护。

## 必须保留的状态

| 状态 | 含义 |
| --- | --- |
| `idle` | 音频已就绪或等待用户播放 |
| `loading` | 正在请求语音；播放键不可用 |
| `playing` | 正在播放 |
| `paused` | 已暂停，可继续 |
| `ended` | 已播完，可重新播放 |

状态必须由真实请求和音频事件驱动，不要用定时器伪造播放进度。

## 必须保留的方法与事件

| 名称 | 用途 |
| --- | --- |
| `setLoading(boolean)` | 进入或离开请求中状态 |
| `setAudioBlob(blob)` | 装入已取得的音频 Blob |
| `setSource(url)` | 装入受信任的音频 URL |
| `synthesize(text, options)` | 通过 REST 接口生成一次语音 |
| `play()` / `pause()` / `toggle()` | 基础播放控制 |
| `reset()` | 回到起点和 `idle` |
| `previewState(state)` | 只用于预览和 MCP 宿主同步状态 |
| `statechange` | 状态改变时触发，`detail.state` 为当前状态 |
| `playererror` | 播放失败时触发，不自动重新请求 TTS |

## 不要放进视觉层的东西

- MiniMax 或其他 provider 密钥；
- OAuth token、共享访问令牌；
- 本地模型路径和本机端口；
- 自动重试、付费 fallback 或绕过服务端 WAV 校验的逻辑。

如果只想换耳朵、轮廓和配色，不必修改 `src/server.js`、`src/mcp.js`、OAuth 或
provider adapter。
