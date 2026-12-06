// React 棋盘：给定 / 玩家填写 / 候选笔记 / 临时试值 / 求解覆盖层严格分层；
// 区域形状只来自 regionOf，粗边界由相邻归属实时计算。
// 四侧楼宇线索槽：试玩下点击高亮该视线“可见楼/被挡格”，编辑下点击循环视数、拖到对侧改扫描方向。
import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { SkyscraperClues, TrialLayer } from '../engine/types';
import { REGION_COLORS, regionBoundaryAt } from '../engine/geometry';
import type { ClueSide } from '../engine/skyscrapers';
import type { BoardOverlay } from '../state/useSolveController';

export type BoardTool = 'play' | 'clue' | 'region' | 'skyscraper';

export interface SkyHighlight {
  side: ClueSide;
  index: number;
  visible: ReadonlySet<number>;
  blocked: ReadonlySet<number>;
}

export interface BoardProps {
  n: number;
  regionOf: number[];
  givens: number[];
  entries: number[];
  notes: number[][];
  trialStack?: readonly TrialLayer[];
  selected: number | null;
  tool?: BoardTool;
  /** 画区工具下当前选中的区域编号 */
  paintRegion?: number | null;
  conflictCells?: ReadonlySet<number>;
  trialConflictCells?: ReadonlySet<number>;
  traceCells?: ReadonlySet<number>;
  /** 因试算而临时置灰的笔记：cell -> digits */
  tempExcluded?: ReadonlyMap<number, ReadonlySet<number>>;
  overlay?: BoardOverlay | null;
  /** 四侧楼宇线索（0 = 该端不设线索） */
  skyscrapers?: SkyscraperClues;
  /** 楼宇线索槽是否可编辑（编辑器的楼宇工具） */
  clueSlotsEditable?: boolean;
  /** 视线高亮（点边框后由父级计算） */
  skyHighlight?: SkyHighlight | null;
  onSelectCell?: (cell: number) => void;
  /** 画区：指针在某格按下（手势开始，可用于历史快照） */
  onPaintStart?: (cell: number) => void;
  /** 画区：指针在某格按下或拖入 */
  onPaintCell?: (cell: number) => void;
  /** 点击格内某个候选笔记（用于候选追溯） */
  onNoteClick?: (cell: number, digit: number) => void;
  /** 编辑：循环某侧线索值 0→1→…→N→0 */
  onClueCycle?: (side: ClueSide, index: number) => void;
  /** 编辑：把线索从一侧拖到同一行/列的另一侧（改变扫描方向，数字保留） */
  onClueMove?: (from: ClueSide, to: ClueSide, index: number) => void;
  /** 试玩：点击边框槽，高亮该视线的可见楼与被挡格 */
  onClueInspect?: (side: ClueSide, index: number) => void;
}

function trialMap(stack?: readonly TrialLayer[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const t of stack ?? []) m.set(t.cell, t.digit);
  return m;
}

const SIDE_GLYPH: Record<ClueSide, string> = {
  top: '▼',
  bottom: '▲',
  left: '▶',
  right: '◀',
};
const OPPOSITE_SIDE: Record<ClueSide, ClueSide> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

