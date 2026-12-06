# 数独编辑与解题台（Sudoku Workbench）

React 18 + TypeScript + Vite 构建的**数独编辑 / 试玩 / 求解工作台**，内置 TypeScript 精确覆盖约束引擎与 IndexedDB 题册。支持 N = 4 / 9 / 16、数字 1..N，支持**编辑者手绘任意四邻连通区域**（恰 N 区、每区 N 格），矩形宫只是一键套用的模板；并实现**双向楼宇（摩天楼）视数线索**：每行/列两端可填 1..N 的可见楼数或明确不设线索，数字是高度而非行内和。

> 本项目为**前端 + 浏览器本地存储**应用（无后端）。约束引擎与楼宇引擎均为纯 TypeScript，可在 Node 下直接测试与跑基准。

## 楼宇线索规则（重要：边框 3 是“看见 3 幢楼”，不是前三格之和）

- 边框数字表示**沿该侧指向棋盘方向扫描时能看见的楼数**：逐格扫描，当前楼高**严格超过**此前最高值才计一栋（同高不计，代码一律用 `>`，不用 `>=` 偷改规则）。
- 例：排列 `[2,1,4,3]` 从左扫描——先见 2（最高=2），1 被挡，再见 4（最高=4），3 被挡 → **左视数 2**；从右扫描——先见 3，再见 4，其余被挡 → **右视数 2**。
- 单侧强制：左视数 **1** 强制左端就是最高楼 N（否则后面的 N 必再被看见）；左视数 **N** 强制唯一升序排列 `1,2,…,N`。左右两端都为 **1** 时，N 必须同时位于两端，N>1 时**无解**（引擎有静态快速通道，单测钉死）。
- **同一行/列的左右（或上下）线索必须由同一条完整排列同时满足**。引擎在同一次单元 DFS 中判定双端，不会“分别找两份排列拼支持”。例如左 4（仅 `1234` 满足）+ 右 4（仅 `4321` 满足）各自有排列，但无同一排列同时满足 → 判**无解**。

### 求值组织（只实现这一种，不预存 N! 全排列）

16 阶全排列约 2.09×10¹³ 条，无法落盘。本工程**每次从“每位置当前域”出发做前缀 DFS**：维护已用数字掩码、当前最高楼与已见楼数，用可证明安全的上下界剪枝（顺视数上下界、逆视数 ≤ 剩余后缀格数 + 前缀超后缀最大值格数、最高楼落定后视数冻结等），并如实返回访问节点、扩展边、剪枝次数、关系掩码字节与“是否穷尽/截断”。DLX 求解器在设线索的行/列上做单元可行性剪枝，并在支持排列可完整枚举时把整排列作为分支；枚举截断则回退格级 MRV，**只加速、不牺牲完备性**，预算耗尽只返回 `unknown`，绝不误判。

### UI 与打印

- 四侧边框槽（`▼ ▲ ▶ ◀` 标方向）。试玩点边框：高亮该视线下**真正可见的楼（青色实框）与被挡格（斜纹）**；点某候选数字：右侧“楼宇线索支持”面板列出该候选在所在行/列的**支持排列**，或在穷尽后给出**无支持依据**。
- 编辑器「③ 楼宇边框线索」：点槽循环 `0→1→…→N→0`（0=不设线索）；**按住槽拖到同一行/列对侧是改变扫描方向**（数字随方向搬移），不是改同一标签；编辑历史保留当时方向。
- 改一格同时影响其行、列两条视线，撤回时两边支持随重算一同恢复。打印题面把**方向箭头与数字一并给出**，不依赖任何“和笼”。

## 功能与题目要求对照

