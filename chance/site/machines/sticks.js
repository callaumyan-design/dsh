// 签筒：朱漆竹筒摇一摇，一支签慢慢冒头，跳出来转到你面前。
import { THREE, Timeline, canvasTexture, clamp, ease, fitView, floorAndSun, mix, smooth, span, studio } from '../stage.js';
import { hanzi } from '../rng.js';

const LEN = 4.3, WID = 0.52, THICK = 0.05, N = 24, TIP = 0.052, TUBE_H = 3.1, TUBE_R = 0.98;

function stickShape() {
  // 平头、削去两角的扁竹片，原点在底部
  const s = new THREE.Shape(), w = WID / 2, c = w * 0.42;
  s.moveTo(-w * 0.82, 0);
  s.lineTo(w * 0.82, 0);
  s.lineTo(w, LEN - c);
  s.quadraticCurveTo(w, LEN - c * 0.35, w - c, LEN - c * 0.1);
  s.quadraticCurveTo(0, LEN + c * 0.12, c - w, LEN - c * 0.1);
  s.quadraticCurveTo(-w, LEN - c * 0.35, -w, LEN - c);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: THICK, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 14 });
  g.translate(0, 0, -THICK / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / WID + 0.5, p.getY(i) / LEN);
  return g;
}

function bamboo(c, w, h, seed = 1) {
  let s = seed * 9973;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const g = c.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#d9b777');
  g.addColorStop(0.3, '#f0d9a4');
  g.addColorStop(0.75, '#ecd198');
  g.addColorStop(1, '#cfa963');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < w * 0.7; i++) {
    c.fillStyle = r() < 0.5 ? `rgba(120,72,20,${r() * 0.13})` : `rgba(255,248,222,${r() * 0.2})`;
    c.fillRect(r() * w, r() * h - h * 0.3, 0.6 + r() * w * 0.012, h * (0.2 + r() * 0.9));
  }
  // 朱红签头
  c.fillStyle = '#c1331f';
  c.fillRect(0, 0, w, h * TIP);
  c.fillRect(0, h * (TIP + 0.006), w, h * 0.004);
}

