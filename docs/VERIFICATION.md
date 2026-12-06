# 验证记录（实际执行）

日期：2026-12-06。环境：容器内 Linux（WSL2），Node v22.14.0 / npm 10.9.2（`/opt/node-22/bin`），npm 源 `https://registry.npmmirror.com`。项目依赖安装于 `node_modules`。

> 本文件只描述本次真实执行过的命令与结果；引擎指标的机器生成版本见 [`engine-metrics.generated.md`](./engine-metrics.generated.md)（由 `src/engine/benchmark.test.ts` 运行时写出，可用 `npm run benchmark` 复现）。

## 1. 自动化测试

命令：`npm test`（等价 `vitest run`）

结果：**6 个测试文件、61 个用例全部通过**（退出码 0）：

```
✓ src/engine/skyscrapers.test.ts       (21 tests)
✓ src/engine/engine.test.ts            (17 tests)
✓ src/engine/solver-skyscraper.test.ts (11 tests)
✓ src/engine/benchmark.test.ts         (2 tests)
✓ src/app/App.smoke.test.tsx           (7 tests)
✓ src/storage/db.test.ts               (3 tests)
 Test Files  6 passed (6)
      Tests  61 passed (61)
```

### 1.1 楼宇规则（`skyscrapers.test.ts`，21 例，独立全排列参考实现交叉验证）

- 排列 `[2,1,4,3]` 实测从左可见 2、从右可见 2；`visibleFlags=[true,false,true,false]`。
- **严格大于**钉死：等值序列 `[3,3,4]` 视数为 2、`[1,1,1]` 为 1，同高绝不重复计数（不用 `>=`）。
- N=4 全部 24 个排列的（顺视数, 逆视数）与独立参考实现逐一相符；所有线索对 `(a,b)` 的支持排列与暴力枚举**完全一致**，且所有线索对支持排列之和恰为 24（无遗漏/重复）。
- 关系字节：N=4 为 `N·ceil(N/8)=4` 字节；N=16 为 32 字节；每位置关系掩码并集与暴力枚举一致。
- 真实记录前缀节点 `nodes`、扩展边 `extensions`、上下界剪枝 `prunedBounds`、叶端线索不符 `prunedClue`；收集上限命中时 `truncated=true` 且只包含真正枚举到的排列；节点预算耗尽时 `exhausted=false`，不宣称可行。
- 单侧强制：左视数 1 → 所有支持排列左端为最高楼 4；左视数 4 → 唯一排列 `[1,2,3,4]`；左右都 1 → 静态通道与 DFS 均判无解；视数和 > N+1 同样无解；缺一侧（`backward=0`）恰有 6 条支持排列。
- **9 格双端线索 2/3**：空行有支持且每条由同一排列同时满足 2 与 3；连续填入同行候选后支持集单调收缩并钉死已填值，逐步撤回后支持集恢复、全部撤回与初始完全一致；钉死矛盾候选（首格 9）穷尽后无支持。
- 视线高亮 `evaluateLineVisibility` 正确区分可见楼/被挡格/空格；整盘校验 `checkBoardSkyscrapers` 只对已填满且设线单元下结论；`normalizeSkyscrapers` 清洗越界槽位并补全旧记录。
- 编辑纯函数：`cycleSkyscraperClue` 在 0→1→…→N→0 循环且不可变；`moveClueAcrossSides` 把数字随方向搬到对侧、源槽清空（空槽移动为空操作），钉死“换位=改扫描方向、数字保留”的语义。

### 1.2 DLX × 楼宇端到端（`solver-skyscraper.test.ts`，11 例）

- N=4 零给定、仅四侧视数 → **唯一还原**规范盘，全盘视线校验通过，`skyscraperUnits=8`。
- **防拼支持**：左 4 + 右 4 各自有排列但无同一排列同时满足 → `unsat`；双 1 → `unsat / skyscraper-conflict`；左视数 2 却在左端放 4 → `unsat`。
- 缺一侧（只设一列 top=2）正常求解且每份解都满足该单侧线索。
- N=9 楼宇线索 + 51 给定：毫秒级唯一还原且视线全过；**N=16 零给定纯楼宇线索唯一还原**（约 0.5–2.6 秒），全程不存 N! 全排列。
- 无线索时求解结果、分支数与原引擎完全一致（`skyscraperUnits=0、skyscraperPrunes=0`），无回归。
- 三类规定内置题实际判定：缺右侧→多解 2 份且都满足其余三侧；相同线索→两份不同排列且同视线结果相同；异形区+楼宇→唯一且区域全异与视线同时满足。