| 题目要求 | 实现 |
| --- | --- |
| React 棋盘 + TypeScript 约束引擎 + IndexedDB 题册 | `src/components/Board.tsx`、`src/engine/*`、`src/storage/db.ts` |
| N=4/9/16，数字 1..N，行/列/区域各含一次 | `src/engine/solver.ts` 精确覆盖建模；`src/engine/constraints.ts` 冲突与域 |
| 区域由编辑者画出：恰 N 区、每区 N 格、四邻连通、不漏归/多归 | `src/engine/geometry.ts#validateRegions`；`EditorView` 点击/拖拽画区、实时校验、区域列表状态 |
| 矩形宫只是自带模板 | “套用矩形宫模板”按钮（4→2×2、9→3×3、16→4×4），可继续改画 |
| 给定 / 玩家填写 / 候选笔记分开；给定试玩锁定；笔记不参与求解 | 三套独立状态与渲染层；求解只接收 `givens`；`Board` 分层着色 |
| 新增填写先展示直接行列区冲突，允许保存有错草稿，但不能套合法题标识 | `findDirectConflicts` 即时标红 + 冲突横幅；进度仍自动保存；题卡/求解徽章只对结构合法且判定通过的题给 `唯一解` 标识 |
| 求解判无解 / 唯一 / 至少两解；唯一须排除所有其他盘；两份不同盘即多解；页面高亮差异格 | DLX 收集至多 2 份完成盘；`SolvePanel` 三态徽章；多解默认进入“高亮差异格”（双值 + 琥珀底），可切换解 A/解 B |
| 一种完整引擎并报告真实关联/域初始化/删候选/分支/最大搜索状态 | 选定**精确覆盖 + DLX + MRV** 唯一引擎；`EngineStats` 全量计数；`npm run benchmark` 生成实测报告 |
| 规定样例：规范 4 盘 `1234/3412/2143/4321` 删一格唯一补回；空 4 多解；同行两 1 直接冲突；无直接重复但无解盘 | `src/engine/fixtures.ts` 六个内置题；`src/engine/engine.test.ts` 全部断言 |
| 点候选追溯被哪个已填值排除 | `TracePanel` + `traceExclusion`（区分给定/我的填写/临时试算来源，可点来源定位）；棋盘内候选笔记可直接点击追溯 |
| 搜索临时试值与玩家笔划分色；返回上层临时排除完整撤回 | 试算栈 `TrialLayer[]`（紫色斜体虚线）；`computeTempExcludedNotes` 只算“试算新造成”的临时删除，笔记永不被改；弹栈/清空即重算恢复；有单测 |
| 老师在编辑/试玩间切换；复制题目保留区域形状；保存进度；导出可打印题面 | `Workbench` 模式切换；`Library` 复制深拷贝 `regionOf/givens`；进度防抖 + 卸载落库；`PrintSheet` + `window.print()`（可另存 PDF，含区域粗边界） |
| 题册只存真实线索与玩家状态；重开不把搜索试值固化为给定；改区后约束归属重新明确 | IDB 仅 `puzzles`（线索+regionOf+skyscrapers）与 `progress`（entries+notes）；试算/解覆盖纯内存；求解与棋盘始终从当前 `regionOf` 重建约束 |
| 双向楼宇视数线索：边框数字=可见楼数而非和；严格 `>`；单/双侧、缺侧、所有 N | `src/engine/skyscrapers.ts`：`visibleCount`/`reverseVisibleCount` 严格扫描、`unitFeasible` 域内前缀 DFS+安全上下界、`staticClueImpossibilities`（双 1、和>N+1）、`checkBoardSkyscrapers` |
| 左右/上下线索由同一完整排列同时满足，禁止两份排列拼支持 | 单元 DFS 在一次搜索内同时判定两端；求解器线分支只落下完整支持排列；`left4+right4` 实测无解（单测） |
| 不存 16! 全排列：从域出发搜索，保最高值/已见数+安全剪枝，记录节点/扩展/剪枝/关系字节 | 只实现域内前缀 DFS 一种求值组织；`FeasibilityResult` 暴露 nodes/extensions/prunedBounds/relationMasks/relationBytes/exhausted/truncated，截断绝不伪称已枚举 |
| 点边框高亮可见楼与被挡格；点候选列出支持排列或无支持依据 | `Board` 四侧槽 + `evaluateLineVisibility`；`SkySupportPanel` 钉死候选枚举行/列支持排列，穷尽无解时给出依据 |
| 改一格影响行、列两条视线，撤回两边一同恢复；拖线索到对侧=改扫描方向，历史保方向 | `PlayView` 高亮/支持随 `settled` 重算；编辑器 `onClueCycle`/`onClueMove`，移动入同一条撤销历史 |
| 缺一侧、相同线索不同排列、异形区相争三类题；两份完成盘同时满足边框；打印给方向+数字 | 四个楼宇内置题（`builtin-sky-*`）实测唯一/多解；`PrintSheet` 输出带 `▼▲▶◀` 的四侧线索与规则说明 |
| 一键 Dockerfile / Compose | `Dockerfile`（多阶段构建 + nginx）、`docker-compose.yml`、`nginx.conf` |

