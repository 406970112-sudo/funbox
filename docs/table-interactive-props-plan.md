# 小程序游戏交互道具系统设计与实施规范

> **文档用途**：供后续开发 AI 代理直接执行的完整技术方案，以及供美术/音频生成 AI 代理直接遵循的素材制作规范。  
> **覆盖范围**：炸金花好友对战、德州扑克好友对战、五子棋好友联机、中国象棋好友联机、积分商城（解锁/明细）、小程序管理工作台（道具上下架与价格配置）、Go 后端与在线资源管线。  
> **编写日期**：2026-12-21  
> **当前状态**：设计定稿（暂未改动业务代码）

---

## 0. 执行红线与前置必读（动手前必看）

任何实施本方案的 AI 代理在修改 `miniprogram/` 相关代码前，**必须先阅读并严格遵守**：

1. [AGENTS.md](../AGENTS.md)
2. [小程序 AI 开发必读规范](miniprogram-development-guide.md)
3. [iOS 真机图片与图标排查清单](miniprogram-ios-images.md)
4. [小程序 README：在线图片与缓存](../miniprogram/README.md#在线图片与缓存)

### 必须遵守的五条硬约束

1. **非代码素材绝对在线化**：**严禁**将任何新增图片、雪碧图、音频放进 `miniprogram/`（含主包、分包、`packages/points/art/`、`packages/admin/workbench/icons/`、测试目录和打包忽略目录），**严禁**使用 Base64 / Data URI 内联。所有道具图片与音频源文件必须统一存放在仓库根目录 `frontend/assets/table-props/`，经网站构建发布至 `https://xwhub.cn/miniprogram/table-props/`。
2. **在线资源四处联动登记**：新增 `table-props` 资源目录时，必须同步更新：
   - `frontend/scripts/mini-asset-source.cjs`（加入 `'table-props'`）
   - `frontend/scripts/build-mini-assets.mjs`（在 `publicAssets` 登记 `'table-props': ['png', 'mp3']`）
   - `miniprogram/config/asset-seed.js`（同步 `frontend/dist/miniprogram/manifest.json` 产出的全部键与 SHA-1 摘要）
   - `miniprogram/tests/online-assets.test.js`（将线上目录正则更新为 `/^(three-card|holdem|zombie|table-props)\//`）
3. **页面模板注册同步**：新增管理页 `miniprogram/packages/admin/props/index` 后，必须同步登记 `miniprogram/app.json`、`backend/internal/miniadmin/template-pages.json`、`backend/internal/miniadmin/pilots/admin.props.json`，并运行 `node scripts/sync-mini-templates.cjs`（检验：`node scripts/sync-mini-templates.cjs --check`）。
4. **主题适配边界与对比度底线**：按规范，点击进入后的游戏牌桌页、棋盘页、商城详情页与管理页**无需做多主题切换适配**；但道具图标和管理工作台入口图标会呈现在白底卡片与深色牌桌两种极端背景上，因此图标必须自带深色外描边，保证深浅底色均清晰可辨。
5. **严禁污染既有数据与账本**：
   - 发送交互道具**绝不修改**房间核心状态版本号（`version`）、**不重置** 10 分钟闲置关闭计时器、**不扣减**牌局内老友记分/筹码、**不写入**个人游戏战绩。
   - **严禁**直接向既有 `mini_points` 表写入道具扣费记录（该表存在严格 `CHECK` 约束，仅允许签到 `+10/+30` 与主题兑换 `-10/-50`）。必须新建独立道具积分流水表并原子升级 `mini_points_ledger` 视图。

---

## 1. 业务全景与覆盖范围

### 1.1 覆盖游戏与业务模块

| 业务模块 | 涉及路径 | 接入范围与核心说明 |
| :--- | :--- | :--- |
| **炸金花 · 好友对战** | `miniprogram/packages/three-card/table/`<br>`backend/internal/score/battle_chat.go` | 3～8 人牌桌。点击对手头像弹出升级版「牌友互动卡」，支持 8 款道具抛物线飞行、命中特效、受击反馈、连击与一键回敬；保留比牌选人优先级与旧版免费定向贴纸兼容。 |
| **德州扑克 · 好友对战** | `miniprogram/packages/three-card/holdem/`<br>`backend/internal/score/holdem_chat.go` | 2～6 人牌桌。与炸金花共享 `chat.js` / `table-props` 核心代码，点击对手头像弹窗保留顶部「牌友详情 ›」入口。 |
| **五子棋 · 好友联机** | `miniprogram/packages/gomoku/table/`<br>`miniprogram/utils/board-online.js`<br>`backend/internal/score/gomoku.go` | 仅在**好友联机对局**（`game.code` 存在且 `phase === 'playing' || phase === 'result'` 且对手未离开）启用；点击顶部对手头像打开互动卡。人机练习模式不扣分、不启用付费道具，避免误消耗积分。 |
| **中国象棋 · 好友联机** | `miniprogram/packages/xiangqi/table/`<br>`miniprogram/utils/board-online.js`<br>`backend/internal/score/gomoku.go` | 与五子棋共用棋类联机协议与前端 `board-page.js` / `board-online.js`，点击顶部对手头像弹出互动卡，动画在顶部/底部双方头像间飞行。 |
| **积分中心与权益商城** | `miniprogram/packages/points/`<br>`backend/internal/miniadmin/` | 权益商城新增「互动道具」分类（替换原空白占位「高级功能」Tab）；支持道具列表浏览、特效试看、积分永久解锁、「我的权益」分组展示、「积分明细」展示解锁/消耗/退回流水。 |
| **小程序管理工作台** | `miniprogram/packages/admin/workbench/`<br>`miniprogram/packages/admin/props/`<br>`backend/internal/miniadmin/` | 管理工作台新增「互动道具」模块（权限 `props.manage`，负责人默认拥有）；管理员可配置每款道具的**上架状态、永久解锁积分、单次消耗积分、展示排序**及全局防刷限频参数，带乐观锁校验与调价审计日志。 |

> **明确不纳入本期范围**：僵尸大作战（`packages/zombie`，双摇杆高频操作不适合弹窗砸道具）、线下聚会记分房（`pages/score/` 麻将/炸金花/通用记分）。

---

## 2. 互动道具清单与玩法规则

### 2.1 首发 8 款固定道具目录

> **ID 不可变原则**：`propId` 一经上线禁止修改，用于数据库持久化、消息广播、前端资源键映射与客户端兼容。

| `propId` | 展示名称 | 情绪定位 | 默认上架 | 默认解锁积分 | 默认单次消耗 | 弹幕/记录文案模板（`{from}` / `{to}`） | 命中受击反馈（目标头像） |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| `tomato` | 砸番茄 | 吐槽 / 抓包诈唬 | 是 | `0` | `1` | `{from} 向 {to} 砸了个番茄` | 轻微震动 + 红色番茄汁沿头像缓滑 1.5s 淡出 |
| `cappuccino` | 倒卡布奇诺 | 热梗 / 致敬大佬 | 是 | `10` | `2` | `{from} 给 {to} 倒了杯卡布奇诺` | 暖金色柔光脉冲 + 顶部爱心蒸汽袅袅升起 |
| `rose` | 献玫瑰 | 赞美 / 感谢好局 | 是 | `0` | `1` | `{from} 给 {to} 送了束玫瑰` | 粉金色柔和光晕 + 花瓣缓落 |
| `egg` | 扔鸡蛋 | 调侃 / 催促出牌 | 是 | `0` | `1` | `{from} 向 {to} 扔了个鸡蛋` | 左右摇晃 + 蛋黄蛋液短暂滑落淡出 |
| `splash` | 泼冷水 | 专治连赢 / All-in | 是 | `10` | `2` | `{from} 给 {to} 泼了盆冷水` | 冷蓝色水雾闪现 + 头像轻微颤抖 |
| `bomb` | 小炸弹 | 高能炸场 / 翻盘 | 是 | `20` | `3` | `{from} 向 {to} 扔了颗小炸弹` | 强抖动 + 卡通黑烟罩头 1.2s 后散开 + 目标设备轻震动 |
| `cheers` | 干杯碰杯 | 破冰 / 庆祝 / 续局 | 是 | `0` | `1` | `{from} 和 {to} 碰了个杯` | 琥珀色星光闪烁 + 轻微上弹 |
| `chicken` | 抓小鸡 | 牌桌玩梗 / 抓偷鸡 | 是 | `10` | `2` | `{from} 抓住了 {to} 的小鸡` | 急促晃动 + 小羽毛飞散 |

*注：上表默认价格仅作为服务首次初始化 seed 值；管理员在管理平台保存自定义价格后，全局立即以服务端持久化配置为准。*

### 2.2 与既有 4 个定向贴纸的兼容关系

炸金花/德州现已上线 4 个免费定向贴纸（[chat-choices.js#L53](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/three-card/table/chat-choices.js#L53)：`28 抓鸡`、`7 递茶`、`19 催一下`、`2 比心`）：
- **后端保持向后兼容**：`validChatTarget` 保留对原有 4 个贴纸 ID 的支持，老版本小程序发旧请求不会失败。
- **新版「牌友互动卡」UI 布局**：
  - 主区域：2×4 网格展示 **8 款互动道具**（图标 + 名称 + 价格/未解锁角标）。
  - 底部紧凑行（仅炸金花/德州）：保留原有免费轻互动快捷入口（如「递茶 / 比心 / 催一下」），确保零积分玩家或游客在全部道具都收费时仍有基础社交互动。

### 2.3 定价与消费模型（四态组合全支持）

每款道具由管理员独立配置 `unlockPrice`（永久解锁价，`0..100000`）与 `usePrice`（每次发送消耗价，`0..10000`），自动覆盖全部运营策略：

| `unlockPrice` | `usePrice` | 行为规则 | 游客是否可用 |
| :---: | :---: | :--- | :---: |
| `0` | `0` | 纯免费道具：无需解锁，发送不扣积分 | **可用** |
| `0` | `> 0` | 按次计费道具：无需解锁，每次发送扣 `usePrice` 积分 | 不可用（引导登录） |
| `> 0` | `0` | 买断型道具：商城或局内付 `unlockPrice` 永久解锁，解锁后无限免费发 | 不可用（引导登录） |
| `> 0` | `> 0` | 解锁+消耗型道具：先付 `unlockPrice` 永久解锁，每次发送再扣 `usePrice` 积分 | 不可用（引导登录） |

> **关键防坑规则**：
> 1. **禁止管理员绕过扣费**：与外观主题的「管理员免解锁试用」不同，互动道具涉及单次消耗流水，管理员账号同样遵守解锁与扣费规则（如需测试积分，可由其他有 `users.points` 权限的管理员调整或签到获取，避免账本口径分裂）。
> 2. **调价保护（防误扣）**：前端发送解锁或使用请求时，必须携带展示给用户的 `expectedUnlockPrice` / `expectedUsePrice`。若恰好遇到管理员刚刚调价，服务端必须拒绝扣费并返回 `409`（错误码 `prop_price_changed`）及最新目录，前端刷新卡片价格并提示「价格已更新，请重新确认」。
> 3. **对局内一键解锁**：登录用户在牌桌/棋盘点击「未解锁」的道具时，无需退出房间去商城——直接弹出轻确认框（「花费 X 积分永久解锁「倒卡布奇诺」？」），确认后原地完成解锁并刷新状态；余额不足时仅弹出轻提示（「当前可用 N 积分，可前往「我的 → 积分中心」每日签到获取」），**不自动跳出游戏页面**。
> 4. **游客点击付费/需解锁道具**：弹窗轻提示「该道具需登录后使用积分，当前牌局结束后可在「我的」中登录」，提供「知道了」按钮，不打断当前牌局。

### 2.4 交互体验与防骚扰机制

1. **连发与连击聚合**：
   - 互动卡底部提供轻量勾选 **「发后保持面板」**（默认打开方便连发，或单次发送后保持面板 1 秒内允许继续点，点空白遮罩关闭）。
   - 同一发送者在 **3 秒窗口**内连续向同一目标发送同一款道具时，不叠多层弹窗，而是刷新目标头像上的命中动效并递增展示连击角标 **`×2`、`×3`…**。
2. **被砸后「反手回敬」**：
   - 当本机玩家成为道具目标（`targetSeat === me`）且未开启屏蔽时，在弹幕区（牌桌）或棋盘顶部轻提示条（棋类）短暂浮现 **3.5 秒** 的快捷条：`[头像] 小王 向你砸了个番茄  [反手回砸]`。
   - 点击「反手回砸」直接按当前规则回敬同款道具（同样走解锁校验、价格校验和冷却校验；若未解锁则弹出局内一键解锁框）。
3. **防刷屏与服务端限频**：
   - 服务端按 `(roomRef, actor)` 实施双级限频（参数由管理员可配）：
     - 最小间隔 `cooldownMs`（默认 `800ms`，可配 `500..10000ms`）；
     - 滑动窗口 `burstLimit` / `burstWindowSec`（默认 `5秒内最多3次`，可配 `1..10次 / 3..60秒`），超限返回 `429 rate_limited`，**不扣积分**。
   - 客户端同屏并发上限：同时在飞行的道具节点最多 **4 个**；超出时新到达的同目标事件合并连击，不同目标淘汰最早未落地的轨迹，保证 8 人桌低端机不卡顿。
4. **个人屏蔽开关**：
   - 炸金花/德州「更多」菜单与五子棋/象棋「设置」弹层新增本机持久开关 **「接收互动道具特效」**（默认开启，存于本地存储 `funbox.tableProps.prefs.v1`）。
   - 关闭后：不再渲染飞行/命中动画与道具音效，也不弹出「反手回敬」条；牌桌聊天记录仍保留轻量文本记录。
5. **权限与安全边界**：
   - 仅当前在座玩家可发送；旁观者/候补（`viewer`）不可发送、也不可作为目标；目标不可为自己（`targetSeat !== senderSeat`）；已离桌/局后移除名单中不可作为目标。
   - 炸金花处于「比牌选人（`duel`）」状态时，点头像仍优先触发选人逻辑，不打开互动卡。
   - 切后台回前台、断线重连或重新进房时，**凡发送时间早于当前服务器时间 2500ms 的历史道具消息，只进入聊天列表，严禁补播飞行动画与音效**。

---

## 3. 后端架构与数据设计（Go + SQLite）

### 3.1 跨库架构关键说明

> **仓库现实**：在 [backend/cmd/api/main.go](file:///Users/mac/Documents/工作/funbox/backend/cmd/api/main.go) 中，`userStore`（通过 `backend/internal/user/store.go` 初始化 `miniadmin.Store`）与 `scoreStore` 分别持有各自独立的 `*sql.DB` 连接池（在单元测试中甚至可能指向不同临时 SQLite 文件）。  
> **因此**：严禁在 `score` 包内部直接 SQL 写入 `mini_*` 表；所有积分扣费、解锁与退款必须封装在 `backend/internal/miniadmin/`，由 `backend/internal/httpapi/` 负责编排 `scoreService` 与 `miniadmin.Store`。

### 3.2 `miniadmin` 数据库表结构与视图升级

新增文件 `backend/internal/miniadmin/props.go`，在 `miniadmin.Open(db)` 中执行幂等迁移：

```sql
-- 1. 道具配置表（单行代表一款道具，由服务启动自动 seed 8 款默认值）
CREATE TABLE IF NOT EXISTS mini_prop_configs (
  prop_id       TEXT PRIMARY KEY,
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  unlock_price  INTEGER NOT NULL DEFAULT 0 CHECK (unlock_price BETWEEN 0 AND 100000),
  use_price     INTEGER NOT NULL DEFAULT 0 CHECK (use_price BETWEEN 0 AND 10000),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL
);

-- 2. 全局互动道具设置与乐观锁版本（单行表，复用 mini_theme_settings 模式）
CREATE TABLE IF NOT EXISTS mini_prop_settings (
  singleton        INTEGER PRIMARY KEY CHECK (singleton = 1),
  cooldown_ms      INTEGER NOT NULL DEFAULT 800 CHECK (cooldown_ms BETWEEN 500 AND 10000),
  burst_limit      INTEGER NOT NULL DEFAULT 3 CHECK (burst_limit BETWEEN 1 AND 10),
  burst_window_sec INTEGER NOT NULL DEFAULT 5 CHECK (burst_window_sec BETWEEN 3 AND 60),
  revision         INTEGER NOT NULL DEFAULT 1,
  updated_by       TEXT NOT NULL DEFAULT '',
  updated_at       INTEGER NOT NULL
);

-- 3. 管理员调价与配置变更审计表
CREATE TABLE IF NOT EXISTS mini_prop_config_changes (
  id                INTEGER PRIMARY KEY,
  operator_id       TEXT NOT NULL,
  previous_snapshot TEXT NOT NULL,
  next_snapshot     TEXT NOT NULL,
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mini_prop_changes_recent ON mini_prop_config_changes(id DESC);

-- 4. 用户已永久解锁道具表
CREATE TABLE IF NOT EXISTS mini_prop_ownership (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prop_id  TEXT NOT NULL REFERENCES mini_prop_configs(prop_id),
  created  INTEGER NOT NULL,
  PRIMARY KEY (user_id, prop_id)
);

-- 5. 道具积分交易流水表（解锁 / 单次使用 / 失败退回）
CREATE TABLE IF NOT EXISTS mini_prop_transactions (
  id             INTEGER PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prop_id        TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('unlock', 'use', 'refund')),
  request_id     TEXT NOT NULL,
  room_ref       TEXT NOT NULL DEFAULT '',
  delta          INTEGER NOT NULL CHECK (
                   (kind IN ('unlock', 'use') AND delta < 0) OR
                   (kind = 'refund' AND delta > 0)
                 ),
  created        INTEGER NOT NULL,
  after_point_id INTEGER NOT NULL,
  after_topup_id INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, kind, request_id)
);
CREATE INDEX IF NOT EXISTS mini_prop_tx_user ON mini_prop_transactions(user_id, id DESC);
```

#### 原子升级 `mini_points_ledger` 视图（极其重要）

修改 `backend/internal/miniadmin/rewards.go` 中的 `migratePointsLedger(db)`：
- **不改 `mini_points` 表的 `CHECK` 约束**，保留全部历史签到和主题兑换数据；
- 通过 `DROP VIEW IF EXISTS mini_points_ledger` + `CREATE VIEW mini_points_ledger AS ...` 将 `mini_prop_transactions` 纳入统一积分视图：

```sql
CREATE VIEW mini_points_ledger AS
  SELECT user_id, day, theme, '' AS prop_id, '' AS prop_kind,
         delta, created, id AS point_id, 0 AS topup_id, 0 AS prop_tx_id
  FROM mini_points
  UNION ALL
  SELECT user_id, NULL, NULL, '', '',
         direction * amount, created, after_point_id, id, 0
  FROM mini_points_topups
  UNION ALL
  SELECT user_id, NULL, NULL, prop_id, kind,
         delta, created, after_point_id, after_topup_id, id
  FROM mini_prop_transactions;
```

**同步调整两处查询**：
1. `rewards.go` 的 `Wallet()`：
   - 查询增加 `prop_id, prop_kind`，排序改为 `ORDER BY point_id DESC, topup_id DESC, prop_tx_id DESC LIMIT 100`；
   - `PointsEntry` 新增字段：`PropID string `json:"propId,omitempty"``、`PropKind string `json:"propKind,omitempty"``；
   - `Wallet` 新增字段：`OwnedProps []string `json:"ownedProps"``（方便前端积分商城一次请求同时拿到余额、已解锁主题与已解锁道具）。
2. `points_ledger.go` 的 `AdminPointsLedger()`：
   - 窗口函数排序改为 `WINDOW sequence AS (ORDER BY point_id, topup_id, prop_tx_id)`；
   - `AdminPointsEntry` 新增 `PropID`、`PropKind`，当 `prop_id != ""` 时 `Source` 赋值为 `"prop_unlock"` / `"prop_use"` / `"prop_refund"`，保证管理后台用户详情里的「积分流水」余额逐笔严格正确、筛选器 `income` / `expense` 正常命中。

### 3.3 `score` 数据库扩展（四款游戏事件存储）

1. **炸金花与德州扑克**（复用现有聊天表）：
   - 在 `backend/internal/score/store.go` 的 `battle_chat` 与 `holdem_chat` 增量迁移循环中新增列：`prop_id TEXT NOT NULL DEFAULT ''`；
   - `BattleMessage` 增加 `PropID string `json:"propId,omitempty"``；
   - 扩展 `BattleCommand` 与 `HoldemCommand`：增加 `PropID string `json:"propId"``、`ExpectedUsePrice *int `json:"expectedUsePrice"``；
   - 扩展 `validChatTarget`：允许 `propId != "" && text == "" && sticker == 0` 且目标座位在座、非自己、未离桌。
   - **重要**：发道具仍受 60 条历史裁剪上限保护，不修改 `battle_rooms` / `holdem_rooms` 的 `version` 与 `idle_until`。

2. **五子棋与中国象棋**（新增独立事件表 `board_props`）：
   - 在 `backend/internal/score/store.go` 新增表：
     ```sql
     CREATE TABLE IF NOT EXISTS board_props (
       code        TEXT NOT NULL REFERENCES gomoku_rooms(code) ON DELETE CASCADE,
       seq         INTEGER NOT NULL,
       seat        INTEGER NOT NULL,
       target_seat INTEGER NOT NULL,
       prop_id     TEXT NOT NULL,
       request_id  TEXT NOT NULL,
       sent_at     INTEGER NOT NULL,
       PRIMARY KEY (code, seq),
       UNIQUE (code, seat, request_id)
     );
     ```
   - 新增结构体 `BoardPropEvent { ID int64 `json:"id"`; Seat int `json:"seat"`; Target int `json:"target"`; PropID string `json:"propId"`; At int64 `json:"at"` }`；
   - 扩展 `GomokuCommand`：增加 `PropID string `json:"propId"``、`PropAfter *int64 `json:"propAfter"``、`ExpectedUsePrice *int `json:"expectedUsePrice"``；
   - 扩展 `GomokuView`：增加 `PropSeq int64 `json:"propSeq,omitempty"``、`Props []BoardPropEvent `json:"props,omitempty"``；
   - 实时推送复用现有 WebSocket 事件 `gomoku.updated` / `xiangqi.updated`，在 `Data` 中附带 `sequence: lastPropID`（与 `battle.updated` 完全一致，前端 `score-realtime.js` 已经把 `event.data.sequence` 作为第 2 参数传给 `onInvalidate(version, sequence)`！）。

### 3.4 两阶段防重扣费 + 失败补偿流程（`httpapi` 编排）

```mermaid
sequenceDiagram
    participant C as 小程序客户端
    participant API as httpapi 处理器
    participant S as scoreService (房间库)
    participant M as miniadmin (积分库)
    participant WS as realtimeHub

    C->>API: POST action="prop" (propId, targetSeat, requestId, expectedUsePrice)
    API->>S: 1. PrecheckProp(actor, room, target, requestId, rateLimit)
    alt requestId 已存在于房间事件表（网络重试）
        S-->>API: 返回已有增量消息（alreadySent=true）
        API-->>C: 200 { messages/props, balance }（零重复扣费）
    else 房间/座位/限频校验不通过
        S-->>API: ErrForbidden / ErrInvalidInput / ErrChatTooFast
        API-->>C: 400/403/429（零扣费）
    else 校验通过
        API->>M: 2. ChargePropUse(userID, propId, requestId, roomRef, expectedUsePrice)
        Note over M: 单事务校验：上架状态、解锁状态、<br/>价格一致性、积分余额、幂等扣费
        alt 未登录(需付费)/未解锁/余额不足/调价冲突/已下架
            M-->>API: ErrPropLoginRequired / ErrPropLocked / ErrInsufficient / ErrPropPriceChanged
            API-->>C: 401/403/409 + 最新配置或余额
        else 扣费成功（或 0 积分免费放行）
            M-->>API: { charged, balance }
            API->>S: 3. RecordPropEvent(actor, room, target, propId, requestId)
            alt 并发离座/关房导致写入失败
                S-->>API: error
                API->>M: 4. RefundPropUse(userID, propId, requestId, roomRef)
                API-->>C: 409/403（已自动退回积分）
            else 写入成功
                S-->>API: { messages/props, broadcastTargets }
                API->>WS: 广播 sequence 通知全桌拉取
                API-->>C: 200 { messages/props, charged, balance }
            end
        end
    end
```

### 3.5 权限与 HTTP API 契约清单

#### 权限新增
- 在 `backend/internal/miniadmin/store.go` 新增常量 `PropsManage = "props.manage"` 并加入 `allPermissions`。
- 在 `miniprogram/packages/admin/utils/admin.js` 的 `PERMISSIONS` 中新增：
  `{ id: "props.manage", label: "管理互动道具", hint: "配置游戏互动道具的上下架状态、解锁与消耗积分及限频参数" }`。
- 负责人（`owner`）默认拥有全部权限；可在「用户管理 → 管理员授权」将 `props.manage` 授予运营管理员。

#### 用户侧接口

| Method & Path | 鉴权 | 请求关键字段 | 响应关键字段 | 典型错误码 |
| :--- | :--- | :--- | :--- | :--- |
| `GET /api/v1/miniprogram/props/catalog` | 可选登录 | 无 | `{ props: [{ id, name, unlockPrice, usePrice, sortOrder }], limits: { cooldownMs, burstLimit, burstWindowSec }, ownedProps?: string[], balance?: number }`（仅返回 `enabled=1` 的道具） | `503` |
| `POST /api/v1/miniprogram/props/unlock` | 必选登录 | `{ propId, requestId, expectedUnlockPrice }` | `{ wallet, ownedProps, propId }` | `400 prop_invalid`<br>`409 prop_disabled`<br>`409 prop_owned`<br>`409 prop_price_changed`<br>`409 points_insufficient` |
| `POST /api/v1/miniprogram/battle` | 可选登录/游客 | `{ action: "prop", code, voiceEpoch, propId, targetSeat, expectedUsePrice, chatAfter, requestId }` | `{ messages, charged, balance? }` | `401 prop_login_required`<br>`403 prop_locked`<br>`409 prop_price_changed`<br>`409 points_insufficient`<br>`429 rate_limited` |
| `POST /api/v1/miniprogram/holdem` | 可选登录/游客 | `{ action: "prop", roomId, voiceEpoch, propId, targetSeat, expectedUsePrice, chatAfter, requestId }` | 同上 | 同上 |
| `POST /api/v1/miniprogram/gomoku`<br>`POST /api/v1/miniprogram/xiangqi` | 可选登录/游客 | 发送：`{ action: "prop", code, propId, expectedUsePrice, propAfter, requestId }`（目标自动锁定为 `1 - mySeat`）<br>增量拉取：`{ action: "props", code, propAfter }` | `{ props, propSeq, charged?, balance? }` | 同上 |

#### 管理员侧接口（鉴权：`withAuth` + `withMiniAdmin(miniadmin.PropsManage)`）

| Method & Path | 请求关键字段 | 响应关键字段 | 典型错误码 |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/mini-admin/props` | 无 | `{ revision, settings: { cooldownMs, burstLimit, burstWindowSec }, items: [{ id, name, enabled, unlockPrice, usePrice, sortOrder, updatedAt }], changes: [...] }` | `403 mini_admin_forbidden` |
| `PUT /api/v1/mini-admin/props` | `{ revision, settings: { cooldownMs, burstLimit, burstWindowSec }, items: [{ id, enabled, unlockPrice, usePrice, sortOrder }] }` | 更新后的完整配置快照（同 GET） | `400 prop_config_invalid`<br>`409 prop_config_changed` |
| `GET /api/v1/mini-admin/summary` | 既有接口扩展 | 对持有 `props.manage` 权限的管理员额外返回 `propsEnabledCount` / `propsTotalCount` | — |

---

## 4. 小程序前端架构设计

### 4.1 包体安全与跨游戏复用分层

为避免 4 款游戏重复拷贝代码且严格遵守主包 `< 2048 KB`（`miniprogram/tests/package-size.test.js`）红线：

1. **轻量公共核心（`miniprogram/utils/table-props.js`，预计 ~6 KB）**：
   - 8 款道具元数据（`id`, `name`, `short`, `iconIndex`, `fallbackEmoji`, `verb`, `motion`, `hitClass`, `durationMs`）；
   - 目录拉取与内存缓存（`fetchPropCatalog()`，切回前台或收到 `prop_price_changed` 时强制刷新）；
   - 个人屏蔽开关读写（`funbox.tableProps.prefs.v1`）；
   - 抛物线起止点坐标计算、连击聚合器（3s 窗口）、并发队列上限（max 4）与「反手回敬」状态辅助函数；
   - 道具音效播放助手 `PropAudio`（单/双固定 `InnerAudioContext` 实例复用，通过 `online-assets.js` 按需加载 `table-props/sfx-*.mp3`，防止 iOS 多实例失效）。
2. **可复用动画舞台与选单组件（`miniprogram/components/fb-prop-stage/`）**：
   - **不要放进 `app.json` 全局 `usingComponents`**，仅在 4 个游戏页的 `index.json` 中局部声明 `usingComponents: { "fb-prop-stage": "/components/fb-prop-stage/index" }`，充分利用 `lazyCodeLoading: "requiredComponents"`。
   - **组件职责**：
     - 渲染全屏透明穿透（`pointer-events: none`）的飞行层与命中雪碧图层；
     - 渲染统一的「互动道具选择弹窗」（网格展示道具、状态/价格角标、未解锁局内一键解锁确认、游客登录引导、余额显示、免费轻互动区插槽）；
     - 渲染「反手回敬」轻浮条；
     - 自动读取 `ui-motion.js` 动效强度分级：
       - `full`：抛物线双层动画 + 8 帧 PNG 雪碧图 + CSS 粒子 + 目标受击动效 + 轻震动；
       - `reduced`：省去抛物线与粒子，目标头像处淡入放大图标轻晃；
       - `off`：静默，仅显示文字弹幕。
   - **座位锚点统一采集策略（核心推荐）**：
     - 4 个游戏仅需在每个座位头像外层容器挂统一属性/类名（如 `class="... prop-anchor" data-prop-seat="{{seatIndex}}"`）；
     - 收到新道具事件准备起飞前，`fb-prop-stage` 调用宿主页面提供的 `measureAnchors()`（通过 `createSelectorQuery().selectAll('.prop-anchor').boundingClientRect()` 采集真实中心坐标 `{ x, y }` px 值，并在当前人数/屏幕尺寸不变时缓存）。
     - **优势**：一套像素级抛物线代码同时适配炸金花 3～8 人、德州 2～6 人、五子棋横向双人顶栏、中国象棋上下红黑头像，彻底告别不同屏幕比例手算百分比偏移的痛点！

### 4.2 四款游戏具体接入点

| 游戏 | 头像触发入口 | 音频协同点 | 屏蔽开关位置 |
| :--- | :--- | :--- | :--- |
| **炸金花** | 替换 [table/chat.wxml#L62-L75](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/three-card/table/chat.wxml#L62-L75) 的 `.chat-interact` 为 `<fb-prop-stage>`；`openChatReactions` 仍保留 `duel` 比牌优先逻辑 | 复用 [table/audio.js](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/three-card/table/audio.js) 新增 `prop` 声道：遵守 `micActive` 静音、`cueGain` 语音压低、`effects` 开关；不打断 `teahouse` 配乐与 `speech` 操作播报 | 牌桌右上角「更多」菜单新增「互动道具特效」开关 |
| **德州扑克** | 与炸金花共用，弹窗顶部保留「牌友详情 ›」按钮回调 `chatMemberProfile` | 同上（`HoldemAudio` 继承自 `TableAudio`） | 「更多」弹层新增「互动道具特效」开关 |
| **五子棋** | 在 [gomoku/table/index.wxml#L80-L89](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/gomoku/table/index.wxml#L80-L89) 对手头像区增加 `bindtap="openBoardProps"`（仅好友联机显示轻互动角标）；[board-online.js](file:///Users/mac/Documents/工作/funbox/miniprogram/utils/board-online.js) 监听 `onInvalidate(version, sequence)` 拉取增量 `props` | 独立 `PropAudio` 遵守棋类 `data.sound` 开关，页面 `onHide` / `onUnload` 释放 | 棋盘「设置」弹层（`board-sheets.wxml`）新增「互动道具特效」开关 |
| **中国象棋** | 在 [xiangqi/table/index.wxml#L81-L86](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/xiangqi/table/index.wxml#L81-L86) 顶部对手头像增加 `bindtap="openBoardProps"`；双方头像分别标记 `data-prop-seat` | 同五子棋，共用 `board-page.js` / `board-online.js` | 同五子棋，共用 `board-sheets.wxml` |

### 4.3 积分商城改造要点（`miniprogram/packages/points/`）

1. **商城分类 Tab**：将 [points/index.wxml#L162](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/points/index.wxml#L162) 的原空白占位 `高级功能`（`data-id="tools"`）改为 **`互动道具`（`data-id="props"`）**，保留 3 等分 `fb-spring-seg` 动画样式零改动。
2. **道具商品卡**：
   - 使用 `<fb-asset src="table-props/props-icons.png" ... />` 或单款/精灵裁切展示（注意 [points.test.js#L19](file:///Users/mac/Documents/工作/funbox/miniprogram/tests/points.test.js#L19) 禁止 `art/{{` 动态本地路径，走在线 `<fb-asset>` 天然合规！）；
   - 卡片价格行：
     - `unlockPrice > 0 && !owned`：`[币] {unlockPrice} 积分`；
     - `owned || unlockPrice === 0`：`已拥有` / `免费解锁`（蓝字），副标显示 `{usePrice > 0 ? usePrice + '分/次' : '使用免费'}`。
3. **道具详情视图（`view === 'prop-detail'`）**：
   - 展示道具大图、描述、适用游戏标签、解锁价与单次使用消耗价；
   - 提供 **「预览动画与音效」** 按钮（本地直接播放一次雪碧图帧动画 + MP3 音效，不消耗积分）；
   - 底部按钮：未解锁时「确认解锁（{unlockPrice} 积分）」（余额不足显示「立即签到 +{reward} 积分」）；已解锁显示「已永久解锁」。
4. **我的权益 & 积分明细**：
   - `view === 'owned'` 分区展示「已解锁主题」与「已解锁互动道具」；
   - `view === 'history'` 按 `propKind` 格式化文案：`解锁道具 · {名称}` / `互动道具 · {名称}` / `道具积分退回 · {名称}`。

### 4.4 小程序管理工作台页面设计（`miniprogram/packages/admin/props/`）

1. **工作台注册**：
   - 在 [packages/admin/workbench/index.js](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/admin/workbench/index.js) `MODULES` 新增：
     `{ id: "props", title: "互动道具", description: "配置道具上下架、解锁与消耗积分", permission: "props.manage" }`；
   - 在 [packages/admin/workbench/index.wxml](file:///Users/mac/Documents/工作/funbox/miniprogram/packages/admin/workbench/index.wxml) 为 `item.id === 'props'` 使用 `<fb-asset class="workbench-icon-img" src="table-props/admin-icon.png" fallback="" mode="aspectFit" />`（配合浅蓝圆角衬底与兜底文字，**严禁**在 `workbench/icons/` 新增本地 PNG）。
2. **互动道具管理页（`admin.props`）**：
   - 复用 `adminPage({ templateKey: "admin.props", required: "props.manage", ... })`；
   - **道具卡片列表**：每款道具展示在线缩略图、名称、`enabled` 上下架开关、**永久解锁积分**数字输入框（`0..100000`）、**单次消耗积分**数字输入框（`0..10000`），并附快捷填充胶囊（`0` / `1` / `2` / `5` / `10` / `20`）；
   - **防刷限频卡片**：`最小间隔(ms)`、`时间窗(秒)`、`窗内最大连发次数`；
   - **保存保护**：检测 `dirty` 状态，点击保存时弹出差异摘要确认弹窗（逐项列出变更前后价格，如 `砸番茄：单次消耗 1 → 2 积分`），提交带 `revision` 乐观锁；冲突时提示刷新重试；
   - **最近变更记录**：折叠/列表展示最近 10 条调价审计（操作人、时间、变更摘要）。

---

## 5. 美术与音频素材生成规范（交给素材生成 AI 执行）

> **致素材生成 AI**：请严格按本节的画风、尺寸、透明通道、网格对齐、命名与音频参数生成全部资源，并存放至仓库根目录 **`frontend/assets/table-props/`**。任意一项魔数、透明度或命名不符合规范，都会导致构建脚本 `build-mini-assets.mjs` 或 iOS 真机渲染失败。

### 5.1 全局视觉风格与对比度规范

1. **统一画风（锚定现有牌桌）**：
   - 参考仓库现有聊天表情图集 `frontend/assets/three-card/chat-faces.png`（600×360）与 `frontend/assets/three-card/chat-bluff.png`（600×120）；
   - 风格定义为：**Q 版轻拟物卡通 2.5D 风格**——造型圆润可爱、体块饱满、柔和高光+轻微渐变立体感、明快高饱和色彩、干净利落，**不要**写实摄影风、**不要**像素风、**不要**复杂细碎铅笔线稿。
2. **双背景清晰度硬要求（防止白底消失）**：
   - 所有道具会同时渲染在**深海蓝绿牌桌**、**暖木纹棋盘**和**纯白色卡片**上；
   - 每个道具与粒子主体必须带有**统一粗细的暖深色外描边**（在 240×240 画布上描边约 `4px～6px`，推荐使用深暖棕 `#3A2318` 或深靛灰 `#24304A`，避免生硬纯黑）以及适当的内部明暗对比；
   - 白色元素（如卡布奇诺奶泡、蒸汽、玫瑰高光、水花、鸡蛋壳）必须带有淡暖灰/淡冰蓝阴影与清晰外描边，**绝不允许出现无描边的纯白剪影**。
3. **绝对禁止项**：
   - **严禁内嵌任何文字**（禁止出现中文、英文、拟声词如 `BOOM` / `SPLASH` / `CAFE`）；
   - **严禁假透明棋盘格背景或纯白/纯黑矩形底色**，必须输出真实 **RGBA 32 位透明通道 PNG**（最终可用 `pngquant` 压为带完整 Alpha 通道的 8-bit PNG，严禁使用 WebP / GIF / JPEG）；
   - **严禁跨格裁切溢出**：雪碧图与图集每个单元格四周必须留出 **10% 安全边距**，防止小程序缩放时相邻帧边缘渗漏产生 1px 杂线；
   - **严禁帧间重心漂移**：同一张 8 帧命中雪碧图中，目标头像中心固定在每格正中央 `(96, 96)`，所有爆裂/倾倒/光效均围绕该中心点展开，不得左右上下乱跳。

### 5.2 图片素材精确清单（共 10 个 PNG）

全部存放于 `frontend/assets/table-props/`，命名严格匹配正则 `/^[a-z0-9-]+\.png$/`：

| 文件名 | 尺寸 (px) | 布局规格 | 单文件体积上限 | 用途与绘制要求 |
| :--- | :---: | :--- | :---: | :--- |
| `props-icons.png` | `960 × 480` | **4 列 × 2 行** 均分网格<br>每格严格 `240 × 240` | ≤ 90 KB | **8 款道具主图标 + 飞行本体图**。必须严格按从左到右、从上到下的顺序排布：<br>第 1 行：`[0] tomato`（鲜红饱满带绿蒂番茄）、`[1] cappuccino`（陶瓷白杯装满拉花爱心卡布奇诺，带小碟与微蒸汽）、`[2] rose`（娇艳红玫瑰配绿叶丝带小花束）、`[3] egg`（暖米色圆润卡通鸡蛋，带轻微反光）；<br>第 2 行：`[4] splash`（蓝色卡通小水桶微倾、桶口泛起水花）、`[5] bomb`（圆滚滚黑蓝卡通炸弹，顶部导火索冒橙红小火星）、`[6] cheers`（两只微倾碰在一起的泡沫金黄啤酒杯/欢聚杯，中间带小金星）、`[7] chicken`（呆萌惊慌小黄鸡，翅膀扑腾，呼应「抓鸡」）。<br>每个主体居中占格子 76%～80%，姿态适合旋转抛投。 |
| `admin-icon.png` | `128 × 128` | 单图，圆角主体居中 | ≤ 12 KB | **管理工作台「互动道具」模块入口图标**。建议画成明快活力蓝紫/暖金渐变底色的趣味礼盒或「番茄+闪星」组合徽章，在纯白与浅灰底色上边界清晰。 |
| `fx-tomato.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **砸番茄命中动画**：<br>F1 番茄临撞扁平挤压 → F2 瞬间爆裂中心溅出大片红汁 → F3 红汁呈星形放射+小番茄籽/绿蒂飞出 → F4 汁液定型在头像区域并出现垂滴 → F5–F6 红色番茄汁沿下方缓缓拉长流淌 → F7–F8 碎块消散、汁液渐隐淡出。 |
| `fx-cappuccino.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **倒卡布奇诺命中动画**：<br>F1 咖啡杯从右上方倾斜出现 → F2 倾倒出丝滑棕褐色咖啡液柱 → F3–F4 下方泛起奶泡漩涡并浮现清晰白色爱心拉花 + 暖金圆环光晕 → F5 咖啡杯退场，爱心拉花与两条弯曲热气上升 → F6–F7 热气舒展飘散伴随细小暖色闪点 → F8 柔和淡出。 |
| `fx-rose.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **献玫瑰命中动画**：<br>F1 花束抵达中心微微放大 → F2 绽放粉金光芒+第一批花瓣弹出 → F3–F4 6～8 片玫瑰花瓣呈环状绚丽绽放+小闪星 → F5–F6 花瓣优雅飘散下坠 → F7–F8 光芒与花瓣轻柔消散。 |
| `fx-egg.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **扔鸡蛋命中动画**：<br>F1 鸡蛋撞击瞬间出现锯齿裂纹 → F2 蛋壳向两侧裂开飞出，蛋白蛋黄爆出 → F3 鲜黄圆蛋黄贴在中央+白色蛋液溅开+两颗卡通晕眩小金星 → F4–F6 蛋黄蛋液向下缓缓滑落拉丝 → F7–F8 碎壳消失、蛋液渐隐。 |
| `fx-splash.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **泼冷水命中动画**：<br>F1 蓝白水波从上方猛扑而下 → F2–F3 中心激起环形巨大水花+四散水滴 → F4 冰蓝冷雾光圈扩散+几颗小冰晶闪烁 → F5–F6 水珠沿四周滑落 → F7–F8 水雾与水滴淡出。 |
| `fx-bomb.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **小炸弹命中动画**：<br>F1 炸弹膨胀发红、导火索强闪 → F2 橙白强光球核心爆开 → F3–F4 夸张的卡通蘑菇烟云（橙红火光外圈+灰黑圆润烟团+火星） → F5–F6 火光退去，留下一团卡通灰黑蓬松烟雾笼罩头像 → F7–F8 烟雾向四周散开变淡消失。 |
| `fx-cheers.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **干杯碰杯命中动画**：<br>F1 两只啤酒杯分居左右微倾靠近 → F2 中心「碰杯」撞击瞬间爆发白色+金黄十字星光 → F3–F4 杯口溅出丰盈泡沫与金黄水珠 → F5–F6 双杯微弹晃动、气泡向上飘浮 → F7–F8 气泡与星光优雅淡出。 |
| `fx-chicken.png` | `1536 × 192` | **8 列 × 1 行** 横向雪碧图<br>每格严格 `192 × 192` | ≤ 55 KB | **抓小鸡命中动画**：<br>F1 卡通小鸡急刹着陆惊慌张嘴 → F2–F3 一只俏皮圆润小手/光圈“抓住”小鸡，炸出几根鹅黄小羽毛+惊叹星 → F4–F5 小鸡扑棱翅膀蹦跳两下 → F6–F7 羽毛缓缓飘落 → F8 一起淡出。 |

### 5.3 音频素材精确清单（共 9 个 MP3）

全部存放于 `frontend/assets/table-props/`，命名严格匹配正则 `/^[a-z0-9-]+\.mp3$/`：

- **统一编码参数**：`MPEG-1 Layer III (.mp3)`、**44.1 kHz**、**单声道（Mono）**、**64 kbps**（与现有 `frontend/assets/three-card/chat-pop.mp3` 一致）；
- **文件头要求**：必须为标准 ID3 标签头或合法 MP3 帧同步头（通过 `build-mini-assets.mjs` 字节校验）；
- **剪辑与响度要求**：首尾裁剪至静音 `≤ 30ms`（避免播放延迟感）；集成响度统一至 **-16 ~ -14 LUFS**，真峰值 `≤ -1.0 dBTP`；单文件体积控制在 **4 KB ~ 14 KB**；严禁使用带版权争议的影视原声切片，采用拟音/原创卡通音效。

| 文件名 | 建议时长 | 听感与声音设计描述 |
| :--- | :---: | :--- |
| `sfx-throw.mp3` | `0.30s ~ 0.45s` | 轻快卡通抛投「嗖——」破风声，音调微扬，清脆不刺耳（所有道具起飞可选共用） |
| `sfx-tomato.mp3` | `0.45s ~ 0.65s` | 湿润饱满的卡通「啪叽」爆汁砸中声，带轻微黏稠溅射感，幽默不恶心 |
| `sfx-cappuccino.mp3` | `0.80s ~ 1.10s` | 温暖清澈的「咕噜咕噜」倒咖啡液声，尾声接一声优雅轻快的「叮~」瓷杯/拉花提示音 |
| `sfx-rose.mp3` | `0.65s ~ 0.90s` | 梦幻竖琴上行滑音 + 轻脆「叮铃」星光音，愉悦赞美氛围 |
| `sfx-egg.mp3` | `0.45s ~ 0.65s` | 脆壳「咔嚓」破裂声紧接轻滑「啪嗒」蛋液落点声，带一点点俏皮卡通滑稽感 |
| `sfx-splash.mp3` | `0.65s ~ 0.90s` | 干脆利落的「哗啦！」泼水声，尾段带轻微水滴清脆回响 |
| `sfx-bomb.mp3` | `0.70s ~ 1.00s` | 0.15s 极短「嘶」引线声接扎实有趣的卡通低频「砰！」闷爆声（不刺耳不炸麦） |
| `sfx-cheers.mp3` | `0.55s ~ 0.80s` | 清脆玻璃杯「叮当！」碰撞声 + 短促爽快的汽水/啤酒起泡嘶声 |
| `sfx-chicken.mp3` | `0.55s ~ 0.85s` | 活泼搞笑的卡通小鸡「咯咯哒 / 叽叽！」短促惊叫 + 扑腾声 |

### 5.4 素材入库前的自动核验方法

素材生成并放入 `frontend/assets/table-props/` 后，实施 AI 必须运行以下核验：
1. 校验文件数量共 19 个（10 PNG + 9 MP3），命名全部小写+连字符；
2. 用 `file frontend/assets/table-props/*` 核验每个 PNG 尺寸与 non-interlaced、每个 MP3 采样率与单声道；
3. 运行 `node frontend/scripts/build-mini-assets.mjs frontend/dist` 确认零报错且魔数/SHA-1 生成成功；
4. 用简单脚本（Node + `pngjs`，仓库已安装 `pngjs`）抽检每个 PNG 确实含透明像素（`alpha === 0` 占比 > 10%）且非纯白/纯黑单色图；
5. 网站发布后运行 `node scripts/verify-mini-media.cjs table-props` 校验线上 HTTP 200、`Content-Type` 与 SHA-1 摘要。

---

## 6. 分阶段实施清单（按序推进，每阶段可独立验证）

### 阶段 1：Go 后端道具定价、积分流水与权限底座
- **涉及文件**：
  - 新增：`backend/internal/miniadmin/props.go`、`backend/internal/miniadmin/props_test.go`
  - 修改：`backend/internal/miniadmin/store.go`（新增 `PropsManage` 权限与建表调用）、`backend/internal/miniadmin/rewards.go`（升级 `mini_points_ledger` VIEW、`Wallet` 增加 `OwnedProps`、`PointsEntry` 增加 `PropID`/`PropKind`）、`backend/internal/miniadmin/points_ledger.go`（适配三段排序与道具流水 `Source`）
  - 新增：`backend/internal/httpapi/props_handlers.go`、`backend/internal/httpapi/props_handlers_test.go`
  - 修改：`backend/internal/httpapi/mini_admin_handlers.go`（注册 `/api/v1/mini-admin/props`、`/api/v1/miniprogram/props/*`，扩展 `summary`）
- **核心验收**：
  - `mini_points` 既有签到/主题兑换完全无回归；
  - 管理员改价乐观锁冲突返回 `409`、写入审计表；
  - 解锁与消耗严格幂等（同 `requestId` 重试不重复扣分）；
  - `expectedUnlockPrice` / `expectedUsePrice` 不匹配时返回 `409 prop_price_changed` 不扣分；
  - 退款补偿可正确恢复余额并在流水可见。

### 阶段 2：四款游戏后端道具事件通道与跨库编排
- **涉及文件**：
  - 修改：`backend/internal/score/store.go`（`battle_chat`/`holdem_chat` 增列 `prop_id`；新建 `board_props` 表）
  - 修改：`backend/internal/score/battle_chat.go`、`backend/internal/score/holdem_chat.go`（支持 `PropID` 校验、预检与写入）
  - 新增：`backend/internal/score/board_props.go`、`backend/internal/score/board_props_test.go`（五子棋/象棋道具预检、限频、写入、增量查询）
  - 修改：`backend/internal/score/gomoku.go`（`GomokuCommand` / `GomokuView` 扩展）
  - 修改：`backend/internal/httpapi/battle_handlers.go`、`backend/internal/httpapi/holdem_handlers.go`、`backend/internal/httpapi/gomoku_handlers.go`（实现 `action: "prop"` 两阶段扣费+失败退款+WebSocket 广播）
- **核心验收**：
  - 炸金花/德州/五子棋/象棋发送道具均不改动房间 `version` 与 `idleUntil`；
  - 并发离座写入失败时自动触发 `RefundPropUse`，积分不丢；
  - 游客对 `0/0` 免费道具可发送，对付费/需解锁道具返回 `401 prop_login_required`；
  - 运行 `cd backend && go test ./...` 全绿。

### 阶段 3：小程序管理工作台 + 积分商城前端接入
- **涉及文件**：
  - 新增：`miniprogram/packages/admin/props/index.{js,json,wxml,wxss}`、`backend/internal/miniadmin/pilots/admin.props.json`
  - 修改：`miniprogram/app.json`、`backend/internal/miniadmin/template-pages.json`（随后运行 `node scripts/sync-mini-templates.cjs`）
  - 修改：`miniprogram/packages/admin/utils/admin.js`、`miniprogram/packages/admin/workbench/index.{js,wxml}`
  - 修改：`miniprogram/packages/points/index.{js,wxml,wxss}`（商城「互动道具」分类、详情试看与解锁、「我的权益」分组、「积分明细」道具文案）
  - 补充单测：`miniprogram/tests/admin-props.test.js`、更新 `miniprogram/tests/admin-workbench.test.js`、`miniprogram/tests/points.test.js`
- **核心验收**：
  - `node scripts/sync-mini-templates.cjs --check` 通过；
  - 权限校验：无 `props.manage` 权限看不到入口且接口被拒，负责人与被授权管理员正常读写；
  - 积分商城道具页、试看、解锁、余额更新、明细展示全通；无任何包内新增素材。

### 阶段 4：通用动画引擎组件 + 四款游戏前端接入
- **涉及文件**：
  - 新增：`miniprogram/utils/table-props.js`、`miniprogram/components/fb-prop-stage/index.{js,json,wxml,wxss}`
  - 修改（炸金花 & 德州）：
    - `miniprogram/packages/three-card/table/{chat.js,chat.wxml,chat.wxss,audio.js,index.js,index.json,index.wxml}`
    - `miniprogram/packages/three-card/holdem/{index.js,index.json,index.wxml,session.js}`
  - 修改（五子棋 & 中国象棋）：
    - `miniprogram/utils/board-online.js`、`miniprogram/utils/board-page.js`
    - `miniprogram/templates/board-sheets.wxml`
    - `miniprogram/packages/gomoku/table/index.{json,wxml,wxss}`
    - `miniprogram/packages/xiangqi/table/index.{json,wxml,wxss}`
  - 补充单测：`miniprogram/tests/table-props.test.js`、更新 `three-card-chat.test.js` / `holdem.test.js` / `gomoku.test.js` / `xiangqi.test.js`
- **核心验收**：
  - 4 款游戏均支持点对手头像选道具、抛物线飞行、命中雪碧图帧动画、受击反馈、连击计数、反手回敬、屏蔽开关与局内一键解锁；
  - 炸金花比牌选人、德州牌友详情、棋类人机模式均无回归冲突；
  - 动效偏好（完整/轻量/关闭）与开麦静音规则均生效；
  - 历史旧消息（> 2.5s）切回前台绝不补播动画与声音。

### 阶段 5：在线素材接入、构建校验与发布验收
- **涉及文件**：
  - 素材目录：`frontend/assets/table-props/*`（由素材生成 AI 交付的 10 PNG + 9 MP3）
  - 修改：`frontend/scripts/mini-asset-source.cjs`、`frontend/scripts/build-mini-assets.mjs`、`miniprogram/config/asset-seed.js`、`miniprogram/tests/online-assets.test.js`
- **发布顺序**：
  1. 先部署 Go 后端（完全兼容老版本小程序）；
  2. 构建并发布网站静态资源（`node frontend/scripts/build-mini-assets.mjs frontend/dist`），运行 `node scripts/verify-mini-media.cjs table-props` 校验线上清单、MIME 与 SHA-1；
  3. 上传并发布小程序。

---

## 7. 验收矩阵（严格区分自动化检查与 iOS 真机验收）

交付实施结果时，**必须分别如实汇报以下两部分结果，未完成的真机项必须明确标注“未验证”**。

### 7.1 自动化检查（本地/CI 必跑全绿）
- [ ] Go 后端：`cd backend && go test ./...`（覆盖道具定价、乐观锁、积分扣费/退款幂等、4 款游戏协议与限频）。
- [ ] 小程序全量测试：`node --test miniprogram/tests/*.test.js`（含 `online-assets.test.js`、`local-images.test.js`、`package-size.test.js`、`points.test.js`、`admin-workbench.test.js` 及新增道具单测）。
- [ ] 模板一致性：`node scripts/sync-mini-templates.cjs --check`。
- [ ] 代码包核对：确认 `miniprogram/` 主包与分包均未新增任何 PNG/JPG/MP3 素材，主包未压缩估算体积 `< 2048 KB`。
- [ ] 线上素材校验（网站发布后）：`node scripts/verify-mini-media.cjs table-props`。

### 7.2 iOS 真机验收清单（清缓存冷启动新预览包）
- [ ] **管理工作台调价**：用负责人/授权管理员打开「我的 → 管理工作台 → 互动道具」，确认入口图标在白底卡片清晰显示；修改某道具解锁价与单次消耗价保存后，切回游戏确认展示价实时变化；模拟双人同时改价触发冲突提示。
- [ ] **积分商城闭环**：在「我的 → 积分中心 → 权益商城 → 互动道具」点击试看动画与音效，确认解锁后「我的权益」与「积分明细」同步正确展示。
- [ ] **调价防误扣**：玩家停留在互动卡不刷新，管理员后台涨价后，玩家点击发送确认收到「价格已更新」提示且积分未按新价静默扣除。
- [ ] **4 款游戏真机演出**：
  - 炸金花（3 人桌 & 6～8 人桌）：抛物线起止点对准双方头像中心，8 帧雪碧图透明无白边/无串边，连发 `×2/×3` 流畅不掉帧，比牌选人不冲突；
  - 德州扑克：点对手头像同时可使用道具与打开「牌友详情」；
  - 五子棋 & 中国象棋：好友联机双方互砸动画精准落到顶部/底部头像，不遮挡棋子落子操作，人机模式不扣分。
- [ ] **语音与弱网边界**：牌桌连麦开麦时道具音效静音、只听时自动压低；开启「屏蔽互动道具」后不播动画与音效；弱网/断网未下载图片时降级为 Emoji 图标且可点击，恢复联网后自动显示高清 PNG；切后台重进房间不重播旧道具动画。
