// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  emptySkyscrapers,
  evaluateLineVisibility,
  lineDomainsFromBoard,
  normalizeSkyscrapers,
  permutationVisiblePair,
  reverseVisibleCount,
  staticClueImpossibilities,
  unitCluePair,
  unitFeasible,
  visibleCount,
  visibleFlags,
  checkBoardSkyscrapers,
  hasAnyClue,
  cycleSkyscraperClue,
  moveClueAcrossSides,
} from './skyscrapers';
import { rectangleRegionOf } from './geometry';
import type { SkyscraperClues } from './types';

/** 独立参考实现：全排列枚举（测试专用，不进入引擎路径） */
function allPermutations(n: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const used = new Array<boolean>(n + 1).fill(false);
  const go = () => {
    if (cur.length === n) {
      out.push(cur.slice());
      return;
    }
    for (let d = 1; d <= n; d++) {
      if (used[d]) continue;
      used[d] = true;
      cur.push(d);
      go();
      cur.pop();
      used[d] = false;
    }
  };
  go();
  return out;
}

/** 参考实现的视数（显式循环，独立于被测代码） */
function refVisible(seq: number[], reverse = false): number {
  let max = 0;
  let count = 0;
  for (let i = reverse ? seq.length - 1 : 0; reverse ? i >= 0 : i < seq.length; reverse ? i-- : i++) {
    if (seq[i] > max) {
      max = seq[i];
      count++;
    }
  }
  return count;
}

const fullDomains = (n: number): number[][] =>
  Array.from({ length: n }, () => Array.from({ length: n }, (_, k) => k + 1));

describe('可见楼扫描规则（严格超过，禁止 >= 偷改）', () => {
  it('排列 [2,1,4,3] 从左可见 2、从右可见 2', () => {
    const seq = [2, 1, 4, 3];
    // 实际扫描：左→右 先见 2（max=2），1 被挡，再见 4（max=4），3 被挡 → 2 栋
    expect(visibleCount(seq)).toBe(2);
    // 右→左：先见 3，再见 4，1、2 均被挡 → 2 栋
    expect(reverseVisibleCount(seq)).toBe(2);
    expect(permutationVisiblePair(seq)).toEqual([2, 2]);
    expect(visibleFlags(seq)).toEqual([true, false, true, false]);
  });

  it('严格大于：等值不重复计数（用含等值序列显式钉死规则）', () => {
    // 合法排列不会同高，但规则本身必须仍按 > 判定：第二个 3 不能再计一栋
    expect(visibleCount([3, 3, 4])).toBe(2);
    expect(visibleCount([1, 1, 1])).toBe(1);
  });

  it('边界情形：单调递增见 N 栋，单调递减只见 1 栋，逆扫描对称', () => {
    expect(visibleCount([1, 2, 3, 4])).toBe(4);
    expect(visibleCount([4, 3, 2, 1])).toBe(1);
    expect(reverseVisibleCount([1, 2, 3, 4])).toBe(1);
    expect(reverseVisibleCount([4, 3, 2, 1])).toBe(4);
  });

  it('N=4 全部 24 个排列的视数对与参考实现逐一相符', () => {
    for (const p of allPermutations(4)) {
      expect(permutationVisiblePair(p)).toEqual([refVisible(p), refVisible(p, true)]);
    }
  });
});

