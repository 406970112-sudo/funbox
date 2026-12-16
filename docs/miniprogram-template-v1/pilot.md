# 页面模板试点

网页后台的「页面模板」和小程序「我的 → 管理工作台 → 页面模板」共用同一份草稿、封面和发布记录。网页路径为 `/admin/templates`。历史记录按页面独立编号。页面范围如下。

| 页面 | key | 入口 | 可修改的内容 |
|---|---|---|---|
| [我的反馈](../../miniprogram/pages/feedback/history/index.wxml) | `feedback.history` | 我的 → 功能反馈 → 我的反馈，需登录 | 标题、提示、列表密度、时间显示和空态 |
| [好友组局](../../miniprogram/packages/meetups/list/index.wxml) | `meetups.list` | 发现、最近使用、首页的组局列表入口 | 横幅、筛选文案、提示、列表密度、地点和成员显示、两组空态、发起按钮 |

提交反馈、查看详情、创建组局、分享邀请仍为原生页面。入口控制适用于模板列表。所有账号按同一套业务条件判断可见性。发布前应确认实际服务与申报类目相符。模板系统不改变平台对功能或代码更新的审核要求。

## 第一次使用

1. 先更新 Go 服务。打开用户库时自动建表，并为两个页面分别写入内置 V1 和初始发布 R1。重复启动保留已有版本。发布网页后台和包含渲染器的微信小程序代码时，使用相同的后端环境。
2. 小程序负责人可直接操作，也可以在「管理员授权」分别分配 `templates.edit` 和 `templates.publish`。两者均可看历史及图片。网页端沿用网站管理员身份校验，还需具有相应小程序权限。已有的入口管理权限不会自动获得发布权限。首次设置负责人见 [工作台说明](../../miniprogram/README.md)。
3. 在编辑器选择页面，直接编辑标签。建议先在标题区块之后加入 `<notice>处理结果会在这里更新</notice>`。首尾区块之间最多插入三条提示。将 `density` 改成 `compact` 可缩小卡片间距。编辑时使用示例数据和空列表预览，语法错误会显示行列并禁用保存。网页端还可查看编译后的 JSON。
4. 如需封面，上传一张不超过 256 KiB 的 PNG、JPEG 或 WebP 图片。边长不超过 4096 像素，总像素不超过 800 万。服务端先解码校验，再按页面和 SHA-256 去重。保存草稿时锁定封面摘要。更换或移除封面也会产生新版本。
5. 填写版本说明并保存草稿。后台保存编译通过的 JSON，从 JSON 还原编辑标签。空白排版不单独保存。用户只能读到已发布版本。遇到 409 冲突，保留自己的源码，重新加载最新版本后合并变化。
6. 在版本记录里选择要预览的版本，点击「与此版对比」可更换比较基准。发布前切回线上基准，复核实际差异，点击「复核并发布」。只有最新、已保存、尚未发布的草稿可发布。已打开的页面在重新进入或下拉刷新时使用新版本。
7. 需要回滚时选中历史版本，点「恢复为新草稿」，检查原文和原封面后再发布。恢复保留原修订及发布记录。恢复相同内容会复用最新修订。页面开关、人群与维护设置独立于版本，回滚不会重新打开已关闭的入口。

## 运行机制

- [入口控制](../../miniprogram/utils/template-page.js) 在进入、返回、手动刷新时请求实时配置。页面停留前台时每 30 秒复查一次，无服务器主动推送。关闭、维护、位置不符、身份不符或无法确认时不加载模板、封面和列表。前台复查发现关闭后清空显示，取消在途请求。后台修改到已打开页面清空之间有轮询和网络延迟。
- [运行时](../../miniprogram/utils/template-runtime.js) 只在入口通过后使用内存中的布局版本号。服务器再次核验权限，命中已确认版本才复用布局。私有业务数据不进入布局缓存。封面随模板返回，在本地校验摘要。模板超时、校验失败或协议不兼容时仅在入口已获准的前提下使用内置模板。明确拒绝、维护或页面下线时不使用旧模板。列表接口另行鉴权。
- [编辑器](../../miniprogram/packages/admin/utils/template-studio.js) 在网页和小程序管理分包共用[编译器](../../miniprogram/packages/admin/utils/template-compiler.js)与[校验器](../../miniprogram/utils/template-contract.js)。用户侧只有本地组件、绑定和业务动作。模板不能传脚本、任意 URL、网络接口或路由。反馈支持查看本人记录和翻页，组局支持本地筛选、查看列表中的活动和发起组局。
- [存储](../../backend/internal/miniadmin/templates.go) 使用三张 SQLite 表。资源按页面和摘要固定。修订记录 JSON、封面摘要、作者、时间、说明和恢复来源。发布记录锁定具体修订、发布人和最低协议。协议 1 支持基础区块，协议 2 支持封面和提示。旧客户端读取最近的兼容发布。发布按单页执行，试点没有跨页联合发布或自动删除历史资源。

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
| `GET /miniprogram/features` | 实时开关、位置、人群、维护状态和访问者角色 |
| `GET /miniprogram/templates/{key}` | `placement, contract, knownRevision?`，返回兼容版本和布局，或 `unchanged` |
| `GET /miniprogram/templates/{key}/items` | 当前账号的列表。传 `placement`，反馈另传 `limit, offset` |

## 新增页面与验收

已有字段和提示可直接编辑。新增业务页面或动作时，先在 [Go 基线](../../backend/internal/miniadmin/pilots) 和 [本地基线](../../miniprogram/utils/template-defaults.js) 登记组件顺序与动作，补充服务端入口映射、初始版本、列表接口、前后端校验和协议兼容。再接入小程序宿主、WXML 组件及本地动作，补上管理端页面选择、标签映射、预览与测试。先交付支持新能力的代码，再使用新模板。帮助文章和通用页面创建仍属[设计原型](README.md)。

从仓库根目录运行以下回归。

```sh
node docs/miniprogram-template-v1/check.cjs
node --test miniprogram/tests/*.test.js
node --test frontend/tests/admin-shell-layout.test.mjs
(cd backend && go test ./internal/miniadmin ./internal/httpapi)
(cd frontend && ../node_modules/.bin/tsc --noEmit)
```

端到端验收可使用独立测试环境。网页后台保存并发布带封面的反馈页，从工作台修改组局页并在网页复核。微信端检查标题、通知、隐藏字段、筛选和详情跳转。分别停用两个入口后直接访问原路径，确认网络请求中没有对应的模板及列表请求。重新开放后检查加载。最后恢复 V1，先确认草稿未影响用户，再发布并检查原内容及封面。
