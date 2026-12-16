# FunBox 微信小程序模板化技术方案 v1.4

**试点进度 · 2026-12-16**　[查看接入说明、操作步骤和验收用例](pilot.md)。已接入「我的反馈」与「好友组局」两个列表页，网页后台和小程序工作台共用 Go 接口。本文保留原型及后续架构设计。帮助文章、跨页面联合发布仍在设计阶段。

**运行时加载**　先确认当前入口的实时策略，只有入口打开、位置与账号都符合且未维护，才允许拉取、读缓存和渲染。可在编辑器顶部打开「入口测试」查看模拟请求次数。详见第 6 节。

**编辑体验**　像写小程序页面一样编辑标签，输入时即时预览。点击保存后只存编译通过的 JSON。打开已有模板时，编辑器从 JSON 还原标签源码。页面预览和小程序 SDK 均消费相同的 JSON 格式。

[打开本地编辑原型](editor/index.html) · [资源版本与 JS 事件](versions-and-events.md) · [列表源码](examples/feedback.history.fbml) · [帮助页源码](examples/feedback.guide.screenshot.fbml)

**试点边界**　原型内的反馈帮助仅用于说明扩展方式。实际接入以「我的反馈」和「好友组局」为准。实时房间、加密编辑、媒体处理继续使用原生交互。

[逐页迁移表](migration.md) · [我的反馈模板](examples/feedback.history.json) · [新增帮助页模板](examples/feedback.guide.screenshot.json) · [可执行校验规则](template.schema.json)

## 1. 以后开发一个页面，需要改什么

| 需求 | 实际操作 | 小程序代码包 |
|---|---|---|
| 反馈列表更名、调整行距、隐藏提交时间 | 编辑现有模板，预览有数据和空数据两种状态，发布模板版本 | 客户端已支持这些属性时可以复用原包 |
| 新增「如何提供截图」帮助页 | 在已有反馈帮助目录新建文章，排列段落和提示块，发布正文与目录项 | 已有帮助页外壳和目录时可以复用原包 |
| 反馈列表增加「只看未读」 | 先确认数据源支持按未读筛选，再检查本地筛选控件、查询动作和分页语义 | 本方案首版不支持，补齐接口与适配器再发版。不能只过滤当前 20 条 |
| 把已有的到期提醒业务接入小程序 | 接入账号数据、注册新业务和入口、开发列表适配器、编辑模板 | 新能力随小程序发版，确认服务范围和所需审核 |
| 表情配字增加手势缩放 | 修改原生画布组件和导出逻辑，模板最多选择已支持的工具栏 | 发版并做真机回归 |

**判断顺序**　先问用户能做的事情有没有变化，再看需要的组件、动作、数据字段、导航目标是否都已注册。只要新引入业务能力、敏感数据、系统权限或改变服务范围，就走功能评审和相应发布流程。模板下发解决重复 UI 开发，不能据此承诺免审。提审、预览和正式运行使用一致的服务范围，当前类目未确认的业务不通过远端模板新增或恢复。

### 当前 48 条路由的建议

| 级别 | 路由数 | 模板控制范围 | 例子 |
|---|---:|---|---|
| A · 主要视图模板化 | 11 | 页面主体由模板描述，适配器管理状态和操作 | 反馈历史、反馈详情、联系人、组局列表 |
| B · 局部模板化 | 24 | 原生页面把指定区域交给渲染器 | 首页工具组、节假日卡片、笔记筛选栏 |
| C · 保留原生 | 13 | 复用视觉组件或固定内容 | 登录、记分房间、办酒速记、笔记编辑、表情配字、授权 |

主包 17 条，6 个分包共 30 条。[逐页迁移表](migration.md) 列出每条路径、可抽离区块和必须保留的逻辑。这里的 35 条 A/B 路由包含局部复用，不代表 35 个页面都能只写标签模板，也不代表相同比例的代码能删除。

## 2. 目标架构

```text
编写 .fbml → 编译与校验 → 内存 JSON → 浏览器实时预览（模拟数据）
                               ↓ 保存
                           JSON 草稿 → 测试版 SDK 预览 → 审批
                                                 ↓
                                   Go 模板版本库 + 发布目录
                                             ↓ 仅声明式 JSON
小程序 Page 或 panel → 入口实时确认 → 加载与校验模板 → WXML 组件
           │                  │                           │
           │              视图数据投影  ────────────────→  │
           │                  ↑                           │
           └→ 业务适配器 ← 本地动作分发 ← 组件事件 + 记录 ID ┘
                     ↕
                现有业务 API
```