describe('4 格行：实际排列生成、前缀扩展、剪枝与关系字节', () => {
  const n = 4;
  const perms = allPermutations(n);

  it('每个线索对枚举到的支持排列，与暴力枚举完全一致（同一排列同时满足两端）', () => {
    for (let a = 1; a <= n; a++) {
      for (let b = 1; b <= n; b++) {
        const expected = perms.filter((p) => refVisible(p) === a && refVisible(p, true) === b);
        const r = unitFeasible(n, fullDomains(n), { forward: a, backward: b }, {
          maxNodes: 100_000,
          supportCap: 100,
        });
        if (expected.length === 0) {
          expect(r.feasible).toBe(false);
          expect(r.exhausted).toBe(true);
          expect(r.supports).toEqual([]);
          expect(r.relationBytes).toBe(0);
        } else {
          expect(r.feasible).toBe(true);
          expect(r.truncated).toBe(false);
          expect(r.supports.sort()).toEqual(expected.sort());
          // 关系字节：N 个位置 × ceil(N/8) 字节 = 4
          expect(r.relationBytes).toBe(4);
          // 每个位置的关系掩码并集恰覆盖 1..4（该线索对下确实出现过的数字）
          for (let pos = 0; pos < n; pos++) {
            const mask = expected.reduce((m, p) => m | (1 << (p[pos] - 1)), 0);
            expect(r.relationMasks[pos]).toBe(mask);
          }
        }
      }
    }
    // 所有线索对的支持排列之和恰为 24（没有排列被漏掉或重复计入）
    let total = 0;
    for (let a = 1; a <= n; a++) {
      for (let b = 1; b <= n; b++) {
        total += unitFeasible(n, fullDomains(n), { forward: a, backward: b }, { supportCap: 100 })
          .supports.length;
      }
    }
    expect(total).toBe(24);
  });

  it('真实记录前缀扩展与剪枝次数（只报告实际发生的工作量）', () => {
    const r = unitFeasible(n, fullDomains(n), { forward: 2, backward: 2 }, {
      maxNodes: 100_000,
      supportCap: 100,
    });
    expect(r.feasible).toBe(true);
    expect(r.supports).toHaveLength(6); // 暴力枚举：(2,2) 恰有 6 个排列
    expect(r.nodes).toBeGreaterThan(0);
    expect(r.extensions).toBeGreaterThan(0);
    // 根节点不计扩展；每个非根节点对应一条通过掩码检查的扩展边
    expect(r.extensions).toBeLessThanOrEqual(r.nodes * n);
    expect(r.prunedBounds).toBeGreaterThanOrEqual(0);
    expect(r.prunedClue).toBeGreaterThanOrEqual(0);
    expect(r.exhausted).toBe(true);
  });

  it('收集上限截断时如实标记 truncated，不把未枚举排列伪称现有', () => {
    const capped = unitFeasible(n, fullDomains(n), { forward: 2, backward: 2 }, { supportCap: 2 });
    expect(capped.supports).toHaveLength(2);
    expect(capped.truncated).toBe(true);
    expect(capped.feasible).toBe(true);
    // 放大上限后能取全 6 条，且两条已收集的排列仍是合法支持
    const full = unitFeasible(n, fullDomains(n), { forward: 2, backward: 2 }, { supportCap: 100 });
    expect(full.supports).toHaveLength(6);
    for (const s of capped.supports) expect(full.supports).toContainEqual(s);
  });

  it('节点预算耗尽：exhausted=false，结论仅为“预算内未发现”', () => {
    const r = unitFeasible(n, fullDomains(n), { forward: 1, backward: 1 }, { maxNodes: 1 });
    expect(r.exhausted).toBe(false);
    expect(r.truncated).toBe(true);
    // 未穷尽时不得宣称可行
    expect(r.feasible).toBe(false);
  });
});

describe('单侧强制与双侧无解（实际扫描说明）', () => {
  it('左线索 1 强制左端为最高楼 4（N=4）', () => {
    const r = unitFeasible(4, fullDomains(4), { forward: 1, backward: 0 }, { supportCap: 100 });
    expect(r.supports.length).toBeGreaterThan(0);
    // 扫描说明：第一栋就必须是 4，否则高度 4 出现在后面必然再被看见 → 可见数 ≥2
    for (const p of r.supports) expect(p[0]).toBe(4);
  });

  it('左线索 4 强制唯一排列 1234', () => {
    const r = unitFeasible(4, fullDomains(4), { forward: 4, backward: 0 }, { supportCap: 100 });
    expect(r.supports).toEqual([[1, 2, 3, 4]]);
    // 每一栋都要严格高过前一栋，1..4 只能按升序出现
  });

  it('左右都为 1 在 N>1 时无解：静态通道与 DFS 结论一致', () => {
    const clues: SkyscraperClues = {
      ...emptySkyscrapers(4),
      left: [1, 0, 0, 0],
      right: [1, 0, 0, 0],
    };
    const errors = staticClueImpossibilities(4, clues);
    expect(errors.join('')).toContain('两端线索都是 1');
    const r = unitFeasible(4, fullDomains(4), { forward: 1, backward: 1 }, { supportCap: 100 });
    expect(r.feasible).toBe(false);
    expect(r.exhausted).toBe(true);
    expect(r.supports).toEqual([]);
  });

  it('两端视数和 > N+1 同样无解（必要条件剪枝与 DFS 一致）', () => {
    const clues: SkyscraperClues = {
      ...emptySkyscrapers(4),
      left: [3, 0, 0, 0],
      right: [3, 0, 0, 0],
    };
    expect(staticClueImpossibilities(4, clues).length).toBe(1);
    const r = unitFeasible(4, fullDomains(4), { forward: 3, backward: 3 });
    expect(r.feasible).toBe(false);
  });

  it('缺一侧线索（backward=0）只约束顺扫描，另一侧任意', () => {
    const r = unitFeasible(4, fullDomains(4), { forward: 1, backward: 0 }, { supportCap: 100 });
    // 左端固定 4，后三格为 1/2/3 的全部排列 = 6 条
    expect(r.supports).toHaveLength(6);
    expect(r.supports.every((p) => visibleCount(p) === 1)).toBe(true);
  });
});

