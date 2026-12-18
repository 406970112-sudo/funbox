# 炸金花 · 好友对战

## 入口与页面模板

- 首页「发现更多」、发现页「全部工具 / 趣味娱乐」及搜索、最近使用进入 [原生分包](../miniprogram/packages/three-card/table/index.js)。已有 `poker` 继续承担线下记分，两项功能可分别配置。
- 入口管理中的 `three-card` 默认向所有人开放。可分别勾选首页、发现、最近使用，设置开放对象、维护状态或全局关闭。分享和小程序码记录来源位置，页面启动、模板请求和房间接口都要通过对应检查。
- [默认模板](../backend/internal/miniadmin/pilots/game.threeCard.json) 的页面标识为 `game.threeCard`。沿用协议 3 的介绍、房间入口、座位、牌桌、操作和结果区块。管理端可以改文案和区块样式。发牌、判胜、扣分、分享路径和身份判断固定在本地代码及服务端。
- 入口插画使用主包 `assets/icons/battle-cards.webp`，桌面、筹码和头像来自同一对战分包的 `art` 目录。建房和等待页跟随主题，牌桌保持蓝色以保证可辨识度。

## 联机行为

1. 房主填写昵称并创建 3～8 人房间。点「分享邀请」使用微信原生消息卡，好友点开直接入座。无昵称或重名时使用临时昵称，可在首局前修改。也可使用小程序码或房间码加密码。已登录账号按账号绑定，访客按保存在设备上的随机凭证绑定。清除本地缓存后无法恢复访客身份。
2. 所有人准备后由房主发牌。首局房主先手，每局按 100 分记账，每人先投入 1 分。默认封顶 10 分，闷牌最多 5 分，已看牌始终给双倍。跟注或加注确认后立即换人。
3. 首轮结束后，点一对一卡片按照当前应跟分数扣一次，再选人确认。对手不能拒绝。同牌时发起方出局。取消或选人超时保留投入。全场比牌还要求达到封顶，表决期间暂停原回合，30 秒内全员同意才亮牌。没有轮数上限。
4. 首轮闷牌跟注或加注才有喜钱资格。局末 AAA、其他豹子、顺金分别按封顶的 2、1、0.5 倍向开局时其他每人计分。后续弃牌或比牌输掉也保留资格。给分流水、逐局战绩和个人汇总均可核对。
5. 房主发起续局时所有玩家同时收到邀请。全员同意后从底池赢家的下家开始。并列时按从房主开始的座次取第一位赢家。并列分池以 0.5 分为单位，余分按座次分配。
6. 房主可在桌面或局末点「总结算」。未完成的一局经确认后舍弃。每分金额支持 0.01～10000 元。先按玩家累计净分，再换算金额，半分钱尾差按首次入座顺序补齐。复用麻将的转账建议和战绩海报，仅作记录。房间结束后原邀请失效，保留成员可以通过「返回上次房间」查看结算。

## 服务与发布

- 先发布 Go 后端，再发布小程序分包。服务启动时自动创建 `battle_rooms` 和 `battle_receipts`。房间在最后一次状态变更七天后过期，后续建房会清理过期房间及命令回执。
- [房间接口](../backend/internal/httpapi/battle_handlers.go) 使用 `POST /api/v1/miniprogram/three-card?placement=home|discover|recent`。消息通道复用现有 `/api/v1/realtime/ws`，确保网关支持 WebSocket 升级，沿用麻将房的 request 与 socket 域名配置。
- [房间服务](../backend/internal/score/battle_room.go) 在事务内按服务端时钟补算超时并校验版本和操作编号。所有客户端离线时不保留后台计时任务，再次读取或操作时按原截止时间追赶。多人投票使用表决编号，允许并发回应。WebSocket 只推送房间号和版本，客户端按当前身份拉取快照，断开后用短轮询补齐。当前实时通知沿用进程内 Hub，跨实例通过轮询收敛。
- 小程序码复用 `WECHAT_MINIPROGRAM_APP_ID`、`WECHAT_MINIPROGRAM_APP_SECRET` 和 `WECHAT_MINIPROGRAM_ENV_VERSION`。对战码固定指向 `packages/three-card/table/index`，不改麻将的路径。生成失败时使用仅供小程序内扫码的普通二维码。
- 修改模板后运行 `node scripts/sync-mini-templates.cjs`，按[页面模板说明](miniprogram-template-v1/pilot.md)检查默认模板、预览和发布。

## 检查

```sh
node scripts/sync-mini-templates.cjs --check
node docs/miniprogram-template-v1/check.cjs
node --test miniprogram/tests/*.test.js
(cd backend && go test ./...)
(cd backend && go test -race ./internal/score ./internal/httpapi -run Battle)
```

本地联调使用独立存储的模拟微信客户端、实际小程序页面控制器、Go HTTP 服务、SQLite 和 WebSocket。3 到 8 人分别进行两局，覆盖同时准备、跟注交棒、断线恢复、单挑、全场表决、同时续局和结算。WXML 与 WXSS 使用本机微信开发者工具编译器检查，编译产物转为浏览器布局检查间距。

发布前仍需用微信真机核验消息转发、扫码直达和战绩海报分享。在 iPhone 上按[图片与图标清单](miniprogram-ios-images.md)冷启动预览包，切换晴日与冬日，滚动离屏再返回，确认入口图案、首屏头像、牌背及倒计时。再用不同账号和访客测试切后台、弱网恢复与维护开关。