export default function sticks({ renderer, sound }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 120);
  scene.environment = studio(renderer, 0x7d9c8e, [
    [[-10, 9, 7], [8, 9], '#fffaf0', 6],
    [[11, 6, 3], [2.5, 13], '#eafff5', 5],
    [[0, 15, 0], [12, 6], '#ffffff', 2],
  ]);
  floorAndSun(scene, { shadow: 0x17423a, opacity: 0.42, sun: 0xfff3dc, power: 2.6, pos: [-9, 13, 7], area: 12 });
  scene.add(new THREE.AmbientLight(0xdff5ea, 0.5));

  // —— 筒 ——
  const tube = new THREE.Group();
  const prof = [[0, 0], [TUBE_R * 0.95, 0], [TUBE_R, 0.06], [TUBE_R, TUBE_H - 0.05], [TUBE_R - 0.03, TUBE_H], [TUBE_R - 0.13, TUBE_H], [TUBE_R - 0.16, TUBE_H - 0.05], [TUBE_R - 0.16, 0.15], [0, 0.15]].map((p) => new THREE.Vector2(...p));
  const lacquer = canvasTexture(2048, 1024, (c, w, h) => {
    c.fillStyle = '#a81e14';
    c.fillRect(0, 0, w, h);
    // Lathe 的 v 按点序均分：外壁在第 3、4 个点之间
    const y0 = h * (1 - 3 / 8), y1 = h * (1 - 2 / 8), H = y1 - y0;
    c.fillStyle = '#3a0905';
    c.fillRect(0, y0 + H * 0.09, w, H * 0.035);
    c.fillRect(0, y0 + H * 0.875, w, H * 0.035);
    for (const u of [0.0, 0.5]) {
      // 贴纸：宽高比按真实周长和筒高换算
      const cx = u * w + w / 4, tw = w * 0.115, th = H * 0.56, cy = y0 + H * 0.5;
      c.fillStyle = '#f3e4c3';
      c.fillRect(cx - tw / 2, cy - th / 2, tw, th);
      c.strokeStyle = '#3a0905';
      c.lineWidth = 3;
      c.strokeRect(cx - tw / 2 + 9, cy - th / 2 + 4, tw - 18, th - 8);
      c.save();
      c.translate(cx, cy);
      const sx = w / (2 * Math.PI * TUBE_R), sy = H / TUBE_H;
      c.scale(sx, sy);
      c.fillStyle = '#2a0704';
      c.font = '0.56px Brush, STKaiti, KaiTi, serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('偶', 0, -0.38);
      c.fillText('得', 0, 0.36);
      c.restore();
    }
  });
  const barrel = new THREE.Mesh(new THREE.LatheGeometry(prof, 72, Math.PI / 2 * 3), new THREE.MeshPhysicalMaterial({ map: lacquer, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide }));
  barrel.castShadow = barrel.receiveShadow = true;
  tube.add(barrel);

  // —— 签 ——
  const geo = stickShape();
  const plain = new THREE.MeshPhysicalMaterial({ map: canvasTexture(128, 1024, (c, w, h) => bamboo(c, w, h, 3)), roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 });
  const pack = new THREE.InstancedMesh(geo, plain, N);
  pack.castShadow = pack.receiveShadow = true;
  pack.frustumCulled = false;
  tube.add(pack);
  const rests = Array.from({ length: N }, (_, i) => {
    const a = i * 2.39996, k = Math.sqrt((i + 0.6) / N), r = k * 0.2, lean = k * 0.115;
    // 底部聚拢、向外斜，到筒口正好不碰壁
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, rx: Math.sin(a) * lean, rz: -Math.cos(a) * lean, ry: a * 1.7, h: 0.16 + ((i * 7) % 11) * 0.055, y: 0, v: 0 };
  });

  const face = new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35 });
  const chosen = new THREE.Mesh(geo, face);
  chosen.castShadow = true;
  scene.add(tube, chosen);

  function inscribe(n) {
    face.map?.dispose();
    face.map = canvasTexture(420, 4300, (c, w, h) => {
      bamboo(c, w, h, n + 5);
      const chars = [...hanzi(n)], size = Math.min(w * 0.86, (h * 0.5) / chars.length), step = size * 1.02;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#1d120a';
      const small = w * 0.42;
      let y = h * TIP + small * 1.05;
      c.font = `900 ${small}px Song, "Songti SC", serif`;
      c.fillText('第', w / 2, y);
      y += small * 0.75 + step / 2;
      c.font = `900 ${size}px Song, "Songti SC", serif`;
      for (const ch of chars) { c.fillText(ch, w / 2, y); y += step; }
      y += small * 0.75 - step / 2;
      c.font = `900 ${small}px Song, "Songti SC", serif`;
      c.fillText('签', w / 2, y);
    });
    face.needsUpdate = true;
    letters = [...hanzi(n)].length;
  }

  const tl = new Timeline(), END = 4.1;
  let view, dist = 20, wide = true, shown = null, letters = 1, swap = null;
  const mouse = new THREE.Vector2(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), eu = new THREE.Euler(), p = new THREE.Vector3(), p2 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);

  const energy = (t) => span(t, 0.35, 0.7) * (1 - span(t, 2.15, 2.45));
  const swing = (t) => Math.sin((t - 0.35) * 21) * energy(t);

  /** 签在筒里冒头的高度 */
  const peek = (t) => { const k = span(t, 0.8, 2.3); return 1.75 * (Math.floor(k * 6) / 6 + smooth((k * 6) % 1) / 6); };

  function posed(t, time, dt) {
    const E = energy(t), lean = ease.io(span(t, 0.05, 0.6)) * (1 - ease.io(span(t, 2.7, 3.5)));
    const away = ease.io(span(t, 2.4, 3.6)), s = swing(t);
    // 筒：摇的时候居中前倾，签出来后退到一旁
    const side = wide ? -Math.min(3.1, view.width * dist * 0.2) : -1.05, back = wide ? -0.6 : -2.4;
    tube.position.set(mix(0, side, away), lean * 1.25 + Math.abs(s) * 0.4, mix(0.4, back, away));
    tube.rotation.set(lean * 0.62 + s * 0.16, Math.sin(time * 0.2) * 0.02 + mouse.x * 0.12, lean * -0.2 + s * 0.05);
    tube.updateMatrixWorld();

    for (let i = 0; i < N; i++) {
      const r = rests[i];
      if (dt) {
        r.v += (-46 * r.y - 5 * r.v) * dt + E * Math.sin(t * 21 + i * 2.1) * (60 + (i % 5) * 26) * dt;
        r.y = clamp(r.y + r.v * dt, -0.1, 0.9);
      }
      q.setFromEuler(eu.set(r.rx + s * 0.03 * Math.sin(i), r.ry, r.rz, 'ZXY'));
      m4.compose(p.set(r.x, r.h + r.y, r.z), q, one);
      pack.setMatrixAt(i, m4);
    }
    pack.instanceMatrix.needsUpdate = true;

    // 被选中的那支：先在筒里，后飞到面前
    const u = ease.io(span(t, 2.35, 3.55));
    p.set(0.12, 0.22 + peek(t), 0.36);
    q.setFromEuler(eu.set(0.05, 0.25, -0.02));
    tube.localToWorld(p);
    q.premultiply(tube.getWorldQuaternion(q2));
    const visible = LEN * (TIP + 0.13 + letters * 0.106);
    const depth = dist * 0.5, fit = clamp((view.height * depth * 0.94) / visible, 0.6, Math.min(3.2, (view.width * depth * (wide ? 0.3 : 0.42)) / WID));
    p2.set(wide ? view.width * depth * 0.03 : view.width * depth * 0.12, view.height * depth * 0.5 - LEN * fit, -depth);
    p2.y -= view.height * depth * 0.02;
    camera.localToWorld(p2);
    q2.copy(camera.quaternion).multiply(new THREE.Quaternion().setFromEuler(eu.set(-0.06 - mouse.y * 0.06, 0.14 + mouse.x * 0.2 + Math.sin(time * 0.7) * 0.03, -0.045 + Math.sin(time * 0.5) * 0.006)));
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (1 - u) * Math.PI * 4);
    q2.multiply(spin);
    p.lerp(p2, u);
    p.y += Math.sin(u * Math.PI) * 1.4;
    q.slerp(q2, u);
    // 还在筒里时先不露字，转出来的途中才显出来
    chosen.material = u > 0.22 || swap ? face : plain;
    chosen.position.copy(p);
    chosen.quaternion.copy(q);
    chosen.scale.setScalar(mix(1, fit, u));
    if (swap) {
      // 上一支签先收走
      const k = ease.in(span(t, 0, 0.32));
      if (k < 1) {
        chosen.position.copy(swap.pos);
        chosen.position.y += k * 7;
        chosen.quaternion.copy(swap.quat);
        chosen.scale.setScalar(swap.scale);
      } else { swap = null; inscribe(shown[0]); }
    }
  }

  return {
    resize(v) {
      view = fitView(camera, v);
      wide = v.w / (v.h - v.top - v.bottom) > 1.05;
      dist = Math.max(6.6 / view.height, 5.2 / view.width);
      camera.position.set(0, 2.5 + dist * 0.3, dist * 0.95);
      camera.lookAt(0, 2.35, 0);
      camera.updateMatrixWorld();
    },
    show(values) { shown = values; swap = null; inscribe(values[0]); tl.t = tl.end = END; },
    draw(values) {
      if (shown) swap = { pos: chosen.position.clone(), quat: chosen.quaternion.clone(), scale: chosen.scale.x };
      else inscribe(values[0]);
      shown = values;
      const shakes = Array.from({ length: 12 }, (_, i) => [0.45 + i * 0.15, () => sound.wood(0.35 + Math.random() * 0.5)]);
      return tl.start(END, [...shakes, [2.4, () => { sound.tap(); sound.whoosh(0.1, 0.8); }], [3.45, () => { sound.tap(0.6); sound.chime(values[0]); }]]);
    },
    skip() { if (swap) { swap = null; inscribe(shown[0]); } tl.finish(); },
    set rate(r) { tl.rate = r; },
    pointer(x, y) { mouse.set(x, y); },
    update(dt, time) { tl.tick(dt); posed(tl.t, time, Math.min(dt, 0.03)); },
    render() { renderer.render(scene, camera); },
    get shown() { return shown; },
  };
}
