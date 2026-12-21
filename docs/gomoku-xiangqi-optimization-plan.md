# 小程序五子棋 & 中国象棋综合优化方案

> 文档用途：供后续开发 / AI 代理直接按项执行的改造清单。覆盖 **AI 棋力与规则修复、小程序性能与 Bug 修复、UI/UX 体验升级、包体积与在线资源迁移** 四个维度，所有问题均基于当前仓库代码实查定位。
> 编写日期：2026-12-21

---

## 0. 执行红线与前置必读（动手前必看）

改动任何 `miniprogram/` 相关代码前，**必须先阅读并严格遵守**：

1. [AGENTS.md](../AGENTS.md)
2. [小程序 AI 开发必读规范](miniprogram-development-guide.md)
3. [iOS 真机图片与图标排查清单](miniprogram-ios-images.md)
4. [小程序 README：在线图片与缓存](../miniprogram/README.md#在线图片与缓存)

### 必须遵守的四条硬约束

- **素材在线化红线**：**禁止**把新增或替换的图片、音频放进 `miniprogram/`（含主包、分包、测试目录、打包忽略目录），**禁止** Base64 / Data URI 内联。新增或修改素材（如象棋 5:4 分享封面、五子棋音效、压缩替换的棋盘/插画/音频）必须将源文件放至仓库根目录 `frontend/assets/gomoku/` 或 `frontend/assets/xiangqi/`，按[在线图片与缓存](../miniprogram/README.md#在线图片与缓存)接入 `https://xwhub.cn/miniprogram/`，图片使用 `<fb-asset>`，音频复用 `miniprogram/utils/online-assets.js` 按需下载缓存。
- **主题适配边界**：按最新规范，**主题适配仅强制要求入口图片**（发现、搜索、最近使用等卡片）兼容全部现有主题；点击进入后的棋类功能页**可以使用固定配色，无需跟随主题切换**。修改功能页配色方案时见下文 [P2-1](#p2-1-深色角色皮肤与暖黄主题视觉冲突治理)。
- **代码同步脚本**：
  - 修改 `frontend/features/games/gomoku-engine.ts` 后，必须运行 `node scripts/sync-mini-gomoku.cjs`（检验：`--check`）。
  - 修改 `frontend/features/games/xiangqi-engine.ts` 后，必须运行 `node scripts/sync-mini-xiangqi.cjs`（检验：`--check`）。
  - 修改 `backend/internal/miniadmin/pilots/game.gomoku.json` 或 `game.xiangqi.json` 后，必须运行 `node scripts/sync-mini-templates.cjs`。
- **发布顺序与验收区分**：涉及 Go 后端规则/字段变更时，先部署后端再发布小程序；涉及在线素材时，先发布网站资源并运行 `node scripts/verify-mini-media.cjs <功能名>` 校验线上清单与摘要。交付说明必须明确区分**自动化检查结果**与 **iOS 真机验收结果**。

---

## 1. 优化项总览与推荐实施顺序

建议按 **阶段 1（修 Bug 与核心体验）→ 阶段 2（UI/交互打磨与双游戏齐平）→ 阶段 3（包体与在线资源迁移）** 分批提交 PR，每批独立跑通回归测试。

| 编号 | 优先级 | 适用游戏 | 优化主题 | 影响层级 |
| :--- | :--- | :--- | :--- | :--- |
| [P0-1](#p0-1-五子棋高手-ai-叶子评分符号反转-bug-与棋型识别增强) | P0 | 五子棋 | 修复 `evaluateBoard` 评分符号反转 Bug + 跳三/跳四/双杀识别 | Web & 小程序引擎 |
| [P0-2](#p0-2-象棋-ai-位置表坐标错误未翻转与中高级棋力重构) | P0 | 象棋 | 修复 PST 红方未翻转/死区零分 + 中级防送子 + 高级迭代加深/静态搜索 | Web & 小程序引擎 |
| [P0-3](#p0-3-象棋规则完整度与中文记谱消歧) | P0 | 象棋 | 60 回合自然限着、三次重复局面/AI 防绕圈、中文记谱前/后消歧、用字统一 | 引擎 + Go 后端 |
| [P1-1](#p1-1-五子棋放大模式-movable-view-自动聚焦归位失效修复) | P1 | 五子棋 | 修复 `movable-view` 同值 `setData` 不归位 + 开启拖动惯性 | 小程序前端 |
| [P1-2](#p1-2-交互热路径去重算与-setdata-增量更新) | P1 | 双游戏 | 象棋单子合法落点 + 局面复用 + 路径增量更新；五子棋增量更新 `stones` | 小程序前端 |
| [P1-3](#p1-3-ai-同步计算去阻塞与思考态反馈) | P1 | 双游戏 | 时间片分帧或 Worker 异步搜索 + 提示/AI 思考状态反馈 | 小程序前端 |
| [P1-4](#p1-4-极矮屏样式笔误修复与-ios-音频可靠性优化) | P1 | 双游戏 | 修复 `board-ui.wxss:293` 选择器笔误；音频对象池/`seek(0)`/`onError` | 小程序前端 |
| [P2-1](#p2-1-深色角色皮肤与暖黄主题视觉冲突治理) | P2 | 双游戏 | 解决 12 套深色皮肤对比度失效 & 暖黄主题和木纹棋盘撞色问题 | 小程序样式 |
| [P2-2](#p2-2-对局核心交互手感升级) | P2 | 双游戏 | 五子棋落子方式开关/微调、象棋走子轨迹/吃子/将军边缘兜底、倒计时进度条、防误滑退局、联机乐观态 | 小程序前端 |
| [P2-3](#p2-3-布局信息层级与大厅等待房减负) | P2 | 双游戏 | 五子棋顶部 HUD 防截断、记住开局偏好、人机断点续玩、等待房一键复制房号+密码、棋盘坐标与外框 | 小程序前端 |
| [P2-4](#p2-4-结算复盘仪式感与双游戏能力齐平) | P2 | 双游戏 | `<fb-confetti>` 胜利彩带、象棋 5:4 分享图、五子棋战绩入口与音效补齐、复盘实时拖动、象棋棋谱列表、轮换先手 | 小程序 + 后端 + 在线素材 |
| [P3-1](#p3-1-拆分象棋引擎把-ai-移出主包) | P3 | 象棋 | 拆分轻规则/记谱与 AI 搜索，将 30 KB 象棋 AI 移入分包 | 构建 & 分包结构 |
| [P3-2](#p3-2-历史包内图片音频压缩与在线化迁移) | P3 | 双游戏 | 将 `packages/{gomoku,xiangqi}/art/` 约 1.34 MB 历史素材压缩并迁往 `https://xwhub.cn/miniprogram/` | 网站构建 & 小程序 |

---

## 2. P0：AI 引擎与规则核心缺陷修复

### P0-1 五子棋「高手」AI 叶子评分符号反转 Bug 与棋型识别增强

- **涉及文件**：
  - `frontend/features/games/gomoku-engine.ts`（同步目标：`miniprogram/packages/gomoku/engine.js`）
  - `frontend/tests/gomoku-engine.test.mjs`
  - `miniprogram/packages/gomoku/table/play.js`（`hint()` 同样调用 `hard`）
- **问题定位**：
  1. **严重 Bug — 叶子评估符号反转**（`miniprogram/packages/gomoku/engine.js#L199-L218`）：
     `evaluateBoard` 分别计算 `aiMoves = rankMoves(board, aiStone, humanStone, candidates, 2)` 和 `humanMoves = rankMoves(board, humanStone, aiStone, candidates, 2)`，然后返回 `aiScore - humanScore * 1.06`。
     但 `rankMoves` 内部公式为 `attackScore + defenseScore * 1.08 + centerBonus`。若 AI 拥有强进攻点 `A = 5,000,000` 而人类 `H = 0`：
     - `aiScore = 5,000,000`
     - `humanScore = 0 + 1.08 * 5,000,000 = 5,400,000`
     - `evaluateBoard = 5,000,000 - 5,400,000 * 1.06 = -724,000`（**负分！**）
     反之人类有活四（`H = 5,000,000, A = 0`）时，返回 `+100,000`（**正分！**）。这导致 3 层搜索未直接搜到五连时，**AI 会主动回避制造活三/活四，反而偏好送对手好点**。
  2. **棋型识别盲区**（`miniprogram/packages/gomoku/engine.js#L219-L261`）：
     `inspectDirection` 仅统计紧邻连续同色子，无法识别**跳活三（`_ X _ X X _`）**、**跳冲四（`X X _ X X` 的前置构成或 `X _ X X X`）**。
  3. **组合威胁（双杀）权重失衡**：
     四个方向直接线性相加，导致双活三（`110,000 × 2 = 220,000`）远低于单眠四（`700,000`），无法优先制造或封堵双活三、四三杀。
  4. **超时截断可能污染分数**：`minimax` 在 `now() >= deadline` 时直接 `break` 返回残缺分支值。
- **改造要求**：
  1. 重写 `evaluateBoard(board, aiStone, humanStone, nextStone)`：基于纯进攻棋型评估双方威胁总分（**严禁复用混入 `defenseScore` 的 `rankMoves`**），并给当前行棋方（`nextStone`）赋予先手威胁加成（例如轮到某方下且该方有冲四/活四时直接赋予近胜分）。
  2. 扩展方向评估：沿 4 个方向取以落点为中心的 9 格窗口（`[-4, +4]`），识别活四、冲四（含跳四）、活三（含跳活三）、眠三、活二；在单点四方向汇总时，对**双四 / 冲四+活三 / 双活三**叠加必杀级组合分。
  3. 搜索层改用原地落子/撤销（`board[idx] = stone; ...; board[idx] = null;`）替代每节点 `[...board]` 拷贝；改为迭代加深（depth 1 → 2 → 3 → 4），超时时丢弃未完成的当前层，安全返回上一完整层最佳着法。
- **验收标准**：
  - 单元测试验证：AI 拥有活三/活四且人类无威胁的局面，`evaluateBoard` 必须返回明确正值，且显著高于双方均势局面；人类拥有活三/活四时返回明确负值。
  - 单元测试验证：AI 能识别并封堵/制造跳活三（`_ X _ X X _`）与双活三。
  - 运行 `node scripts/sync-mini-gomoku.cjs --check` 与 `frontend/tests/gomoku-engine.test.mjs`、`miniprogram/tests/gomoku.test.js` 全绿。

---

### P0-2 象棋 AI 位置表坐标错误、未翻转与中/高级棋力重构

- **涉及文件**：
  - `frontend/features/games/xiangqi-engine.ts`（同步目标：`miniprogram/utils/xiangqi-engine.js`）
  - `miniprogram/packages/xiangqi/match.js`
  - `frontend/tests/xiangqi-engine.test.mjs`
- **问题定位**：
  1. **PST 未按红黑翻转**（`xiangqi-engine.ts#L59-L144`、`xiangqi-engine.js#L984-L997`）：
     `evaluateXiangqiBoard` 直接查 `PIECE_SQUARE[piece.type][indexOf(col, row)]`。棋盘坐标系黑方在上（row 0..4）、红方在下（row 5..9）。`PIECE_SQUARE.P` 的高分全在 row 6..8（+10 ~ +20），row 0..3 全为 0——结果**红兵在原位（row 6）得分高于过河后（row 4→0）**，红方 AI 抗拒拱兵过河。
  2. **PST 存在大量不可达死区**：
     - `E`（相/象）非零分仅在 `row 3` 和 `row 6`（相/象只能踩 0/2/4 或 5/7/9 行，整表永远输出 0）；
     - `A`（仕/士）非零分仅在 `row 3` 和 `row 6`（九宫仅在 0..2 和 7..9 行，整表永远输出 0）；
     - `K`（帅/将）非零分仅在 `row 6..8`（黑将九宫全 0，且 row 6 在九宫之外）。
  3. **「进阶（medium）」难度容易拿车吃有根兵**（`xiangqi-engine.js#L910-L916, L998-L1010`）：
     `medium` 直接取 `rankMoves[0]`（未搜对手应手），而 `rankMoves` 评分是 `captureScore * 3 + moveScore + (isSquareAttacked ? -30 : 0)`。车（900）吃有根兵（100）得 `+300 + 100 - 30 = +370`，远高于不吃子的正常发展着法。
  4. **「高手（hard）」搜索效率低、超时会选漏着、缺静态搜索**：
     - `rankMoves` 每次排序循环内部对每个着法重复克隆 90 格数组并重复调用不变的 `evaluateXiangqiBoard(board, color)`；
     - `negamax` 每次生成着法调用 `generateXiangqiLegalMoves`，对每一步伪合法着法克隆 90 格数组 + 全盘找将；
     - 无迭代加深，`match.js#L20` 仅给 `160ms` 预算，真机超时 `break` 时会返回残缺分支的极值；
     - 无吃子静态搜索（Quiescence Search），在 `depth === 0` 处遇到吃子链条产生严重地平线效应。
- **改造要求**：
  1. 统一约定 `PIECE_SQUARE` 表按**红方视角**（row 0 为对方底线、row 9 为己方底线）编写，涵盖 `R/H/C/P/E/A/K` 的合法有效位置（相：5/7/9 行对应点；仕：7/8/9 行九宫 5 点；帅：底线中路偏高；兵：未过河低、过河后至九宫前递增、沉底回落）；`evaluateXiangqiBoard` 查表时红方取 `(col, row)`、黑方取 `(col, 9 - row)`。
  2. 搜索改用原地 make/unmake 走子（记录 `captured`，回溯还原）并维护红/黑将位置缓存，避免在搜索树中反复 `[...board]` 与扫盘找将。
  3. 着法排序改用轻量 **MVV-LVA**（优先搜“小字吃大字”、将军着法、位置差提升），移除 `rankMoves` 内每步调用两次 `evaluateXiangqiBoard` 的冗余开销。
  4. 难度分级重构：
     - `easy`：1 层浅评 + 可控随机池，避免自杀送将即可；
     - `medium`：至少 2-ply（搜索对手一手反击）或引入基于被吃己方子力价值的静态交换扣分，杜绝拿车/马/炮白吃有根兵；
     - `hard`：**迭代加深（depth 1 → 2 → 3 → 4）+ Alpha-Beta + 吃子静态搜索（限制最大深度如 4 层）**，仅在整层搜完时采纳该层最佳着法，时间预算用尽时安全中止并返回上一完整层结果（小程序端预算可配合异步分片适当放宽到 300–500ms）。
- **验收标准**：
  - 单元测试验证：红兵过河得分严格高于初始位，且红黑镜像局面对称评分互为相反数；`E/A/K` 在实际合法位点上有非零合理分差。
  - 单元测试验证：`medium` 与 `hard` 在“车可吃有根兵”局面下不会拿车换兵；一步杀/两步杀局面 `hard` 必走杀着。
  - 运行 `node scripts/sync-mini-xiangqi.cjs --check` 及前后端测试全绿。

---

### P0-3 象棋规则完整度与中文记谱消歧

- **涉及文件**：
  - `frontend/features/games/xiangqi-engine.ts` -> `miniprogram/utils/xiangqi-engine.js`
  - `miniprogram/utils/xiangqi-board.js`
  - `miniprogram/packages/xiangqi/match.js`
  - `backend/internal/social/xiangqi_rules.go` & `backend/internal/score/gomoku.go`
- **问题定位**：
  1. 缺 **60 回合（120 半回合）无吃子自然限着**与**重复局面和棋/防绕圈**（设计文档 `docs/xiangqi-product-design-v1.md#L82` 已规划），残局 AI 或双方可无限来回踱步。
  2. 中文记谱 `getXiangqiMoveNotation`（`xiangqi-engine.js#L922-L943`）未处理同纵线多个同类棋子（如双车、多兵）的 **“前/后”（及三兵以上“前/中/后”）消歧**；且棋盘显示用 `帅/将`（`xiangqi-board.js#L4-L5`），记谱却输出 `帥/將`。
- **改造要求**：
  1. **自然限着**：统计连续无吃子半回合数，达到 120 步自动判和（理由：`自然限着和棋`），前后端（`match.js` 与 `xiangqi_rules.go` / `gomoku.go`）逻辑严格一致。
  2. **重复局面**：在棋局引擎中支持局面签名（如简化 Zobrist 或 90 格+行棋方字符串），单局同一局面出现 3 次时：
     - 人机 AI 在搜索根部对会导致重复局面的着法施加重惩罚（除非己方大劣求变），消除残局绕圈；
     - 联机与人机可按三次重复判和（或先在连续无进展重复达到阈值时判和，若暂不引入完整亚象联长将/长捉裁决，需在规则弹窗中写明当前判和口径）。
  3. **中文记谱修正**：同列存在 2 枚己方同类子（车/马/炮/兵/卒，相仕不要求或同样兼容）时，按各自前进方向输出 `前X` / `后X`（3 枚及以上兵卒按一~五或前中后区分）；统一将帅用字（统一为 `帅/将` 或统一繁体并同步棋盘与记谱）。

---

## 3. P1：小程序性能、卡顿与交互 Bug 修复

### P1-1 五子棋放大模式 `movable-view` 自动聚焦归位失效修复

- **涉及文件**：
  - `miniprogram/packages/gomoku/table/play.js`（`L104-L122`）
  - `miniprogram/packages/gomoku/table/index.wxml`（`L94-L95`）
- **问题定位**：
  - 用户放大棋盘后手动拖动，`onPan` 仅更新 `this.pan = { x: e.detail.x, y: e.detail.y }`，并未更新 `this.data.x/y`。当对手落子或用户点「提示」调用 `position()` 时，若算出的 `target` 恰好等于旧的 `this.data.x/y`，`setData({ x: target.x, y: target.y })` 对微信原生 `movable-view` 是 **no-op**，视图不会滚回焦点！
  - `inertia="{{false}}"` 导致放大后拖动生硬、缺乏惯性。
- **改造要求**：
  1. 在 `position()` 需要强制移动 `movable-view` 且 `target.x === this.data.x && target.y === this.data.y`（但与 `this.pan` 不同）时，先将 `x/y` 设为 `this.pan`（或微偏 0.5px），再在 `setData` 回调 / `wx.nextTick` 中设为最终 `target`，确保原生层可靠触发归位。
  2. 将 `movable-view` 的 `inertia` 设为 `{{true}}`（并验证快速滑动后不会误触 `tapCell`，已有 `touchMove >= 6` 判定 `dragged = true`，注意测试惯性滑停期间轻点棋盘的行为）。
  3. 放大模式下在 `.viewport` 四边依据当前 `pan` 坐标叠加极轻的边缘内阴影，提示用户外侧仍有可拖动区域。

---

### P1-2 交互热路径去重算与 `setData` 增量更新

- **涉及文件**：
  - `miniprogram/utils/xiangqi-board.js`（`L28-L47`）
  - `miniprogram/packages/xiangqi/table/play.js`（`L154-L175`）
  - `miniprogram/templates/xiangqi-board.wxml`（`L15-L18`）
  - `miniprogram/packages/gomoku/table/board.js`（`L11-L27`）
  - `miniprogram/packages/gomoku/table/play.js`
- **问题定位**：
  - **象棋**：每次点选棋子，`tapCell` 会从头重放 `g.moves`（`board.position`），`board.diagram` 再次从头重放 **2 遍** `g.moves`，并调用 `legal(board, step)` 计算**全盘己方所有 16 枚棋子的合法走法**（其实只需选中那 1 枚的合法落点），随后全量 `setData` 90 个格子对象。此外，棋盘 32 枚棋子每个都渲染 `<image src="{{disks}}">`，移动或拖复盘条时频繁销毁重建 `<image>` 节点。
  - **五子棋**：每次落子或复盘步进都重建完整的 `stones` 对象（最高 225 项）全量 `setData`。
- **改造要求**：
  1. 在 `xiangqi-board.js` 新增 `legalFrom(board, fromId, step)`，只生成 `fromId` 单枚棋子的伪合法着法并校验不应将，选子/校验点击直接复用，避免生成全盘走法。
  2. 象棋在页面实例上按 `moves` 长度缓存当前局面 `board`，选子 / 取消选子 / 换选时**只通过路径更新**受影响格子的 `mark`（例如 `["cells[" + displayIdx + "].mark"]: "target"`），以及 `selected` / `hint`，不再全量重写 90 项 `cells`。
  3. 五子棋普通单步落子采用路径增量更新（`["stones." + point]: { color, order }`、更新 `last` / `selected` 等）；仅在悔棋、重开、复盘大跨度跳转时做全量 `stones` diff 或重算。
  4. 评估用优化后的纯 CSS 立体棋子质感（`.xq-disk` 已有径向渐变与双环兜底）替代 32 个子内的 `<image class="xq-sprite">`，或保持 1 张缓存图并仅在样式允许时消除多余重绘（若移除 `disks.png`，同步更新 `xiangqi.test.js` 资源清单校验）。

---

### P1-3 AI 同步计算去阻塞与思考态反馈

- **涉及文件**：
  - `miniprogram/packages/gomoku/table/play.js`（`L75-L83, L150-L157`）
  - `miniprogram/packages/xiangqi/table/play.js`（`L114-L122, L177-L184`）
  - `miniprogram/templates/board-actions.wxml`、`miniprogram/templates/board-turn.wxml`
- **问题定位**：
  - 五子棋 `hard` 与「提示」最多同步阻塞逻辑层 **650ms**，象棋 **160ms+**；期间倒计时 `tick()` 停滞、用户连点「提示」或「悔棋」无响应。
- **改造要求**：
  1. 将五子棋和象棋的迭代加深搜索改造为**可取消的异步时间片搜索**（每个深度或每 N 个根节点通过 `setTimeout(..., 0)` 让出主线程，并校验 `epoch` / 局面版本号，若用户中途悔棋、切后台或退出则立即中止计算），或有条件使用微信小程序 `wx.createWorker`（注意降级回时间片方案以兼容测试和低版本库）。
  2. 点击「提示」时先置轻量计算态 `hinting: true`（禁用重复点击、按钮显示微反馈），算完再渲染建议标记并复位。
  3. AI 回合思考时，在回合提示文案「小橘思考中」旁加轻量动态省略号或呼吸点（减弱动效模式关闭动画）。

---

### P1-4 极矮屏样式笔误修复与 iOS 音频可靠性优化

- **涉及文件**：
  - `miniprogram/templates/board-ui.wxss`（`L290-L294`）
  - `miniprogram/packages/gomoku/table/play.js`（`L31-L40`）
  - `miniprogram/packages/xiangqi/table/play.js`（`L56-L68`）
- **改造要求**：
  1. **修复样式笔误**：将 `miniprogram/templates/board-ui.wxss` 第 293 行的 `.sheet .sheet > .sheet-body` 改为 `.sheet > .sheet-body`。
  2. **音频播放可靠性优化（防 iOS 吞音/截断）**：
     - 封装公共轻音效播放器（如 `miniprogram/utils/board-audio.js`）：按音效名维护小型 `InnerAudioContext` 池（或复用同 cue 实例，重播前调用 `seek(0)` 后再 `play()`，避免单一实例高频切 `.src` 立刻 `play()` 导致 iOS 丢音）。
     - 为所有 `InnerAudioContext` 绑定 `onError` 静默降级，不抛出未捕获异常；页面 `onUnload` 时统一 `destroy()` 池中全部实例，`onHide` 时统一 `stop()`。
     - 兼顾后续在线音频迁移（见 [P3-2](#p3-2-历史包内图片音频压缩与在线化迁移)），播放器应接受本地已校验缓存路径。

---

## 4. P2：UI 视觉适配与全链路交互体验升级

### P2-1 深色角色皮肤与暖黄主题视觉冲突治理

- **涉及文件**：
  - `miniprogram/templates/board-ui.wxss`
  - `miniprogram/templates/score-entry.wxss`（仅作用域限定在 `.board-game` 下覆盖，避免误伤记分房）
  - `miniprogram/templates/xiangqi-board.wxss`
  - `miniprogram/packages/gomoku/table/index.wxss`
  - `miniprogram/packages/xiangqi/table/index.wxss`
  - `miniprogram/utils/board-page.js`（若采用方案 A）
- **现存视觉问题清单**（已核实代码行号）：
  1. `board-ui.wxss#L11-L14`：`.board-game.role-skin` 未覆盖 `--fb-ink-secondary`（`#34425b`），导致规则页 `.rules`（`L249`）与确认框 `.confirm-copy`（`L228`）在 12 套深色角色皮肤下出现深灰字配深灰底。
  2. `board-ui.wxss#L198`：`.close view` 背景写死 `var(--fb-canvas)`（浅灰）配深色皮肤浅灰 `var(--muted)`，关闭叉号几乎不可见。
  3. `board-ui.wxss#L240-L241`：`.field input.invalid` 写死浅底 `#fff8f6` 配浅色 `var(--ink)`，表单报错变白字白底；`.warning` 暗红 `#b43c28` 在深底对比度不足。
  4. `board-ui.wxss#L157`：`.reply .neutral`、`.end-actions.card .neutral` 写死 `#eff3fa` / `#364660`。
  5. `board-ui.wxss#L180`：`.speaker.mute::after` 写死白色斜线阴影 `box-shadow: 1px 0 0 white`。
  6. `score-entry.wxss#L61-L90`：`.account-link` 写死 `#fff` / `#66758d` / `#e7efff` / `#2d5bff`。
  7. `xiangqi/table/index.wxss#L13-L14` & `board-ui.wxss#L119`：`.in-check.card` 写死浅粉渐变 `var(--fb-danger-soft)`，`.in-check .turn` 与 `.urgent` 写死暗红 `#ae3929`。
  8. `xiangqi-board.wxss#L34` & `gomoku/table/index.wxss#L21-L32`：棋盘内选中/目标点/建议/五连线直接复用 `var(--blue)`，在善逸/炼狱/悲鸣屿/鸣女等暖黄/琥珀主题下与暖木色棋盘严重撞色。
- **执行方案（二选一，推荐方案 A）**：
  - **方案 A（推荐，与最新开发规范对齐）**：
    - 依据 [miniprogram-development-guide.md](miniprogram-development-guide.md#2-新功能入口图片必须兼容全部现有主题)“**功能页可使用固定配色，无需跟随主题切换**”的原则，棋类页面固定使用清爽暖调/浅色专用配色（保留发现/搜索/最近使用里的入口卡片与入口图全主题兼容），不再把 `.role-skin` 的深色/暖黄变量注入到 `.board-game` 内部。
    - 注意：需检查 `miniprogram/tests/gomoku.test.js#L399` 与 `miniprogram/tests/xiangqi.test.js#L312` 中对 `.theme-winter` 的旧断言；若保留默认晴日 + 冬日初雪两套浅色主题，仅解除深色/高饱和 `.role-skin` 对功能页的覆盖，既能保留冬日氛围又能零成本规避深色与暖黄撞色。
  - **方案 B（若产品要求功能页继续完整跟随全部主题）**：
    - 逐项修复上述 1–7 处深色皮肤对比度（在 `.board-game.role-skin` 中补齐 `--fb-ink-secondary`、`--fb-canvas`、错误色、警告底色、关闭按钮与 `.account-link` 覆盖）；
    - **无论选 A 还是 B**，都必须将棋盘木面上的交互标记色（`--board-mark` / `--board-danger`）与外围主题色解耦，锁定高对比度钴蓝（如 `#2558e8`）与朱红（`#d93025`）。

---

### P2-2 对局核心交互手感升级

1. **五子棋落子方式可切换 + 可选微调准星**
   - 文件：`miniprogram/packages/gomoku/table/play.js`、`miniprogram/utils/board-page.js`、`miniprogram/templates/board-sheets.wxml`
   - 在五子棋「对局设置」中新增开关：**「二次点击确认落子」**（默认开启以兼容习惯与已有回归行为，用户可关闭切换为单点直落；或增加“放大模式免二次确认”选项），状态持久化至 `SETTINGS`。
   - 进阶交互（可选）：保留单点预选的同时，支持长按/按下拖动时显示十字准星与上移预览棋子，松手确认落点，大幅改善 15×15 小屏单手操作手感。

2. **象棋走子滑行轨迹动画与吃子反馈**
   - 文件：`miniprogram/templates/xiangqi-board.wxml`、`miniprogram/templates/xiangqi-board.wxss`、`miniprogram/packages/xiangqi/table/play.js`、`miniprogram/utils/xiangqi-board.js`
   - 走子后计算起点与终点在当前视口网格下的相对偏移（`dx = (fromDisplayCol - toDisplayCol) * 100%`, `dy = (fromDisplayRow - toDisplayRow) * 100%`），通过内联 CSS 变量驱动目标格棋子执行 `180ms` 从 `translate(dx, dy)` 滑入 `translate(0, 0)` 的动画（减弱动效/关闭动效自动降级禁用）。
   - 增强 `.xq-origin` 起点标记的辨识度（改用稍大且清晰的虚线圆环替代当前极小的棕色小点），吃子时给终点格加短暂红/金光晕与中强度震动 `haptics.tapMedium()`。

3. **象棋「将军」提示不静默丢失 + 已吃子/子力差条**
   - 文件：`miniprogram/packages/xiangqi/table/play.js`、`miniprogram/packages/xiangqi/table/index.wxml`、`miniprogram/packages/xiangqi/table/index.wxss`、`miniprogram/utils/xiangqi-board.js`
   - 当 `riverClear()` 为 `false`（河界中段被棋子占据）时，不再直接将 `flash` 置空，而是通过样式类（如 `.xq-flash--edge`）把「将军」胶囊自动偏移到棋盘顶部边缘并给棋盘外框加 `760ms` 红光脉冲，确保任何局面下“将军”都有清晰视觉反馈。
   - 顶部对手卡片同样绑定 `{{check && !canPlay ? 'in-check' : ''}}`，己方将军对手时双方视觉语义对称。
   - 在 `xiangqi-board.js` 中计算双方已吃对方棋子清单及子力差（按车 9/炮 4.5/马 4/相仕 2/兵 1 或简化整数分），以极紧凑微缩徽章展现在双方玩家信息栏的副行（宽度不足时自动省略，不挤占棋盘高度）。

4. **限时局倒计时视觉进度条**
   - 文件：`miniprogram/templates/board-turn.wxml`、`miniprogram/templates/board-ui.wxss`、`miniprogram/packages/gomoku/table/index.wxml`、`miniprogram/packages/xiangqi/table/index.wxml`
   - 当 `limit > 0 && phase === 'playing'` 时，在当前行棋方卡片底部边缘渲染一条 `2px~3px` 高的线性进度条（宽度百分比 = `remaining / limit * 100%`）；剩余 ≤ 5 秒切为警示红并加轻脉冲；轮到自己且剩余 ≤ 5 秒时，五子棋与象棋均给轻量震动或倒计时音效提醒。

5. **好友联机落子乐观反馈（待确认态）+ 对手在线态**
   - 文件：`miniprogram/utils/board-online.js`、`miniprogram/packages/gomoku/table/play.js`、`miniprogram/packages/xiangqi/table/play.js`
   - 提交在线 `move` 时，在 `this.command("move", ...)` 发出前先在页面 data 写入 `pendingMove`（五子棋在目标点渲染半透明呼吸棋子，象棋在目标点预览待确认落子），请求成功被正式快照覆盖，失败立即回滚并提示错误。
   - 后端 WebSocket / 房间心跳（可选增强）：在好友不限时对局中，记录双方最近在线时间戳，对手离线超过阈值（如 15s）在对手头像旁显示轻量「暂离」状态，减少无底线干等。

6. **防误滑退局（`wx.enableAlertBeforeUnload`）+ 人机残局断点续玩**
   - 文件：`miniprogram/utils/board-page.js`
   - 参照仓库里 `miniprogram/packages/notebook/editor/index.js#L177` 和 `miniprogram/packages/gift-ledger/session.js#L134` 的现成写法：
     - 当 `phase === "playing"` 时调用 `wx.enableAlertBeforeUnload?.({ message: online ? "对局进行中，退出后仍可在大厅继续回到棋局。" : "人机对局进行中，确定返回吗？" })`；
     - 回到 `entry` / `result` / `waiting` 时调用 `wx.disableAlertBeforeUnload?.()`。
   - 人机练习每落一手/悔棋后，将当前未结束对局的轻量快照（`mode, level, first, seconds, black, moves, elapsed, round, score`）写入按游戏和账号隔离的本机存储；再次打开大厅时若存在未完成人机局且无进行中好友局，展示「继续上次练习」入口（结束或重开时清除）。

---

### P2-3 布局、信息层级与大厅/等待房减负

1. **五子棋对局顶部 HUD 窄屏防截断**
   - 文件：`miniprogram/packages/gomoku/table/index.wxml`（`L79-L91`）、`miniprogram/packages/gomoku/table/index.wxss`（`L36-L42`）
   - 现状顶部单卡三列布局中 `.turn` 占去最多 42% 宽度，375px 以下屏双方昵称被截得只剩 2–3 个字。
   - 建议：高屏（`windowHeight >= 700`）可与象棋统一为“上对手、下自己”双卡布局（同步调整 `board-view.js` 中 `boardHeight` 计算）；或保留单卡时把中间 `.turn` 压缩为紧凑状态胶囊（≤ 30% 宽），释放横向空间给双方昵称与用时。

2. **持久化用户开局偏好 + 先手执子颜色锚点**
   - 文件：`miniprogram/utils/board-page.js`（`L35-L47, L134-L150`）
   - 将 `draft.mode`、`draft.level`、`draft.first`、`draft.seconds` 纳入 `SETTINGS` 持久化（仅恢复合法白名单值），避免高频人机玩家每次启动重复切换 Tab 和难度。
   - 在先手选项文案旁增加极轻的棋子色标提示（五子棋：`黑棋先手`，象棋：`红方先手`），降低新手理解成本。

3. **等待房顺手度优化**
   - 文件：`miniprogram/utils/board-online.js`（`L190-L192`）、`miniprogram/templates/board-lobby.wxml`
   - 房主等待页复制按钮支持**一键复制“房间码 + 密码”**口令（无密码时仅复制房间码），减少手动发两遍的麻烦。
   - 房主视角从 `seats === 1` 变为 `seats === 2`（好友入座）时，触发 `haptics.remindTurn()` + 轻提示音，提醒房主开局。

4. **五子棋外框质感与双游戏可选坐标标尺**
   - 文件：`miniprogram/packages/gomoku/table/index.wxss`、`miniprogram/packages/gomoku/table/index.wxml`、`miniprogram/templates/xiangqi-board.wxml`、`miniprogram/templates/xiangqi-board.wxss`
   - 给五子棋棋盘补充一圈类似 `.xq-board::after` 的细木质内边线，提升棋盘精致度。
   - 在棋盘边缘提供简洁坐标（五子棋 `A–O` / `1–15`，象棋红黑对应 `一–九` / `1–9`，可随“显示坐标”开关控制或默认极淡显示且不侵占棋盘触控面积）。

---

### P2-4 结算、复盘仪式感与双游戏能力齐平

1. **接入项目现成 `<fb-confetti>` 胜利撒花特效**
   - 文件：`miniprogram/packages/gomoku/table/index.wxml`、`miniprogram/packages/xiangqi/table/index.wxml`、`miniprogram/utils/board-view.js`
   - `app.json` 已全局注册 `fb-confetti`（炸金花/德州/记分房均已使用），在两款棋类页根容器内挂载 `<fb-confetti trigger="{{celebrateNonce}}" />`，当 `patch.celebrate === true`（已自动遵循 `shouldCelebrate()` 动效设置）时递增 `celebrateNonce` 触发一次轻庆祝。

2. **象棋补齐专用 5:4 微信分享封面（必须走在线资源）**
   - 文件：`miniprogram/utils/board-online.js`（`L240-L247`）、`frontend/assets/xiangqi/invite.jpg`
   - 现状象棋分享卡片复用 `460×460` 透明 PNG `pieces.png`，微信按 5:4 裁切易失真；参考五子棋 `invite.jpg`（`1000×800`）制作同风格实色背景象棋邀请封面（“你的功能盒 / 来一局中国象棋 / 进入棋局 >”），按 [P3-2](#p3-2-历史包内图片音频压缩与在线化迁移) 放至 `frontend/assets/xiangqi/invite.jpg` 走线上清单分发（注意分享封面需提前预加载本地缓存路径供 `onShareAppMessage` 同步返回，或使用 HTTPS 直链并验证微信真机分享展示）。

3. **五子棋补回「历史战绩」入口 & 文案统一**
   - 文件：`miniprogram/utils/board-page.js`（`L68`）、`miniprogram/packages/gomoku/table/index.wxml`、`miniprogram/packages/gomoku/table/play.js`、`miniprogram/templates/board-actions.wxml`（`L5`）、`backend/internal/miniadmin/pilots/game.gomoku.json`、`game.xiangqi.json`
   - 解除 `board-page.js#L68` 的 `chess ? ... : ""` 限制，让五子棋大厅与结算复盘卡片同样拥有历史战绩入口，复用 `openHistory()` 跳 `/pages/game-history/index?game=games`。
   - 将象棋与五子棋模板中的战绩入口文案统一为 **「历史棋局」**（替换当前象棋里的「最近牌局」），修改 pilot JSON 后执行 `node scripts/sync-mini-templates.cjs`。

4. **复盘进度条实时预览 + 象棋棋谱步数列表 + 历史复盘对齐**
   - **实时拖动**：`board-actions.wxml#L12` 和 `pages/game-history/games.wxml#L87` 的 `<slider>` 增加节流 `bindchanging`（如 60ms 节流，配合 [P1-2](#p1-2-交互热路径去重算与-setdata-增量更新) 的增量更新），拖动时棋盘实时刷新。
   - **象棋棋谱列表**：结算页复盘卡片增加「棋谱」展开按钮，以两列回合制展示完整着法（如 `1. 炮二平五 / 马8进7`），高亮当前步，点击任意一步立即 `seek(step)`。
   - **历史战绩五子棋复盘对齐**：`miniprogram/pages/game-history/games.wxml#L77-L86` 补齐 5 颗星位、五连高亮与自动播放按钮。
   - **本地练习记录分游戏隔离**：`miniprogram/utils/gomoku-practice.js#L2-L3` 目前五子棋与象棋共用同一个 100 条上限存储 Key（`funbox.gomoku.practice.v1.<id>`），改为按游戏类型各自保留最近 100 条（兼容读取旧 Key 历史数据），避免互挤丢失。

5. **再来一局支持「轮换先手」**
   - 文件：`backend/internal/score/gomoku.go`（`L92-L108`）、`miniprogram/packages/gomoku/match.js`、`miniprogram/packages/xiangqi/match.js`
   - 现状选了 `host`（象棋默认）后，再来一局永远由同一方先手。改为：
     - `round > 1` 且 `first !== "random"` 时自动交替先后手（即上一局 `black` 取反），或在建房选项中明确标注/增加「轮换先手」；确保前后端逻辑与既有单测说明同步更新。

6. **五子棋补齐音效反馈（必须走在线资源）**
   - 现状五子棋仅有单一 `move.wav`，建议补齐选子、悔棋、提示、倒计时最后 5 秒、胜/负/和的轻量 MP3 音效，统一放至 `frontend/assets/gomoku/` 并走 `online-assets.js` 按需加载。

---

## 5. P3：主包与分包体积治理（含在线素材迁移）

### P3-1 拆分象棋引擎，把 AI 移出主包

- **现状测量**：
  - `miniprogram/utils/xiangqi-engine.js`：**30 KB / 1,498 行**，位于**主包**（仅因 `pages/game-history` 分包复盘需要走法与记谱，却顺带把 630 行 PST 表和整套 AI 搜索打进了主包）。
  - 另：`board-page.js`（16 KB）、`board-online.js`（12 KB）、`board-view.js`（8 KB）、`templates/board-*.wxml/wxss` + `xiangqi-board.*`（~56 KB）也位于主包，合计超 110 KB 未压缩源码。
- **改造要求**：
  1. 拆分 `frontend/features/games/xiangqi-engine.ts` 为：
     - 轻量规则与记谱模块 `xiangqi-rules.ts` -> 同步至 `miniprogram/utils/xiangqi-rules.js`（仅保留初始盘面、走法校验、将军判定、中文记谱，供 `game-history` 与 `packages/xiangqi` 共用，体积 < 6 KB）；
     - 象棋 AI 模块 `xiangqi-ai.ts` -> 同步至 **`miniprogram/packages/xiangqi/ai.js`**（仅在象棋分包内加载，彻底移出主包）。
  2. 优化 `scripts/sync-mini-xiangqi.cjs`，将 PST 数组按 9 列每行紧凑格式化，不再一数字占一行，进一步降低源码体积。
  3. 同步更新 `miniprogram/packages/xiangqi/match.js`、`miniprogram/utils/xiangqi-board.js` 与相关测试的引用路径。

---

### P3-2 历史包内图片/音频压缩与在线化迁移

- **现状测量**（历史遗留包内素材，总计 ~1.34 MB）：
  - `miniprogram/packages/gomoku/art/`（566 KB）：`pieces.png`（736×736，**405 KB**，占整个五子棋分包 64%，且下半部两颗棋子未被使用）、`invite.jpg`（73 KB）、`maple.jpg`（59 KB）、`girl-braids.jpg`（13 KB）、`cat.jpg`（11 KB）、`move.wav`（4.6 KB）。
  - `miniprogram/packages/xiangqi/art/`（778 KB）：`pieces.png`（460×460，**220 KB**）、`cup.png`（460×460，**137 KB**）、`disks.png`（268×268，**92 KB**，且上半部重复包含了 `pieces` 与 `cup`）、`maple.jpg`（59 KB）、`girl-braids.jpg`（13 KB）、`cat.jpg`（11 KB）、12 个未压缩 PCM `.wav`（合计 **256 KB**）。
- **改造要求（严格遵守 [miniprogram-development-guide.md](miniprogram-development-guide.md)）**：
  1. **压缩素材源**：
     - 裁剪掉 `gomoku/pieces.png` 未用区域并按实际展示倍率合理缩尺寸（如 360px 级别）+ PNG 量化（`pngquant` 保留完整 Alpha）；
     - 同样量化 `xiangqi/pieces.png`、`cup.png`（若已用纯 CSS 棋盘底盘可移除 `disks.png`）；
     - 将 12 个 `.wav` 转为 64kbps 单声道 `.mp3`（预计从 256 KB 降至 ~35–50 KB）；
     - 去重两游戏相同的 `maple.jpg`、`cat.jpg`、`girl-braids.jpg`、`move.mp3`（在线目录可共用或复用既有 `avatars/`）。
  2. **迁移至小程序外部并接入在线清单**：
     - 源文件放到 `frontend/assets/gomoku/` 与 `frontend/assets/xiangqi/`；
     - 在 `frontend/scripts/mini-asset-source.cjs` 与 `frontend/scripts/build-mini-assets.mjs` 登记目录和格式；
     - 运行 `node frontend/scripts/build-mini-assets.mjs frontend/dist`，将生成的资源键与摘要同步到 `miniprogram/config/asset-seed.js`；
     - 小程序图片改用 `<fb-asset>`（附带 WXSS 暖木底色/兜底文案，弱网与断网仍可正常下棋），音频改用 `miniprogram/utils/online-assets.js` 的 `loadAsset` 按需缓存；
     - 删除 `miniprogram/packages/gomoku/art/`、`miniprogram/packages/xiangqi/art/` 及 `miniprogram/project.config.json` 中对应的 `packOptions.include` 条目；
     - 同步更新 `miniprogram/tests/gomoku.test.js`、`miniprogram/tests/xiangqi.test.js` 与 `miniprogram/tests/online-assets.test.js`。
  3. **发布前置校验**：先发布网站静态资源与 `manifest.json`，再运行 `node scripts/verify-mini-media.cjs gomoku` 和 `node scripts/verify-mini-media.cjs xiangqi`，确认线上清单、文件类型与 SHA 摘要全部通过后再上传小程序。

---

## 6. 回归测试与真机验收清单

### 6.1 自动化验证（每次改动必跑）

```bash
# 1. 引擎与模板同步校验
node scripts/sync-mini-gomoku.cjs --check
node scripts/sync-mini-xiangqi.cjs --check
node scripts/sync-mini-templates.cjs --check

# 2. Web 引擎单测
node --test frontend/tests/gomoku-engine.test.mjs frontend/tests/xiangqi-engine.test.mjs

# 3. 小程序全量单测（含包体积、本地图片、在线资源、五子棋、象棋）
node --test miniprogram/tests/*.test.js

# 4. Go 后端单测（若改动了规则、轮换先手或模板）
cd backend && go test -count=1 ./internal/social ./internal/score ./internal/httpapi ./internal/miniadmin

# 5. 在线资源发布后校验（涉及素材新增/迁移时必跑）
node scripts/verify-mini-media.cjs gomoku
node scripts/verify-mini-media.cjs xiangqi
```

### 6.2 iOS 真机验收清单（自动化通过后必须单独记录）

按 [docs/miniprogram-ios-images.md](miniprogram-ios-images.md#提交与发布前) 执行并区分记录：

- [ ] **入口与多主题检查**：用 iPhone 冷启动新预览包，切换默认晴日、冬日初雪、喜羊迎春、节日主题及深色/暖黄角色主题，检查「发现 → 趣味娱乐」、搜索结果、「最近使用」中五子棋与象棋入口图的对比度、裁切与对齐，滚动离屏再返回无异常。
- [ ] **功能页与弱网兜底**：清空小程序缓存冷启动，在弱网与断网下进入五子棋/象棋大厅、对局页、结算页与「历史棋局」，确认棋盘、棋子、按钮、文案与兜底显示正常；恢复联网后确认在线图片与音频可正常加载播放。
- [ ] **棋盘手感与边界屏**：
  - 五子棋：验证预选确认/单点直落切换、放大拖动惯性、拖走后对手落子或点「提示」能可靠自动归位；
  - 象棋：验证走子滑行轨迹、吃子反馈、河界有子时触发「将军」仍能看见边缘提示、已吃子显示、复盘进度条实时拖动与棋谱跳转；
  - 短屏（如 SE / 375×667）与全面屏下检查无重叠、无横向溢出，极矮屏弹窗可正常滚动。
- [ ] **双机联机与防误退**：两台手机分别验证分享卡片（含象棋新 5:4 封面、不含密码）、微信扫码与备用二维码、一键复制房号密码、弱网落子乐观态、倒计时最后 5 秒反馈、悔棋/求和/再来一局轮换先手、获胜彩带特效，以及对局中左滑返回弹出离开确认提示。
- [ ] **音频真机核验**：iOS 真机连续快速选子→走子/吃子→将军→倒计时滴答→胜负音效，确认无吞音、无延迟卡顿、静音开关与切后台立即停音生效。
- [ ] **开发者工具包体核验**：在微信开发者工具「详情 → 基本信息 → 代码依赖分析」刷新核对：主包明显瘦身且低于 2048 KB，主包与两个游戏分包内均未新增任何本地图片/音频素材。