- **模板作者**负责文案、区块顺序、显示选项、样式枚举，以及在允许的槽位选择本地组件。日常使用带语法高亮的标签编辑区，JSON 面板只读。可视化属性面板作为后续增强，与源码共用同一份页面模型。
- **SDK**负责校验、绑定、渲染和事件转发。组件用包内预编译的 WXML 模板或自定义组件，通过静态分支选择。首版只支持一层区块和组件内部列表，不引入表达式解释器。
- **页面适配器**是每类业务的本地控制器。它接收生命周期、处理请求、计算展示字段、控制按钮和导航。只提供页面允许读取的字段以及可执行动作，模板无权自行声明权限。
- **Go 服务**提供模板版本、现有业务数据和最终权限判断。模板版本与用户记录分开存储、分开请求，编辑模板不触碰业务数据。

### 原生路由怎样保留

1. **老页面原位迁移。** 保留原路径、页面 JSON 配置、分享路径和生命周期。把原 WXML 主体换成渲染组件。老链接仍能抵达相同页面，回滚时也无需改路由。
2. **新内容复用受限外壳。** 例如仅为反馈帮助注册一次 `pages/feedback/guide/index?slug=screenshot`。外壳只接受已发布的反馈文章标识，按本地规则映射为 `feedback.guide.screenshot`。不得从参数接收任意模板地址、动作、数据源或目标路由。
3. **复杂页面嵌入区块。** 例如首页仅提供工具组槽位，扫码、邀请、底栏和滚动管理仍在页面内。[三个 Tab](../../miniprogram/templates/tab-page.wxml) 共用容器，要按 panel 的 `active` 暂停订阅，不能用当前物理路径猜测选中项。分包的私有组件和适配器留在各自分包，主包 SDK 不反向依赖分包。

### 建议新增目录

```text
ui-templates/wechat/                    编译工具和基线，独立于上传目录
  contracts/                           组件定义、页面契约与版本
  compiler/                            源码编译与 JSON 还原，仅供编辑端和测试使用
  pages/feedback.history.json          默认版本快照
  pages/feedback.guide.*.json          帮助文章快照
miniprogram/
  components/fb-template/              通用容器和已编译基础块
  utils/template/                      校验、版本选择、事件分发
  pages/feedback/history/              原路由、适配器、包内默认模板
  packages/<业务>/                     分包专属组件与适配器
backend/internal/
  minitemplate/                        版本库、发布目录、审计
  httpapi/mini_template_handlers.go     读取与管理接口
```

这些是早期设计路径。当前实现见 [试点说明](pilot.md)。从已审批的 JSON 快照生成包内默认模板和远端发布文件，避免手工维护两套。

## 3. 试点一 · 把「我的反馈」迁成模板

[当前页面](../../miniprogram/pages/feedback/history/index.js) 已经实现分页、账号切换、迟到响应丢弃和登录回跳。[当前 WXML](../../miniprogram/pages/feedback/history/index.wxml) 负责标题、未读提醒、错误、空态、列表和分页。先保留 JS 的业务行为，替换展示层。

### 模板编辑者看到的源码

打开 [editor/index.html](editor/index.html) 即可本地试用，保留同目录的 JS 和 CSS。左侧编辑源码，右侧实时预览。点击「编译结果 JSON」检查保存内容。可以先改标题，再尝试删除一个结束标签，最后修复并按 ⌘/Ctrl + S，刷新后核对页面。

```xml
<page key="feedback.history">
  <heading counter="{{unreadCount}}">我的反馈</heading>
  <record-list
    items="{{items}}"
    density="comfortable"
    show-time="true"
    empty-title="暂无反馈记录"
    empty-text="提交后的处理进度和回复会显示在这里。"
    bindselect="feedback.openDetail" />
  <pager bindprev="page.prev" bindnext="page.next" />
</page>
```

这里把该受限标签语法暂称为 `.fbml`，扩展名仅供编辑器和仓库示例识别。它沿用 WXML 风格的组件、属性、数据绑定与事件写法。当前只支持下面列出的标签，不解析任意 WXML、WXSS、JS 或 WXS，也不会把远程文本当成可执行代码。