describe('9 格双端线索 2 和 3：域内支持随填写/撤回变化', () => {
  const n = 9;
  const pair = { forward: 2, backward: 3 };

  it('空行存在支持排列，且每条都由同一排列同时满足视数 2 与 3', () => {
    const r = unitFeasible(n, fullDomains(n), pair, { supportCap: 20 });
    expect(r.feasible).toBe(true);
    for (const p of r.supports) {
      expect(visibleCount(p)).toBe(2);
      expect(reverseVisibleCount(p)).toBe(3);
    }
    // 16 阶同款路径也可用（不存全排列，同一 DFS 代码）
    const r16 = unitFeasible(16, fullDomains(16), { forward: 2, backward: 3 }, { supportCap: 3 });
    expect(r16.feasible).toBe(true);
    expect(r16.relationBytes).toBe(16 * 2); // ceil(16/8)=2 字节/位置
  });

  it('连续填入同一行候选：支持排列逐步收缩，撤回后恢复', () => {
    const R9 = rectangleRegionOf(9);
    const values = new Array<number>(81).fill(0);
    const rowCells = Array.from({ length: 9 }, (_, c) => c); // 第 0 行

    const query = () => {
      const domains = lineDomainsFromBoard(values, n, R9, 'row', 0);
      return unitFeasible(n, domains, pair, { supportCap: 50 });
    };

    const before = query();
    expect(before.feasible).toBe(true);
    const beforeCount = before.supports.length;

    // 连续填写两个候选（同行不同格），每次支持集都只能更窄
    values[0] = 5;
    const afterFirst = query();
    expect(afterFirst.feasible).toBe(true);
    expect(afterFirst.supports.every((p) => p[0] === 5)).toBe(true);
    expect(afterFirst.supports.length).toBeLessThanOrEqual(beforeCount);

    values[1] = 9; // 最高楼落在第二位：顺扫描只能再见 0 栋 → 顺视数恰为 2 仍可满足
    const afterSecond = query();
    expect(afterSecond.supports.every((p) => p[0] === 5 && p[1] === 9)).toBe(true);

    // 撤回首格：支持集恢复到只填第二格时的状态（撤回后两边支持一同恢复）
    values[0] = 0;
    const afterUndo = query();
    expect(afterUndo.supports.every((p) => p[1] === 9)).toBe(true);
    expect(afterUndo.supports.length).toBeGreaterThanOrEqual(afterSecond.supports.length);

    // 全部撤回：与初始状态完全一致
    values[1] = 0;
    const restored = query();
    expect(restored.supports.sort()).toEqual(before.supports.sort());
    expect(rowCells.every((c) => values[c] === 0)).toBe(true);
  });

  it('钉死一个与线索矛盾的候选 → 无支持排列并给出穷尽依据', () => {
    const R9 = rectangleRegionOf(9);
    const values = new Array<number>(81).fill(0);
    // 顺视数要求 2：若第一格直接放最高楼 9，则只剩这一栋可见，不可能达到 2
    const domains = lineDomainsFromBoard(values, n, R9, 'row', 0, { cell: 0, digit: 9 });
    const r = unitFeasible(n, domains, pair);
    expect(r.feasible).toBe(false);
    expect(r.exhausted).toBe(true);
    expect(r.supports).toEqual([]);
  });
});

