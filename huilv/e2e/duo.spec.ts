import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// iPhone Duo（折叠屏）各个姿态下 Safari 给网页的视口（CSS 像素）。
// 来源：WebKit 公布的 Safari 27.1 视口表（经 PPC Land 转述）和开发者在 Xcode 模拟器里的实测。
const POSES = {
  folded: { width: 382, height: 580 }, // 外屏竖握
  foldedLandscape: { width: 594, height: 368 }, // 外屏横握
  unfolded: { width: 951, height: 585 }, // 展开横握（像打开一本书），折痕在正中间
  unfoldedApp: { width: 951, height: 645 }, // 展开横握，添加到主屏幕后（没有浏览器工具栏，估计值）
  unfoldedPortrait: { width: 669, height: 867 }, // 展开后竖着拿，折痕横在中间
  split: { width: 385, height: 571 }, // 展开后左右分屏，各占一半
};
const CREASE_X = 951 / 2;

const HISTORY = JSON.parse(readFileSync(new URL('./fixtures/usdcny-3m.json', import.meta.url), 'utf8'));
const API = {
  date: '2026-11-20',
  prevDate: '2026-11-19',
  source: 'fawazahmed0/exchange-api',
  rates: { USD: 1, CNY: 7, HKD: 7.8, EUR: 0.9, JPY: 150, GBP: 0.75, AUD: 1.5, THB: 35 },
  prev: { USD: 1, CNY: 7.07, HKD: 7.8, EUR: 0.9, JPY: 150, GBP: 0.75, AUD: 1.5, THB: 35 },
  fetchedAt: 1,
};

async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.route('**/api/rates', (r) => r.fulfill({ json: API }));
  await page.route('**/api/history**', (r) => r.fulfill({ json: HISTORY }));
  await page.route(/jsdelivr|currency-api|er-api|frankfurter/, (r) => r.abort());
  await page.goto('./');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('huilv:hint-swipe', '1');
  });
  await page.reload();
  await expect(page.locator('.row').first()).toBeVisible();
}

/** 列表正好放满、不能滚动，页面不横向滚动，每行足够高 */
async function expectFits(page: Page) {
  const m = await page.evaluate(() => {
    const l = document.querySelector('.list')!;
    const rows = [...document.querySelectorAll('.row-wrap')].map((r) => r.getBoundingClientRect());
    return {
      listScroll: l.scrollHeight > l.clientHeight + 1,
      pageScrollX: document.documentElement.scrollWidth > innerWidth,
      pageScrollY: document.documentElement.scrollHeight > innerHeight + 1,
      minRow: Math.min(...rows.map((r) => r.height)),
      lastBottom: Math.max(...rows.map((r) => r.bottom)),
      listBottom: l.getBoundingClientRect().bottom,
      rows: rows.length,
    };
  });
  expect(m.listScroll).toBe(false);
  expect(m.pageScrollX).toBe(false);
  expect(m.pageScrollY).toBe(false);
  expect(m.minRow).toBeGreaterThanOrEqual(56);
  expect(m.lastBottom).toBeLessThanOrEqual(m.listBottom + 0.5);
  return m;
}

const layout = (page: Page) => page.locator('.app').getAttribute('data-layout');

test('折叠后竖握（外屏 382×580）：上下布局，4 行以上，键盘完整', async ({ page }) => {
  await open(page, POSES.folded);
  expect(await layout(page)).toBe('tall');
  const m = await expectFits(page);
  expect(m.rows).toBeGreaterThanOrEqual(4);
  const pad = (await page.locator('.keypad').boundingBox())!;
  expect(pad.y + pad.height).toBeLessThanOrEqual(580 + 0.5);
  expect(pad.width).toBeLessThanOrEqual(382);
});

test('折叠后横握（594×368）：列表在左、键盘在右', async ({ page }) => {
  await open(page, POSES.foldedLandscape);
  expect(await layout(page)).toBe('land');
  const m = await expectFits(page);
  expect(m.rows).toBeGreaterThanOrEqual(4);
  const list = (await page.locator('.list').boundingBox())!;
  const pad = (await page.locator('.keypad').boundingBox())!;
  expect(pad.x).toBeGreaterThanOrEqual(list.x + list.width);
  expect(pad.y + pad.height).toBeLessThanOrEqual(368 + 0.5);
  const key = (await page.locator('.key[data-key="5"]').boundingBox())!;
  expect(key.height).toBeGreaterThanOrEqual(40);
  // 键盘照常能用
  await page.locator('.key[data-key="clear"]').click();
  await page.locator('.key[data-key="8"]').click();
  await expect(page.locator('.row.is-active .amount')).toHaveText('8');
});

