# 接入本地或自定义 TTS Provider

Auralis 的 V1 默认 provider 是 MiniMax。仓库同时提供一个显式、关闭式的自定义
provider 入口：只有部署者设置 `AURALIS_PROVIDER=custom` 并指定服务端模块后，才会
加载自定义 adapter；失败时不会自动回退到 MiniMax，也不会产生另一笔付费请求。

这是一条通用扩展路径，不等于仓库已经附带可直接运行的 Breeze 模型。Breeze 的
公开成品示例将在后续版本单独提供。

## 1. 从模板开始

复制：

```text
examples/local-provider-template.cjs
```

到仓库外的私有位置，例如：

```text
C:\Auralis\providers\my-local-tts.cjs
/opt/auralis/providers/my-local-tts.cjs
```

不要把模型路径、服务令牌或私人端点提交进公开仓库。
只加载你自己编写或已经审查过的服务端模块；该路径指向的是可执行 Node.js 代码，
不是供网页用户上传插件的入口。

## 2. 实现 adapter

模块必须导出同步工厂：

```js
function createAdapter({ env }) {
  return {
    provider: 'my-local-tts',
    async synthesize(text) {
      return {
        audio: wavBuffer,
        mimeType: 'audio/wav',
        durationSeconds: durationInSeconds
      };
    }
  };
}

module.exports = { createAdapter };
```

要求：

- `provider` 只能包含小写字母、数字、`-`、`_`，最长 32 字符；
- `audio` 必须是完整的 Node.js `Buffer`；
- 音频必须是 16 kHz、单声道、PCM16 WAV；
- `durationSeconds` 必须与 WAV 数据长度一致；
- provider 错误只能使用现有受控错误码，不能把路径、令牌或模型输出写进响应。

服务端仍会对返回结果执行统一 WAV 校验。格式不合格时，REST 与 MCP 都会失败关闭，
播放器不会解锁。

## 3. 选择 provider

```dotenv
AURALIS_PROVIDER=custom
AURALIS_CUSTOM_ADAPTER_PATH=C:\Auralis\providers\my-local-tts.cjs
```

`AURALIS_CUSTOM_ADAPTER_PATH` 必须是服务端绝对路径。选择 `custom` 后，MiniMax 的四项
配置可以留空；切回：

```dotenv
AURALIS_PROVIDER=minimax
```

则继续要求 `MINIMAX_API_KEY`、`MINIMAX_VOICE_ID` 和 `MINIMAX_MODEL`。

## 4. 验证

```text
npm test
node --env-file=.env src/server.js
```

依次检查：

1. `/health` 只显示 `{ "status": "ok", "provider": "你的 provider 名" }`；
2. 未授权的 `/api/tts` 请求不会调用本地模型；
3. 一次授权请求只调用一次 `synthesize`；
4. 返回非 PCM WAV 时播放器保持不可用；
5. 本地 provider 失败时不会改走 MiniMax。

## 错误码

自定义 adapter 可以抛出带 `code` 的错误。允许沿用：

- `ADAPTER_NOT_IMPLEMENTED`
- `PROVIDER_HTTP_ERROR`
- `PROVIDER_BUSINESS_ERROR`
- `PROVIDER_INVALID_RESPONSE`
- `PROVIDER_INVALID_AUDIO`
- `PROVIDER_NETWORK_ERROR`
- `PROVIDER_TIMEOUT`
- `REQUEST_ABORTED`

未知错误会统一转换成 `INTERNAL_ERROR`，不会把内部异常文本发送给客户端。
