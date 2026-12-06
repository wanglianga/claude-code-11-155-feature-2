// 编辑视图：画区域（点击/拖拽归属、N 区 × N 格 × 四邻连通实时校验、矩形模板）、
// 填给定线索、切换 N、撤销；可直接跑求解判定并把首解写回线索辅助出题。
import { useMemo, useRef, useState } from 'react';
import type { PuzzleData } from '../engine/types';
import {
  REGION_COLORS,
  assignCellToRegion,
  rectangleRegionOf,
  validateRegions,
} from '../engine/geometry';
import { Board, type BoardTool } from './Board';
import { NumberPad } from './NumberPad';
import { SolvePanel } from './SolvePanel';
import { useSolveController } from '../state/useSolveController';
import {
  cycleSkyscraperClue,
  emptySkyscrapers,
  moveClueAcrossSides,
  normalizeSkyscrapers,
  staticClueImpossibilities,
  type ClueSide,
} from '../engine/skyscrapers';

interface EditorViewProps {
  puzzle: PuzzleData;
  dirty: boolean;
  onChange: (next: PuzzleData) => void;
  onSave: () => void;
  onSaveAndPlay: () => void;
  onPrint: () => void;
}

export function EditorView({ puzzle, dirty, onChange, onSave, onSaveAndPlay, onPrint }: EditorViewProps) {
  const { size: n, regionOf, givens } = puzzle;
  const sky = useMemo(() => normalizeSkyscrapers(n, puzzle.skyscrapers), [n, puzzle.skyscrapers]);
  const [tool, setTool] = useState<BoardTool>('region');
  const [activeRegion, setActiveRegion] = useState(0);
  const [selected, setSelected] = useState<number | null>(0);
  const [past, setPast] = useState<PuzzleData[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const gestureSnapshot = useRef<PuzzleData | null>(null);

  const solve = useSolveController(n, regionOf, givens, sky);
  const regionCheck = useMemo(() => validateRegions(n, regionOf), [n, regionOf]);
  const skyErrors = useMemo(() => staticClueImpossibilities(n, sky), [n, sky]);
  const skyClueCount = [...sky.top, ...sky.bottom, ...sky.left, ...sky.right].filter((v) => v !== 0).length;

  const commit = (next: PuzzleData) => {
    setPast((h) => [...h.slice(-59), puzzle]);
    onChange({ ...next, updatedAt: Date.now() });
  };

  const updateSky = (next: typeof sky) => commit({ ...puzzle, skyscrapers: next });

  /** 循环某侧线索：0→1→…→N→0；拖动换位走 onClueMove，不在这里改方向 */
  const cycleClue = (side: ClueSide, index: number) => {
    updateSky(cycleSkyscraperClue(sky, side, index));
  };

  /** 把线索拖到对侧：改变扫描方向，数字标签随方向搬移（历史快照保留当时方向） */
  const moveClue = (from: ClueSide, to: ClueSide, index: number) => {
    const next = moveClueAcrossSides(sky, from, to, index);
    if (next !== sky) updateSky(next);
  };

  const undo = () => {
    setPast((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      onChange({ ...prev, updatedAt: Date.now() });
      return h.slice(0, -1);
    });
  };

  // 画区手势：按下时存一次历史快照，拖拽过程只更新归属
  const handlePaintStart = () => {
    gestureSnapshot.current = puzzle;
    setPast((h) => [...h.slice(-59), puzzle]);
  };
  const handlePaintCell = (cell: number) => {
    if (regionOf[cell] === activeRegion) return;
    onChange({
      ...puzzle,
      regionOf: assignCellToRegion(regionOf, cell, activeRegion),
      updatedAt: Date.now(),
    });
  };

  const handleClueDigit = (d: number) => {
    if (selected === null) return;
    const nextGivens = givens.slice();
    nextGivens[selected] = givens[selected] === d ? 0 : d;
    commit({ ...puzzle, givens: nextGivens });
  };

  const applyRectangleTemplate = () => {
    commit({ ...puzzle, regionOf: rectangleRegionOf(n) });
    setFlash('已套用矩形宫模板（2×2 / 3×3 / 4×4）；仍可继续手动改画。');
    window.setTimeout(() => setFlash(null), 2400);
  };

  const changeSize = (size: 4 | 9 | 16) => {
    if (size === n) return;
    if ((givens.some((v) => v !== 0) || !regionCheck.ok) &&
      !window.confirm(`切换到 ${size}×${size} 会重置当前线索与区域划分，确定继续？`)) {
      return;
    }
    commit({
      ...puzzle,
      size,
      regionOf: rectangleRegionOf(size),
      givens: new Array(size * size).fill(0),
      skyscrapers: emptySkyscrapers(size),
    });
    setSelected(0);
    setActiveRegion(0);
    solve.reset();
  };

  const clearGivens = () => {
    if (!givens.some((v) => v !== 0)) return;
    if (window.confirm('清空全部给定线索？（区域形状保留）')) {
      commit({ ...puzzle, givens: new Array(n * n).fill(0) });
    }
  };

  const clearSkyscrapers = () => {
    if (skyClueCount === 0) return;
    if (window.confirm('清空四侧全部楼宇线索？（给定与区域保留）')) {
      commit({ ...puzzle, skyscrapers: emptySkyscrapers(n) });
    }
  };

  return (
    <div className="work-grid">
      <section className="board-column">
        <div className="board-card">
          <div className="editor-toolbar">
            <div className="mode-segment">
              <button
                type="button"
                className={tool === 'region' ? 'active mode-trial' : ''}
                onClick={() => setTool('region')}
              >
                ① 画区域
              </button>
              <button
                type="button"
                className={tool === 'clue' ? 'active mode-fill' : ''}
                onClick={() => setTool('clue')}
              >
                ② 填给定线索
              </button>
              <button
                type="button"
                className={tool === 'skyscraper' ? 'active mode-note' : ''}
                onClick={() => setTool('skyscraper')}
              >
                ③ 楼宇边框线索
              </button>
            </div>
            <button type="button" className="btn btn-sm" onClick={undo} disabled={past.length === 0}>
              ↶ 撤销编辑
            </button>
          </div>

          {!regionCheck.ok && (
            <div className="banner banner-conflict" role="alert">
              <b>区域形状尚未合法：</b>
              <span>{regionCheck.errors.join('；')}</span>
              <span className="banner-hint">区域合法后才能求解判定与发布为合法题。</span>
            </div>
          )}
          {regionCheck.ok && (
            <div className="banner banner-info">
              区域结构合法：恰 {n} 区、每区 {n} 格、全部四邻连通、无漏归/多归。
            </div>
          )}
          {skyErrors.length > 0 && (
            <div className="banner banner-conflict" role="alert">
              <b>楼宇线索自相矛盾：</b>
              <span>{skyErrors.join('；')}</span>
            </div>
          )}
          {tool === 'skyscraper' && (
            <div className="banner banner-sky" role="status">
              <b>楼宇线索工具：</b>
              <span>
                点边框槽循环可见楼数 0→1→…→{n}→0（0=不设线索）；按住某槽拖到同一行/列对侧即改变扫描方向（数字随方向搬移）。
                数字是“严格高于此前最高才计一栋”的可见楼数，不是行内和。
              </span>
            </div>
          )}
          {flash && <div className="banner banner-info">{flash}</div>}

          <Board
            n={n}
            regionOf={regionOf}
            givens={givens}
            entries={new Array(n * n).fill(0)}
            notes={Array.from({ length: n * n }, () => [])}
            selected={selected}
            tool={tool}
            paintRegion={tool === 'region' ? activeRegion : null}
            overlay={solve.overlay}
            skyscrapers={sky}
            clueSlotsEditable={tool === 'skyscraper'}
            onSelectCell={setSelected}
            onPaintStart={handlePaintStart}
            onPaintCell={handlePaintCell}
            onClueCycle={cycleClue}
            onClueMove={moveClue}
          />

          <div className="board-legend">
            <span>编辑模式：线索以粗体深色显示；区域底色即归属，粗线为区域边界。</span>
            {skyClueCount > 0 && <span>已设楼宇线索 {skyClueCount} 槽（青色边框槽）。</span>}
          </div>
        </div>
      </section>

      <aside className="side-column">
        <div className="card editor-meta-card">
          <h3>题目设置</h3>
          <label className="field-label">
            题面名称
            <input
              className="text-input"
              value={puzzle.name}
              onChange={(e) => onChange({ ...puzzle, name: e.target.value, updatedAt: Date.now() })}
              maxLength={60}
            />
          </label>
          <div className="field-label">
            阶数 N（数字 1–N）
            <div className="new-size-row">
              {([4, 9, 16] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  className={'btn btn-sm' + (n === size ? ' btn-primary' : '')}
                  onClick={() => changeSize(size)}
                >
                  {size}×{size}
                </button>
              ))}
            </div>
          </div>
          <div className="save-row">
            <button type="button" className="btn btn-primary" onClick={onSave}>
              保存到题册{dirty ? '（有未保存修改）' : '（已保存）'}
            </button>
            <button type="button" className="btn btn-soft" onClick={onSaveAndPlay}>
              保存并进入试玩
            </button>
          </div>
          <div className="save-row">
            <button type="button" className="btn btn-sm" onClick={onPrint}>导出可打印题面</button>
          </div>
        </div>

        <div className="card region-card">
          <h3>区域编辑（{n} 区 × 每区 {n} 格）</h3>
          <button type="button" className="btn btn-sm btn-block" onClick={applyRectangleTemplate}>
            套用矩形宫模板（自带模板）
          </button>
          <ul className="region-list">
            {Array.from({ length: n }, (_, reg) => {
              const size = regionCheck.sizes[reg] ?? 0;
              const connected = regionCheck.connected[reg];
              const active = activeRegion === reg;
              return (
                <li key={reg}>
                  <button
                    type="button"
                    className={'region-item' + (active ? ' is-active' : '')}
                    onClick={() => {
                      setActiveRegion(reg);
                      setTool('region');
                    }}
                  >
                    <span className="region-swatch" style={{ background: REGION_COLORS[reg % REGION_COLORS.length] }} />
                    <span className="region-item-label">第 {reg + 1} 区</span>
                    <span className={'region-size' + (size === n ? ' ok' : ' bad')}>{size} 格</span>
                    <span className={'region-conn' + (connected ? ' ok' : ' bad')}>
                      {connected ? '连通 ✓' : '不连通 ✗'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted">
            选中一个区域后，在棋盘上点击或按住拖动即可把格子改派给它；每格只有一个归属，改派会自动从旧区移除。
          </p>
        </div>

        <div className="card sky-editor-card">
          <h3>楼宇边框线索（{skyClueCount} 槽已设）</h3>
          <p className="muted">
            边框数字 = 沿该侧方向扫描的<b>可见楼数</b>：只有高度严格超过此前最高值才计一栋，
            同高不计；它不是行内数字之和。每行/列两端可分别设 1–{n} 的视数或留空（0=不设线索），
            两端线索必须由<b>同一条完整排列</b>同时满足。
          </p>
          <p className="muted">
            切到「③ 楼宇边框线索」后：点槽位循环数值；按住槽位拖到同一行/列对侧可改变扫描方向（历史保留当时方向）。
          </p>
          <div className="tool-buttons">
            <button type="button" className="btn btn-sm" onClick={() => setTool('skyscraper')}>进入楼宇编辑</button>
            <button type="button" className="btn btn-sm" onClick={clearSkyscrapers} disabled={skyClueCount === 0}>
              清空楼宇线索
            </button>
          </div>
          {skyErrors.length > 0 && (
            <p className="sky-no-support">{skyErrors.join('；')}</p>
          )}
        </div>

        <div className="card pad-card">
          <h3>给定线索</h3>
          <p className="muted">切到「② 填给定线索」后，选中格并点数字；再点同一数字清除。给定在试玩中锁定。</p>
          <NumberPad n={n} mode="fill" selectedCell={selected} onDigit={handleClueDigit} />
          <div className="tool-buttons">
            <button type="button" className="btn btn-sm" onClick={clearGivens}>清空全部线索</button>
          </div>
        </div>

        <SolvePanel controller={solve} onApplyGivens={(sol) => commit({ ...puzzle, givens: sol.slice() })} />
      </aside>
    </div>
  );
}
