// 浏览器没有 WebGL 时的替身：只显示一个大数字，功能照常。
export default function plain({ stage }) {
  const el = document.createElement('p');
  el.className = 'plain';
  stage.append(el);
  let timer = 0, done = null, shown = null;
  const stop = () => { clearInterval(timer); el.textContent = shown[0]; done?.(); done = null; };
  return {
    resize() {}, pointer() {}, update() {}, render() {},
    show(values) { shown = values; el.textContent = values[0]; },
    draw(values, s) {
      shown = values;
      let n = 0;
      return new Promise((r) => {
        done = r;
        timer = setInterval(() => { el.textContent = s.min + Math.floor(Math.random() * (s.max - s.min + 1)); if (++n > 18) stop(); }, 60);
      });
    },
    skip: stop,
    get shown() { return shown; },
  };
}