| 源码 | 编译后的含义 |
|---|---|
| `<page key="…">` | 指定受支持的页面类型，绑定相应的本地契约。帮助文章另带 title |
| `<heading counter="{{unreadCount}}">` | 正文成为标题，counter 保存字段名。实际数字来自适配器 |
| `<record-list items="{{items}}" show-time="false" … />` | 类型转为 recordList，绑定名存入 source，showTime 转为布尔值。只能设置已声明属性 |
| `bindselect="feedback.openDetail"` | 编译成 onSelect 动作标识，参数由本地组件提供 |
| `<pager … />` | 上一页和下一页绑定固定动作 |
| `<paragraph title="…">`、`<notice>` | 帮助页可增删和排序。paragraph 可加 `bindtap="ui.toggle"` 绑定内置展开收起动作 |

### 编译、预览和再次编辑

1. **输入时**　[编译器](editor/compiler.js) 识别标签、引号、属性和纯文本，检查槽位、类型、上限和动作。编译成功即在内存序列化 JSON 并交给 [预览器](editor/editor.js)。不写库，不自动发布，也不发送真实业务请求。输入中途有错误时显示行列并可定位，保留最近一次成功的画面和 JSON，禁用保存和导出。
2. **预览时**　浏览器根据 JSON 构建组件，支持分页、打开模拟详情、切换空列表／加载／错误和重试。帮助页按 blocks 顺序输出。浏览器只模拟外观，正式接入后在隔离测试版小程序按草稿修订 ID 读取同一份 JSON，验证真机组件、主题、字体、生命周期和交互。用同一组固定数据及动作回放对照 Web 与原生输出，不承诺像素完全相同。
3. **保存时**　只保存成功编译的页面对象及其依赖和版本信息，模拟数据、当前页、编辑器源码和选中状态都不写入模板。原型使用浏览器 localStorage，按 pageKey 保存多个版本，支持说明、配图锁定、预览、差异对比和恢复。保存后立即读回 JSON 再渲染。若浏览器限制本地文件存储，使用导出和导入。正式版用后文的草稿 API，按 pageKey 和版本并发校验。服务端独立校验 Schema、权限与模板归属，拒绝跨页写入。
4. **再打开时**　校验存储的 JSON，反向生成规范化源码。要求 `compile(print(spec))` 与原对象结构、类型、字段值和数组顺序一致。缩进、引号与属性顺序统一，源码不支持注释。未知字段或新版本必须提示升级编辑器，不能丢弃字段后覆盖原文件。示例目录中的源码与 JSON 是对照测试样本，线上只保留 JSON 和版本元数据。
5. **运行时**　正式小程序只读取批准的 JSON，用预编译的组件注册表和业务适配器渲染。编辑器编译器仅在管理分包与网页后台使用。保存草稿、测试预览和正式发布为三个独立操作。

**后续扩展**　当两个以上页面需要相同布局时再增加通用容器、文字、图片和样式属性。用类型化的间距、字号和颜色令牌映射到预编译样式。新增能力需同步更新契约、正反向转换、Web 预览组件、原生组件及一致性测试。已有 SDK 支持新契约后才发布引用它的模板。

### 保存后的 JSON（由编译器生成）

```json
{
  "schemaVersion": 1,
  "pageKey": "feedback.history",
  "blocks": [
    { "type": "heading", "title": "我的反馈", "counter": "unreadCount" },
    {
      "type": "recordList",
      "source": "items",
      "density": "comfortable",
      "showTime": true,
      "emptyTitle": "暂无反馈记录",
      "emptyText": "提交后的处理进度和回复会显示在这里。",
      "onSelect": "feedback.openDetail"
    },
    { "type": "pager", "onPrev": "page.prev", "onNext": "page.next" }
  ]
}
```

把 `density` 改为 `compact`，把 `showTime` 改为 `false`，列表就改成紧凑布局且不显示时间。状态与未读标识仍由控件显示。此类记录页固定标题、列表、分页三个槽位，避免误删分页或用配置改变业务操作。帮助页允许自由编排段落和提示，两个页面类型的自由度不同。

### 研发只需接一次的契约

