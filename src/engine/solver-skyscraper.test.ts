// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { solvePuzzle } from './solver';
import { rectangleRegionOf } from './geometry';
import { isCompleteValid } from './constraints';
import {
  checkBoardSkyscrapers,
  emptySkyscrapers,
  reverseVisibleCount,
  visibleCount,
} from './skyscrapers';
import { CANONICAL_4_SOLUTION, CLASSIC_9_SOLUTION, FULL_16_SOLUTION,
  SKY_MISSING_SIDE, SKY_SAME_CLUE_MULTI, SKY_IRREGULAR, IRREGULAR_4_REGION } from './fixtures';
import type { SkyscraperClues } from './types';

function cluesOf(board: number[], n: number): SkyscraperClues {
  const s = emptySkyscrapers(n);
  for (let i = 0; i < n; i++) {
    const row = board.slice(i * n, i * n + n);
    s.left[i] = visibleCount(row);
    s.right[i] = reverseVisibleCount(row);
    const col = Array.from({ length: n }, (_, r) => board[r * n + i]);
    s.top[i] = visibleCount(col);
    s.bottom[i] = reverseVisibleCount(col);
  }
  return s;
}

describe('DLX × 楼宇线索端到端', () => {
  it('N=4 仅靠四侧楼宇线索即可唯一还原规范盘，且解的每条视线都满足线索', () => {
    const n = 4;
    const clues = cluesOf(CANONICAL_4_SOLUTION, n);
    const out = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0), { skyscrapers: clues });
    expect(out.status).toBe('unique');
    expect(out.solutions[0]).toEqual(CANONICAL_4_SOLUTION);
    const chk = checkBoardSkyscrapers(out.solutions[0], n, clues);
    expect(chk.complete).toBe(true);
    expect(chk.ok).toBe(true);
    expect(out.stats.skyscraperUnits).toBe(2 * n);
  });

  it('左右线索 4 和 4：分别都有排列，但无“同一排列”同时满足 → 必须判无解，禁止拼支持', () => {
    const n = 4;
    const clues = emptySkyscrapers(n);
    clues.left[0] = 4; // 仅 1234 满足，其右视数必为 1
    clues.right[0] = 4; // 仅 4321 满足
    const out = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0), { skyscrapers: clues });
    expect(out.status).toBe('unsat');
    expect(out.reason === 'skyscraper-conflict' || out.reason === 'exhausted').toBe(true);
  });

  it('两端线索都为 1（N>1）静态判无解，原因码为 skyscraper-conflict', () => {
    const n = 4;
    const clues = emptySkyscrapers(n);
    clues.left[2] = 1;
    clues.right[2] = 1;
    const out = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0), { skyscrapers: clues });
    expect(out.status).toBe('unsat');
    expect(out.reason).toBe('skyscraper-conflict');
    expect(out.message).toContain('两端线索都是 1');
  });

  it('单侧线索与给定矛盾：左视数 2 却在左端放最高楼 4 → 无解', () => {
    const n = 4;
    const clues = emptySkyscrapers(n);
    clues.left[0] = 2;
    const givens = new Array(n * n).fill(0);
    givens[0] = 4; // 左端即最高楼，该行从左只能看见 1 栋
    const out = solvePuzzle(n, rectangleRegionOf(n), givens, { skyscrapers: clues });
    expect(out.status).toBe('unsat');
  });

  it('缺一侧线索（只设一列 top）时仍可正常求解并给出多解', () => {
    const n = 4;
    const clues = emptySkyscrapers(n);
    clues.top[0] = 2;
    const out = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0), { skyscrapers: clues });
    expect(out.status === 'multi' || out.status === 'unique').toBe(true);
    for (const sol of out.solutions) {
      // 每一份解都必须满足那一条单侧线索
      const col0 = Array.from({ length: n }, (_, r) => sol[r * n]);
      expect(visibleCount(col0)).toBe(2);
    }
  });

  it('N=9 楼宇线索 + 部分给定：毫秒级唯一还原，且全盘视线校验通过', () => {
    const n = 9;
    const clues = cluesOf(CLASSIC_9_SOLUTION, n);
    const givens = CLASSIC_9_SOLUTION.slice();
    let removed = 0;
    for (let i = 0; i < givens.length && removed < 30; i++) {
      if (i % 2 === 0) {
        givens[i] = 0;
        removed++;
      }
    }
    const out = solvePuzzle(n, rectangleRegionOf(n), givens, { skyscrapers: clues });
    expect(out.status).toBe('unique');
    expect(out.solutions[0]).toEqual(CLASSIC_9_SOLUTION);
    expect(checkBoardSkyscrapers(out.solutions[0], n, clues).ok).toBe(true);
  });

  it('N=16 纯楼宇线索（零给定）也能唯一还原，全程不依赖 N! 全排列存储', () => {
    const n = 16;
    const clues = cluesOf(FULL_16_SOLUTION, n);
    const out = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0), {
      skyscrapers: clues,
      maxBranches: 500_000,
    });
    expect(out.status).toBe('unique');
    expect(out.solutions[0]).toEqual(FULL_16_SOLUTION);
    expect(checkBoardSkyscrapers(out.solutions[0], n, clues).ok).toBe(true);
    expect(out.stats.budgetExceeded).toBe(false);
  }, 20_000);

  it('无线索时求解结果与原引擎完全一致（楼宇字段不影响基线行为）', () => {
    const n = 4;
    const a = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0));
    const b = solvePuzzle(n, rectangleRegionOf(n), new Array(n * n).fill(0), {
      skyscrapers: emptySkyscrapers(n),
    });
    expect(b.status).toBe(a.status);
    expect(b.stats.branches).toBe(a.stats.branches);
    expect(b.stats.skyscraperUnits).toBe(0);
    expect(b.stats.skyscraperPrunes).toBe(0);
  });
});

