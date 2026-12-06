// 楼宇支持面板：对选中格的某个候选数字，沿其所在行/列分别枚举“同时满足两端视数”的
// 支持排列（钉死该候选），或在穷尽后给出“无支持”的依据。结论完全由当前填写实时推导，
// 改一格会同时影响行、列两条视线；撤回后两边支持随 useMemo 一同恢复。
import { useMemo } from 'react';
import type { SkyscraperClues } from '../engine/types';
import {
  lineCells,
  lineDomainsFromBoard,
  reverseVisibleCount,
  unitCluePair,
  unitFeasible,
  unitHasClue,
  visibleCount,
  type LineUnit,
} from '../engine/skyscrapers';
import { colOf, rowOf } from '../engine/geometry';

interface SkySupportPanelProps {
  n: number;
  regionOf: number[];
  values: number[];
  clues: SkyscraperClues;
  selected: number | null;
  digit: number | null;
}

interface LineSupport {
  unit: LineUnit;
  index: number;
  hasClue: boolean;
  feasible: boolean;
  exhausted: boolean;
  supports: number[][];
  truncated: boolean;
}

function useLineSupport(
  n: number,
  regionOf: number[],
  values: number[],
  clues: SkyscraperClues,
  selected: number | null,
  digit: number | null,
): LineSupport[] {
  return useMemo(() => {
    if (selected === null || digit === null) return [];
    const r = rowOf(selected, n);
    const c = colOf(selected, n);
    const defs: Array<{ unit: LineUnit; index: number }> = [
      { unit: 'row', index: r },
      { unit: 'col', index: c },
    ];
    return defs.map(({ unit, index }) => {
      const hasClue = unitHasClue(clues, unit, index);
      if (!hasClue) {
        return { unit, index, hasClue: false, feasible: true, exhausted: true, supports: [], truncated: false };
      }
      const domains = lineDomainsFromBoard(values, n, regionOf, unit, index, { cell: selected, digit });
      const res = unitFeasible(n, domains, unitCluePair(clues, unit, index), {
        maxNodes: n * n * 40,
        supportCap: 6,
      });
      return {
        unit,
        index,
        hasClue: true,
        feasible: res.feasible,
        exhausted: res.exhausted,
        supports: res.supports,
        truncated: res.truncated,
      };
    });
  }, [n, regionOf, values, clues, selected, digit]);
}

function unitLabelCN(unit: LineUnit, index: number): string {
  return unit === 'row' ? `第 ${index + 1} 行` : `第 ${index + 1} 列`;
}

export function SkySupportPanel({ n, regionOf, values, clues, selected, digit }: SkySupportPanelProps) {
  const lines = useLineSupport(n, regionOf, values, clues, selected, digit);
  const anyClue = lines.some((l) => l.hasClue);

  if (selected === null) {
    return (
      <div className="card sky-card">
        <h3>楼宇线索支持</h3>
        <p className="muted">选择一个格并点候选数字，查看该候选在所在行/列视数下的支持排列。</p>
      </div>
    );
  }
  if (!anyClue) {
    return (
      <div className="card sky-card">
        <h3>楼宇线索支持</h3>
        <p className="muted">该格所在行、列均未设楼宇线索，视数不构成额外约束。</p>
      </div>
    );
  }

  return (
    <div className="card sky-card">
      <h3>
        楼宇线索支持
        <span className="trace-cell-tag">
          R{rowOf(selected, n) + 1}C{colOf(selected, n) + 1}
          {digit !== null ? ` · 候选 ${digit}` : ''}
        </span>
      </h3>
      {digit === null && <p className="muted">点一个候选数字（棋盘笔记或下方数字）查看支持排列。</p>}
      {lines
        .filter((l) => l.hasClue)
        .map((l) => {
          const pair = unitCluePair(clues, l.unit, l.index);
          const cells = lineCells(n, l.unit, l.index);
          return (
            <div key={`${l.unit}-${l.index}`} className="sky-line-support">
              <div className="sky-line-head">
                <b>{unitLabelCN(l.unit, l.index)}</b>
                <span className="sky-pair-tag">
                  顺视数 {pair.forward || '—'} / 逆视数 {pair.backward || '—'}
                </span>
              </div>
              {!l.feasible && l.exhausted ? (
                <p className="sky-no-support">
                  无支持：已穷尽枚举，不存在把候选 {digit} 放在该格、且由<b>同一条完整排列</b>同时满足两端视数的方案。
                </p>
              ) : !l.feasible && !l.exhausted ? (
                <p className="muted">搜索预算内未发现支持排列（未穷尽，不能据此排除该候选）。</p>
              ) : (
                <>
                  <p className="sky-has-support">
                    存在支持排列{l.truncated ? '（仅展示前 ' + l.supports.length + ' 条，其余未展开）' : `（共枚举到 ${l.supports.length} 条）`}：
                  </p>
                  <ul className="sky-perm-list">
                    {l.supports.map((perm, i) => (
                      <li key={i}>
                        <span className="sky-perm">[{perm.join(' ')}]</span>
                        <span className="sky-perm-vis">
                          顺 {visibleCount(perm)} / 逆 {reverseVisibleCount(perm)}
                        </span>
                        <span className="sky-perm-cells muted">
                          {cells
                            .map((cell, k) => (cell === selected ? `【${perm[k]}】` : String(perm[k])))
                            .join(' ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          );
        })}
    </div>
  );
}