| 项 | 绑定规则 |
|---|---|
| 身份 | 原生路由固定选用 `feedback.history`，本地绑定 `feedback` 功能和已登录账号。服务端响应里的 key 必须与请求一致 |
| 数据 | 沿用 [listMyFeedback](../../miniprogram/utils/feedback-api.js)，每页 20 条，偏移量为 (页码 − 1) × 20。调用 [buildRecord](../../miniprogram/pages/feedback/records.js) 后再筛字段 |
| 可读字段 | 只投影 `unreadCount, page, totalPages, items`。每行只含 `id, title, status, statusLabel, submittedAt, unread`。禁止透传原始响应、截图、凭证和管理员回复 |
| 状态 | 原生壳管理首次加载、刷新、空态、错误、重试、登录跳转。首次加载失败可重试，已有结果刷新失败保留原列表和错误提示，换账号先清空 |
| 操作 | `page.prev` 和 `page.next` 检查加载中及上下界。`feedback.openDetail` 只接受当前列表内的 ID，检查会话后用原路由打开详情，服务端复核记录归属 |
| UI | 映射到现有卡片、动效偏好与主题样式。时间显示开关不影响数据排序。导航栏与内容标题取同一标题，失败时用包内默认值 |

页面接入形态示意，以下接口尚未实现。

```xml
<fb-template wx:if="{{ready}}"
  spec="{{spec}}" model="{{viewModel}}" bind:action="onTemplateAction" />
```

```js
// 组件只上报选择了哪条记录。宿主按已验证的区块查动作。
onTemplateAction({ detail }) {
  const action = resolveAllowedAction(this.spec, detail.blockIndex, detail.event)
  if (!this.active || this.sessionToken !== getAccessToken()) return
  switch (action) {
    case 'page.next': return this.nextPage()
    case 'page.prev': return this.previousPage()
    case 'feedback.openDetail': {
      const row = this.data.items.find(item => item.id === detail.rowId)
      if (row) return this.openDetailById(row.id)
    }
  }
}
```

`active`、`this.spec` 和 `openDetailById` 为拟新增的宿主成员。由宿主同时保存验证后的模板与用于显示的纯数据，详情跳转从现有 `openFeedback` 中提取。事件来自固定组件和已知槽位，拒绝未知事件。不得通过 `this[action]()` 执行任意方法。

### 本地验证

在仓库根目录执行以下命令。脚本复用当前工作区已安装的 Ajv 6，未引入新的生产依赖。正式接入 CI 时要把校验器声明为直接开发依赖并锁版本。

```sh
node docs/miniprogram-template-v1/check.cjs
```

[校验脚本](check.cjs) 对比 app.json 与迁移表，检查样例文件名、16 KiB 大小预算和 [JSON Schema](template.schema.json)，比对两份源码的编译结果与 JSON 基线、检查反向还原和再次编译，并验证未知版本、越权数据源、陌生动作、空白标题、任意 URL、缺失分页、跨类型组件和非法文章标识会被拒绝。此命令不运行微信客户端，也不测试 Go 接口。Schema 只覆盖本节和下一节两种试点模板，其他页面尚需定义契约。

## 4. 原型演示 · 只编辑模板新增帮助页

以「如何提供有效截图」为例。**首次建设**需要在反馈页增加帮助目录入口、文章外壳、目录读取、段落和提示组件，并随小程序发布。此后每篇相同类型的文章都复用这套能力。

1. **新建**　在编辑器切换到「截图帮助」，以 [文章源码](examples/feedback.guide.screenshot.fbml) 为例，将根标签的 key 改为 `feedback.guide.progress`，标题改为「查看处理进度」。首次保存后该文章出现在页面列表中，版本号独立计算。
2. **编排**　填写标题，按阅读顺序添加 1 至 12 个 `paragraph` 或 `notice`。前者包含标题和正文，后者只显示提示。这里没有数据源或按钮。
3. **校验**　从预览中检查标题、段落和提示样式，编译通过后保存。生成发布目录时，后台从文章 key 提取 `slug`，从 `title` 生成目录文字，检查重名、正文存在、兼容性和顺序。无需手工编辑 WXML 或新增物理路由。
4. **预览**　在隔离测试环境用真实 SDK 预览长文、特殊字符、系统大字体、弱网和失效链接。微信开发者工具里从测试目录点入，检查返回栈。草稿读取只在测试环境开放。
5. **发布**　审批后把正文与目录作为同一版本发布。用户打开目录点击「查看处理进度」，外壳解析 `slug=progress`，展示已发布正文。撤下文章也同步撤目录项，旧链接显示「内容已下线」并可返回目录。

