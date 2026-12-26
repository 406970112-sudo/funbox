# 页面模板使用说明

网页后台的「页面模板」和小程序「我的 → 管理工作台 → 页面模板」共用同一份草稿、封面和发布记录。网页路径为 `/admin/templates`。历史记录按页面独立编号。[逐页对照表](migration.md)给出了每一页的标识、默认 JSON 和本地职责。

## 本次范围

首页、我的、发现三个 Tab 保持原生。首页继续牌局、发现最近使用的跳转会携带入口来源。独立的「发现更多」属于分包，也使用模板。

首页和积分中心共用内嵌模板 `account.addGuide`，单独列在「账号与设置」下，不占路由。可编辑访客、已登录、添加步骤三种状态的短文案。奖励金额、限领次数和微信状态检查由程序控制。

首页的分享卡片和规则弹窗共用内嵌模板 `account.shareRewards`。负责人可在「账号与设置」修改文案、交换成功条件与奖励表的顺序，或在弹窗中插入提示。两处分享按钮共用一个区块。积分奖励和成功判定由服务端控制。「入口管理 → 其他 → 分享领积分」控制首页展示及邀请人的发分资格，详见[分享领积分](../../miniprogram/README.md#首页分享领积分)。

| 分组 | 路由数 | 编辑示例 |
|---|---:|---|
| 账号与设置 | 6 | 登录欢迎区、协议标题与编号、个人资料、交互偏好、主题和积分中心 |
| 反馈 | 3 | 提交说明、历史列表、回复与提交内容的先后顺序 |
| 记分 | 7 | 最近战绩、三类开局页、房间、接手确认页 |
| 人情簿 | 6 | 概览、记账字段、联系人、往来与详情 |
| 好友组局 | 3 | 列表、报名与候补、创建表单 |
| 管理工作台 | 14 | 工作台模块、模板编辑器、筛选与权限说明 |
| 表情包 | 3 | 图库、详情和配字工具 |
| 笔记本 | 5 | 笔记列表、编辑、正文、搜索和笔记本管理 |
| 实用工具 | 3 | 发现更多、节假日、聚会决定器 |
| 好友对战 | 7 | 游戏标题、开局与对战提示 |
| 趣味娱乐 | 6 | 熊猫咚咚、喵喵下楼和悠闲钓鱼的操作提示、声音与结算文案，以及听书、影视和短剧的栏目标题 |

模板只改变本地已注册的展示内容和交互绑定。登录授权、协议正文、记账提交、实时同步、加密、媒体导出和敏感确认继续由原生代码及服务端控制。发布前仍应确认实际服务与申报类目相符。

## 第一次使用

1. 先更新 Go 服务。打开用户库时自动建表，并为 63 个页面和 2 个内嵌组件分别写入内置 V1 和初始发布 R1。重复启动保留已有版本。发布网页后台和包含渲染器的微信小程序代码时，使用相同的后端环境。
2. 小程序负责人可直接操作，也可以在「管理员授权」分别分配 `templates.edit` 和 `templates.publish`。两者均可看授权范围内的历史及图片。账号与设置、管理工作台共 22 个模板只允许负责人管理模板，普通用户照常按业务权限访问已发布页面。网页端沿用网站管理员身份校验，还需具有相应小程序权限。已有的入口管理权限不会自动获得发布权限。首次设置负责人见 [工作台说明](../../miniprogram/README.md)。
3. 在网页点击当前页面名，按业务组、名称或标识查找。微信端点击顶部选择器切换页面。选好页面后直接编辑标签。建议先在标题区块之后加入 `<notice>处理结果会在这里更新</notice>`。首尾区块之间最多插入三条提示。将 `density` 改成 `compact` 可缩小卡片间距。两个列表可以切换示例与空态，其余模板即时展示区块顺序、文字、开关、样式和事件名。预览不请求真实业务数据或执行动作。语法错误会显示行列并禁用保存。网页端还可查看编译后的 JSON。
4. 支持封面的页面在编辑器显示上传按钮。上传一张不超过 256 KiB 的 PNG、JPEG 或 WebP 图片。边长不超过 4096 像素，总像素不超过 800 万。服务端先解码校验，再按页面和 SHA-256 去重。保存草稿时锁定封面摘要。更换或移除封面也会产生新版本。
5. 填写版本说明并保存草稿。后台保存编译通过的 JSON，从 JSON 还原编辑标签。空白排版不单独保存。用户只能读到已发布版本。遇到 409 冲突，保留自己的源码，重新加载最新版本后合并变化。
6. 在版本记录里选择要预览的版本，点击「与此版对比」可更换比较基准。发布前切回线上基准，复核实际差异，点击「复核并发布」。只有最新、已保存、尚未发布的草稿可发布。已打开的页面通常在重新进入时使用新版本。分享领积分模板发布后，已连接的首页会收起规则弹窗，复查入口权限并获取新版本。
7. 需要回滚时选中历史版本，点「恢复为新草稿」，检查原文和原封面后再发布。恢复保留原修订及发布记录。恢复相同内容会复用最新修订。页面开关、人群与维护设置独立于版本，回滚不会重新打开已关闭的入口。

## 编辑和事件示例

在「好友组局 → 发起组局」中可以将下面的标签放在表单前面，也可以放在表单之后。点击类型按钮时，渲染器校验页面、区块和事件名，随后调用当前页面内置的 `choose`，用该按钮的 `data-kind` 更新选择。模板不能改写方法体。

```xml
<category density="compact" tone="accent" title="选择活动类型" bindtap="choose" />
<notice>记得提前确认活动时间</notice>
```

- `tone` 支持 `plain` 和 `accent`。有 `show-block` 的区块才允许隐藏。一般文字字段上限 120 字，提示上限 240 字。每页最多三条提示，放在两个注册区块之间。
- 编辑器列出的可移动区块只能在各自预留的位置之间互换。其余区块和本地动作必须保留，修改前后顺序可在差异面板中复核。
- 发布和恢复按页面独立进行。此次所有路由一次接入，无需逐页开启迁移开关。

## 运行机制

- [入口控制](../../miniprogram/utils/template-page.js) 在进入或返回受控页面时验权。站内跳转可在点击时发起请求，同时加载分包。请求只交给来源页、账号、目标页和入口位置均匹配的那一次跳转，最迟 3 秒失效。分享直达、历史记录和登录回跳独立检查。下拉刷新和前台每 30 秒复查权限。
- [宿主](../../miniprogram/utils/template-host.js) 通过检查后才启动业务。41 个业务页面和 14 个管理页面使用合并接口，管理页同时取得工作台会话。记分房间按创建、加入、继续、战绩或组局来源校验。另有 8 个页面沿用原访问条件，没有独立入口开关。添加引导、分享领积分这两个内嵌组件都与宿主共用实时入口查询，放行后再加载自己的模板。
- [运行时](../../miniprogram/utils/template-runtime.js) 可携带已校验模板的版本号。服务端先确认权限，再选择兼容发布。相同版本省略布局和封面，客户端收到确认才复用内存布局。变更版本重新校验结构、动作与封面摘要。私有业务数据不进入布局缓存。受控页面和管理页无法确认权限或模板时不渲染业务，只有无独立入口的直接页面保留模板故障时的内置布局。列表接口另行鉴权。
- [入口通知](../../miniprogram/utils/entry-events.js) 在前台共用一个连接。后台成功修改入口后，当前服务进程通知客户端隐藏相关入口和页面并重新验权。业务入口关闭、位置不符或账号不在开放范围时，静默返回首页。维护或网络异常时显示相应提示。连接重建时复查，推送丢失或请求落到其他服务实例时由定期复核兜底。
- 已通过入口检查、仍在同一账号下进行的游戏有一条例外。入口关闭、隐藏、维护或暂时无法确认时保留当前对局和结算页，暂停开新局。玩家退出后按最新入口状态处理。后端校验原有席位和对局状态，续局倒计时到期前也检查入口。换号、登录失效和明确收回账号访问资格仍立即处理。
- 发布时先更新 Go 服务和反向代理，确认 `/api/v1/miniprogram/page-entry/{key}` 可用、`wss://www.xwhub.cn/api/v1/miniprogram/feature-events` 能升级连接，再发布小程序。旧版模板和入口查询接口继续保留。回退到不支持合并接口的服务端会使新版受控页面无法打开。
- [编辑器](../../miniprogram/packages/admin/utils/template-studio.js) 在网页和小程序管理分包共用[编译器](../../miniprogram/packages/admin/utils/template-compiler.js)与[校验器](../../miniprogram/utils/template-contract.js)。用户侧只有本地组件、绑定和业务动作。模板不能传脚本、任意 URL、网络接口或路由。反馈支持查看本人记录和翻页，组局支持本地筛选、查看列表中的活动和发起组局。
- [存储](../../backend/internal/miniadmin/templates.go) 使用三张 SQLite 表。资源按页面和摘要固定。修订记录 JSON、封面摘要、作者、时间、说明和恢复来源。发布记录锁定具体修订、发布人和最低协议。协议 1 支持基础区块，协议 2 支持封面和提示，协议 3 使用具名业务区块。旧客户端读取最近的兼容发布。发布按单页执行，当前没有跨页联合发布或自动删除历史资源。

## 接口

[Go 路由](../../backend/internal/httpapi/mini_template_handlers.go) 统一使用前缀 `/api/v1`。涉及用户的请求使用原有会话。管理操作始终需要工作台授权。

| 方法与路径 | 关键字段 |
|---|---|
| `GET /mini-admin/session` | 负责人标识与权限列表 |
| `GET /mini-admin/templates/{key}/revisions` | 修订和发布记录，最新在前 |
| `POST /mini-admin/template-assets/{key}/versions` | 传 `data` 图片 Data URL，返回 `digest` |
| `GET /mini-admin/template-assets/{key}/{digest}` | 指定页面的历史封面 |
| `PUT /mini-admin/templates/{key}/draft` | `baseRevision, spec, cover, note` |
| `POST /mini-admin/templates/{key}/restore` | `baseRevision, sourceRevision, reason` |
| `POST /mini-admin/template-releases` | `pageKey, revision, baseReleaseId` |
| `GET /miniprogram/page-entry/{key}` | `placement, contract, knownRevision?`，允许时返回 `access=visible`、入口配置或管理会话及兼容发布，拒绝时不返回模板 |
| `WS /miniprogram/feature-events` | `ready`、`features-changed`，只发送变更通知 |
| `GET /miniprogram/features` | 实时开关、位置、人群、维护状态和访问者角色 |
| `GET /miniprogram/templates/{key}` | `placement, contract, knownRevision?`，返回兼容版本和布局，或 `unchanged` |
| `GET /miniprogram/templates/{key}/items` | 当前账号的列表。传 `placement`，反馈另传 `limit, offset` |

## 新增页面与验收

1. 现有标签支持的变更直接编辑模板。新增路由先在 `miniprogram/app.json` 注册，再向[页面清单](../../backend/internal/miniadmin/template-pages.json)添加唯一 key、路由、名称、分组、位置和对应的真实权限策略。
2. 在 [Go 内置模板](../../backend/internal/miniadmin/pilots) 添加同名 JSON。每个区块有唯一 type，明确可选字段和固定的本地动作。用 `node scripts/sync-mini-templates.cjs` 生成包内清单和默认模板。两个编辑器共用这份清单。
3. JS 使用 `Page(withTemplate(key, controller))`，管理页传 `adminPage({ templateKey: key, ... })`。WXML 引入模板状态，按 `tpl.layout` 遍历已编译区块。可参考[发起组局](../../miniprogram/packages/meetups/create/index.wxml)和[对应控制器](../../miniprogram/packages/meetups/create/index.js)。新动作必须在本地实现并通过校验，新增业务需补齐后端鉴权与测试。
4. 在工作台共享的 `template-studio.js` 补充新区块的中文名称。新增页面时同步更新清单、文档和覆盖数断言。已有模板的破坏性字段调整须先设计协议升级和历史兼容。新增业务能力随小程序代码发版。

从仓库根目录运行以下回归。

```sh
node scripts/sync-mini-templates.cjs --check
node docs/miniprogram-template-v1/check.cjs
node --test miniprogram/tests/*.test.js
node --test frontend/tests/admin-shell-layout.test.mjs
(cd backend && go test ./internal/miniadmin ./internal/httpapi)
(cd frontend && ../node_modules/.bin/tsc --noEmit)
```

端到端验收可使用独立测试环境。网页后台保存并发布带封面的反馈页，从工作台修改组局页并在网页复核。微信端检查标题、通知、隐藏字段、筛选和详情跳转。分别停用两个入口后直接访问原路径，确认合并接口拒绝访问，响应不含模板，且没有单独的模板或列表请求。重新开放后检查加载。最后恢复 V1，先确认草稿未影响用户，再发布并检查原内容及封面。
