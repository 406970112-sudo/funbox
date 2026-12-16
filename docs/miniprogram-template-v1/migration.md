# FunBox 小程序逐页迁移清单

[返回技术方案](README.md) · 2026-12-16 工作区快照。以 [app.json](../../miniprogram/app.json) 的主包和分包注册为准，包括当前未提交的办酒速记、表情配字。统计的是路由，通用和麻将共用的房间只算一次，三个 Tab 按各自的 panel 分析。没有把 Expo 页面、弹窗、没有注册的页面计入。

**读表方式**　A 表示模板能承接主要视图，保留很薄的页面外壳和本地业务适配器。B 表示保留原生页，只把明确划定的区块交给模板。C 表示保留原生页面，优先复用组件或静态文案。分级衡量技术适配性，不代表上线资格、优先级或已完成迁移。A 也需要一次性开发，表单、管理列表等要等对应组件可用。

## 主包 · 基础与反馈

| 完整路由 | 建议 | 页面与可编辑部分 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `pages/index/index` | B | 首页。分区标题、工具组、推荐卡排序 | panel 活跃状态、常用工具偏好、扫码加入、恢复房间和弹层 |
| `pages/discover/index` | B | 发现 Tab。分类区块、搜索提示、工具卡 | 搜索匹配、最近使用、入口过滤和订阅回收 |
| `pages/profile/index` | B | 我的。菜单分组、记录区卡片和空态 | 账号切换、头像、未读刷新、工作台权限和跳转 |
| `pages/profile-settings/index` | B | 资料。信息行、输入提示 | 微信头像选择、上传、昵称校验、退出清理 |
| `pages/interaction-settings/index` | B | 交互偏好。选项说明和分组 | 主题监听、动效预览、震动和本机偏好写入 |
| `pages/game-history/index` | B | 牌局记录。统计摘要、记录行和分页 | 图表测量与选点、区间计算、房间恢复路由 |
| `pages/auth/index` | C | 登录注册。仅复用品牌区和说明 | 微信登录、密码、协议勾选、会话建立、返回目标校验 |
| `pages/legal/index` | A | 协议和隐私。标题、章节、段落 | 按 type 选文档、版本留档、已确认内容及离线副本，单独审核文案 |
| `pages/feedback/index` | B | 提交反馈。说明、表单布局、成功区 | 草稿恢复、截图权限与上传、提交校验、防重 |
| `pages/feedback/history/index` | A | 我的反馈（已接入试点）。标题、未读数、列表、空态、分页 | 账号隔离、请求竞态、重试、刷新和打开详情。首批试点 |
| `pages/feedback/detail/index` | A | 反馈详情。状态、正文、附件入口和回复区 | 详情归属、已读回执、私有截图下载预览 |

## 主包 · 记分

| 完整路由 | 建议 | 页面与可编辑部分 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `pages/score/mahjong/index` | B | 麻将创建。说明、字段排布、加入区外观 | 共用 score-entry-base、密码、扫码、邀请和创建 |
| `pages/score/general/index` | B | 通用创建。复用上面的表单区 | generic 参数、人数规则、游客身份与提交 |
| `pages/score/room/index` | C | 麻将／通用房间。可复用说明卡 | 分享分流、实时连接、多人给分、长按、结算与重连 |
| `pages/score/mahjong-handover/index` | C | 接手邀请。只复用提示样式 | 邀请凭证、参与者切换、过期处理与重定向 |
| `pages/score/poker/index` | B | 炸金花创建。说明、预设卡和字段组 | 规则值、参数构造、扫码、校验和建房 |
| `pages/score/poker-room/index` | C | 炸金花房间。复用结果展示组件 | 动态座位、轮次、同步、撤销和结算状态 |

## 人情簿分包

| 完整路由 | 建议 | 页面与可编辑部分 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/gift-ledger/index` | B | 总览。统计卡、联系人行、流水分组 | 账本会话、金额遮蔽、筛选聚合、CSV 导出分享 |
| `packages/gift-ledger/editor` | B | 记一笔。字段组和原因选项布局 | 金额精度、历史参考、联系人联动、离页保护和提交 |
| `packages/gift-ledger/person` | A | 个人往来。汇总、年度时间线、操作区 | history 计算、隐藏金额投影、触底加载和回礼预填 |
| `packages/gift-ledger/detail` | A | 单笔详情。字段、备注与操作栏 | 记录查找、删除确认与提交、联系人返回栈 |
| `packages/gift-ledger/contacts` | A | 选择联系人。搜索、列表和空态 | 分段加载、EventChannel 回传、新增后的返回层数 |
| `packages/gift-ledger/contact` | A | 联系人编辑。姓名、关系、备注表单 | 现有记录预填、脏数据保护、校验、保存和回传 |
| `packages/gift-ledger/banquet` | C | 办酒速记。只复用快捷金额与提示组件 | 连续录入、焦点切换、同名联想、保存下一笔和防重 |

账本使用 [session.js](../../miniprogram/packages/gift-ledger/session.js) 在页面栈里传递内存状态。保留分包页面及原返回链，模板只接收经过遮蔽的投影，不能将整个 ledger 对象写入缓存或 setData。

## 好友组局分包

| 完整路由 | 建议 | 页面与可编辑部分 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/meetups/list/index` | A | 组局列表（已接入试点）。横幅、筛选、活动卡、空态和操作栏 | 登录、列表归属、display 映射、候补状态、主题生命周期 |
| `packages/meetups/detail/index` | B | 邀约详情。时间地点、成员卡和提示 | 邀请分享、报名候补、取消权限、名单核对和开局 |
| `packages/meetups/create/index` | B | 发起组局。表单顺序和提示 | 类型和容量联动、中国时区、未来时间校验、requestId 防重 |

