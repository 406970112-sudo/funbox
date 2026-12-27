# FunBox 小程序页面与模板对照表

[使用说明](pilot.md) · [技术方案](README.md) · [路由注册表](../../backend/internal/miniadmin/template-pages.json)

75 条路由中，首页、发现和我的三个底部导航页保持原生。其余 72 页已接入模板，包括分包中的「发现更多」。下表中的模板标识链接指向页面默认 JSON。实际可编辑字段以当前版本的标签源码为准，业务操作和鉴权由原生代码与服务端负责。检查脚本会核对每一行的路由和模板标识。

首页与积分中心共用 [`account.addGuide`](../../backend/internal/miniadmin/pilots/account.addGuide.json) 内嵌模板。注册表以 `embedded: true` 标记组件路径 `components/add-guide/index`，不增加页面路由。运行时分别检查 `add-guide` 的 `home` 和 `points` 权限。未获准时只收起组件，保留宿主页面。登录、微信添加状态和发放规则见[积分说明](../../miniprogram/README.md#添加到我的小程序赠积分)。

首页的分享卡片和规则弹窗由 [`account.shareRewards`](../../backend/internal/miniadmin/pilots/account.shareRewards.json) 内嵌模板统一发布。组件 `components/share-rewards/index` 校验 `share-rewards` 的 `home` 权限。卡片与弹窗共用分享动作，模板可调整短文案、奖励表与成功条件的顺序以及提示。微信分享、主题动效、邀请归属和[积分发放](../../miniprogram/README.md#首页分享领积分)由本地及服务端负责。

## 好友与消息

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/friends/index/index` | [`friends.index`](../../backend/internal/miniadmin/pilots/friends.index.json) | 消息、通讯录与群聊 | 会话同步、好友申请、搜索和隐私设置 |
| `packages/friends/person/index` | [`friends.person`](../../backend/internal/miniadmin/pilots/friends.person.json) | 资料与共同记录 | 备注、分组、好友关系和对战邀请 |
| `packages/friends/chat/index` | [`friends.chat`](../../backend/internal/miniadmin/pilots/friends.chat.json) | 会话信息与输入区 | 收发、撤回、表情与群互动 |
| `packages/friends/group/index` | [`friends.group`](../../backend/internal/miniadmin/pilots/friends.group.json) | 群资料与成员 | 建群、邀请、入群校验和管理权限 |
| `packages/friends/share/index` | [`friends.share`](../../backend/internal/miniadmin/pilots/friends.share.json) | 邀请与选择会话 | 关联业务校验及逐个发送结果 |

## 主包 · 基础与反馈

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `pages/index/index` | 原生 Tab | 首页。分区标题、工具组、推荐卡排序 | panel 活跃状态、常用工具偏好、恢复房间和弹层 |
| `pages/discover/index` | 原生 Tab | 发现 Tab。分类区块、搜索提示、工具卡 | 搜索匹配、最近使用、入口过滤和订阅回收 |
| `pages/profile/index` | 原生 Tab | 我的。菜单分组、记录区卡片和空态 | 账号切换、头像、未读刷新、工作台权限和跳转 |
| `pages/profile-settings/index` | [`account.profile`](../../backend/internal/miniadmin/pilots/account.profile.json) | 资料。信息行、输入提示 | 微信头像选择、上传、昵称校验、退出清理 |
| `pages/interaction-settings/index` | [`account.preferences`](../../backend/internal/miniadmin/pilots/account.preferences.json) | 交互偏好。选项说明和分组 | 主题入口、动效预览、震动和本机偏好写入 |
| `pages/theme-settings/index` | [`account.theme`](../../backend/internal/miniadmin/pilots/account.theme.json) | 外观主题。预览与选项说明 | 系列分组、权限、预览和本机应用 |
| `packages/points/index` | [`account.points`](../../backend/internal/miniadmin/pilots/account.points.json) | 积分中心。签到、商城与最近明细 | 登录校验、积分流水、主题授权和虚拟支付 |
| `pages/auth/index` | [`account.login`](../../backend/internal/miniadmin/pilots/account.login.json) | 登录注册。仅复用品牌区和说明 | 微信登录、密码、协议勾选、会话建立、返回目标校验 |
| `pages/legal/index` | [`account.legal`](../../backend/internal/miniadmin/pilots/account.legal.json) | 协议和隐私。标题、章节、段落 | 按 type 选文档、版本留档、已确认内容及离线副本，单独审核文案 |
| `pages/feedback/index` | [`feedback.create`](../../backend/internal/miniadmin/pilots/feedback.create.json) | 提交反馈。说明、表单布局、成功区 | 草稿恢复、截图权限与上传、提交校验、防重 |
| `pages/feedback/history/index` | [`feedback.history`](../../backend/internal/miniadmin/pilots/feedback.history.json) | 我的反馈。标题、未读数、列表、空态、分页 | 账号隔离、请求竞态、重试、刷新和打开详情 |
| `pages/feedback/detail/index` | [`feedback.detail`](../../backend/internal/miniadmin/pilots/feedback.detail.json) | 反馈详情。状态、正文、附件入口和回复区 | 详情归属、已读回执、私有截图下载预览 |

## 主包 · 记分

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `pages/score/mahjong/index` | [`score.mahjong`](../../backend/internal/miniadmin/pilots/score.mahjong.json) | 麻将创建。说明、字段排布、加入区外观 | 共用 score-entry-base、密码、扫码、邀请和创建 |
| `pages/score/general/index` | [`score.general`](../../backend/internal/miniadmin/pilots/score.general.json) | 通用创建。复用上面的表单区 | generic 参数、人数规则、游客身份与提交 |
| `pages/score/room/index` | [`score.room`](../../backend/internal/miniadmin/pilots/score.room.json) | 麻将／通用房间。可复用说明卡 | 分享分流、实时连接、多人给分、长按、结算与重连 |
| `pages/score/mahjong-handover/index` | [`score.handover`](../../backend/internal/miniadmin/pilots/score.handover.json) | 接手邀请。只复用提示样式 | 邀请凭证、参与者切换、过期处理与重定向 |
| `pages/score/poker/index` | [`score.poker`](../../backend/internal/miniadmin/pilots/score.poker.json) | 炸金花创建。说明、预设卡和字段组 | 规则值、参数构造、扫码、校验和建房 |
| `pages/score/poker-room/index` | [`score.pokerRoom`](../../backend/internal/miniadmin/pilots/score.pokerRoom.json) | 炸金花房间。复用结果展示组件 | 动态座位、轮次、同步、撤销和结算状态 |

## 还有几天分包

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/days-left/index` | [`days.index`](../../backend/internal/miniadmin/pilots/days.index.json) | 概览。置顶日子、列表和筛选 | 记录同步、排序、日期换算和订阅消息跳转 |
| `packages/days-left/editor` | [`days.editor`](../../backend/internal/miniadmin/pilots/days.editor.json) | 新建与编辑。类型、日期、提醒和更多设置 | 农历与公历校验、年度重复、授权和保存 |
| `packages/days-left/detail` | [`days.detail`](../../backend/internal/miniadmin/pilots/days.detail.json) | 详情。天数、字段、处理记录和操作 | 查找记录、订阅提醒与状态更新 |
| `packages/days-left/calendar` | [`days.calendar`](../../backend/internal/miniadmin/pilots/days.calendar.json) | 日历。月份、每日记录与操作 | 月份切换、日期计算与筛选 |

## 人情簿分包

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/gift-ledger/index` | [`ledger.overview`](../../backend/internal/miniadmin/pilots/ledger.overview.json) | 总览。统计卡、联系人行、流水分组 | 账本会话、金额遮蔽、筛选聚合、CSV 导出分享 |
| `packages/gift-ledger/editor` | [`ledger.entry`](../../backend/internal/miniadmin/pilots/ledger.entry.json) | 记一笔。字段组和原因选项布局 | 金额精度、历史参考、联系人联动、离页保护和提交 |
| `packages/gift-ledger/person` | [`ledger.person`](../../backend/internal/miniadmin/pilots/ledger.person.json) | 个人往来。汇总、年度时间线、操作区 | history 计算、隐藏金额投影、触底加载和回礼预填 |
| `packages/gift-ledger/detail` | [`ledger.detail`](../../backend/internal/miniadmin/pilots/ledger.detail.json) | 单笔详情。字段、备注与操作栏 | 记录查找、删除确认与提交、联系人返回栈 |
| `packages/gift-ledger/contacts` | [`ledger.contacts`](../../backend/internal/miniadmin/pilots/ledger.contacts.json) | 选择联系人。搜索、列表和空态 | 分段加载、EventChannel 回传、新增后的返回层数 |
| `packages/gift-ledger/contact` | [`ledger.contact`](../../backend/internal/miniadmin/pilots/ledger.contact.json) | 联系人编辑。姓名、关系、备注表单 | 现有记录预填、脏数据保护、校验、保存和回传 |

账本使用 [session.js](../../miniprogram/packages/gift-ledger/session.js) 在页面栈里传递内存状态。保留分包页面及原返回链，模板只接收经过遮蔽的投影，不能将整个 ledger 对象写入缓存或 setData。

## 好友组局分包

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/meetups/list/index` | [`meetups.list`](../../backend/internal/miniadmin/pilots/meetups.list.json) | 组局列表。横幅、筛选、活动卡、空态和操作栏 | 登录、列表归属、display 映射、候补状态、主题生命周期 |
| `packages/meetups/detail/index` | [`meetups.detail`](../../backend/internal/miniadmin/pilots/meetups.detail.json) | 邀约详情。时间地点、成员卡和提示 | 邀请分享、报名候补、取消权限、名单核对和开局 |
| `packages/meetups/create/index` | [`meetups.create`](../../backend/internal/miniadmin/pilots/meetups.create.json) | 发起组局。表单顺序和提示 | 类型和容量联动、中国时区、未来时间校验、requestId 防重 |

## 管理分包

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/admin/workbench/index` | [`admin.workbench`](../../backend/internal/miniadmin/pilots/admin.workbench.json) | 工作台。摘要和已授权模块排序 | adminPage、权限过滤、角标和固定管理导航 |
| `packages/admin/props/index` | [`admin.props`](../../backend/internal/miniadmin/pilots/admin.props.json) | 互动道具。当前配置与选择区块 | props.manage 校验、选择与保存 |
| `packages/admin/xpay/index` | [`admin.xpay`](../../backend/internal/miniadmin/pilots/admin.xpay.json) | 微信虚拟支付。凭据、推送与商品区块 | 管理权限、凭据校验和保存 |
| `packages/admin/templates/index` | [`admin.templates`](../../backend/internal/miniadmin/pilots/admin.templates.json) | 页面模板。源码、预览、对比和版本 | 原生管理入口、授权、冲突校验和发布确认 |
| `packages/admin/users/index` | [`admin.users`](../../backend/internal/miniadmin/pilots/admin.users.json) | 用户列表。搜索、角色筛选、行与加载更多 | users.read 校验、查询、脱敏和详情跳转 |
| `packages/admin/points-batch/index` | [`admin.pointsBatch`](../../backend/internal/miniadmin/pilots/admin.pointsBatch.json) | 批量给分。预计发放与每人发放区块 | users.points 校验、范围核对、重复提醒、到账回执与历史记录 |
| `packages/admin/user/index` | [`admin.user`](../../backend/internal/miniadmin/pilots/admin.user.json) | 用户详情。复用只读资料行 | 身份变更、原因、受保护账号和变更记录 |
| `packages/admin/feedback/index` | [`admin.feedback`](../../backend/internal/miniadmin/pilots/admin.feedback.json) | 管理反馈列表。筛选、搜索和记录行 | feedback.manage、查询范围与详情路由 |
| `packages/admin/feedback-detail/index` | [`admin.feedbackDetail`](../../backend/internal/miniadmin/pilots/admin.feedbackDetail.json) | 反馈处理。正文、图片入口和回复布局 | 私有截图、处理状态流转、管理员回复与确认 |
| `packages/admin/features/index` | [`admin.features`](../../backend/internal/miniadmin/pilots/admin.features.json) | 入口管理。列表、分类与摘要 | 开关确认、权限、版本冲突和保存 |
| `packages/admin/feature/index` | [`admin.feature`](../../backend/internal/miniadmin/pilots/admin.feature.json) | 入口配置。复用设置行 | 可见位置、人群、维护、草稿和发布，保留独立恢复入口 |
| `packages/admin/theme/index` | [`admin.theme`](../../backend/internal/miniadmin/pilots/admin.theme.json) | 主题管理。复用主题样例 | 本地主题兼容、预览、版本和发布确认 |
| `packages/admin/themes/index` | [`admin.themes`](../../backend/internal/miniadmin/pilots/admin.themes.json) | 主题管理。配置、主题列表和发布记录标题 | 主题配置与发布权限 |
| `packages/admin/grants/index` | [`admin.grants`](../../backend/internal/miniadmin/pilots/admin.grants.json) | 管理员授权。复用审计记录行 | 所有者校验、授权、撤销、权限变更与审计 |

管理页的模板只能由小程序负责人编辑、发布与恢复。每次访问由服务端校验工作台权限后返回会话和模板。无法确认时隐藏管理内容，允许重试。

## 表情包、笔记本和发现分包

| 完整路由 | 模板标识 | 页面与区块 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/meme/library/index` | [`meme.library`](../../backend/internal/miniadmin/pilots/meme.library.json) | 图库。分类栏、榜单标题、筛选和空态 | 图片网格、动图性能、分页、搜索、收藏合并与分享 |
| `packages/meme/detail/index` | [`meme.detail`](../../backend/internal/miniadmin/pilots/meme.detail.json) | 表情详情。元信息、推荐和操作区排布 | 预览、收藏同步、保存权限、分享与配字跳转 |
| `packages/meme/caption/index` | [`meme.caption`](../../backend/internal/miniadmin/pilots/meme.caption.json) | 表情配字。复用样式选项 | Canvas 测量排版、字体适配、导出、保存和分享 |
| `packages/notebook/index/index` | [`notes.home`](../../backend/internal/miniadmin/pilots/notes.home.json) | 笔记首页。摘要、分类、筛选与空态 | 加密状态、笔记列表投影、密码弹层与刷新 |
| `packages/notebook/editor/index` | [`notes.editor`](../../backend/internal/miniadmin/pilots/notes.editor.json) | 编辑笔记。复用静态帮助 | 键盘、光标、自动保存、恢复、录音、附件与加密 |
| `packages/notebook/detail/index` | [`notes.detail`](../../backend/internal/miniadmin/pilots/notes.detail.json) | 笔记详情。非敏感元信息和工具栏布置 | 解锁、正文、私有媒体、清单写入与分享限制 |
| `packages/notebook/search/index` | [`notes.search`](../../backend/internal/miniadmin/pilots/notes.search.json) | 笔记搜索。筛选条、结果摘要和空态 | 查询防抖、范围联动、加密过滤和结果时序 |
| `packages/notebook/books/index` | [`notes.books`](../../backend/internal/miniadmin/pilots/notes.books.json) | 笔记本管理。列表和颜色选项区 | 键盘避让、创建、重命名与删除确认 |
| `packages/discover/index/index` | [`tools.directory`](../../backend/internal/miniadmin/pilots/tools.directory.json) | 分包工具目录。标题、工具卡、分组和顺序 | 主题订阅、入口策略、节假日数据和登录路由。先核实实际入口流量 |
| `packages/discover/holidays/index` | [`tools.holidays`](../../backend/internal/miniadmin/pilots/tools.holidays.json) | 节假日。年份摘要、假日卡、来源与说明 | 日历计算、调休筛选、跨日刷新、倒计时动效、复制与分享 |
| `packages/discover/party/index` | [`tools.party`](../../backend/internal/miniadmin/pilots/tools.party.json) | 聚会决定器。模式和活动区块 | 加速度监听、转盘测量、随机结果、动画与资源释放 |
| `packages/fishing/index` | [`game.fishing`](../../backend/internal/miniadmin/pilots/game.fishing.json) | 悠闲钓鱼。玩法提示、标签栏、抛竿和收线、音量与钓获文案 | 钓场和鱼种、渔具效果、手势判定、图鉴进度与声音播放 |
| `packages/paws/index` | [`game.paws`](../../backend/internal/miniadmin/pilots/game.paws.json) | 喵喵下楼。开始页、标签栏、移动提示、声音与结算按钮 | 十个场景、百层挑战、道具与装扮、成绩记录、配乐与音效播放 |
| `packages/panda/index` | [`game.panda`](../../backend/internal/miniadmin/pilots/game.panda.json) | 熊猫咚咚。开始页、坐击与连击提示、暂停、声音设置和结算按钮 | 连续攀爬、换竹与下滑、碰撞判定、计分、最高分保存与音频播放 |
| `packages/listening/index` | [`media.listening`](../../backend/internal/miniadmin/pilots/media.listening.json) | 听书。发现和目录标题 | 书架、播放与进度 |
| `packages/cinema/index` | [`media.cinema`](../../backend/internal/miniadmin/pilots/media.cinema.json) | 影视。收藏和选集标题 | 内容检索、选集和播放 |
| `packages/shorts/index` | [`media.shorts`](../../backend/internal/miniadmin/pilots/media.shorts.json) | 短剧。剧场和选集标题 | 刷剧、选集和连播 |
| `packages/zombie/game/index` | [`game.zombie`](../../backend/internal/miniadmin/pilots/game.zombie.json) | 僵尸大作战。大厅、组队、出击和结算文案 | 角色配装、地图探索、战斗、好友邀请、双人同步和重连 |
| `packages/gomoku/table/index` | [`game.gomoku`](../../backend/internal/miniadmin/pilots/game.gomoku.json) | 五子棋。模式、开局、等待、对局操作和复盘文案 | 选位和落子、胜负、计时、人机、好友房同步和分享 |
| `packages/xiangqi/table/index` | [`game.xiangqi`](../../backend/internal/miniadmin/pilots/game.xiangqi.json) | 中国象棋。大厅、模式、开局、等待、对局提示、操作与结算文案 | 棋规、人机、房间同步、计时、分享、扫码、战绩与复盘 |
| `packages/three-card/table/index` | [`game.threeCard`](../../backend/internal/miniadmin/pilots/game.threeCard.json) | 好友对战。建房、等待、牌桌、操作与结算文案 | 联机同步、座位权限、发牌、计时、表决、分享和战报 |
| `pages/game-history/index` | [`score.history`](../../backend/internal/miniadmin/pilots/score.history.json) | 最近战绩。页面标题、牌局统计与记录文案、分页 | 分类与时间筛选、牌局图表与详情、游戏胜负统计、棋局复盘与德州总账 |
| `packages/three-card/holdem/index` | [`game.holdem`](../../backend/internal/miniadmin/pilots/game.holdem.json) | 德州扑克。介绍、建房、等待室、牌桌、操作与结算文案 | 入口权限、联机、发牌、下注、语音、聊天、续局与逐手记分 |
| `packages/three-card/sichuan/index` | [`game.sichuan`](../../backend/internal/miniadmin/pilots/game.sichuan.json) | 四川麻将。介绍、建房、等待室、余牌与记录、换三张、定缺、出牌、碰杠胡、结算与分享文案 | 入口权限、联机、发牌、行牌与计分规则、续局及积分赛 |
| `packages/three-card/sangong/index` | [`game.sangong`](../../backend/internal/miniadmin/pilots/game.sangong.json) | 比三公。介绍、建房和加入、等待、牌桌、押注和亮牌、结算分享文案 | 入口权限、发牌、押注封顶、牌型大小、坐庄方式、互动与续局 |
