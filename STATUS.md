# STATUS

更新时间：2026-12-11

## 当前基线

- 本分支准备 `0.1.2`，尚未合并 `main` 或创建正式 release；公开基线仍为 `0.1.1`。
- 新增免费提示音工具 `auralis_ios_tone_check`，通过既有私有音频元数据与猫耳播放器传递固定 WAV，零 provider 请求。
- MiniMax：固定中国区 `t2a_v2`；服务端输出并验证 16 kHz 单声道 PCM16 WAV。
- REST：Bearer 鉴权、6 次/60 秒单实例限流、单并发保护和固定错误结构已接入。
- ChatGPT MCP：OAuth 2.0 + PKCE、`voice:speak` scope 和 `speak_with_auralis` 工具已接入。
- 猫耳气泡：电脑端 ChatGPT 网页版已验收；音频通过结构校验并取得真实时长后才可播放；播放、暂停、继续、播完与字幕可用；点击播放不改变外层高度。
- 自定义 provider：显式模块加载、绝对路径约束、统一 WAV 校验与失败关闭已接入。
- Breeze：具体成品仍仅保留占位，不进入默认运行链路。
- 播放器：ChatGPT 气泡主色可配置；附带保持五态契约的中性换皮模板。

## 验证事实

- 完整离线测试：`82/82` 通过，0 失败。
- MiniMax 中国区真实生成：通过。
- REST 与电脑端 ChatGPT 网页版 MCP 猫耳气泡实际播放：通过。
- 文档收口阶段真实 provider 调用：0。
- 播放器视觉锁：`e31b5de45bb44ab92fadbc23240187f135e8abf2db4d84fd5a6e1b478ca59e3f`。
- smoke 文件锁：`fee6bd3dc06f09dc759abdef230b243a898fa12a11ed2d09ef443662eb61b5f9`。
- 公开文档不含真实密钥、令牌、GroupId、`voice_id`、私人称呼、本机绝对路径或私人域名。

## 已知限制

- iPhone 固定提示音已由维护者人工确认：静音时无声，关闭静音后听到。该次复用既有播放实现。客户端及系统精确版本未采集，未宣称全端支持。
- 通用版付费人声在 iPhone 上未在本次单独合成验收；手机浏览器未单独验收。
- OAuth 授权码、access token、refresh token 和限流状态保存在单进程内存中。
- 服务重启或重新部署后，ChatGPT 连接可能需要 `Reconnect` 并 `Refresh tools`。
- V1 适合个人自用或小范围受控接入；不提供公开多用户身份、持久化配额或计费系统。

## 本次收尾

- 免费提示音候选已部署并完成上述手机人工验收。
- 补充 [iPhone 播放与静音排查](docs/IOS-PLAYBACK.md)；不改静音行为、播放器外观或付费合成逻辑。
- 本次文档与版本整理未触发新部署或真实语音请求。

## 后续版本

- `0.1.x`：在干净 Render 实例验证后补 Blueprint。
- `0.2`：设计并验证 OAuth token 持久化。
- `0.3`：整理可公开、可复现的 Breeze 本地 provider 示例。