## 本地启动

运行时已预装 Node 22.14（`/opt/node-22/bin`，默认 PATH 已指向）。

```bash
# 1) 安装依赖（已配置 npmmirror 镜像；本容器内 /home/node/.npm 为 root 属主，
#    项目自带 .npmrc 将缓存指向 /tmp 可写目录）
npm install

# 2) 开发服务器（默认 http://localhost:5173，监听 0.0.0.0）
npm run dev

# 3) 生产构建与本地预览
npm run build      # tsc --noEmit 类型检查 + vite build
npm run preview    # http://localhost:4173

# 4) 测试 / 基准
npm test                 # vitest 全量（引擎/楼宇/求解/IDB/React 冒烟，见 docs/VERIFICATION.md 实际数）
npm run benchmark        # 重新生成 docs/engine-metrics.generated.md / .json
npm run typecheck
```

> 若直接用 `npx` 遇到 npm 缓存 `EACCES`，改用 `./node_modules/.bin/vitest` 等本地二进制，或 `npm install --cache /tmp/npm-cache-sw`。

## Docker 一键启动

```bash
docker compose up --build
# 打开 http://localhost:8080
```

或纯 Docker：

```bash
docker build -t sudoku-workbench .
docker run -d --name sudoku-workbench -p 8080:80 sudoku-workbench
```

镜像为多阶段构建：`node:22-bookworm-slim` 内 `npm ci && npm run build`，产物由 `nginx:1.27-alpine` 托管（含 SPA 回退与 gzip）。应用数据在浏览器 IndexedDB，容器本身无状态、无需数据卷。

> 说明：本交付容器内没有 Docker 守护进程/CLI，因此镜像构建未在本环境实际执行；Dockerfile/compose 已按标准多阶段写法提供，应用本身已通过 `npm run build`、61 个自动化测试与 preview HTTP 冒烟（见 `docs/VERIFICATION.md`）。

## 测试账号

纯前端本地演示账号（无后端，会话存 `localStorage`，可在登录页一键进入；也可“游客进入”获得本机全功能）：

| 角色 | 账号 | 密码 | 权限 |
| --- | --- | --- | --- |
| 老师 | `teacher` | `teacher123` | 题册、试玩、**新建/编辑/画区/求解出题**、复制、打印 |
| 学生 | `student` | `student123` | 题册浏览、试玩、笔记/试算/求解、保存自己的进度；编辑按钮禁用 |
| 游客 | — | — | 本机全功能（等同老师视角） |

登录页的账号按钮可一键填充并登录。

## 内置题册（首次启动自动种子进 IndexedDB）

1. **入门 4 盘 · 规范解删一格**：完整解 `1234/3412/2143/4321`，删去 (0,0)=1 → 唯一补回。
2. **空白 4 盘 · 多解演示**：0 线索，引擎找到两份不同盘（差异格索引 8,10,12,14）。
3. **样例 · 同行两个 1（直接冲突）**：`(0,0)=(0,1)=1`，即时标红，求解判 `direct-conflict / 无解`。
4. **样例 · 无直接重复但无解**：
   ```
   . . 3 .
   . 3 . .
   . . 4 2
   . 1 . 3
   ```
   行/列/2×2 区域给定互不重复，但右下宫唯一缺 1 只能落 (3,2)，与第 4 行已有的 1 矛盾 → 引擎判无解。另有一个需 5 次分支穷尽的分支型无解盘在测试中覆盖。
5. **少线索 9 盘 · 经典 30 线索**：唯一解为经典 `534678912/...`（测试逐格比对）。
6. **近满 16 盘 · 只缺 10 格**：块公式生成的合法 16 盘挖去 10 格，246 线索，唯一解，搜索深度恰为 10。
7. **楼宇 4 盘 · 四侧视数唯一还原**：零给定，仅靠四侧楼宇视数即唯一还原规范盘（左 4 强制首行 1234 等）。
8. **楼宇 4 盘 · 缺右侧线索（多解）**：右侧四槽明确不设，实测两份完成盘，都满足其余三侧。
9. **楼宇 4 盘 · 相同线索不同排列**：仅两条温和视数（均为 2），两份不同完成盘在这两条视线上扫描结果相同。
10. **楼宇 4 盘 · 异形区与视线相争（唯一）**：非矩形蛇形四分区 + 四侧视数，两套约束共同作用才唯一，解同时满足区域全异与全部视线。