for (const [name, size] of [
  ['展开横握（Safari 951×585）', POSES.unfolded],
  ['展开横握（主屏幕应用 951×645）', POSES.unfoldedApp],
] as const) {
  test(`${name}：两栏等宽，折痕落在两栏之间，弹出面板不跨折痕`, async ({ page }) => {
    await open(page, size);
    expect(await layout(page)).toBe('wide');
    const m = await expectFits(page);
    expect(m.rows).toBeGreaterThanOrEqual(6);
    const list = (await page.locator('.list').boundingBox())!;
    const side = (await page.locator('.side').boundingBox())!;
    // 折痕两边各留出至少 8 像素
    expect(list.x + list.width).toBeLessThanOrEqual(CREASE_X - 8);
    expect(side.x).toBeGreaterThanOrEqual(CREASE_X + 8);
    // 两栏差不多一样宽
    expect(Math.abs(list.width - side.width)).toBeLessThan(2);
    // 触屏不为悬停按钮留空：金额靠近右边
    const amt = (await page.locator('.row[data-code="USD"] .amount').boundingBox())!;
    expect(list.x + list.width - (amt.x + amt.width)).toBeLessThan(24);
    // 右栏的走势图放得下
    await expect(page.locator('.side .chart svg')).toBeVisible();
    const chart = (await page.locator('.side .chart svg').boundingBox())!;
    expect(chart.height).toBeGreaterThanOrEqual(120);
    expect(chart.y + chart.height).toBeLessThanOrEqual((await page.locator('.side-trend').boundingBox())!.y + (await page.locator('.side-trend').boundingBox())!.height + 0.5);
    // 设置面板只在右半边
    await page.getByRole('button', { name: '设置' }).click();
    const sheet = (await page.getByRole('dialog', { name: '设置' }).boundingBox())!;
    expect(sheet.x).toBeGreaterThanOrEqual(CREASE_X + 8);
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(size.width);
  });
}

test('展开后竖着拿（669×867）：铺满整个宽度', async ({ page }) => {
  await open(page, POSES.unfoldedPortrait);
  expect(await layout(page)).toBe('tall');
  const app = (await page.locator('.app').boundingBox())!;
  expect(app.width).toBe(669);
  const m = await expectFits(page);
  expect(m.rows).toBeGreaterThanOrEqual(7);
});

test('展开后分屏（385×571）：和折叠时一样的上下布局', async ({ page }) => {
  await open(page, POSES.split);
  expect(await layout(page)).toBe('tall');
  await expectFits(page);
});

test('开合时不丢状态：折叠时打开的走势，展开后显示在右栏', async ({ page }) => {
  await open(page, POSES.folded);
  await page.locator('.key[data-key="clear"]').click();
  for (const k of ['2', '5', '0']) await page.locator(`.key[data-key="${k}"]`).click();
  // 左滑 EUR 打开走势
  const b = (await page.locator('.row[data-code="EUR"]').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const t = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: b.y + b.height / 2 }] });
  await t('touchStart', b.x + 250);
  for (let i = 1; i <= 10; i++) await t('touchMove', b.x + 250 - i * 12);
  await t('touchEnd', b.x + 130);
  await expect(page.getByRole('dialog', { name: 'EUR/CNY 走势' })).toBeVisible();

  // 展开：中途先收到一个过渡尺寸
  await page.setViewportSize({ width: 466, height: 498 });
  await page.setViewportSize(POSES.unfolded);
  await expect(page.locator('.app')).toHaveAttribute('data-layout', 'wide');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'EUR/CNY 走势' })).toBeVisible();
  await expect(page.locator('.row.is-active .amount')).toHaveText('250');
  await expectFits(page);

  // 再折起来
  await page.setViewportSize(POSES.folded);
  await expect(page.locator('.app')).toHaveAttribute('data-layout', 'tall');
  await expect(page.locator('.row.is-active .amount')).toHaveText('250');
  await expectFits(page);
});

