// 骰子：真实刚体物理滚动，落定后浮起、按数位排好队面向镜头。
// 1–6 用点数骰，1–20 用二十面骰，其余范围每一位数用一颗十面骰。
import { THREE, Timeline, canvasTexture, clamp, ease, fitView, floorAndSun, mix, span, studio } from '../stage.js';
import { SOLIDS, relabel, roundedMesh } from '../solids.js';
import { STEP, simulate } from '../throw.js';
import { digitsOf } from '../rng.js';

const LOOKS = [
  { body: '#c8142f', ink: '#fff0dc' },
  { body: '#fbeedd', ink: '#8d0a20' },
];
const PIPS = { 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, 1], [1, 1], [-1, -1], [1, -1]], 5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]], 6: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]] };

export default function dice({ renderer, sound }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 120);
  scene.environment = studio(renderer, 0x3a060e, [
    [[-9, 9, 5], [9, 7], '#fff4e8', 7],
    [[10, 7, 2], [3, 12], '#ffd9c9', 2.6],
    [[0, 3, 14], [16, 2], '#ff9a86', 0.7],
    [[0, 14, -8], [18, 3], '#ffffff', 4],
  ]);
  floorAndSun(scene, { shadow: 0x4a0010, opacity: 0.62, sun: 0xfff1e4, power: 2.4, pos: [-7, 15, 3], area: 13 });
  scene.add(new THREE.AmbientLight(0xffc4b8, 0.35));

  // —— 骰子的外形和贴图，按需生成 ——
  const kits = {};
  function kit(sides, look) {
    const key = sides + '/' + look;
    if (kits[key]) return kits[key];
    const S = SOLIDS[sides], g = (kits['g' + sides] ??= roundedMesh(S));
    const geo = (kits['geo' + sides] ??= (() => {
      const b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
      b.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3));
      b.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
      return b;
    })());
    const px = sides === 20 ? 256 : 384;
    const paint = (bump) => (c, w, h) => {
      const { body, ink } = LOOKS[look];
      c.fillStyle = bump ? '#fff' : body;
      c.fillRect(0, 0, w, h);
      S.faces.forEach((f, i) => {
        c.save();
        c.translate(((i % g.cols) + 0.5) * px, (Math.floor(i / g.cols) + 0.5) * px);
        if (sides === 6) {
          for (const [x, y] of PIPS[f.value]) {
            const r = px * (f.value === 1 ? 0.15 : 0.092), cx = x * px * 0.235, cy = -y * px * 0.235;
            if (bump) {
              const gr = c.createRadialGradient(cx, cy, 0, cx, cy, r);
              gr.addColorStop(0, '#000');
              gr.addColorStop(0.7, '#444');
              gr.addColorStop(1, '#fff');
              c.fillStyle = gr;
            } else c.fillStyle = ink;
            c.beginPath();
            c.arc(cx, cy, r, 0, 7);
            c.fill();
          }
        } else {
          const size = px * (sides === 20 ? 0.36 : 0.44);
          c.font = `800 ${size}px Bodoni, Didot, serif`;
          c.textAlign = 'center';
          c.textBaseline = 'alphabetic';
          c.fillStyle = bump ? '#000' : ink;
          if (bump) c.filter = 'blur(1.5px)';
          const lift = sides === 20 ? 0.33 : 0.4;
          c.fillText(f.value, 0, size * lift);
          if (f.value === 6 || f.value === 9) c.fillRect(-size * 0.2, size * (lift + 0.1), size * 0.4, size * 0.05);
        }
        c.restore();
      });
    };
    const W = g.cols * px, H = g.rows * px;
    const mat = new THREE.MeshPhysicalMaterial({
      map: canvasTexture(W, H, paint(false)), bumpMap: canvasTexture(W, H, paint(true), { srgb: false }), bumpScale: 2.2,
      roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9,
    });
    return (kits[key] = { S, geo, mat });
  }

  const tl = new Timeline();
  let view = { width: 1, height: 1 }, dist = 20, now = [], old = [], roll = null, spec = null, shown = null;
  const mouse = new THREE.Vector2();
  const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), eu = new THREE.Euler();

  const sidesFor = (s) => (s.min >= 1 && s.max <= 6 ? 6 : s.min >= 1 && s.max <= 20 ? 20 : 10);
  const perNumber = (s) => (sidesFor(s) === 10 ? String(s.max).length : 1);

  const area = () => ({ x: clamp(view.width * dist * 0.5 - 1.5, 1.7, 7), z: clamp(view.height * dist * 0.42, 1.8, 4.2) });

  /** 排队：换行方式挑能让骰子最大的那种 */
  function line(groups) {
    const count = groups.length, per = Math.max(...groups.map((g) => g.length)), gap = per > 1 ? 0.75 : 0.25, unitW = 2.35, unitH = 2.75;
    const width = (gs) => gs.reduce((s, g) => s + g.length * unitW, 0) + (gs.length - 1) * gap;
    const cut = (row) => Array.from({ length: Math.ceil(count / row) }, (_, i) => groups.slice(i * row, (i + 1) * row));
    let best = null;
    for (let row = 1; row <= count; row++) {
      const rows = cut(row), lines = rows.length, w = Math.max(...rows.map(width)), h = lines * unitH;
      const d = Math.max(w / (view.width * 0.9), h / (view.height * 0.86));
      if (!best || d < best.d) best = { d, rows, lines };
    }
    // 竖屏上单个数字改成斜着往下排，骰子能大不少
    if (count === 1 && per > 1) {
      const sx = 1.62, sy = 1.8, d = Math.max(((per - 1) * sx + 2.3) / (view.width * 0.92), ((per - 1) * sy + 2.7) / (view.height * 0.86));
      if (d < best.d * 0.95) {
        const depth = clamp(d, dist * 0.3, dist * 0.62), scale = Math.min(1.15, depth / d);
        return groups[0].map((_, i) => ({ pos: new THREE.Vector3((i - (per - 1) / 2) * sx * scale, ((per - 1) / 2 - i) * sy * scale, -depth), scale }));
      }
    }
    const depth = clamp(best.d, dist * 0.42, dist * 0.62), scale = Math.min(1.15, depth / best.d);
    return best.rows.flatMap((gs, r) => {
      let x = unitW / 2 - width(gs) / 2;
      return gs.flatMap((g) => {
        const seats = g.map((_, i) => ({ pos: new THREE.Vector3((x + i * unitW) * scale, ((best.lines - 1) / 2 - r) * unitH * scale, -depth), scale }));
        x += g.length * unitW + gap;
        return seats;
      });
    });
  }

  function build(values, s) {
    spec = s;
    const sides = sidesFor(s), per = perNumber(s);
    const faces = values.flatMap((v) => (sides === 10 ? digitsOf(v, per) : [v]));
    roll = simulate(sides, faces.length, area());
    now = faces.map((value, i) => {
      const { S, geo, mat } = kit(sides, Math.floor(i / per) % 2);
      const mesh = new THREE.Mesh(geo, mat), body = new THREE.Group();
      mesh.castShadow = true;
      const top = roll.tops[i], m = relabel(S, value, top), f = S.faces[top];
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1));
      const face = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...f.right), new THREE.Vector3(...f.up), new THREE.Vector3(...f.n))).invert();
      body.add(mesh);
      scene.add(body);
      const group = Math.floor(i / per), idle = i % per < per - String(values[group]).length;
      return { body, face, seat: null, turn: 0, group, idle, i };
    });
    seat();
  }
  /** 前导的 0 不排队，其余的浮起来 */
  function seat() {
    if (!now.length) return;
    const up = now.filter((d) => !d.idle), groups = [];
    for (const d of up) (groups[d.group] ??= []).push(d);
    const seats = line(groups);
    up.forEach((d, i) => { d.seat = seats[i]; d.turn = i; });
  }

  const LEAD = 0.3;
  function pose(d, t, time) {
    const T = roll.duration, tt = t - LEAD;
    d.body.visible = tt >= 0;
    if (tt < 0) return;
    const f = clamp(tt / STEP, 0, roll.frames.length - 1), a = roll.frames[Math.floor(f)], b = roll.frames[Math.ceil(f)], k = f % 1, o = d.i * 7;
    vA.set(mix(a[o], b[o], k), mix(a[o + 1], b[o + 1], k), mix(a[o + 2], b[o + 2], k));
    qA.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]).slerp(qB.set(b[o + 3], b[o + 4], b[o + 5], b[o + 6]), k);
    const wait = T + 0.38 + d.turn * 0.07, u = d.idle ? 0 : ease.io(span(tt, wait, wait + 0.95));
    if (u > 0) {
      const breathe = u * 0.05, ph = time * 0.9 + d.i * 0.8;
      vB.copy(d.seat.pos);
      vB.y += Math.sin(ph) * breathe;
      camera.localToWorld(vB);
      vA.lerp(vB, u);
      vA.y += Math.sin(u * Math.PI) * 1.6;
      eu.set(-0.17 + Math.sin(ph * 0.7) * 0.05 - mouse.y * 0.25, 0.2 + Math.cos(ph * 0.6) * 0.07 + mouse.x * 0.35, 0);
      qB.copy(camera.quaternion).multiply(new THREE.Quaternion().setFromEuler(eu)).multiply(d.face);
      qA.slerp(qB, u);
    }
    d.body.position.copy(vA);
    d.body.quaternion.copy(qA);
    // 前导的 0 不算数，排队时悄悄收走
    d.body.scale.setScalar(d.idle ? 1 - ease.in(span(tt, T + 0.4, T + 0.85)) || 1e-4 : u ? mix(1, d.seat.scale, u) : 1);
  }
  const total = () => LEAD + roll.duration + 0.38 + now.length * 0.07 + 1;

  function clear(list) { for (const d of list) scene.remove(d.body); }

  return {
    batch: (n, s) => n * perNumber(s) <= 10,
    resize(v) {
      view = fitView(camera, v);
      dist = clamp(7.2 / view.width, 19, 34);
      camera.position.set(0, dist * 0.9, dist * 0.436);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      seat();
    },
    show(values, s) {
      clear(now); clear(old);
      old = [];
      build(values, s);
      tl.end = tl.t = total();
      shown = values;
    },
    draw(values, s) {
      clear(old);
      old = now.map((d) => ({ ...d, from: d.body.position.clone() }));
      build(values, s);
      shown = values;
      sound.whoosh(0.08, 0.4);
      return tl.start(total(), [
        ...roll.hits.map((h) => [LEAD + h.t, () => sound.dice(h.v)]),
        [LEAD + roll.duration + 0.4, () => sound.whoosh(0.05, 0.7)],
        [total() - 0.35, () => sound.chime(values[0])],
      ]);
    },
    skip: () => tl.finish(),
    set rate(r) { tl.rate = r; },
    pointer(x, y) { mouse.set(x, y); },
    update(dt, time) {
      tl.tick(dt);
      if (old.length) {
        const u = ease.in(span(tl.t, 0, 0.42));
        for (const d of old) {
          d.body.position.copy(d.from).add(vA.set(0, 0, 9 * u));
          d.body.position.y += 3 * u;
          d.body.rotateX(dt * 6 * u);
        }
        if (u >= 1) { clear(old); old = []; }
      }
      for (const d of now) pose(d, tl.t, time);
    },
    render() { renderer.render(scene, camera); },
    get shown() { return shown; },
  };
}