describe('棋盘级视线与整盘校验', () => {
  it('点边框按指定方向区分可见楼 / 被挡格 / 空格', () => {
    const n = 4;
    const values = new Array<number>(16).fill(0);
    // 第 0 行：2,1,4,3
    [2, 1, 4, 3].forEach((v, c) => {
      values[c] = v;
    });
    const leftView = evaluateLineVisibility(values, n, 'row', 0, 'left');
    expect([...leftView.visible]).toEqual([0, 2]);
    expect([...leftView.blocked]).toEqual([1, 3]);
    expect(leftView.currentCount).toBe(2);
    const rightView = evaluateLineVisibility(values, n, 'row', 0, 'right');
    expect([...rightView.visible]).toEqual([3, 2]);
    expect([...rightView.blocked]).toEqual([1, 0]);

    // 部分填写：空格进 empty 集合，不参与统计
    values[1] = 0;
    const partial = evaluateLineVisibility(values, n, 'row', 0, 'left');
    expect([...partial.empty]).toEqual([1]);
    expect(partial.currentCount).toBe(2); // 2 与 4 仍可见
  });

  it('整盘校验只对已填满且设线的单元下结论', () => {
    const n = 4;
    const values = [
      2, 1, 4, 3,
      3, 4, 1, 2,
      1, 2, 3, 4,
      4, 3, 2, 1,
    ];
    const clues: SkyscraperClues = {
      top: [0, 0, 0, 0],
      bottom: [0, 0, 0, 0],
      left: [2, 2, 4, 1],
      right: [2, 2, 1, 4],
    };
    const ok = checkBoardSkyscrapers(values, n, clues);
    expect(ok.complete).toBe(true);
    expect(ok.ok).toBe(true);

    clues.left[0] = 3; // 改成与实际扫描（2 栋）矛盾
    const bad = checkBoardSkyscrapers(values, n, clues);
    expect(bad.ok).toBe(false);
    expect(bad.violations[0]).toMatchObject({ unit: 'row', index: 0, expected: 3, actual: 2 });
  });

  it('normalize 补全旧记录并清洗越界槽位；hasAnyClue/unitCluePair 读值正确', () => {
    const s = normalizeSkyscrapers(4, { top: [1, 9, -2, 0] as unknown as number[] });
    expect(s.top).toEqual([1, 0, 0, 0]);
    expect(s.left).toEqual([0, 0, 0, 0]);
    expect(hasAnyClue(s)).toBe(true);
    expect(unitCluePair(s, 'col', 0)).toEqual({ forward: 1, backward: 0 });
    expect(unitCluePair(normalizeSkyscrapers(4), 'row', 0)).toEqual({ forward: 0, backward: 0 });
  });
});

describe('线索编辑纯函数（循环与换位保方向）', () => {
  it('cycle 在 0→1→…→N→0 间循环且不修改入参', () => {
    const s0 = emptySkyscrapers(4);
    const s1 = cycleSkyscraperClue(s0, 'left', 2);
    expect(s1.left[2]).toBe(1);
    expect(s0.left[2]).toBe(0); // 不可变
    let cur = s1;
    for (const expected of [2, 3, 4, 0]) {
      cur = cycleSkyscraperClue(cur, 'left', 2);
      expect(cur.left[2]).toBe(expected);
    }
  });

  it('move 把数字随方向搬到对侧、源槽清空，且空槽移动为空操作', () => {
    let s = emptySkyscrapers(4);
    s = cycleSkyscraperClue(s, 'top', 1); // top[1]=1
    s = cycleSkyscraperClue(s, 'top', 1); // top[1]=2
    const moved = moveClueAcrossSides(s, 'top', 'bottom', 1);
    expect(moved.top[1]).toBe(0);
    expect(moved.bottom[1]).toBe(2); // 数字保留，扫描方向改变
    // 再移回去恢复原方向
    const back = moveClueAcrossSides(moved, 'bottom', 'top', 1);
    expect(back.top[1]).toBe(2);
    expect(back.bottom[1]).toBe(0);
    // 空槽移动返回同一引用（无副作用）
    const empty = emptySkyscrapers(4);
    expect(moveClueAcrossSides(empty, 'left', 'right', 0)).toBe(empty);
  });
});
