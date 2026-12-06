// 唯一完整求解引擎：精确覆盖（Exact Cover）+ Dancing Links（DLX）+ MRV 最少候选约束分支。
//
// 建模（N 阶，任意编辑区域）：
//   约束节点 4*N^2 个：
//     C_cell(r,c)      ：格 (r,c) 必须放一个数字            —— N^2
//     C_rowDigit(r,d)  ：行 r 中数字 d 恰好出现一次          —— N^2
//     C_colDigit(c,d)  ：列 c 中数字 d 恰好出现一次          —— N^2
//     C_regDigit(k,d)  ：区域 k 中数字 d 恰好出现一次        —— N^2（区域来自编辑者）
//   选项节点 N^3 个：每个 (r,c,d) 是一行，恰好连接上述 4 个约束；
//   每个选项-约束关联对应双向链接边，共 4*N^3 条。
// 求解只收集至多两份完成盘：排除其他所有完成盘才判 unique；找到两份不同盘即 multi。
import type { EngineStats, SkyscraperClues, SolveOutcome, SolveStatus } from './types';
import { validateRegions } from './geometry';
import { buildUnits, computeCellDomains, findDirectConflicts } from './constraints';
import {
  lineCells,
  normalizeSkyscrapers,
  reverseVisibleCount,
  skyscraperUnits,
  staticClueImpossibilities,
  unitCluePair,
  unitFeasible,
  visibleCount,
} from './skyscrapers';

interface DNode {
  L: DNode;
  R: DNode;
  U: DNode;
  D: DNode;
  /** 所属列头（约束节点）；列头的 C 指向自身 */
  C: DNode;
  /** 该节点所属选项 id = (r*N+c)*N + (d-1)；列头为 -1 */
  rowOption: number;
  /** 列规模（仅列头使用） */
  sz: number;
  /** 约束 id（仅列头使用） */
  colId: number;
}

function makeNode(): DNode {
  const n: DNode = {
    L: null as unknown as DNode,
    R: null as unknown as DNode,
    U: null as unknown as DNode,
    D: null as unknown as DNode,
    C: null as unknown as DNode,
    rowOption: -1,
    sz: 0,
    colId: -1,
  };
  n.L = n;
  n.R = n;
  n.U = n;
  n.D = n;
  n.C = n;
  return n;
}

export interface SolveOptions {
  /** 最多收集几份完成盘（判定唯一/多解只需 2） */
  limit?: number;
  /** 分支尝试上限（UI 防卡死；基准不设置） */
  maxBranches?: number;
  /** 四侧楼宇视数线索（缺省视为全不设）；同一单元两端必须由同一条排列同时满足 */
  skyscrapers?: SkyscraperClues;
}

function nowMs(t0?: number): number {
  const t = globalThis.performance?.now?.() ?? Date.now();
  return t0 === undefined ? t : t - t0;
}

/**
 * 求解一个题目。givens 为长度 N*N、0/1..N 的数组；regionOf 为每格区域编号。
 * 纯同步、无副作用（不修改入参）。
 */
