// 可打印题面：只渲染真实给定线索、区域粗边界与四侧楼宇线索，调用浏览器打印（可另存 PDF）。
import type { CSSProperties } from 'react';
import type { PuzzleData } from '../engine/types';
import { REGION_COLORS, regionBoundaryAt } from '../engine/geometry';
import { normalizeSkyscrapers, hasAnyClue, type ClueSide } from '../engine/skyscrapers';

interface PrintSheetProps {
  puzzle: PuzzleData;
  onClose: () => void;
}

const PRINT_GLYPH: Record<ClueSide, string> = {
  top: '▼',
  bottom: '▲',
  left: '▶',
  right: '◀',
};

export function PrintSheet({ puzzle, onClose }: PrintSheetProps) {
  const { size: n, regionOf, givens, name } = puzzle;
  const sky = normalizeSkyscrapers(n, puzzle.skyscrapers);
  const hasSky = hasAnyClue(sky);
  const date = new Date().toLocaleDateString('zh-CN');

  const printSlot = (side: ClueSide, i: number) => {
    const v = sky[side][i];
    return (
      <span key={`${side}-${i}`} className={'print-sky-slot' + (v === 0 ? ' is-empty' : '')}>
        {v !== 0 ? `${PRINT_GLYPH[side]}${v}` : ''}
      </span>
    );
  };

  return (
    <div className="print-overlay" role="dialog" aria-modal="true" aria-label="打印题面预览">
      <div className="print-toolbar no-print">
        <span>打印预览：只含真实线索与区域形状</span>
        <div>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            打印 / 另存为 PDF
          </button>
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
      <div className="print-sheet">
        <h1 className="print-title">{name}</h1>
        <div className="print-meta">
          <span>阶数 N = {n}（数字 1–{n}）</span>
          <span>区域数 = {n}（每区 {n} 格，四邻连通）</span>
          <span>日期：{date}</span>
        </div>
        <div className="print-sign">
          姓名：____________　　班级：____________　　用时：________
        </div>
        <div
          className={hasSky ? 'print-sky-shell' : ''}
          style={hasSky ? ({ ['--sky-n' as string]: n } as CSSProperties) : undefined}
        >
          {hasSky && (
            <>
              <span className="print-sky-corner" />
              <div className="print-sky-strip print-sky-top" role="group" aria-label="顶部楼宇线索">
                {Array.from({ length: n }, (_, i) => printSlot('top', i))}
              </div>
              <span className="print-sky-corner" />
              <div className="print-sky-strip print-sky-left" role="group" aria-label="左侧楼宇线索">
                {Array.from({ length: n }, (_, i) => printSlot('left', i))}
              </div>
            </>
          )}
          <div
            className="print-grid"
            style={{ gridTemplateColumns: `repeat(${n}, 1fr)`, ['--n' as string]: n }}
          >
            {Array.from({ length: n * n }, (_, cell) => {
              const side = (s: 'top' | 'bottom' | 'left' | 'right') => {
                const thick = regionBoundaryAt(n, regionOf, cell, s);
                return { width: thick ? 2.2 : 0.7, color: thick ? '#111827' : '#94a3b8' };
              };
              const t = side('top');
              const b = side('bottom');
              const l = side('left');
              const r = side('right');
              return (
                <div
                  key={cell}
                  className="print-cell"
                  style={{
                    borderTopWidth: t.width,
                    borderTopColor: t.color,
                    borderBottomWidth: b.width,
                    borderBottomColor: b.color,
                    borderLeftWidth: l.width,
                    borderLeftColor: l.color,
                    borderRightWidth: r.width,
                    borderRightColor: r.color,
                    background: REGION_COLORS[regionOf[cell] % REGION_COLORS.length],
                  }}
                >
                  {givens[cell] !== 0 && <span className="print-digit">{givens[cell]}</span>}
                </div>
              );
            })}
          </div>
          {hasSky && (
            <>
              <div className="print-sky-strip print-sky-right" role="group" aria-label="右侧楼宇线索">
                {Array.from({ length: n }, (_, i) => printSlot('right', i))}
              </div>
              <span className="print-sky-corner" />
              <div className="print-sky-strip print-sky-bottom" role="group" aria-label="底部楼宇线索">
                {Array.from({ length: n }, (_, i) => printSlot('bottom', i))}
              </div>
              <span className="print-sky-corner" />
            </>
          )}
        </div>
        <p className="print-rule">
          规则：在每行、每列、每个由粗线/底色界定的区域中，数字 1 至 {n} 各出现恰好一次。
          {hasSky &&
            ` 边框数字（带方向箭头）为沿该方向扫描的可见楼数：高度严格超过此前最高值才计一栋（同高不计），两端线索由同一条排列同时满足；空白槽表示该端不设线索。`}
        </p>
      </div>
    </div>
  );
}
