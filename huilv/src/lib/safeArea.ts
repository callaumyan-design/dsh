// 系统安全区的修正。
//
// iPhone Duo 横着拿时（展开的内屏、折叠的外屏），iOS 把时间、信号这些状态图标放在屏幕侧边的一个竖条里，
// 同时还报告一个很高的顶部安全区（实测展开横握、从主屏幕打开时顶部约 82、右侧约 93）。
// 状态图标只在侧边那一条里，侧边的安全区已经把它让开了；再按顶部安全区整体往下让，页面顶部就空出一大块。
// 所以：横屏、侧边安全区够宽、顶部安全区也很高时，顶部只留一点边距（左右仍按安全区让开）。
// 普通 iPhone 横屏（顶部为 0）、iPad（侧边为 0）、竖屏都不受影响。

const SIDE_MIN = 40;
const TOP_MIN = 40;

function readInsets(probe: HTMLElement) {
  const cs = getComputedStyle(probe);
  return {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
}

/** 状态栏在侧边竖条里时，顶部安全区是重复的 */
export function sideStatusBar(i: { top: number; right: number; left: number }, landscape: boolean): boolean {
  return landscape && i.top >= TOP_MIN && Math.max(i.left, i.right) >= SIDE_MIN;
}

export function watchSafeArea() {
  if (typeof document === 'undefined') return;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  const root = document.documentElement;
  const update = () => {
    const on = sideStatusBar(readInsets(probe), innerWidth > innerHeight);
    root.classList.toggle('side-status', on);
  };
  update();
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  // 开合、旋转后安全区可能比 resize 晚一点更新
  window.addEventListener('resize', () => window.setTimeout(update, 300));
}
