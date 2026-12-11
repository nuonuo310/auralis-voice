# Auralis Voice v0.3.0 更新与升级指南

已经部署过的朋友，可以更新现有服务。只想试免费提示音、在 iPhone 上听卡片，更新代码就够了。想让 ChatGPT 在服务重启后保留登录，再选配数据库。

## 从第一版升级，能用到什么

| 版本 | 更新内容 |
| --- | --- |
| 0.1.2 | 新增免费提示音 `auralis_ios_tone_check` 和 iPhone 静音排查说明。固定提示音可以先验证播放，不调用语音合成服务。 |
| 0.2.0 | 新增可选 PostgreSQL 存储。配置数据库后，OAuth 登录可跨服务重启保留。 |
| 0.3.0 | 新增可选 Cloudflare D1 存储，附 Worker、数据库迁移与部署指南。 |

iPhone 播放沿用原有的 ChatGPT App 链路。维护者用同一张提示音卡做了对照，关闭静音后听到了声音。随后在独立的 Render Free 服务上启用 Cloudflare D1，手动重启前后沿用同一个 ChatGPT 连接，各取得一张新的提示音卡，重启后的卡片也在 iPhone 上听到了。详见 [iPhone 播放验收](IOS-PLAYBACK.md) 和 [D1 重启验收](OAUTH-D1.md)。

Render Free 仍会休眠。真实语音默认每 60 秒最多生成 6 次，同一时间最多合成 1 条。用真实语音时，按自己配置的语音服务计费。

## 已在 Render 部署

1. **同步 Render 正在使用的 GitHub 分支。** 用 fork 部署的朋友，在自己的 fork 上点 **Sync fork → Update branch**。如果 Render 跟踪的是自定义分支，把同步后的更新合入那个分支。遇到冲突时保留自己的修改，并一起合入上游更新。直接从本仓库的 `main` 部署，可以跳过同步。部署分支里的 `package.json` 应显示 `0.3.0`。[GitHub 同步 fork 指南](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork)
2. **在原 Render 服务上部署。** 开启自动部署的，等新提交部署完成。手动部署的，在原服务选 **Manual Deploy → Deploy latest commit**。**Restart service** 会使用当前已部署的版本，适合后面验证登录保持。沿用现有域名、MiniMax 配置、`PUBLIC_V1_ACCESS_TOKEN` 和 OAuth 配置，继续使用原 ChatGPT 插件。OAuth 配置包括 `AURALIS_PUBLIC_ORIGIN`、`AURALIS_OAUTH_CLIENT_ID`、`AURALIS_OAUTH_CLIENT_SECRET` 和 `AURALIS_OAUTH_REDIRECT_URI`。[Render 手动部署指南](https://render.com/docs/deploys#manual-deploys)
3. **确认新版上线。** 等 Render 显示 **Live**，核对部署记录里的提交，并打开原服务域名下的 `/health`，确认返回 HTTP `200`。
4. **刷新现有 ChatGPT 连接的工具。** 在网页版打开原插件设置。部署前用默认内存存储的，这次部署会清空旧进程里的登录凭据。如果提示认证失效，先点 **Reconnect**，完成授权后再点 **Refresh tools**。如果连接仍有效，直接刷新工具。

只通过 REST 接口调用的部署者，完成第 3 步即可继续用原 REST 地址和访问令牌。提示音检查通过 ChatGPT MCP 提供。

## 已在本地部署

如果源码是用 Git 获取的，在部署目录执行下面的命令。若使用自己的 fork，先把上游变更同步进本地运行的分支。有本地改动时，先保留改动并合并上游更新。

```bash
git pull --ff-only && npm ci
```

成功后沿用原 `.env` 和启动方式重启服务。如果之前从下载的源码压缩包运行，可以将新版解压到新目录，把原 `.env` 和自己额外添加的 provider 文件（如有）复制到新目录，运行 `npm ci`，再用原启动方式启动。检查 `http://127.0.0.1:3000/health`，如果改过端口就使用自己的端口。更多配置见 [部署与 ChatGPT 连接](DEPLOYMENT.md)。

## 更新后先试一张免费卡

1. 在 ChatGPT 里选中原 Auralis 插件，请它调用 `auralis_ios_tone_check`，参数为 `{}`。
2. 等新卡片音频就绪，在 iPhone 的 ChatGPT App 打开同一个聊天，点播放。这段固定提示音长约 0.8 秒，卡片可能显示为 `00:01`。
3. 卡片有时长但听不到时，先关闭 iPhone 静音，确认媒体音量，再点同一张卡。[iPhone 播放与静音排查](IOS-PLAYBACK.md)

## 可选配置 · 重启后保留登录

这项配置只给 OAuth 登录用。如果只想试免费卡，或者平时只用 REST，可以跳过这节。

| 现有部署 | 怎么做 |
| --- | --- |
| 用默认内存，接受重启后重新连接 | 沿用默认 `memory`。重部署、重启或冷启动替换进程后，需要重新授权。 |
| 已启用 PostgreSQL | 沿用同一数据库、服务域名和 OAuth 配置。已完成 0.2.0 迁移的实例无需为 0.3.0 重跑迁移。 |
| 想新增 PostgreSQL | 在自己的数据库执行迁移，再为原服务设置 `AURALIS_OAUTH_STORE=postgres` 和 `AURALIS_OAUTH_DATABASE_URL`。[PostgreSQL 迁移与配置](OAUTH-PERSISTENCE.md) |
| 想使用 Cloudflare D1 | 创建专用 D1 数据库，执行迁移并部署配套 Worker，然后为原服务配置 `AURALIS_OAUTH_STORE=d1`、`AURALIS_OAUTH_D1_ORIGIN`、`AURALIS_OAUTH_D1_SECRET`。从 PostgreSQL 切换时，移除 `AURALIS_OAUTH_DATABASE_URL`。[D1 与 Worker 配置](OAUTH-D1.md) |

首次更换存储后，在原 ChatGPT 插件里重新连接一次。旧存储里的登录凭据不会自动迁移。想确认自己的部署配好了，可以先通过同一个 ChatGPT 连接播放一次免费提示音，再用 Render 的 **Restart service** 重启原服务。服务恢复后沿用刚才的连接，调用并播放一张新卡。两次都能播放，且重启后无需重新授权，就完成了这次验收。

[完整版本记录](../CHANGELOG.md)
