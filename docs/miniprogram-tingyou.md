# 听友内容接入说明

## 当前范围

本次只启用听书。用户可以从「发现 → 趣味娱乐 → 听书」进入，也可以搜索工具、从最近使用打开或手动添加到首页。默认首页、底栏、「我的」及原有预加载规则保持不变。页面使用 WXML、WXSS 和原生播放器，不使用 web-view。收藏和进度按本机账号分开保存，不跨设备同步。

|功能与分包|管理开关 / 模板|数据和播放状态|
|---|---|---|
|听书 packages/listening|listening / media.listening|默认可见。Go 服务已接听友的榜单、分类、搜索、专辑、目录和点播。前台播放，隐藏页面时保存进度并释放音频。|
|影视 packages/cinema|cinema / media.cinema|默认关闭。原生搜索、收藏、历史、选集与 video 播放界面已完成。没有听友正式视频接入资料，尚无真实片单和播放。|
|短剧 packages/shorts|shorts / media.shorts|默认关闭。原生剧场、刷剧、连播、选集、收藏与历史已完成。没有听友正式视频接入资料，尚无真实剧目和播放。|

截至本次开发，未向听友发送咨询，未发布网页资源、服务端或小程序。听书验证仅证明样本请求可用。公开上线前，需向听友确认可展示及播放的内容范围、封面转换和自有域分发权限，并核实小程序账号实际可用的类目与播放器要求。不能以网页可访问作为分发许可。

## 服务和资源

- 小程序统一用 `miniprogram/utils/media-library.js` 调用现有 API 域名。Go 路由在 `backend/internal/httpapi/media_library.go`，入口和接口都检查项目已有的功能开关及用户范围。
- 静态入口图在 `frontend/assets/illustrations/{listening,cinema,shorts}-entry.png`，由网站构建和首启清单管理。动态封面用 `fb-asset`，由后端验证固定来源并解码为单帧 JPEG。动态封面和音频不写进静态清单，不打包。所有媒体经 `https://xwhub.cn/miniprogram/library/` 读取，入口图片仍走 `https://xwhub.cn/miniprogram/illustrations/`。
- 实际书目接口位于 `backend/internal/tingyou/`。目录使用听友返回的章节序号点播，不能将原始章节 ID 当作播放序号。上游音频链接只保留在单个 Go 进程内。小程序只收到随机资源键，原生播放器可发起单段 Range 请求。服务重启、票据 90 分钟到期或上游提前失效时，重新点播申请新键。多实例部署前需共享票据或确保请求粘性。
- Nginx 初装和更新脚本为 `/miniprogram/library/` 单独设置转发，关闭代理缓存、临时文件、缓冲和访问日志。已有手写规则需核对。业务 API 使用 `www.xwhub.cn`，播放走 `xwhub.cn`，两者应指向同一服务实例。请先检查旧站点是否能将资源路径转给 Go，避免被静态站点回退到 HTML。

接口前缀为 `/api/v1/miniprogram/media/{kind}`。kind 依次为 books、movies、shorts。以下为 Funbox 内部约定，不代表听友已经提供影片或短剧接口。

|请求|返回|
|---|---|
|GET 前缀，查询参数 page、keyword、category|items、hasMore、categories。页码从 1 开始，听书搜索和分类互斥。|
|GET 前缀/{id}|作品及 episodes。每集包含 id、index、title、duration，时长单位为秒。|
|POST 前缀/{id}/play/{episode}|key。原生播放器使用 online-assets 解析的自有域媒体地址。|

## 影视和短剧的待办

[影视](https://tingyoufm.com/cinema)和[短剧](https://tingyoufm.com/cinema/shorts)的浏览器正常加载流程均包含会话初始化和带签名的请求。这次观察未找到可供第三方直接使用的公开片单和点播接口，也未核实合作方是否提供 SDK。听书接口不能替代影视接口。默认关闭时 API 返回 403，单独打开管理开关仍会返回 503 和 `tingyou_video_pending`，不会显示示例片单或切到其他内容提供商。

拿到听友资料后，先核对测试凭证、剧目及授权地域、选集与分页、播放格式和时效、是否允许自有域分发、下架通知和调用限额。凭证只放服务端。按官方文档在 Go 服务中补齐两个来源适配，替换视频未开放分支，并依据实际媒体协议补齐资源处理。若需官方播放器或平台专用插件，应按实际要求调整原生 video 组件。先用授权剧目实测选集、切换、断网恢复、过期、下架和跨页续播，再分别开放入口。

### 保留的客服咨询文案

> 您好，我们希望在微信原生小程序接入听书、影视和短剧，请问有正式的片单、选集、播放接口及测试权限吗？是否允许通过自有域名提供封面和分段播放？如需商务合作，请提供对接方式。谢谢。

[听友消息页](https://tingyoufm.com/messages)。以上仅为草稿。

## 验证

在仓库根目录运行以下检查。最后一行会访问听友，其余检查无需听友凭证。真实测试运行临时 Go 服务，验证书目、分类、搜索、封面解码、专辑目录和同一章两个位置的字节范围，不保存音频。

```sh
node scripts/sync-mini-templates.cjs --check
node --test miniprogram/tests/*.test.js
node --test deploy/alicloud/ubuntu-22.04/tests/zombie-websocket.test.mjs
(cd backend && go test ./internal/tingyou ./internal/httpapi ./internal/miniadmin)
(cd backend && TINGYOU_LIVE_TEST=1 go test -count=1 -v ./internal/httpapi -run '^TestMediaLibraryLive$')
```

本次听书样本为[《西游记》人民文学版](https://tingyoufm.com/listening/album/9610055882)，返回 202 集。第一集分段请求 0–1 和 65536–65537 均收到 206 和 audio/mp4。macOS AVPlayer 在开头和跳转至第 60 秒后均成功解码。另用小程序页面逻辑连接本地 Go 服务，模拟微信播放器回调，验证从发现进入、搜索、收藏、在第 88 秒续听和切到第 2 集。未完整播放全书。影视、短剧的本地交互测试使用模拟响应，不能证明视频已接通。

### 听书上线检查

1. 确认内容和分发权限后，先发布 Go 服务、网站静态资源及 Nginx 配置。新装站点与已有站点都需要资源转发规则。保留原有默认首页，影视和短剧维持关闭。
2. 在仓库根目录运行 `node scripts/verify-mini-media.cjs listening`。命令以未登录用户检查发现入口、书单、首启清单与入口图片摘要，并使用不存在的票据探测音频路由。此处应收到 HTTP 410。若收到 HTTP 200 和 HTML，请检查资源请求是否落到网站首页。此探测不会点播音频。
3. 用微信开发者工具导出依赖分析，确认资源文件列表为空、资源大小为零。iPhone 清缓存检查首次进入、搜索、最近使用、手选首页、各主题及跟随系统下图标表现，再实际点播并检查弱网恢复、进度拖动、切集、定时、切后台和切账号。当前尚未完成微信真机验收。

## 浏览器观察记录

两次隔离浏览器只记录了正常页面加载的网络元数据，时间窗口有限，不代表全部客户端和账号场景。未导出账号凭证或媒体地址。

- 影视 REA Evidence `ev_e0b3c26fe7a480488c3d60047e97bf5567cf69fdc62e260030c44bcff149d9bb`
- 短剧 REA Evidence `ev_b82b4fe04f79cdcaf22c9e0c66d78efb3632d5692659a3e905e4a85f5097e7c3`
