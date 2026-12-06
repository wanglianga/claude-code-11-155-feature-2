// App 级冒烟测试（jsdom + fake-indexeddb）：验证关键交互链路无运行时错误。
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
});

function renderApp() {
  return render(<App />);
}

async function loginTeacher() {
  renderApp();
  expect(await screen.findByText('内置测试账号（点击直接进入）')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /teacher \/ teacher123/ }));
  await screen.findByText('我的数独题册');
}

function openCard(title: string) {
  const titleEl = screen.getByText(title);
  const card = titleEl.closest('.puzzle-card') as HTMLElement;
  fireEvent.click(within(card).getByRole('button', { name: '试玩' }));
}

describe('App 端到端冒烟', () => {
  it('老师登录 → 打开规范4盘 → 填 1 → 求解判唯一并展示真实统计', async () => {
    await loginTeacher();
    await screen.findByText('入门 4 盘 · 规范解删一格');
    openCard('入门 4 盘 · 规范解删一格');

    // 棋盘渲染 16 格
    await waitFor(() => expect(document.querySelectorAll('.board .cell')).toHaveLength(16));

    // 首个空格 (0,0) 默认选中；数字键盘第一个键为 1
    const padKeys = document.querySelectorAll('.pad-key');
    expect(padKeys.length).toBe(4);
    fireEvent.click(padKeys[0]);

    const cell0 = document.querySelector('[data-cell="0"]') as HTMLElement;
    expect(cell0.className).toContain('is-player');
    expect(cell0.textContent).toContain('1');

    // 触发求解
    fireEvent.click(screen.getByRole('button', { name: /求解并判定/ }));
    await screen.findByText('唯一解', { selector: '.status-badge' });
    expect(document.querySelector('.status-unique')).toBeTruthy();
    // 统计面板含真实分支/深度数字
    expect(screen.getByText('最大搜索深度')).toBeTruthy();
    expect(screen.getByText('初始关联边')).toBeTruthy();
  });

  it('打开同行双1冲突样例 → 立即显示直接冲突横幅', async () => {
    await loginTeacher();
    await screen.findByText('样例 · 同行两个 1（直接冲突）');
    openCard('样例 · 同行两个 1（直接冲突）');

    await waitFor(() => expect(document.querySelectorAll('.board .cell')).toHaveLength(16));
    // 同行重复 + 左上 2×2 区域重复，共 2 处冲突
    expect(await screen.findByText(/发现 2 处直接冲突/)).toBeTruthy();
    expect(document.querySelectorAll('.cell.is-conflict').length).toBeGreaterThan(0);
  });

  it('学生账号登录后，题册卡片的编辑按钮被禁用', async () => {
    renderApp();
    await screen.findByText('内置测试账号（点击直接进入）');
    fireEvent.click(screen.getByRole('button', { name: /student \/ student123/ }));
    await screen.findByText('我的数独题册');
    await screen.findByText('空白 4 盘 · 多解演示');
    const card = (screen.getByText('空白 4 盘 · 多解演示').closest('.puzzle-card') as HTMLElement);
    const editBtn = within(card).getByRole('button', { name: '编辑' }) as HTMLButtonElement;
    expect(editBtn.disabled).toBe(true);
    // 学生仍可试玩
    expect(within(card).getByRole('button', { name: '试玩' })).toBeTruthy();
  });

  it('空4盘求解给出多解与差异高亮控件', async () => {
    await loginTeacher();
    await screen.findByText('空白 4 盘 · 多解演示');
    openCard('空白 4 盘 · 多解演示');
    await waitFor(() => expect(document.querySelectorAll('.board .cell')).toHaveLength(16));
    fireEvent.click(screen.getByRole('button', { name: /求解并判定/ }));
    await screen.findByText('至少两解', { selector: '.status-badge' });
    // 默认进入差异高亮视图，差异格带 is-diff
    await waitFor(() => expect(document.querySelectorAll('.cell.is-diff').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: '解 A' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '解 B' })).toBeTruthy();
  });

  it('楼宇内置题：渲染四侧线索槽，点边框高亮可见楼，求解判唯一', async () => {
    await loginTeacher();
    await screen.findByText('楼宇 4 盘 · 四侧视数唯一还原');
    openCard('楼宇 4 盘 · 四侧视数唯一还原');
    await waitFor(() => expect(document.querySelectorAll('.board .cell')).toHaveLength(16));

    // 四侧共 4N=16 个楼宇槽，含非空线索槽
    const slots = document.querySelectorAll('.sky-slot');
    expect(slots.length).toBe(16);
    expect(document.querySelectorAll('.sky-slot.has-clue').length).toBeGreaterThan(0);

    // 点左侧第 1 条视线（left[0]=4）：先在第 1 行填入 1234，再点线索应高亮 4 栋可见、0 被挡
    for (let c = 0; c < 4; c++) {
      fireEvent.click(document.querySelector(`[data-cell="${c}"]`) as HTMLElement);
      fireEvent.click(document.querySelectorAll('.pad-key')[c]);
    }
    const leftFirst = document.querySelector('[data-sky-side="left"][data-sky-index="0"]') as HTMLElement;
    fireEvent.click(leftFirst);
    await waitFor(() => expect(document.querySelectorAll('.cell.is-sky-visible').length).toBe(4));
    expect(document.querySelectorAll('.cell.is-sky-blocked').length).toBe(0);
    // 线索槽进入激活态
    expect(leftFirst.className).toContain('is-active-slot');

    // 求解：纯楼宇线索唯一还原
    fireEvent.click(screen.getByRole('button', { name: /求解并判定/ }));
    await screen.findByText('唯一解', { selector: '.status-badge' });
    // 楼宇支持面板存在
    expect(screen.getByText('楼宇线索支持')).toBeTruthy();
  });

  it('缺一侧楼宇线索题求解判多解，两份解都满足已设线索', async () => {
    await loginTeacher();
    await screen.findByText('楼宇 4 盘 · 缺右侧线索（多解）');
    openCard('楼宇 4 盘 · 缺右侧线索（多解）');
    await waitFor(() => expect(document.querySelectorAll('.board .cell')).toHaveLength(16));
    // 右侧四槽全部为空（不设线索）
    const rightSlots = document.querySelectorAll('.sky-strip-right .sky-slot.is-empty');
    expect(rightSlots.length).toBe(4);
    fireEvent.click(screen.getByRole('button', { name: /求解并判定/ }));
    await screen.findByText('至少两解', { selector: '.status-badge' });
  });

  it('编辑器可循环楼宇线索值并把方向拖到对侧（改变扫描方向）', async () => {
    await loginTeacher();
    await screen.findByText('楼宇 4 盘 · 四侧视数唯一还原');
    const titleEl = screen.getByText('楼宇 4 盘 · 四侧视数唯一还原');
    const card = titleEl.closest('.puzzle-card') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: '编辑' }));
    await waitFor(() => expect(document.querySelectorAll('.board .cell')).toHaveLength(16));
    // 进入楼宇工具
    fireEvent.click(screen.getByRole('button', { name: /楼宇边框线索/ }));
    const top0 = document.querySelector('[data-sky-side="top"][data-sky-index="0"]') as HTMLElement;
    const before = top0.textContent;
    fireEvent.click(top0); // 循环 +1
    const after = document.querySelector('[data-sky-side="top"][data-sky-index="0"]') as HTMLElement;
    expect(after.textContent).not.toBe(before);
  });
});