export function Board(props: BoardProps) {
  const {
    n,
    regionOf,
    givens,
    entries,
    notes,
    trialStack,
    selected,
    tool = 'play',
    paintRegion = null,
    conflictCells,
    trialConflictCells,
    traceCells,
    tempExcluded,
    overlay,
    skyscrapers,
    clueSlotsEditable = false,
    skyHighlight = null,
    onSelectCell,
    onPaintStart,
    onPaintCell,
    onNoteClick,
    onClueCycle,
    onClueMove,
    onClueInspect,
  } = props;

  const paintingRef = useRef(false);
  const dragRef = useRef<{ side: ClueSide; index: number } | null>(null);
  const draggedRef = useRef(false);
  const trial = trialMap(trialStack);
  const noteCols = Math.round(Math.sqrt(n)); // 4→2，9→3，16→4

  useEffect(() => {
    const stop = () => {
      paintingRef.current = false;
    };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const handlePointerDown = (cell: number, e: ReactPointerEvent<HTMLDivElement>) => {
    if (tool === 'region') {
      e.preventDefault();
      paintingRef.current = true;
      onPaintStart?.(cell);
      onPaintCell?.(cell);
    }
  };

  const handlePointerEnter = (cell: number) => {
    if (tool === 'region' && paintingRef.current) onPaintCell?.(cell);
  };

  const handleClick = (cell: number) => {
    if (tool !== 'region') onSelectCell?.(cell);
  };

  const gridStyle = {
    '--n': n,
    gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
  } as CSSProperties;

  const slotValue = (side: ClueSide, index: number): number => {
    if (!skyscrapers) return 0;
    return skyscrapers[side][index] ?? 0;
  };

  const handleSlotClick = (side: ClueSide, index: number) => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return; // 刚结束拖拽，不触发循环
    }
    if (clueSlotsEditable) onClueCycle?.(side, index);
    else onClueInspect?.(side, index);
  };

  const handleSlotPointerDown = (side: ClueSide, index: number) => {
    if (!clueSlotsEditable) return;
    dragRef.current = { side, index };
    draggedRef.current = false;
  };

  const handleSlotPointerUp = (side: ClueSide, index: number) => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!clueSlotsEditable || !start) return;
    // 拖到同一行/列的对侧：不是改数字，而是改变扫描方向
    if (start.side !== side && OPPOSITE_SIDE[start.side] === side && start.index === index) {
      draggedRef.current = true;
      onClueMove?.(start.side, side, index);
    }
  };

  const renderSlot = (side: ClueSide, index: number) => {
    const v = slotValue(side, index);
    const active = skyHighlight?.side === side && skyHighlight.index === index;
    const classes =
      'sky-slot' +
      (v === 0 ? ' is-empty' : ' has-clue') +
      (clueSlotsEditable ? ' is-editable' : '') +
      (active ? ' is-active-slot' : '');
    return (
      <button
        key={`${side}-${index}`}
        type="button"
        className={classes}
        data-sky-side={side}
        data-sky-index={index}
        title={
          clueSlotsEditable
            ? `点击循环 ${side} 侧第 ${index + 1} 条视线的可见楼数；拖到对侧可改变扫描方向`
            : v !== 0
              ? `${side} 侧线索：沿该方向可见 ${v} 栋楼（点击高亮视线）`
              : '该端未设楼宇线索（点击查看当前视线）'
        }
        onPointerDown={() => handleSlotPointerDown(side, index)}
        onPointerUp={() => handleSlotPointerUp(side, index)}
        onClick={() => handleSlotClick(side, index)}
      >
        <span className="sky-glyph" aria-hidden>{SIDE_GLYPH[side]}</span>
        <span className="sky-value">{v !== 0 ? v : ''}</span>
      </button>
    );
  };

  const board = (
    <div className="board" style={gridStyle} role="grid" aria-label={`${n} 阶数独棋盘`}>
      {Array.from({ length: n * n }, (_, cell) => {
        const reg = regionOf[cell] ?? 0;
        const isGiven = givens[cell] !== 0;
        const entry = entries[cell] ?? 0;
        const trialDigit = trial.get(cell);
        const isSelected = selected === cell;
        const inConflict = conflictCells?.has(cell);
        const inTrialConflict = trialConflictCells?.has(cell);
        const inTrace = traceCells?.has(cell);
        const inSkyVisible = skyHighlight?.visible.has(cell);
        const inSkyBlocked = skyHighlight?.blocked.has(cell);
        const inDiff = overlay?.kind === 'diff' && overlay.a[cell] !== overlay.b[cell];
        const overlayValue =
          overlay?.kind === 'solution'
            ? overlay.values[cell]
            : overlay?.kind === 'diff'
              ? overlay.a[cell]
              : 0;

        const classes = ['cell'];
        if (isGiven) classes.push('is-given');
        if (entry && !isGiven) classes.push('is-player');
        if (trialDigit && !isGiven) classes.push('is-trial');
        if (isSelected) classes.push('is-selected');
        if (inConflict) classes.push('is-conflict');
        if (inTrialConflict) classes.push('is-trial-conflict');
        if (inTrace) classes.push('is-trace');
        if (inSkyVisible) classes.push('is-sky-visible');
        if (inSkyBlocked) classes.push('is-sky-blocked');
        if (inDiff) classes.push('is-diff');
        if (overlay) classes.push('has-overlay');

        const side = (s: 'top' | 'bottom' | 'left' | 'right') => {
          const thick = regionBoundaryAt(n, regionOf, cell, s);
          return { width: thick ? 2.5 : 1, color: thick ? REGION_BORDER : '#cbd5e1' };
        };
        const top = side('top');
        const bottom = side('bottom');
        const left = side('left');
        const right = side('right');
        const borderStyle: CSSProperties = {
          borderTopWidth: top.width,
          borderTopColor: top.color,
          borderBottomWidth: bottom.width,
          borderBottomColor: bottom.color,
          borderLeftWidth: left.width,
          borderLeftColor: left.color,
          borderRightWidth: right.width,
          borderRightColor: right.color,
          ['--region-bg' as string]: REGION_COLORS[reg % REGION_COLORS.length],
        };

        const cellNotes = notes[cell] ?? [];
        const tempSet = tempExcluded?.get(cell);

        return (
          <div
            key={cell}
            className={classes.join(' ')}
            style={borderStyle}
            role="gridcell"
            data-cell={cell}
            data-region={reg}
            onPointerDown={(e) => handlePointerDown(cell, e)}
            onPointerEnter={() => handlePointerEnter(cell)}
            onClick={() => handleClick(cell)}
          >
            {/* 解覆盖层：差异格双值，其余格显示解数字（给定仍以给定样式优先） */}
            {overlay?.kind === 'diff' && inDiff ? (
              <div className="diff-pair">
                <span className="diff-digit diff-a">{overlay.a[cell]}</span>
                <span className="diff-digit diff-b">{overlay.b[cell]}</span>
              </div>
            ) : overlay && !isGiven && overlayValue ? (
              <span className="digit digit-solution">{overlayValue}</span>
            ) : isGiven ? (
              <span className="digit digit-given">{givens[cell]}</span>
            ) : trialDigit ? (
              <span className="digit digit-trial">{trialDigit}</span>
            ) : entry ? (
              <span className="digit digit-player">{entry}</span>
            ) : cellNotes.length > 0 ? (
              <span
                className="notes-grid"
                style={{ gridTemplateColumns: `repeat(${noteCols}, minmax(0,1fr))` }}
              >
                {Array.from({ length: n }, (_, k) => {
                  const d = k + 1;
                  const has = cellNotes.includes(d);
                  if (!has) return <span key={d} className="note-slot" />;
                  const temp = tempSet?.has(d);
                  return (
                    <span
                      key={d}
                      className={'note-chip' + (temp ? ' note-temp-excluded' : '')}
                      role="button"
                      tabIndex={0}
                      title={`候选 ${d}：点击追溯排除来源`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onNoteClick?.(cell, d);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          onNoteClick?.(cell, d);
                        }
                      }}
                    >
                      {d}
                    </span>
                  );
                })}
              </span>
            ) : null}

            {inTrace && <span className="trace-pin" aria-hidden />}
          </div>
        );
      })}
    </div>
  );

  if (!skyscrapers) {
    return (
      <div
        className={
          'board-wrap' + (tool === 'region' ? ' is-painting' : '') + (n === 16 ? ' board-16' : n === 9 ? ' board-9' : ' board-4')
        }
      >
        {board}
        {tool === 'region' && paintRegion !== null && (
          <div className="paint-hint">
            正在画第 {paintRegion + 1} 区（颜色 {paintRegion + 1}）：点击或按住拖动格子进行归属
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={
        'board-wrap board-with-sky' + (tool === 'region' ? ' is-painting' : '') + (n === 16 ? ' board-16' : n === 9 ? ' board-9' : ' board-4')
      }
      style={{ ['--sky-n' as string]: n } as CSSProperties}
    >
      <div className="board-shell">
        <div className="sky-corner sky-corner-tl" />
        <div className="sky-strip sky-strip-top" role="group" aria-label="顶部楼宇线索（自上而下扫描）">
          {Array.from({ length: n }, (_, i) => renderSlot('top', i))}
        </div>
        <div className="sky-corner sky-corner-tr" />
        <div className="sky-strip sky-strip-left" role="group" aria-label="左侧楼宇线索（自左而右扫描）">
          {Array.from({ length: n }, (_, i) => renderSlot('left', i))}
        </div>
        {board}
        <div className="sky-strip sky-strip-right" role="group" aria-label="右侧楼宇线索（自右而左扫描）">
          {Array.from({ length: n }, (_, i) => renderSlot('right', i))}
        </div>
        <div className="sky-corner sky-corner-bl" />
        <div className="sky-strip sky-strip-bottom" role="group" aria-label="底部楼宇线索（自下而上扫描）">
          {Array.from({ length: n }, (_, i) => renderSlot('bottom', i))}
        </div>
        <div className="sky-corner sky-corner-br" />
      </div>
      {tool === 'region' && paintRegion !== null && (
        <div className="paint-hint">
          正在画第 {paintRegion + 1} 区（颜色 {paintRegion + 1}）：点击或按住拖动格子进行归属
        </div>
      )}
    </div>
  );
}

const REGION_BORDER = '#1e293b';