开发者日常只写标签模板。管理端启用后，草稿和发布版本均以服务端 JSON 为准，Git 保留契约、基线与导出的发布快照。后台在保存和发布两处都重新校验。

## 5. 真正新增业务 · 以「到期提醒」为例

仓库已有 [Go 路由](../../backend/internal/httpapi/days_left_handlers.go) 与 [记录模型](../../backend/internal/daysleft/store.go)，当前小程序没有对应注册页。建议先做「我的到期记录」只读列表，再独立评审新增、编辑、提醒和附件。不要用一个可配置网络请求组件直接接管接口。

| 顺序 | 负责方 | 交付与验证 |
|---|---|---|
| 1 | 产品与研发 | 核对实际服务、类目、登录要求、数据范围和隐私说明。确定入口及旧版行为。没有确认服务范围前保持测试环境 |
| 2 | Go | 验证部署已挂载 `GET /api/v1/days-left/records`。现有接口按登录账号取数，返回 `records`，支持 category、status、q、sort、date。确认小程序专用业务授权策略，避免修改共享接口时影响 Expo |
| 3 | 小程序 | 在分包注册列表路由，增加 `days-left` 功能和本地页面契约 `daysLeft.records`。如接入「发现」，同步 Go 的 featureCatalog、客户端 PLACEMENTS、工具目录、搜索和路由。登录返回与分享直达使用同一访问检查 |
| 4 | 适配器 | 通过 [request.js](../../miniprogram/utils/request.js) 请求相对路径 `/days-left/records`，使用 auth。只投影 `id, name, expiryDate, daysLeft, status`，以服务端日期口径处理今天和过期，屏蔽备注及凭据 |
| 5 | 模板与组件 | 新增只读列表契约，复用标题、空态、重试和列表容器。新增到期行组件负责剩余天数与过期提示。这个接口当前未接收 limit/offset，不应套用反馈分页。先测数据规模，必要时先扩展服务端分页 |
| 6 | 测试与发布 | 准备无记录、今天到期、已过期、换号、断网、维护和长列表用例。发兼容后端，发布含适配器和默认模板的小程序，再为兼容版本启用已验证布局。旧包不展示无法打开的入口 |

**以后怎么省工作**　该契约发布后，调整到期行密度、空态文字、已支持的分组和说明只改模板。若要加入「续期」，需显式接入 `POST /api/v1/days-left/records/{recordID}/renew`、校验归属、日期规则、确认和重复请求处理，随新动作发版。若需要相机、证件上传或订阅消息，另做权限与数据评审。现有 Go 接口的存在不会自动赋予模板访问权。

## 6. 发布系统与访问边界

### 先判断入口，再请求模板

普通打开、分享直达、收藏、历史记录和登录回跳统一走相同的判断。模板归属由宿主预先注册，模板内容、URL 参数和已有缓存不能自行选择入口。可见状态是各项条件的交集。后台总开关关闭时，即使用户满足会员等条件，也不能拉取。

```text
页面激活 → 读取本地页面归属 → 请求 /api/v1/miniprogram/features
   未登记、确认中、失败、关闭、维护、位置或账号不符 → 停止，清空旧内容
   本次响应明确允许 → 请求对应页面模板 → 校验 → 读取绑定资源与数据 → 渲染
```

| 进入条件或状态变化 | 模板请求 | 展示行为 |
|---|---|---|
| 未激活、未知页面、无配置、策略还没返回或失败 | 0 | 不读模板缓存、不预取图片、不用包内默认模板。失败可重试入口检查 |
| enabled 为 false，或 visiblePlacements 不含当前入口 | 0 | 不挂载模板组件，直达链接也不放行 |
| audience 或页面登录条件不满足，或正在维护 | 0 | 只显示原生不可用、登录或维护提示 |
| 本次实时结果为 visible，页面仍活跃 | 首次 1 次 | 从已允许的页面契约取模板。仍可见时重复 refresh 不重复拉模板 |
| 收到关闭或拒绝结果，切换账号或页面离开 | 不再发起 | 清空内容及动作，取消可中断请求，丢弃迟到结果 |
| 再次开放且满足全部条件 | 新增 1 次 | 重新取允许版本，旧请求不能写回 |

