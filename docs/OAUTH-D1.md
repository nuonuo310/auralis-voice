# 使用 Cloudflare D1 保留 Auralis 登录

适合已有 Cloudflare 账号、希望在 Render 或其他 Node.js 主机上保留 ChatGPT 登录的部署者。需准备一份专用 D1 数据库和一个轻量 Worker。Render 继续运行 Auralis，Worker 只负责读写 OAuth 凭据摘要。数据库是可选功能，默认内存模式和 PostgreSQL 方式见 [OAuth 登录持久化](OAUTH-PERSISTENCE.md)。

## 一次性配置

1. 在 Cloudflare 创建一份专用 D1 数据库，记下数据库名和 ID。准备启用了 `workers.dev` 的同一账户。Worker 部署命令需要 Node.js 22.19 或更新版本，Auralis 应用本身仍支持 Node.js 20。
2. 将 `cloudflare/oauth-d1/wrangler.jsonc.example` 复制为同目录的 `wrangler.jsonc`，填入数据库名和 ID。Worker 名称可自选。绑定名保留 `OAUTH_DB`。
3. 从仓库根目录运行下面的命令。最后一条会安全提示输入 Worker 密钥。生成的 64 位十六进制密钥保存到自己的密码管理器，同一值也要填入 Render 的秘密环境变量。

```sh
cd cloudflare/oauth-d1
npx --yes wrangler@4.173.1 login
npx --yes wrangler@4.173.1 d1 migrations apply OAUTH_DB --remote
npx --yes wrangler@4.173.1 deploy
npx --yes wrangler@4.173.1 secret put AURALIS_OAUTH_D1_SECRET
```

可以在自己的终端运行下面这条生成密钥。避免把输出复制到 Git、前端、聊天或公共日志。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

4. 在 Render 保留已有的 `AURALIS_PUBLIC_ORIGIN`、OAuth Client ID、Client Secret 和回调地址，再加下面三个环境变量并部署。Worker 地址取 Wrangler 部署输出里的 HTTPS origin，填到域名为止。若从 PostgreSQL 切换，移除 `AURALIS_OAUTH_DATABASE_URL`。

```dotenv
AURALIS_OAUTH_STORE=d1
AURALIS_OAUTH_D1_ORIGIN=https://YOUR_WORKER.YOUR_SUBDOMAIN.workers.dev
AURALIS_OAUTH_D1_SECRET=
```

5. 第一次从内存或 PostgreSQL 切换时，在 ChatGPT 重新连接一次。之后应用重启应继续使用同一份 D1 状态。普通 iPhone 播放步骤见 [iPhone 播放与静音排查](IOS-PLAYBACK.md)。

## 不计费验收

- 先在 ChatGPT 调用 `auralis_ios_tone_check`，参数 `{}`。音频就绪后，关闭 iPhone 静音并点播放。
- 在 Render 重启同一个服务。部署显示就绪后，用**原来的 ChatGPT 连接**再调用一次提示音，确认它就绪、点播放后实际有声。记录重启时间、部署状态、调用前后是否重新授权。
- 如需额外验收 Render 免费实例的闲置唤醒，另测一次自然休眠后的恢复。手动重启结果只证明该次重启。
- 回退时可从 Render 移除两个 D1 环境变量，并把 `AURALIS_OAUTH_STORE` 设回 `memory`，然后重新部署和连接。D1 数据由部署者管理。

已在一套独立的 Render Free 服务和 Cloudflare 托管 D1 上手动重启验收。通过 OAuth 获取的原访问令牌在新实例上仍能调用 MCP 免费提示音，原刷新令牌在两个并发刷新请求中只成功一次。随后用同一个 ChatGPT 测试连接，在另一次手动重启前后各取到一张新的免费提示音卡。维护者在 iPhone 关闭静音后确认重启后的卡片实际有声。自然休眠未在本次验收范围内。提示音使用固定音频，无 MiniMax 调用。

## 存储行为

Worker 只接受五种固定的 OAuth 存储操作，使用 HTTPS 和独立密钥。D1 保存配置和凭据摘要、过期时间、凭据类型以及授权码的 PKCE challenge。语音正文、音频和 MiniMax 配置留在原来的处理路径。刷新令牌的一次性消费和新凭据的写入在同一批事务中完成。存储超时或故障返回固定 503，应用保留数据库模式且不自动重试写入。若刷新已经提交但响应丢失，客户端可能需要重新连接。

### 本地复跑

```sh
npm ci
npm ci --prefix cloudflare/oauth-d1
npm run test:d1
```

这组用例需要 Node.js 22.19 或以上。它会启动本机 Worker，使用临时持久数据库和固定提示音覆盖应用及 Worker 重启、并发刷新和故障关闭。