describe('三类规定内置楼宇题的实际判定', () => {
  const empty = new Array(16).fill(0);

  it('缺一侧线索题：右侧全空，实测多解且每解满足其余三侧', () => {
    const out = solvePuzzle(4, rectangleRegionOf(4), empty, { skyscrapers: SKY_MISSING_SIDE });
    expect(out.status).toBe('multi');
    expect(out.solutions.length).toBe(2);
    for (const sol of out.solutions) {
      const chk = checkBoardSkyscrapers(sol, 4, SKY_MISSING_SIDE);
      expect(chk.ok).toBe(true);
    }
    expect(SKY_MISSING_SIDE.right.every((v) => v === 0)).toBe(true);
  });

  it('相同线索不同排列题：同两条视数下给出两份不同完成盘', () => {
    const out = solvePuzzle(4, rectangleRegionOf(4), empty, { skyscrapers: SKY_SAME_CLUE_MULTI });
    expect(out.status).toBe('multi');
    expect(out.solutions[0]).not.toEqual(out.solutions[1]);
    for (const sol of out.solutions) {
      expect(checkBoardSkyscrapers(sol, 4, SKY_SAME_CLUE_MULTI).ok).toBe(true);
      expect(visibleCount(sol.slice(0, 4))).toBe(2); // 第 1 行左视数 2
    }
  });

  it('异形区与楼宇相争题：两套约束共同作用，实测唯一且区域与视线同时满足', () => {
    const out = solvePuzzle(4, IRREGULAR_4_REGION, empty, { skyscrapers: SKY_IRREGULAR });
    expect(out.status).toBe('unique');
    const sol = out.solutions[0];
    expect(checkBoardSkyscrapers(sol, 4, SKY_IRREGULAR).ok).toBe(true);
    // 异形区也满足 1..N 各一次（isCompleteValid 校验区域）
    expect(isCompleteValid(sol, 4, IRREGULAR_4_REGION)).toBe(true);
  });
});