## 管理分包

| 完整路由 | 建议 | 页面与可编辑部分 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/admin/workbench/index` | B | 工作台。摘要和已授权模块排序 | adminPage、权限过滤、角标和固定管理导航 |
| `packages/admin/templates/index` | C | 页面模板。源码、预览、对比和版本 | 原生管理入口、授权、冲突校验和发布确认 |
| `packages/admin/users/index` | A | 用户列表。搜索、角色筛选、行与加载更多 | users.read 校验、查询、脱敏和详情跳转 |
| `packages/admin/user/index` | C | 用户详情。复用只读资料行 | 身份变更、原因、受保护账号和变更记录 |
| `packages/admin/feedback/index` | A | 管理反馈列表。筛选、搜索和记录行 | feedback.manage、查询范围与详情路由 |
| `packages/admin/feedback-detail/index` | B | 反馈处理。正文、图片入口和回复布局 | 私有截图、处理状态流转、管理员回复与确认 |
| `packages/admin/features/index` | B | 入口管理。列表、分类与摘要 | 开关确认、权限、版本冲突和保存 |
| `packages/admin/feature/index` | C | 入口配置。复用设置行 | 可见位置、人群、维护、草稿和发布，保留独立恢复入口 |
| `packages/admin/theme/index` | C | 主题管理。复用主题样例 | 本地主题兼容、预览、版本和发布确认 |
| `packages/admin/grants/index` | C | 管理员授权。复用审计记录行 | 所有者校验、授权、撤销、权限变更与审计 |

管理端与用户端要有独立的组件和动作清单。即使是 A 级管理页，也建议仅复用本地模板，先不开放远程配置。模板服务故障时管理员仍应能回滚。

## 表情包、笔记本和发现分包

| 完整路由 | 建议 | 页面与可编辑部分 | 继续由本地代码或服务端负责 |
|---|---|---|---|
| `packages/meme/library/index` | B | 图库。分类栏、榜单标题、筛选和空态 | 图片网格、动图性能、分页、搜索、收藏合并与分享 |
| `packages/meme/detail/index` | B | 表情详情。元信息、推荐和操作区排布 | 预览、收藏同步、保存权限、分享与配字跳转 |
| `packages/meme/caption/index` | C | 表情配字。复用样式选项 | Canvas 测量排版、字体适配、导出、保存和分享 |
| `packages/notebook/index/index` | B | 笔记首页。摘要、分类、筛选与空态 | 加密状态、笔记列表投影、密码弹层与刷新 |
| `packages/notebook/editor/index` | C | 编辑笔记。复用静态帮助 | 键盘、光标、自动保存、恢复、录音、附件与加密 |
| `packages/notebook/detail/index` | B | 笔记详情。非敏感元信息和工具栏布置 | 解锁、正文、私有媒体、清单写入与分享限制 |
| `packages/notebook/search/index` | B | 笔记搜索。筛选条、结果摘要和空态 | 查询防抖、范围联动、加密过滤和结果时序 |
| `packages/notebook/books/index` | B | 笔记本管理。列表和颜色选项区 | 键盘避让、创建、重命名与删除确认 |
| `packages/discover/index/index` | A | 分包工具目录。标题、工具卡、分组和顺序 | 主题订阅、入口策略、节假日数据和登录路由。先核实实际入口流量 |
| `packages/discover/holidays/index` | B | 节假日。年份摘要、假日卡、来源与说明 | 日历计算、调休筛选、跨日刷新、倒计时动效、复制与分享 |
| `packages/discover/party/index` | C | 聚会决定器。可单独抽预设文案 | 加速度监听、转盘测量、随机结果、动画与资源释放 |

## 如何排期

1. **先迁移我的反馈**。老页面和新模板使用同一份状态，同一套接口。用历史分页和登录切换检验 SDK 的实际成本。
2. **再验证第二个业务**。用组局列表检验列表卡能否跨分包复用。若卡片差异大，增加本地活动卡组件，不在通用列表堆积条件。随后迁移反馈详情。
3. **保留业务边界**。人情簿先做联系人列表再做编辑。三个 Tab 先改一个菜单区。没有复用收益的 C 级页保持现状。协议文本与管理页独立评审，避免用普通运营模板修改关键内容。