**原型验证**　在 [编辑器](editor/index.html) 点击「入口测试」。初始开关关闭，计数为零。先取消账号条件再开启入口，请求数仍为零。恢复账号条件后出现一次请求。模拟加载约 700 ms，期间关闭入口不会增加完成渲染数。编辑器自身读取本地草稿与历史不算线上模板请求，测试弹窗使用模拟策略和模拟加载，不连接生产环境。

**小程序接入点**　[template-page.js](../../miniprogram/utils/template-page.js) 绑定反馈与组局的入口位置。[template-runtime.js](../../miniprogram/utils/template-runtime.js) 在 [实时策略](../../miniprogram/utils/feature-entries.js) 确认后加载布局，处理缓存、封面完整性和列表查询。[template-loader.js](../../miniprogram/utils/template-loader.js) 负责去重、撤权及清理迟到请求。以下是底层生命周期示意。

```js
onLoad() {
  this.template = createTemplatePage({
    pageKey: 'feedback.history',
    fetchTemplate: (key, current) => this.fetchVerifiedTemplate(key, current),
    render: spec => this.mountTemplate(spec),
    clear: reason => this.unmountTemplate(reason)
  })
},
onShow() { return this.template.show() },
onHide() { this.template.hide() },
onUnload() { this.template.hide() }
```

- fetchTemplate 传入函数，禁止预先创建已经发出的请求。接受 Promise 或带 promise、abort 的对象。检查 current() 后再读资源、初始化业务数据或写入缓存。clear 要移除模板、业务数据、事件和订阅。Tab 按 panel 的 active 驱动 show / hide。
- 激活和下拉刷新时先清空再检查。页面留在前台时每 30 秒复查一次。收到拒绝后清空页面、取消请求。服务端每次独立检查访问条件。
- 试点接口同时检查开关、位置、目标人群、维护状态和登录要求。原生创建、分享和详情入口继续使用各自的授权逻辑。模板入口开关仅控制试点列表，不能替代其他业务接口的权限控制。

### 模板资源与事件

模板只声明事件和动作标识。SDK 复用 UI 行为，小程序适配器实现具体业务 JS。模板、配图和动作依赖一起记录为版本，旧版恢复会产生一条新记录。详见 [事件写法、版本管理和资源发布方案](versions-and-events.md)。

### 目标接口与存储（当前范围见试点说明）

所有路径以 `/api/v1` 为前缀。复用现有 Go HTTP 服务、管理权限机制和数据库。将模板发布权限与入口管理权限区分。

| 操作 | 接口 | 约定 |
|---|---|---|
| 单页解析 | `GET /miniprogram/templates/{pageKey}?contract=1&knownRevision=7` | 返回 `{releaseId, revision, contract, spec, assets, actions}`，版本一致可回 200 和 unchanged。服务端校验账号、功能、版本，客户端再次校验 key 与契约 |
| 帮助目录 | `GET /miniprogram/guides/feedback?contract=1` | 只返回可见的已发布 slug、标题、排序及 releaseId。旧目录点入已撤文章返回 410 |
| 草稿编辑 | `PUT /mini-admin/templates/{pageKey}/draft` | 传 baseRevision、spec、锁定的资源引用和变更说明。服务端校验并对并发覆盖返回 409 |
| 发布或恢复 | `POST /mini-admin/template-releases` | 传期望的当前版本和已审批快照 ID。恢复时基于历史快照生成新发布记录，并复查当前停用策略和兼容性 |

