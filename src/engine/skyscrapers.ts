// 楼宇（摩天楼）双向线索引擎（纯 TypeScript，不依赖 React / DLX）。
//
// 规则：边框数字是“沿该侧指向棋盘方向扫描时能看见的楼数”，不是行内数字之和。
// 楼高度即格内数字 1..N；从指定方向逐格扫描，只有“严格超过此前最高值”的楼计一栋，
// 同高不计（合法行内本就不会同高，但判定一律用 >，绝不允许用 >= 偷改规则）。
//
// 求值组织（本工程只实现这一种）：每次查询都从“每个位置的当前域（允许数字集合）”
// 出发做前缀 DFS，维护已用数字掩码、当前最高楼与已见楼数，用可证明安全的上下界剪枝；
// 不预存 N! 全排列（16! 约 2.09e13，无法落盘），因此 N=4/9/16 走同一条代码路径。
// 同一单元两端线索在同一个 DFS 中同时判定——支持排列必须由“同一个完整排列”同时满足
// 左右（或上下）两个视数，杜绝分别找两份排列拼接出不存在组合的问题。
import type { SkyscraperClues } from './types';
import { computeCellDomains } from './constraints';

export type ClueSide = 'top' | 'bottom' | 'left' | 'right';
export type LineUnit = 'row' | 'col';

export interface UnitCluePair {
  /** 顺扫描方向视数（行=自左向右，列=自上而下）；0 表示该端不设线索 */
  forward: number;
  /** 逆扫描方向视数（行=自右向左，列=自下而上）；0 表示不设 */
  backward: number;
}

export interface FeasibilityOptions {
  /** DFS 节点（前缀状态）上限，命中即停止并标记 truncated，绝不把未枚举部分伪称已查 */
  maxNodes?: number;
  /** 最多收集多少条实际支持排列（仅保存真正枚举到的完整排列） */
  supportCap?: number;
}

export interface FeasibilityResult {
  /** 是否找到至少一条同时满足两端线索的完整排列（预算内） */
  feasible: boolean;
  /** 实际访问的 DFS 前缀节点数 */
  nodes: number;
  /** 实际展开的前缀扩展边数（通过已用掩码检查的试数字次数） */
  extensions: number;
  /** 安全上下界剪枝次数 */
  prunedBounds: number;
  /** 走到叶节点但视数不匹配的次数 */
  prunedClue: number;
  /** 真正枚举到的完整支持排列（每条都同时满足两端线索），至多 supportCap 条 */
  supports: number[][];
  /** 关系是否不完整：命中节点/收集上限，未枚举的排列不计入任何计数与关系 */
  truncated: boolean;
  /** 搜索空间是否已完整穷尽（false 表示曾命中预算，结论仅为“未发现”） */
  exhausted: boolean;
  /** 关系字节：每个位置上，已枚举支持排列实际出现过的数字并集掩码（位 d-1） */
  relationMasks: number[];
  /** 关系序列化后的字节数 = N * ceil(N/8)；没有枚举到任何排列时为 0 */
  relationBytes: number;
}

const ALL_MASK = (n: number): number => (1 << n) - 1;