## 引擎实测指标（真实运行，非理论估计）

由 `npm run benchmark` 对三盘实际运行 DLX 统计（完整明细见 [`docs/engine-metrics.generated.md`](docs/engine-metrics.generated.md)，JSON 见 `docs/engine-metrics.generated.json`）。本次运行（Node 22.14 / vitest）汇总：

| 盘面 | N | 线索 | 约束节点 | 选项节点 | 初始关联边 | 格域总和/最小 | 预处理删关联 | 搜索删关联 | 分支尝试 | 搜索状态 | 最大深度 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 空 4 盘 | 4 | 0 | 64 | 64 | 256 | 64 / 4 | 0 | 210 | 20 | 21 | 16 | 至少两解 |
| 少线索 9 盘 | 9 | 30 | 324 | 729 | 2916 | 153 / 1 | 1728 | 459 | 51 | 52 | 51 | 唯一解 |
| 只缺 10 格 16 盘 | 16 | 246 | 1024 | 4096 | 16384 | 10 / 1 | 12258 | 30 | 10 | 11 | 10 | 唯一解 |

口径：约束 = 4·N²（格 / 行-数字 / 列-数字 / 区域-数字 各 N²）；选项 = N³ 个 `(r,c,d)`；每选项挂 4 条关联边。“删关联”是 DLX `cover` 摘除选项-约束链接的累计次数（线索预处理与搜索分开计数；回溯 `uncover` 恢复链接但不冲减工作量）。最大深度 = 递归栈上同时存活的试值层数。

## 手动验证路径（建议按题面验收）

1. `npm run dev` 打开后用 `teacher / teacher123` 登录（或游客）。
2. 题册打开「入门 4 盘」→ 点「求解并判定」→ 徽章**唯一解**，棋盘显示青色解；返回题册打开「空白 4 盘」→ 判定**至少两解**并自动高亮 4 个差异格，可切换解 A/解 B。
3. 打开「同行两个 1」→ 棋盘红色冲突格 + 顶部冲突横幅；点求解 → **无解**。
4. 打开「无直接重复但无解」→ 无红色显性冲突；点求解 → **无解**（引擎穷尽）。
5. 在任意盘选中空格，点数字键盘上已变灰的数字或点棋盘内候选笔记 → 右侧「候选追溯」列出排除它的给定/填写/试算值，棋盘橙色高亮来源格，点来源可定位。
6. 切到「临时试算」模式，选格点数字 → 紫色试值与紫色删除线临时候选；点「撤回上层」→ 候选完整恢复；多次试算后「全部撤回」。
7. 题册点「新建 9×9」→ 画区域工具中选区域、在棋盘拖动涂色，观察每区格数/连通校验；故意画错可看到错误提示；「套用矩形宫模板」恢复。填几个线索后「求解判定」→「把首解写入线索」。
8. 题册卡片「复制保形」→ 副本的区域缩略图形状一致；打开副本编辑后保存；在试玩中填写并等待自动保存，刷新页面/重开 → 填写与笔记仍在，且没有任何试算/求解临时值变成给定。
9. 点「导出可打印题面」→ 预览中只有线索与区域粗边界 → 打印/另存 PDF。
10. 用 `student / student123` 登录 → 卡片「编辑」按钮禁用、工作台无编辑页。
11. 打开「楼宇 4 盘 · 四侧视数唯一还原」→ 第 1 行填 `1 2 3 4` 后点左侧线索槽 → 4 格青色（全可见）、无斜纹被挡格；在任意行填一个不符视数的排列 → 顶部出现“楼宇视数不符”横幅并逐格说明实际扫描楼数；点「求解并判定」→ 唯一解。
12. 打开「缺右侧线索（多解）」→ 右侧四槽为空 → 求解判**至少两解**，切换解 A/解 B 可对照两份盘如何同时满足已设三侧；打开「相同线索不同排列」验证两份盘在同两条视线上结果相同。
13. 选中空格点候选笔记 → 右侧「楼宇线索支持」列出该行/列把该候选钉死后仍满足双端视数的支持排列（含每条的顺/逆视数），矛盾候选显示“无支持：已穷尽枚举…”。
14. 编辑器打开任一楼宇题 → 切「③ 楼宇边框线索」→ 点槽循环数值、按住槽拖到对侧改变扫描方向（观察数字随方向移动），「↶ 撤销编辑」可回退且恢复当时方向；「导出可打印题面」确认边框带方向箭头与数字。