### 1.3 既有能力无回归（其余 29 例）

- 原 `engine.test.ts` 17 例（区域校验、规范 4 盘、空盘多解、冲突/无解盘、9/16 基准、候选追溯、试算回滚）全部保持通过。
- IndexedDB（fake-indexeddb）：内置题由 6 个增至 **10 个**，新增楼宇题四侧字段长度与取值断言通过。
- React 冒烟（jsdom + Testing Library）由 4 例增至 **7 例**：新增楼宇题四侧 16 槽渲染、填 1234 后点左线索高亮 4 栋可见/0 被挡、求解唯一与支持面板、缺侧题多解、编辑器线索循环。

## 2. 类型检查与生产构建

命令：`npm run build`（= `tsc --noEmit && vite build`）

结果：**退出码 0**。

```
✓ 53 modules transformed.
dist/index.html                   0.43 kB │ gzip:  0.33 kB
dist/assets/index-CilHNh4x.css   28.24 kB │ gzip:  6.50 kB
dist/assets/index-G8wly5KG.js   208.97 kB │ gzip: 71.09 kB
✓ built in 3.25s
```

`tsc --noEmit` 对 `src` 全部代码（含新引擎、组件与测试）零错误。

## 3. 预览服务 HTTP 冒烟

命令：`vite preview --host 0.0.0.0 --port 4173` + `curl`

```
index:200
<title>数独编辑与解题台 · Sudoku Workbench</title>
asset=/assets/index-G8wly5KG.js
js:200
spa-fallback:/some/route -> 200
```

## 4. 楼宇求解实测耗时（本机一次性脚本，脚本已删除，数字可由测试复现）

| 场景 | 阶数 | 判定 | 分支/剪枝 | 耗时 |
| --- | --- | --- | --- | --- |
| 缺右侧线索（零给定） | 4 | 多解（2 份） | — | 7 ms |
| 相同线索不同排列（零给定） | 4 | 多解（2 份） | — | 3 ms |
| 异形区 + 四侧视数（零给定） | 4 | 唯一 | 视线全过 | 2 ms |
| 四侧视数 + 51 给定 | 9 | 唯一 | 14 分支 | 6 ms |
| **纯楼宇线索（零给定）** | 16 | 唯一 | 810 分支 / 755 剪枝 | 2563 ms |

### 已知边界（如实说明）

N=9 **满 36 条楼宇线索且零给定**是极端难例：根节点每条线的支持排列 ≥6000 条，浅节点无法在预算内完整枚举。本求值组织（域内前缀 DFS + 安全剪枝 + 格级 MRV 兜底）在 UI 的 200,000 分支预算内会返回 `unknown`（`budgetExceeded=true`），**不会返回错误的唯一/无解结论**；提高分支预算可继续搜索但不保证在交互时限内收敛。带给定或稀疏/单侧线索（题目要求的主要形态）均在毫秒级正确判定。

## 5. 引擎基准实测

命令：`npm run benchmark`（或随 `npm test` 中 `benchmark.test.ts` 自动执行并落盘）

产物 `docs/engine-metrics.generated.md` / `.json` 已在本次测试运行中重新生成。原三盘（空 4 / 经典 9 / 近满 16，均无楼宇线索）的确定性结构计数与分支数保持不变——楼宇字段缺省时求解路径与原引擎等价（见 1.2 无回归用例）。

## 6. Docker 配置

已交付 `Dockerfile`（node:22-bookworm-slim 多阶段 → nginx:1.27-alpine）、`docker-compose.yml`（宿主 8080 → 容器 80）、`nginx.conf`（SPA 回退/gzip/缓存）、`.dockerignore`。

**限制（如实说明）**：本任务容器内没有 `docker` CLI 与 Docker 守护进程（`docker info` 不可用），因此未能在此环境实际 `docker compose build/up`。Dockerfile 构建步骤等价于已验证的 `npm ci`（存在 `package-lock.json`）+ `npm run build`（已通过）；运行时为纯静态文件 + nginx，且已用 `vite preview` 验证静态托管与 SPA 回退。在具备 Docker 的环境执行 `docker compose up --build` 即可一键启动。

## 7. 未做的验证

- 未在真实桌面浏览器中人工点击/截图（容器无 Chromium/Playwright）；楼宇边框渲染、拖拽换位、视线高亮、打印 CSS 的行为由 jsdom + Testing Library 组件冒烟与纯函数单测覆盖，像素级样式未经可视化确认。
- 未连接 PostgreSQL/Redis（本项目为纯前端 + IndexedDB，不需要）。