- **版本**　schemaVersion 是语言版本，contract 是该页本地能力版本，revision 是不可变模板修订，releaseId 标识一组原子发布。旧版只取兼容修订。客户端版本用于兼容，不能当作授权凭据。
- **存储**　建议资源版本、模板修订、发布快照和发布指针分开存储。模板修订按 pageKey 与 revision 唯一，存正文、契约、摘要、作者。发布记录存不可变目录快照、审批人、原因和时间。当前发布指针在事务中比较后更新，避免同时发布互相覆盖。草稿禁止进入正式读取接口。
- **约束**　只读取声明的字段和本地映射动作，纯文本按文本渲染。禁止远端脚本、任意 URL、原生 API 名、WXML 字符串、动态方法调用和自定义样式代码。校验原始大小、字段类型、枚举、节点数与模板归属，拒绝未知字段。大 JSON Schema 校验器仅放构建端，客户端用生成的轻量校验函数，并共享反例。
- **性能**　通过实时入口判断之后才可读取包内模板、缓存或远程版本。只缓存已验证的非个人布局，按环境、pageKey、contract 和 revision 隔离。按区块更新 setData，不将整个业务状态树来回传输。首版以单模板 16 KiB 为建议预算，结合真机结果调整。禁止缓存用户记录、解锁凭证、账本金额和草稿到模板缓存。
- **观测**　记录页面 key、模板版本、加载阶段、耗时、错误码、回退原因，不记录表单值或用户内容。与原生页对比首个可交互时间、渲染失败率、主包增量及单次 setData 大小。

### 加载与失败处理

| 现场 | 行为 |
|---|---|
| 进入或返回页面 | 先确认页面归属、当前会话和实时入口状态，禁止与模板读取并行。读取完成前检查页面仍活跃、账号和请求序号未变 |
| 历史页模板超时、格式错误、版本不匹配 | 仅在确认当前服务和页面可用后，使用服务端确认仍有效的缓存或内置模板。样式故障不重复发业务请求 |
| 文章已下线或服务端明确拒绝 | 404/410 显示不可用，401 清会话并登录，403 或维护停止渲染。清除旧内容，不用旧缓存恢复访问 |
| 新文章首次加载失败且无包内副本 | 展示重试与返回目录，不显示其他文章。默认页不重定向到任意 URL |
| 编辑时收到新版本、隐藏页面或切换账号 | 页面实例固定模板版本，下一次打开再切换。切换账号立即清除数据并让旧请求失效，停服立即阻止操作。隐藏时暂停订阅，卸载时销毁 |
| 发布后出现回归 | 将发布指针切到重新校验的历史快照，下一次解析生效。SDK 自身缺陷靠保留的原生视图回退或新发客户端修复，模板回滚不能修复原生代码 |

## 7. 原分期建议与验收

| 阶段 | 最小交付 | 通过条件 |
|---|---|---|
| P0 · 本地闭环 | 保留原路由和原生视图，以包内 JSON 渲染反馈历史。只开发 heading、recordList、pager 和宿主状态 | 同接口对照现有页面，未读、分页、下拉、重试、登录回跳、换号、旧链接都通过。无新增模板网络依赖 |
| P1 · 远程发布 | 单页读取、文章目录、受限帮助外壳、草稿预览、权限和回滚。管理端接入源码编辑器和差异预览 | 新增第二篇帮助仅改标签源码，目录和正文同时生效。旧版、损坏模板、停服直达、回滚及并发发布逐项演练 |
| P2 · 跨业务复用 | 组局列表、反馈详情、首页一个菜单区。逐个扩展契约并在真机测包体与性能 | 不新增通用脚本能力。若每页都要手写大量专用块，保留原生页面，只抽实际共享的组件 |
| P3 · 规模化 | 先做联系人等低风险表单，再决定是否开发拖拽编辑器 | 模板差异可审查，必填校验、草稿保护、重复提交、返回栈和敏感数据边界经过验证 |

实施后优先复跑现有回归用例，再增加 SDK 和 Go 测试。现有测试可能检查旧 WXML，需要保留行为断言并补充渲染后交互验证，不能只删除不再通过的检查。

```sh
node --test miniprogram/tests/template-page.test.js miniprogram/tests/feedback-history.test.js miniprogram/tests/feedback-api.test.js miniprogram/tests/feature-entries.test.js miniprogram/tests/feature-launch.test.js
node --test miniprogram/tests/*.test.js
(cd backend && go test ./internal/miniadmin ./internal/httpapi)
```

另做微信开发者工具及 iOS、Android 真机回归，覆盖深链冷启动、慢网、途中撤权、返回滚动位置、字体缩放、浅色与主题样式。上述为实施后的验收计划，不代表当前已完成 SDK 联调。

**建议决策**　先用原型验证源码、预览和 JSON 往返编辑，再做 P0，验收时现场改一次列表模板，对比原生页。若无需改业务 JS 即可稳定调整布局，再投资远程发布和编辑器。这样可以在重构其余页面前验证收益。