## 目录结构

```
.
├── Dockerfile / docker-compose.yml / nginx.conf / .dockerignore
├── package.json / tsconfig.json / vite.config.ts / .npmrc / index.html
├── docs/
│   ├── VERIFICATION.md                 # 实际执行的验证记录
│   ├── engine-metrics.generated.md/.json  # benchmark 真实指标（测试生成）
└── src/
    ├── main.tsx / App.tsx / styles.css
    ├── engine/
    │   ├── types.ts          # 领域类型与统计结构（含 SkyscraperClues）
    │   ├── geometry.ts       # 索引、矩形模板、区域校验/连通、边界色
    │   ├── constraints.ts    # 直接冲突、格域初始化、候选排除追溯
    │   ├── skyscrapers.ts    # 楼宇视数扫描、双向线索、域内前缀 DFS+剪枝、视线高亮
    │   ├── solver.ts         # DLX 精确覆盖 + 楼宇线分支/剪枝（同一排列满足双端）
    │   ├── fixtures.ts       # 规定样例、三基准盘与四个楼宇内置题
    │   ├── benchmark.ts      # 指标采集与报告渲染/落盘
    │   ├── engine.test.ts    # 引擎/样例/试算逻辑断言
    │   ├── skyscrapers.test.ts      # 楼宇规则/枚举/剪枝/关系字节/填写撤回断言
    │   ├── solver-skyscraper.test.ts # DLX×楼宇端到端与三类内置题判定
    │   └── benchmark.test.ts
    ├── storage/
    │   ├── db.ts             # IndexedDB 封装（种子版本 v2，含楼宇字段）
    │   ├── usePuzzleBook.ts  # 种子/加载/CRUD/进度 Hook + 旧记录楼宇字段规范化
    │   └── db.test.ts
    ├── auth/AuthContext.tsx  # 本地测试账号与角色会话
    ├── state/
    │   ├── trialLogic.ts     # 试算临时排除/回滚纯逻辑
    │   └── useSolveController.ts
    ├── test/setup.ts         # vitest + fake-indexeddb
    └── components/
        ├── Login.tsx / Library.tsx / Workbench.tsx
        ├── PlayView.tsx / EditorView.tsx
        ├── Board.tsx / NumberPad.tsx / TracePanel.tsx / SolvePanel.tsx
        ├── SkySupportPanel.tsx   # 候选的楼宇支持排列/无支持依据
        ├── PrintSheet.tsx / RegionThumb.tsx
        └── App.smoke.test.tsx
```

## 数据模型与边界

- IndexedDB 库 `sudoku-workbench-db`：`puzzles`（`PuzzleData`：id/name/size/regionOf/givens/**skyscrapers**/builtin/时间戳）、`progress`（`PlayerProgress`：puzzleId/entries/notes/updatedAt）、`meta`（种子版本，已升至 `v2-builtins-skyscrapers` 以注入四个楼宇内置题）。
- `skyscrapers` 为 `{top,bottom,left,right}` 四侧各 N 个槽位，`0` 表示该端明确不设线索；旧版无此字段的记录读出时由 `normalizeSkyscrapers` 补全为全 0 并清洗越界值，向后兼容。
- 求解器与 UI 都不依赖 React/DOM，可独立复用；求解带 200,000 分支 UI 保护（基准不设限），超限时返回 `unknown` 而非卡死。**极端难例**（如 N=9 满 36 条楼宇线索且零给定，根节点每条线支持排列 ≥6000）在 UI 预算内可能返回 `unknown`，这是“未在预算内判定”，绝不返回错误的唯一/无解结论；带给定或稀疏线索均在毫秒级完成。
- 本应用不连接任何外部服务；所有数据仅存当前浏览器。