function popCount(x: number): number {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

/** 最高位对应的数字（1..N）；x 为 0 时返回 0 */
function highestDigit(x: number): number {
  let d = 0;
  while (x) {
    x >>= 1;
    d++;
  }
  return d;
}

/** 全 0 楼宇线索（四侧各 N 个槽位，0 = 明确不设线索） */
export function emptySkyscrapers(n: number): SkyscraperClues {
  return {
    top: new Array<number>(n).fill(0),
    bottom: new Array<number>(n).fill(0),
    left: new Array<number>(n).fill(0),
    right: new Array<number>(n).fill(0),
  };
}

/** 读旧题册记录时补全缺失字段，并裁掉越界/非整数槽位（0..N 之外一律视为不设线索） */
export function normalizeSkyscrapers(n: number, s?: Partial<SkyscraperClues> | null): SkyscraperClues {
  const clean = (arr: unknown): number[] =>
    Array.from({ length: n }, (_, i) => {
      const v = Array.isArray(arr) ? (arr as unknown[])[i] : 0;
      return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= n ? v : 0;
    });
  return {
    top: clean(s?.top),
    bottom: clean(s?.bottom),
    left: clean(s?.left),
    right: clean(s?.right),
  };
}

export function hasAnyClue(clues: SkyscraperClues): boolean {
  return [...clues.top, ...clues.bottom, ...clues.left, ...clues.right].some((v) => v !== 0);
}

/** 取一个行/列单元的顺/逆线索；行 forward=left、backward=right，列 forward=top、backward=bottom */
export function unitCluePair(
  clues: SkyscraperClues,
  unit: LineUnit,
  index: number,
): UnitCluePair {
  return unit === 'row'
    ? { forward: clues.left[index] ?? 0, backward: clues.right[index] ?? 0 }
    : { forward: clues.top[index] ?? 0, backward: clues.bottom[index] ?? 0 };
}

export function unitHasClue(clues: SkyscraperClues, unit: LineUnit, index: number): boolean {
  const p = unitCluePair(clues, unit, index);
  return p.forward !== 0 || p.backward !== 0;
}

/** 不可变更新：循环某侧线索值 0→1→…→N→0（0 = 明确不设线索） */
export function cycleSkyscraperClue(
  clues: SkyscraperClues,
  side: ClueSide,
  index: number,
): SkyscraperClues {
  const next: SkyscraperClues = {
    top: clues.top.slice(),
    bottom: clues.bottom.slice(),
    left: clues.left.slice(),
    right: clues.right.slice(),
  };
  const n = clues[side].length;
  next[side][index] = (next[side][index] + 1) % (n + 1);
  return next;
}

/**
 * 不可变更新：把一条线索从一侧移到同一行/列的对侧。
 * 这是“改变扫描方向”而非改数字：数字随方向搬移，源槽清空；空槽（0）移动为空操作。
 */
export function moveClueAcrossSides(
  clues: SkyscraperClues,
  from: ClueSide,
  to: ClueSide,
  index: number,
): SkyscraperClues {
  if (clues[from][index] === 0) return clues;
  const next: SkyscraperClues = {
    top: clues.top.slice(),
    bottom: clues.bottom.slice(),
    left: clues.left.slice(),
    right: clues.right.slice(),
  };
  next[to][index] = next[from][index];
  next[from][index] = 0;
  return next;
}

/** 至少一端设了线索的行/列单元列表 */
export function skyscraperUnits(clues: SkyscraperClues): Array<{ unit: LineUnit; index: number }> {
  const out: Array<{ unit: LineUnit; index: number }> = [];
  const n = clues.left.length;
  for (let i = 0; i < n; i++) {
    if (clues.left[i] || clues.right[i]) out.push({ unit: 'row', index: i });
    if (clues.top[i] || clues.bottom[i]) out.push({ unit: 'col', index: i });
  }
  return out;
}

/**
 * 顺扫描可见楼数：逐格比较，当前高度“严格大于”此前最高值才计 1。
 * 空槽（0）跳过；调用方需保证只对已填满的排列做最终判定。
 */
export function visibleCount(seq: ArrayLike<number>): number {
  let seen = 0;
  let max = 0;
  for (let i = 0; i < seq.length; i++) {
    const v = seq[i];
    if (v > max) {
      // 必须是严格超过；v === max 不计（合法排列不会同高，规则仍显式用 > 守住）
      max = v;
      seen++;
    }
  }
  return seen;
}

/** 逆扫描可见楼数（自序列末端向开头扫描） */
export function reverseVisibleCount(seq: ArrayLike<number>): number {
  let seen = 0;
  let max = 0;
  for (let i = seq.length - 1; i >= 0; i--) {
    const v = seq[i];
    if (v > max) {
      max = v;
      seen++;
    }
  }
  return seen;
}

/** 一个完整排列的（顺视数, 逆视数） */
export function permutationVisiblePair(perm: ArrayLike<number>): [number, number] {
  return [visibleCount(perm), reverseVisibleCount(perm)];
}

/**
 * 顺扫描下哪些格是“可见的楼”（严格纪录高点），用于边框点击高亮；
 * 返回等长布尔数组，空格（0）既不可见也不在被挡集合内。
 */
export function visibleFlags(seq: ArrayLike<number>): boolean[] {
  const flags = new Array<boolean>(seq.length).fill(false);
  let max = 0;
  for (let i = 0; i < seq.length; i++) {
    const v = seq[i];
    if (v !== 0 && v > max) {
      flags[i] = true;
      max = v;
    }
  }
  return flags;
}

/** 静态可证的线索矛盾（搜索之外的快速通道，结论与 DFS 完全一致） */
export function staticClueImpossibilities(n: number, clues: SkyscraperClues): string[] {
  const errors: string[] = [];
  const check = (unit: LineUnit, index: number, a: number, b: number) => {
    if (a === 0 || b === 0) return;
    // 同一个排列两端都只见 1 栋：要求最高楼 N 同时在两端，N>1 时不可能
    if (a === 1 && b === 1) {
      errors.push(
        `${unit === 'row' ? `第 ${index + 1} 行` : `第 ${index + 1} 列`}两端线索都是 1：高度 ${n} 必须同时位于两端，${n} > 1 时无解`,
      );
    } else if (a + b > n + 1) {
      // 经典必要条件：两端视数之和至多 N+1（最高楼贡献两次纪录，其余楼至多一次）
      errors.push(
        `${unit === 'row' ? `第 ${index + 1} 行` : `第 ${index + 1} 列`}线索 ${a}+${b}=${a + b} > ${n + 1}，不存在这样的排列`,
      );
    }
  };
  for (let i = 0; i < n; i++) {
    check('row', i, clues.left[i], clues.right[i]);
    check('col', i, clues.top[i], clues.bottom[i]);
  }
  return errors;
}

/**
 * 单元可行性：从每位置域出发的单一 DFS，两端线索由同一条完整排列同时满足。
 * domains[k] 为第 k 个顺扫描位置允许的数字（已含给定/已填值/行列区占用传播）。
 * 纯函数，不修改入参。
 */
export function unitFeasible(
  n: number,
  domains: ReadonlyArray<ReadonlyArray<number>>,
  pair: UnitCluePair,
  opts: FeasibilityOptions = {},
): FeasibilityResult {
  const maxNodes = opts.maxNodes ?? 40_000;
  const supportCap = opts.supportCap ?? 8;
  const { forward, backward } = pair;
  const all = ALL_MASK(n);

  const posMasks = domains.map((dom) => dom.reduce((m, d) => (d >= 1 && d <= n ? m | (1 << (d - 1)) : m), 0));
  const relationMasks = new Array<number>(n).fill(0);

  const result: FeasibilityResult = {
    feasible: false,
    nodes: 0,
    extensions: 0,
    prunedBounds: 0,
    prunedClue: 0,
    supports: [],
    truncated: false,
    exhausted: true,
    relationMasks,
    relationBytes: 0,
  };

  const perm = new Array<number>(n).fill(0);
  let used = 0;
  let stop = false;

  const dfs = (k: number, seen: number, curMax: number): void => {
    if (stop) return;
    result.nodes++;
    if (result.nodes > maxNodes) {
      // 预算耗尽：只报告“预算内未穷尽”，绝不把未枚举排列计入任何结论
      result.exhausted = false;
      result.truncated = true;
      stop = true;
      return;
    }

    const remainingCount = n - k;

    if (k === n) {
      const back = reverseVisibleCount(perm);
      if ((forward === 0 || seen === forward) && (backward === 0 || back === backward)) {
        result.feasible = true;
        if (result.supports.length < supportCap) {
          const full = perm.slice();
          result.supports.push(full);
          for (let pos = 0; pos < n; pos++) relationMasks[pos] |= 1 << (full[pos] - 1);
        }
        if (result.supports.length >= supportCap) {
          result.truncated = true; // 还有支持排列未收集
          stop = true;
        }
      } else {
        result.prunedClue++;
      }
      return;
    }

    // —— 安全上界 1：顺扫描已见楼数不可能下降，也不可能每剩余格都新增超过一栋 ——
    if (forward !== 0) {
      if (seen > forward) {
        result.prunedBounds++;
        return;
      }
      const remainingDigits = (~used & all) >>> 0;
      const greaterMask = (remainingDigits & (~((1 << curMax) - 1) & all)) >>> 0;
      const greaterCount = popCount(greaterMask);
      const maxExtra = Math.min(remainingCount, greaterCount);
      if (seen + maxExtra < forward) {
        result.prunedBounds++;
        return;
      }
      // 下界：剩余数字里若还有高过当前最高的，它们中的最大者必然再贡献至少 1 栋
      const minExtra = greaterCount > 0 ? 1 : 0;
      if (seen + minExtra > forward) {
        result.prunedBounds++;
        return;
      }
      // 最高楼已落定 → 顺视数冻结，不匹配即可剪
      if (curMax === n && seen !== forward) {
        result.prunedBounds++;
        return;
      }
    }

    // —— 安全上界 2：逆视数 ≤ 剩余后缀格数 + 前缀中超过“剩余数字最大值”的格数 ——
    // 后缀 m 格至多贡献 m 栋；前缀某格想从逆方向可见，必须高过后缀全部数字，
    // 即高过剩余数字最大值，这样的前缀格只有 p 个。故逆视数 ≤ m + p。
    // 同时有安全下界：后缀非空时至少 1 栋（剩余最大数字必为纪录）；
    // 前缀中若存在高过剩余最大值的格，其中最高者也必为纪录，至少再贡献 1 栋。
    if (backward !== 0) {
      const remainingDigits = (~used & all) >>> 0;
      const maxRemaining = highestDigit(remainingDigits);
      let p = 0;
      for (let i = 0; i < k; i++) if (perm[i] > maxRemaining) p++;
      if (remainingCount + p < backward) {
        result.prunedBounds++;
        return;
      }
      const minBack = (remainingCount > 0 ? 1 : 0) + (p > 0 ? 1 : 0);
      if (minBack > backward) {
        result.prunedBounds++;
        return;
      }
    }

    let choices = (posMasks[k] & ~used & all) >>> 0;
    // 局部候选过滤 + 值排序（不改变穷尽性，只改变分支顺序、提前剔除必死分支）：
    // 顺视数已达标时，再放更高楼必然超标，直接过滤；仍需纪录时先试能创新高的数字（升序），
    // 把“温和纪录”排在前面，为后续保留更多视数空间。
    if (forward !== 0 && seen === forward) {
      choices = (choices & ((1 << curMax) - 1)) >>> 0;
    }
    let recordChoices = 0;
    if (forward !== 0 && seen < forward) {
      recordChoices = (choices & (~((1 << curMax) - 1) & all)) >>> 0;
      choices = (choices ^ recordChoices) >>> 0;
    }
    const tryMask = (mask: number) => {
      let m = mask;
      while (m) {
        const bit = m & -m;
        m = (m ^ bit) >>> 0;
        const d = highestDigit(bit);
        result.extensions++;
        perm[k] = d;
        used = (used | bit) >>> 0;
        const nextSeen = d > curMax ? seen + 1 : seen;
        dfs(k + 1, nextSeen, Math.max(curMax, d));
        used = (used ^ bit) >>> 0;
        perm[k] = 0;
        if (stop) return;
      }
    };
    tryMask(recordChoices); // 升序位枚举（低位先出）= 从小到大先试温和纪录
    if (!stop) tryMask(choices);
  };

  dfs(0, 0, 0);

  if (result.supports.length > 0) {
    // 关系按每位置 ceil(N/8) 字节打包掩码（4/9 格用 1 字节，16 格用 2 字节）
    result.relationBytes = n * Math.ceil(n / 8);
  }
  return result;
}

/** 行/列单元在棋盘上的格索引（顺扫描顺序） */
export function lineCells(n: number, unit: LineUnit, index: number): number[] {
  const cells: number[] = [];
  for (let k = 0; k < n; k++) {
    cells.push(unit === 'row' ? index * n + k : k * n + index);
  }
  return cells;
}

/** 取出单元当前值（顺扫描顺序，空格为 0） */
export function lineValues(
  values: ArrayLike<number>,
  n: number,
  unit: LineUnit,
  index: number,
): number[] {
  return lineCells(n, unit, index).map((cell) => values[cell] ?? 0);
}

/**
 * 从全盘当前值计算行/列单元的逐位置域（复用行列区全异传播），
 * 可把某格额外钉死为指定数字（候选支持查询用）。
 */
export function lineDomainsFromBoard(
  values: ArrayLike<number>,
  n: number,
  regionOf: ArrayLike<number>,
  unit: LineUnit,
  index: number,
  pin?: { cell: number; digit: number },
): number[][] {
  const boardDomains = computeCellDomains(values, n, Array.from(regionOf));
  const cells = lineCells(n, unit, index);
  return cells.map((cell) => {
    if (pin && pin.cell === cell) return [pin.digit];
    if (values[cell] !== 0) return [values[cell]];
    return boardDomains[cell].slice();
  });
}

export interface LineVisibility {
  /** 顺扫描方向上真正可见（纪录高点）的已填格 */
  visible: Set<number>;
  /** 已填但被更高楼挡住的格 */
  blocked: Set<number>;
  /** 尚未填写、不参与本次扫描统计的格 */
  empty: Set<number>;
  /** 当前已填部分实际扫出的可见楼数 */
  currentCount: number;
}

/** 按指定侧的扫描方向，计算该单元的可见楼/被挡格（部分填写也可算，只统计已填格） */
export function evaluateLineVisibility(
  values: ArrayLike<number>,
  n: number,
  unit: LineUnit,
  index: number,
  side: ClueSide,
): LineVisibility {
  const cells = lineCells(n, unit, index);
  const ordered = side === 'right' || side === 'bottom' ? cells.slice().reverse() : cells.slice();
  const seq = ordered.map((cell) => values[cell] ?? 0);
  const flags = visibleFlags(seq);
  const visible = new Set<number>();
  const blocked = new Set<number>();
  const empty = new Set<number>();
  let currentCount = 0;
  ordered.forEach((cell, i) => {
    if (seq[i] === 0) empty.add(cell);
    else if (flags[i]) {
      visible.add(cell);
      currentCount++;
    } else blocked.add(cell);
  });
  return { visible, blocked, empty, currentCount };
}

export interface SkyscraperViolation {
  unit: LineUnit;
  index: number;
  side: ClueSide;
  expected: number;
  actual: number;
}

/**
 * 整盘楼宇线索校验：只检查已填满且设了线索的单元。
 * status=complete 时 ok=false 即真实矛盾；incomplete 表示尚有空格，结论仅针对已填部分。
 */
export function checkBoardSkyscrapers(
  values: ArrayLike<number>,
  n: number,
  clues: SkyscraperClues,
): { ok: boolean; complete: boolean; violations: SkyscraperViolation[] } {
  const violations: SkyscraperViolation[] = [];
  let complete = true;
  for (const { unit, index } of skyscraperUnits(clues)) {
    const seq = lineValues(values, n, unit, index);
    if (seq.some((v) => v === 0)) {
      complete = false;
      continue;
    }
    const pair = unitCluePair(clues, unit, index);
    if (pair.forward !== 0) {
      const actual = visibleCount(seq);
      if (actual !== pair.forward) {
        violations.push({ unit, index, side: unit === 'row' ? 'left' : 'top', expected: pair.forward, actual });
      }
    }
    if (pair.backward !== 0) {
      const actual = reverseVisibleCount(seq);
      if (actual !== pair.backward) {
        violations.push({ unit, index, side: unit === 'row' ? 'right' : 'bottom', expected: pair.backward, actual });
      }
    }
  }
  return { ok: violations.length === 0, complete, violations };
}