export function solvePuzzle(
  n: number,
  regionOf: number[],
  givens: number[],
  opts: SolveOptions = {},
): SolveOutcome {
  const t0 = nowMs();
  const limit = opts.limit ?? 2;
  const maxBranches = opts.maxBranches ?? Number.POSITIVE_INFINITY;
  const sky = normalizeSkyscrapers(n, opts.skyscrapers);

  const stats: EngineStats = {
    n,
    constraintNodes: 4 * n * n,
    constraintBreakdown: { cell: n * n, rowDigit: n * n, colDigit: n * n, regionDigit: n * n },
    optionNodes: n * n * n,
    associationLinks: 4 * n * n * n,
    clueSetupLinkDeletions: 0,
    activeLinksAfterClues: 0,
    columnSizeMinAfterClues: 0,
    columnSizeMaxAfterClues: 0,
    cellDomainSizes: new Array(n * n).fill(0),
    cellDomainSum: 0,
    cellDomainMin: 0,
    coverCalls: 0,
    searchLinkDeletions: 0,
    searchNodes: 0,
    branchPoints: 0,
    branches: 0,
    maxDepth: 0,
    elapsedMs: 0,
    budgetExceeded: false,
    solutionsFound: 0,
    skyscraperUnits: skyscraperUnits(sky).length,
    skyscraperPrunes: 0,
  };

  // 1) 区域结构必须合法，否则引擎无法建立区域数字约束
  const regionCheck = validateRegions(n, regionOf);
  if (!regionCheck.ok) {
    stats.elapsedMs = nowMs(t0);
    return {
      status: 'unknown',
      solutions: [],
      stats,
      reason: 'invalid-regions',
      message: regionCheck.errors.join('；'),
    };
  }

  // 2) 给定之间的直接重复 → 必然无解（UI 同时会标红这些显性冲突）
  const direct = findDirectConflicts(givens, n, regionOf);
  if (direct.conflicts.length > 0) {
    stats.elapsedMs = nowMs(t0);
    return {
      status: 'unsat',
      solutions: [],
      stats,
      reason: 'direct-conflict',
      message: `给定存在 ${direct.conflicts.length} 处行/列/区域重复`,
    };
  }

  // 2b) 楼宇线索的静态矛盾：双 1、两端视数和 > N+1 等，无需搜索即可判无解
  const skyUnits = skyscraperUnits(sky);
  const staticErrors = staticClueImpossibilities(n, sky);
  if (staticErrors.length > 0) {
    stats.elapsedMs = nowMs(t0);
    return {
      status: 'unsat',
      solutions: [],
      stats,
      reason: 'skyscraper-conflict',
      message: staticErrors.join('；'),
    };
  }

  // 3) 建立 DLX：root + 4N^2 个约束列头
  const C = 4 * n * n;
  const root = makeNode();
  const headers: DNode[] = [];
  for (let id = 0; id < C; id++) {
    const h = makeNode();
    h.colId = id;
    h.C = h;
    headers.push(h);
    h.L = root.L;
    h.R = root;
    root.L.R = h;
    root.L = h;
  }

  const colCell = (r: number, c: number): number => r * n + c;
  const colRowDigit = (r: number, d: number): number => n * n + r * n + (d - 1);
  const colColDigit = (c: number, d: number): number => 2 * n * n + c * n + (d - 1);
  const colRegDigit = (reg: number, d: number): number => 3 * n * n + reg * n + (d - 1);

  // optionRep[oi] 保存该选项的“格约束节点”，供给定强制选择时定位
  const optionRep: DNode[] = new Array(n * n * n);

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const cell = r * n + c;
      const reg = regionOf[cell];
      for (let d = 1; d <= n; d++) {
        const oi = cell * n + (d - 1);
        const cols = [
          headers[colCell(r, c)],
          headers[colRowDigit(r, d)],
          headers[colColDigit(c, d)],
          headers[colRegDigit(reg, d)],
        ];
        const nodes: DNode[] = cols.map((h) => {
          const node = makeNode();
          node.C = h;
          node.rowOption = oi;
          // 垂直插入列尾（列头之前）
          node.U = h.U;
          node.D = h;
          h.U.D = node;
          h.U = node;
          h.sz++;
          return node;
        });
        // 水平连成选项环
        for (let k = 0; k < 4; k++) {
          nodes[k].R = nodes[(k + 1) % 4];
          nodes[k].L = nodes[(k + 3) % 4];
        }
        optionRep[oi] = nodes[0];
      }
    }
  }

  const countActiveLinks = (): number => {
    let total = 0;
    for (const h of headers) for (let x = h.D; x !== h; x = x.D) total++;
    return total;
  };
  stats.activeLinksAfterClues = countActiveLinks();

  // cover/uncover：cover 累计删除的关联边；uncover 仅用于回溯恢复（不冲减累计工作量）
  const cover = (col: DNode, phase: 'setup' | 'search'): void => {
    stats.coverCalls++;
    col.R.L = col.L;
    col.L.R = col.R;
    for (let i = col.D; i !== col; i = i.D) {
      for (let j = i.R; j !== i; j = j.R) {
        j.D.U = j.U;
        j.U.D = j.D;
        j.C.sz--;
        if (phase === 'setup') stats.clueSetupLinkDeletions++;
        else stats.searchLinkDeletions++;
      }
    }
  };

  const uncover = (col: DNode): void => {
    for (let i = col.U; i !== col; i = i.U) {
      for (let j = i.L; j !== i; j = j.L) {
        j.C.sz++;
        j.D.U = j;
        j.U.D = j;
      }
    }
    col.R.L = col;
    col.L.R = col;
  };

  // 4) 把给定作为“已强制选择的选项”覆盖其四条约束（不记分支）
  for (let cell = 0; cell < n * n; cell++) {
    const d = givens[cell];
    if (!d) continue;
    const rep = optionRep[cell * n + (d - 1)];
    cover(rep.C, 'setup');
    for (let j = rep.R; j !== rep; j = j.R) cover(j.C, 'setup');
  }
  stats.activeLinksAfterClues = countActiveLinks();
  // 只统计仍挂在 root 链上（未被给定覆盖）的活跃约束列规模
  const activeSizes: number[] = [];
  for (let h = root.R; h !== root; h = h.R) activeSizes.push(h.sz);
  stats.columnSizeMinAfterClues = activeSizes.length ? Math.min(...activeSizes) : 0;
  stats.columnSizeMaxAfterClues = activeSizes.length ? Math.max(...activeSizes) : 0;

  // 格位域初始化统计（真实候选域，与 DLX 列规模互为印证）
  const domains = computeCellDomains(givens, n, regionOf);
  stats.cellDomainSizes = domains.map((d) => d.length);
  const emptyDomainSizes = domains.filter((_, i) => givens[i] === 0).map((d) => d.length);
  stats.cellDomainSum = emptyDomainSizes.reduce((a, b) => a + b, 0);
  stats.cellDomainMin = emptyDomainSizes.length ? Math.min(...emptyDomainSizes) : 0;

  // 5) 搜索（收集至多 limit 份）
  const solutions: number[][] = [];
  const selectedOptions: number[] = [];
  let budgetExceeded = false;

  // 楼宇线索剪枝：增量维护当前盘值（给定 + 已选选项），只对设了线索的行/列做单元 DFS。
  // 两端视数在同一条完整排列上同时判定（unitFeasible 内部保证），不会拼接两份排列。
  const skyKey = (unit: 'row' | 'col', index: number): string => `${unit}:${index}`;
  const skyKeySet = new Set(skyUnits.map((u) => skyKey(u.unit, u.index)));
  const { rows, cols, regions } = buildUnits(n, regionOf);
  const currentValues = givens.slice();

  /** 只构造一条线 N 个格的局部域（行/列/区域全异传播），避免全盘 O(N²) 重算 */
  const lineLocalDomains = (unit: 'row' | 'col', index: number): number[][] => {
    const cells = lineCells(n, unit, index);
    return cells.map((cell) => {
      if (currentValues[cell] !== 0) return [currentValues[cell]];
      const used = new Set<number>();
      const r = Math.floor(cell / n);
      const c = cell % n;
      for (const u of [rows[r], cols[c], regions[regionOf[cell]]]) {
        for (const other of u) {
          const v = currentValues[other];
          if (v !== 0) used.add(v);
        }
      }
      const dom: number[] = [];
      for (let d = 1; d <= n; d++) if (!used.has(d)) dom.push(d);
      return dom;
    });
  };

  const lineStillFeasible = (unit: 'row' | 'col', index: number): boolean => {
    const cells = lineCells(n, unit, index);
    const seq = cells.map((cell) => currentValues[cell]);
    const pair = unitCluePair(sky, unit, index);

    // 整线已填满：直接按严格扫描判定，不再展开 DFS
    if (seq.every((v) => v !== 0)) {
      const fwdOk = pair.forward === 0 || visibleCount(seq) === pair.forward;
      const backOk = pair.backward === 0 || reverseVisibleCount(seq) === pair.backward;
      return fwdOk && backOk;
    }
    const r = unitFeasible(n, lineLocalDomains(unit, index), pair, {
      maxNodes: n * n * 40,
      supportCap: 1,
    });
    // 只有“已穷尽且无支持排列”才安全剪枝；预算内未穷尽时放行，交给全局分支预算兜底
    return r.feasible || !r.exhausted;
  };

  // 深度 0 预检：任一设线单元在给定下已无满足双端视数的排列 → 直接无解
  for (const { unit, index } of skyUnits) {
    if (!lineStillFeasible(unit, index)) {
      stats.elapsedMs = nowMs(t0);
      return {
        status: 'unsat',
        solutions: [],
        stats,
        reason: 'skyscraper-conflict',
        message: `${unit === 'row' ? '第' : '第'}${index + 1}${unit === 'row' ? '行' : '列'}楼宇线索在当前给定下不存在同时满足两端视数的排列`,
      };
    }
  }

  const emitSolution = (): void => {
    const board = givens.slice();
    for (const oi of selectedOptions) {
      const cell = Math.floor(oi / n);
      const d = (oi % n) + 1;
      board[cell] = d;
    }
    solutions.push(board);
    stats.solutionsFound = solutions.length;
  };

  /** 强制放置一个选项（与给定预处理同一套 cover 语义），返回撤回所需的句柄 */
  const forceOption = (cell: number, d: number): number => {
    const rep = optionRep[cell * n + (d - 1)];
    cover(rep.C, 'search');
    for (let j = rep.R; j !== rep; j = j.R) cover(j.C, 'search');
    selectedOptions.push(rep.rowOption);
    currentValues[cell] = d;
    return rep.rowOption;
  };
  const undoOption = (cell: number): void => {
    const oi = selectedOptions[selectedOptions.length - 1];
    const rep = optionRep[oi];
    for (let j = rep.L; j !== rep; j = j.L) uncover(j.C);
    uncover(rep.C);
    selectedOptions.pop();
    currentValues[cell] = givens[cell];
  };

  /**
   * 楼宇引导分支（每次从域出发搜索的求值组织，不预存 N! 全排列）：
   * 在最受限的若干设线单元上做有界枚举，选“可完整枚举且支持排列最少”的一条，
   * 把每条同时满足两端视数的完整排列作为整体分支（同一排列满足双端，杜绝拼支持）。
   * 探针集齐 ENUM_CAP+1 条即判截断、不参与整排列分支；所有候选线都截断时返回
   * handled=false，由格级 MRV + 线可行性剪枝兜底——只加速、不牺牲完备性。
   * 返回 { handled:false } 表示本节点不适用线分支；handled=true 时 stop 表示是否整体终止。
   */
  function branchOnSkyscraperLine(
    depth: number,
  ): { handled: boolean; stop: boolean } {
    if (skyUnits.length === 0) return { handled: false, stop: false };

    const ENUM_CAP = 128;
    // 门控随阶数自适应：≤9 阶浅节点支持排列长期 > 枚举上限，过早探针纯浪费，要求线已填过半数；
    // 16 阶双端视数对排列约束很强，即使空线支持集也只有个位数，允许从空线就整排列分支。
    const ENUM_MIN_FILLED = n <= 9 ? Math.ceil(n / 2) : 0;
    const ranked = skyUnits
      .map((u) => ({
        u,
        empty: lineCells(n, u.unit, u.index).filter((cell) => currentValues[cell] === 0).length,
      }))
      .filter((x) => x.empty > 0 && n - x.empty >= ENUM_MIN_FILLED)
      .sort((a, b) => a.empty - b.empty);
    if (ranked.length === 0) return { handled: false, stop: false };

    let target: { unit: 'row' | 'col'; index: number } | null = null;
    let targetPerms: number[][] | null = null;
    for (const { u } of ranked) {
      const r = unitFeasible(n, lineLocalDomains(u.unit, u.index), unitCluePair(sky, u.unit, u.index), {
        maxNodes: n * n * 30,
        supportCap: ENUM_CAP + 1,
      });
      if (r.exhausted && !r.feasible) {
        stats.skyscraperPrunes++;
        return { handled: true, stop: false }; // 某条线已穷尽且无支持排列 → 本子树必死
      }
      if (!r.exhausted || r.truncated) continue; // 探针只枚举到上限，不能安全整排列分支
      if (targetPerms === null || r.supports.length < targetPerms.length) {
        targetPerms = r.supports;
        target = u;
        if (r.supports.length === 1) break;
      }
    }
    if (!target || !targetPerms) return { handled: false, stop: false };

    stats.branchPoints++;
    const cells = lineCells(n, target.unit, target.index);
    for (const perm of targetPerms) {
      stats.branches++;
      if (stats.branches > maxBranches) {
        budgetExceeded = true;
        return { handled: true, stop: true };
      }
      const forced: number[] = [];
      let conflict = false;
      for (let k = 0; k < n; k++) {
        const cell = cells[k];
        if (currentValues[cell] !== 0) {
          if (currentValues[cell] !== perm[k]) {
            conflict = true; // 理论上不会发生（域已钉死已填格），防御性处理
            break;
          }
          continue;
        }
        forceOption(cell, perm[k]);
        forced.push(cell);
      }
      // 整线落下后，受影响的另一条视线（行↔列）也必须仍可行
      if (!conflict) {
        const crossUnit: 'row' | 'col' = target.unit === 'row' ? 'col' : 'row';
        for (const cell of forced) {
          const crossIndex = crossUnit === 'col' ? cell % n : Math.floor(cell / n);
          if (skyKeySet.has(skyKey(crossUnit, crossIndex)) && !lineStillFeasible(crossUnit, crossIndex)) {
            conflict = true;
            stats.skyscraperPrunes++;
            break;
          }
        }
      }
      if (!conflict) {
        const stop = search(depth + 1);
        if (stop) {
          for (let k = forced.length - 1; k >= 0; k--) undoOption(forced[k]);
          return { handled: true, stop: true };
        }
      }
      for (let k = forced.length - 1; k >= 0; k--) undoOption(forced[k]);
    }
    return { handled: true, stop: false };
  }

  function search(depth: number): boolean {
    stats.searchNodes++;
    if (depth > stats.maxDepth) stats.maxDepth = depth;

    // 所有约束列都已摘除 → 得到一个完整盘
    if (root.R === root) {
      emitSolution();
      return solutions.length >= limit; // 凑够目标份数即通知上层停止
    }

    // 优先楼宇线整体分支（枚举完整时）；不适用则回退格级 MRV
    const lineBranch = branchOnSkyscraperLine(depth);
    if (lineBranch.handled) return lineBranch.stop;

    // MRV：在仍活跃的约束列中选规模最小者（最少候选约束优先分支）；
    // 同规模时优先“楼宇线格约束”（colId < N² 的格约束），让楼宇剪枝尽早生效。
    const cellSkyPriority = (colId: number): number => {
      if (colId >= n * n) return 1;
      const cell = colId;
      const r = Math.floor(cell / n);
      const c = cell % n;
      return skyKeySet.has(skyKey('row', r)) || skyKeySet.has(skyKey('col', c)) ? 0 : 1;
    };
    let best = root.R;
    for (let h = root.R; h !== root; h = h.R) {
      if (h.sz < best.sz || (h.sz === best.sz && cellSkyPriority(h.colId) < cellSkyPriority(best.colId))) {
        best = h;
      }
    }
    if (best.sz === 0) return false; // 某约束无候选 → 此路不通（空域）

    stats.branchPoints++;
    cover(best, 'search');

    for (let row = best.D; row !== best; row = row.D) {
      stats.branches++;
      if (stats.branches > maxBranches) {
        budgetExceeded = true;
        break;
      }
      selectedOptions.push(row.rowOption);
      // 选择该选项：覆盖其连接的其余三个约束
      for (let j = row.R; j !== row; j = j.R) cover(j.C, 'search');

      // 楼宇剪枝：本次放置只可能改变其所在行、列两条视线；两端视数必须仍可被同一排列满足
      const placedCell = Math.floor(row.rowOption / n);
      const placedDigit = (row.rowOption % n) + 1;
      currentValues[placedCell] = placedDigit;
      const pr = Math.floor(placedCell / n);
      const pc = placedCell % n;
      let skyOk = true;
      if (skyKeySet.has(skyKey('row', pr)) && !lineStillFeasible('row', pr)) skyOk = false;
      if (skyOk && skyKeySet.has(skyKey('col', pc)) && !lineStillFeasible('col', pc)) skyOk = false;
      if (!skyOk) {
        stats.skyscraperPrunes++;
        currentValues[placedCell] = givens[placedCell]; // 撤回本次放置（该格原给定，通常为 0）
        for (let j = row.L; j !== row; j = j.L) uncover(j.C);
        selectedOptions.pop();
        continue;
      }

      const stop = search(depth + 1);

      // 回溯：逆序 uncover，完整撤回本次试值造成的全部临时排除
      currentValues[placedCell] = givens[placedCell];
      for (let j = row.L; j !== row; j = j.L) uncover(j.C);
      selectedOptions.pop();

      if (stop) {
        uncover(best);
        return true;
      }
    }

    uncover(best);
    return false;
  }

  search(0);

  stats.elapsedMs = nowMs(t0);
  stats.budgetExceeded = budgetExceeded;

  let status: SolveStatus;
  let reason: SolveOutcome['reason'];
  let message: string | undefined;
  if (budgetExceeded) {
    status = 'unknown';
    reason = 'branch-budget';
    message = `搜索分支超过上限 ${maxBranches}，未能完成判定`;
  } else if (solutions.length >= 2) {
    status = 'multi';
  } else if (solutions.length === 1) {
    status = 'unique';
  } else {
    status = 'unsat';
    reason = 'exhausted';
    message = '精确覆盖搜索穷尽，不存在任何完成盘';
  }

  return { status, solutions, stats, reason, message };
}