test('浏览器报告折痕位置时（Viewport Segments），两栏按折痕精确对齐', async ({ page }) => {
  await open(page, POSES.unfolded);
  const cdp = await page.context().newCDPSession(page);
  // 模拟折痕：x = 465 到 486
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 951,
    height: 585,
    deviceScaleFactor: 3,
    mobile: true,
    displayFeature: { orientation: 'vertical', offset: 465, maskLength: 21 },
  });
  await expect.poll(() => page.evaluate(() => matchMedia('(horizontal-viewport-segments: 2)').matches)).toBe(true);
  await expect(page.locator('.app')).toHaveAttribute('data-layout', 'wide');
  const list = (await page.locator('.list').boundingBox())!;
  const side = (await page.locator('.side').boundingBox())!;
  expect(list.x + list.width).toBeLessThanOrEqual(465.5);
  expect(side.x).toBeGreaterThanOrEqual(485.5);
  await page.getByRole('button', { name: '添加货币' }).click();
  const sheet = (await page.getByRole('dialog', { name: '添加货币' }).boundingBox())!;
  expect(sheet.x).toBeGreaterThanOrEqual(486);
  await page.keyboard.press('Escape');
  await expectFits(page);
});

test('展开后竖着拿且报告了横向折痕：键盘正好占下半块屏', async ({ page }) => {
  await open(page, POSES.unfoldedPortrait);
  const cdp = await page.context().newCDPSession(page);
  // 折痕横在 y = 423 到 444
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 669,
    height: 867,
    deviceScaleFactor: 3,
    mobile: true,
    displayFeature: { orientation: 'horizontal', offset: 423, maskLength: 21 },
  });
  await expect.poll(() => page.evaluate(() => matchMedia('(vertical-viewport-segments: 2)').matches)).toBe(true);
  const pad = (await page.locator('.keypad').boundingBox())!;
  const list = (await page.locator('.list').boundingBox())!;
  expect(Math.abs(pad.y - 444)).toBeLessThan(1);
  expect(list.y + list.height).toBeLessThanOrEqual(423.5);
  await expectFits(page);
});

/** 模拟系统安全区（env(safe-area-inset-*)） */
async function setInsets(page: Page, insets: { top?: number; right?: number; bottom?: number; left?: number }) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 0, left: 0, ...insets } });
  // 触发一次 resize，让页面重新读取安全区
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height - 1 });
  await page.setViewportSize(size);
}

test('展开横握、从主屏幕打开：状态栏在右侧竖条里时，顶部不再空出一大块', async ({ page }) => {
  // 用户截图里的情况：951×669，顶部安全区约 82、右侧约 93，状态图标在右上角（x ≥ 858，y ≤ 105）
  await open(page, { width: 951, height: 669 });
  await setInsets(page, { top: 82, right: 93 });
  await expect(page.locator('html')).toHaveClass(/side-status/);
  const top = (await page.locator('.top').boundingBox())!;
  expect(top.y).toBeLessThanOrEqual(12);
  // 右侧仍然让开状态栏：顶栏按钮和两栏内容都在 x = 858 左边
  const actions = (await page.locator('.top .actions').boundingBox())!;
  expect(actions.x + actions.width).toBeLessThanOrEqual(951 - 93 + 0.5);
  const side = (await page.locator('.side').boundingBox())!;
  expect(side.x + side.width).toBeLessThanOrEqual(951 - 93 + 0.5);
  // 省下来的高度给了列表：从 7 行变成 8 行
  await expectFits(page);
  expect(Number(await page.locator('.list').getAttribute('data-slots'))).toBeGreaterThanOrEqual(8);
  // 右边安全区比左边宽，两栏仍然以屏幕正中的折痕为界
  const list = (await page.locator('.list').boundingBox())!;
  expect(list.x + list.width).toBeLessThanOrEqual(CREASE_X - 8);
  expect(side.x).toBeGreaterThanOrEqual(CREASE_X + 8);
  // 弹出面板在折痕右边、状态栏左边
  await page.getByRole('button', { name: '设置' }).click();
  const sheet = (await page.getByRole('dialog', { name: '设置' }).boundingBox())!;
  expect(sheet.x).toBeGreaterThanOrEqual(CREASE_X + 8);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(951 - 93 + 0.5);
});

test('普通 iPhone 的安全区不受影响：竖屏顶部照常让开，横屏顶部本来就是 0', async ({ page }) => {
  await open(page, { width: 393, height: 852 });
  await setInsets(page, { top: 59, bottom: 34 });
  await expect(page.locator('html')).not.toHaveClass(/side-status/);
  expect((await page.locator('.top').boundingBox())!.y).toBeGreaterThanOrEqual(59 - 0.5);

  await page.setViewportSize({ width: 852, height: 393 });
  await setInsets(page, { left: 59, right: 59, bottom: 21 });
  await expect(page.locator('html')).not.toHaveClass(/side-status/);
});
