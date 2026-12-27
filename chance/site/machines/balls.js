// 摇号机：玻璃球里几十个号码球被气流吹得乱撞，一颗从顶上弹出来停在你面前。
import { THREE, Timeline, canvasTexture, clamp, ease, fitView, floorAndSun, mix, span, studio } from '../stage.js';

const R = 2.75, B = 0.4, MOST = 46;
const COLORS = ['#ff5a3c', '#ffd23f', '#ffffff', '#ff9ec4', '#35c7a4', '#8fd3ff', '#ff8a1f'];

function skin(n, color, w) {
  return canvasTexture(w, w / 2, (c, W, H) => {
    c.fillStyle = color;
    c.fillRect(0, 0, W, H);
    for (const u of [0.25, 0.75]) {
      c.save();
      c.translate(u * W, H / 2);
      c.fillStyle = color === '#ffffff' ? '#1f3fd6' : '#fff';
      c.beginPath(); c.arc(0, 0, H * 0.235, 0, 7); c.fill();
      c.fillStyle = color === '#ffffff' ? '#fff' : '#10164a';
      const s = String(n), size = H * [0, 0.36, 0.3, 0.22, 0.17][s.length];
      c.font = `700 ${size}px Outfit, sans-serif`;
      c.textAlign = 'center';
      c.fillText(s, 0, size * 0.35);
      if (s === '6' || s === '9') c.fillRect(-size * 0.22, size * 0.42, size * 0.44, size * 0.06);
      c.restore();
    }
  });
}

export default function balls({ renderer, sound }) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.1, 120);
  scene.environment = studio(renderer, 0x2a44b8, [
    [[-9, 10, 8], [8, 8], '#ffffff', 7],
    [[11, 5, 5], [3, 12], '#dfe8ff', 4],
    [[0, 15, -3], [14, 7], '#ffffff', 2.5],
  ]);
  const FLOOR = -R - 1.45;
  floorAndSun(scene, { shadow: 0x0a1566, opacity: 0.5, sun: 0xffffff, power: 2.3, pos: [-7, 14, 8], area: 11, y: FLOOR });
  scene.add(new THREE.AmbientLight(0xe4eaff, 0.7));

  const rig = new THREE.Group();
  scene.add(rig);
  const plastic = new THREE.MeshPhysicalMaterial({ color: '#f4f6ff', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const coral = new THREE.MeshPhysicalMaterial({ color: '#ff5a3c', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const lathe = (pts, mat) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), 80), mat);
    m.castShadow = m.receiveShadow = true;
    rig.add(m);
    return m;
  };
  // 底座与领圈
  lathe([[0, FLOOR], [2.15, FLOOR], [2.25, FLOOR + 0.05], [2.28, FLOOR + 0.16], [2.2, FLOOR + 0.3], [1.85, FLOOR + 0.5], [1.62, FLOOR + 0.8], [1.55, FLOOR + 1.15], [1.6, FLOOR + 1.5], [1.72, FLOOR + 1.72], [1.66, FLOOR + 1.78], [0, FLOOR + 1.6]], plastic);
  lathe([[2.29, FLOOR + 0.1], [2.335, FLOOR + 0.13], [2.335, FLOOR + 0.2], [2.27, FLOOR + 0.25]], coral);
  const top = R * 0.975;
  lathe([[0.56, top - 0.06], [0.74, top - 0.12], [0.8, top], [0.76, top + 0.14], [0.62, top + 0.2], [0.6, top + 0.62], [0.68, top + 0.66], [0.68, top + 0.76], [0.54, top + 0.76], [0.5, top + 0.68], [0.5, top]], coral);

  // 玻璃：边缘亮、中间透，加两块窗形高光
  const glassMat = (side, k) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side,
    uniforms: { k: { value: k } },
    vertexShader: 'varying vec3 vN,vV; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-m.xyz); gl_Position=projectionMatrix*m; }',
    fragmentShader: `varying vec3 vN,vV; uniform float k;
      float win(vec3 r, vec3 c, vec2 s){ vec3 x=normalize(cross(vec3(0.,1.,0.),c)), y=cross(c,x); vec2 q=vec2(dot(r,x),dot(r,y))/max(dot(r,c),.01); vec2 e=smoothstep(s,s*.86,abs(q)); return dot(r,c)>0.?e.x*e.y:0.; }
      void main(){ vec3 n=normalize(vN)*(gl_FrontFacing?1.:-1.); float f=1.-abs(dot(n,normalize(vV))); vec3 r=reflect(-normalize(vV),n);
        float rim=pow(f,3.2)*.62+pow(f,9.)*.5, w=win(r,normalize(vec3(-.62,.62,.48)),vec2(.34,.42))*.5+win(r,normalize(vec3(.8,.25,.55)),vec2(.07,.7))*.35;
        float a=clamp((rim+w*step(0.,k-.5)+.025)*k,0.,.92); gl_FragColor=vec4(mix(vec3(.82,.89,1.),vec3(1.),w),a);
        #include <colorspace_fragment>
      }`,
  });
  const globe = new THREE.SphereGeometry(R + 0.05, 64, 40);
  const back = new THREE.Mesh(globe, glassMat(THREE.BackSide, 0.45)), front = new THREE.Mesh(globe, glassMat(THREE.FrontSide, 1));
  back.renderOrder = 1; front.renderOrder = 3;
  rig.add(back, front);

  // —— 球 ——
  const sphere = new THREE.SphereGeometry(B, 36, 24);
  let set = [], key = '', hero = null, heroMat = null, shown = null;
  function clearSet() { for (const b of set) { rig.remove(b.mesh); b.mesh.material.map.dispose(); b.mesh.material.dispose(); } set = []; }
  function stock(spec, must) {
    const total = spec.max - spec.min + 1, k = spec.min + '-' + spec.max;
    if (key !== k) {
      clearSet();
      key = k;
      // 号码少就每个号一颗球（不够热闹时重复几颗），太多就随机抽一批放进去
      let nums = Array.from({ length: Math.min(total, MOST) }, (_, i) => (total <= MOST ? spec.min + i : spec.min + Math.floor(((i + Math.random()) / MOST) * total)));
      while (nums.length < 24) nums = nums.concat(nums).slice(0, Math.max(24, nums.length));
      set = nums.map((n, i) => {
        const color = COLORS[(i * 3 + Math.floor(i / 7)) % COLORS.length];
        const mesh = new THREE.Mesh(sphere, new THREE.MeshPhysicalMaterial({ map: skin(n, color, 256), roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.05 }));
        mesh.castShadow = true;
        mesh.renderOrder = 2;
        rig.add(mesh);
        const a = i * 2.4, r = Math.sqrt((i % 12) / 12) * 1.7;
        return { n, color, mesh, p: new THREE.Vector3(Math.cos(a) * r, -1.4 + Math.floor(i / 12) * 0.8, Math.sin(a) * r), v: new THREE.Vector3(), w: new THREE.Vector3(), out: false };
      });
      for (let i = 0; i < 260; i++) physics(1 / 60, 0, i / 60);
    }
    if (!set.some((b) => b.n === must)) {
      const b = set[Math.floor(Math.random() * set.length)];
      b.n = must;
      b.mesh.material.map.dispose();
      b.mesh.material.map = skin(must, b.color, 256);
    }
  }

  const d = new THREE.Vector3(), q = new THREE.Quaternion();
  let bumps = 0;
  function physics(dt, air, t) {
    const lim = R - B, H = dt / 2;
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i < set.length; i++) {
        const b = set[i];
        if (b.out) continue;
        const { p, v } = b, r = Math.hypot(p.x, p.z);
        v.y -= 15 * H;
        if (air) {
          // 中间往上吹，碰到顶往四周散
          v.y += air * (r < 1.15 ? 52 * (1 - p.y / R * 0.55) : 4) * H;
          v.x += air * (Math.sin(t * 5 + i * 1.7) * 15 - p.x * (p.y < -1 ? 9 : -3)) * H;
          v.z += air * (Math.cos(t * 4.3 + i * 2.3) * 15 - p.z * (p.y < -1 ? 9 : -3)) * H;
        }
        v.multiplyScalar(1 - (air ? 0.5 : 0.35) * H);
        p.addScaledVector(v, H);
      }
      for (let i = 0; i < set.length; i++) {
        const a = set[i];
        if (a.out) continue;
        for (let j = i + 1; j < set.length; j++) {
          const b = set[j];
          if (b.out) continue;
          d.subVectors(b.p, a.p);
          const L2 = d.lengthSq();
          if (L2 >= 4 * B * B || L2 < 1e-9) continue;
          const L = Math.sqrt(L2), pen = (2 * B - L) / 2;
          d.multiplyScalar(1 / L);
          a.p.addScaledVector(d, -pen); b.p.addScaledVector(d, pen);
          const vn = b.v.dot(d) - a.v.dot(d);
          if (vn < 0) {
            const e = vn < -0.8 ? 0.78 : 0, k = (-(1 + e) * vn) / 2;
            a.v.addScaledVector(d, -k); b.v.addScaledVector(d, k);
            if (vn < -3) { bumps++; a.w.set(d.z * vn, -d.x * vn, d.y * vn * 0.6).multiplyScalar(0.9); b.w.copy(a.w).negate(); }
          }
        }
        const L = a.p.length();
        if (L > lim) {
          d.copy(a.p).multiplyScalar(1 / L);
          a.p.copy(d).multiplyScalar(lim);
          const vn = a.v.dot(d);
          if (vn > 0) { a.v.addScaledVector(d, -(1 + (vn > 0.8 ? 0.62 : 0)) * vn); if (vn > 3) bumps++; }
          // 贴着玻璃滚
          a.w.lerp(d.clone().cross(a.v).multiplyScalar(1 / B), 0.25);
          a.v.multiplyScalar(1 - 0.9 * H);
        }
      }
    }
    for (const b of set) {
      if (b.out) continue;
      const w = b.w.length();
      if (w > 0.02) b.mesh.quaternion.premultiply(q.setFromAxisAngle(d.copy(b.w).multiplyScalar(1 / w), w * dt));
      b.w.multiplyScalar(Math.exp(-dt * (air ? 0.4 : 2.2)));
      b.mesh.position.copy(b.p);
    }
  }

  const tl = new Timeline(), END = 4.3, PICK = 2.0;
  let view, dist = 20, wide = true, picked = null, start = new THREE.Vector3(), startQ = new THREE.Quaternion(), leaving = null;
  const mouse = new THREE.Vector2(), eu = new THREE.Euler(), a = new THREE.Vector3(), b2 = new THREE.Vector3(), qe = new THREE.Quaternion();

  function dress(ball) {
    heroMat?.map.dispose();
    heroMat ??= new THREE.MeshPhysicalMaterial({ roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.04 });
    heroMat.map = skin(ball.n, ball.color, 2048);
    heroMat.needsUpdate = true;
    if (!hero) { hero = new THREE.Mesh(new THREE.SphereGeometry(B, 72, 48), heroMat); hero.castShadow = true; hero.renderOrder = 4; scene.add(hero); }
  }
  function pick(n) {
    picked = set.find((x) => x.n === n && !x.out) ?? set[0];
    picked.out = true;
    picked.mesh.visible = false;
    start.copy(picked.p); startQ.copy(picked.mesh.quaternion);
    dress(picked);
    hero.visible = true;
  }
  function giveBack() {
    if (!picked) return;
    picked.out = false; picked.mesh.visible = true;
    picked.p.set(0, R * 0.55, 0); picked.v.set(0.6, -2, 0.3);
    picked = null;
  }
  function pose(t, time) {
    const show = picked ? ease.io(span(t, PICK + 0.75, PICK + 1.8)) : 0, gone = leaving ? 1 - ease.io(span(t, 0, 0.5)) : 0, s = Math.max(show, gone);
    // 球出来以后，机器往后让一让
    rig.position.set(wide ? mix(0, -view.width * dist * 0.17, s) : 0, wide ? 0 : mix(0, view.height * dist * 0.06, s), mix(0, wide ? -1.5 : -3.5, s));
    rig.rotation.y = mouse.x * 0.18;
    rig.updateMatrixWorld();
    if (!hero) return;
    if (!picked && !leaving) { hero.visible = false; return; }
    const depth = dist * 0.52, size = Math.min(view.height * depth * (wide ? 0.62 : 0.46), view.width * depth * (wide ? 0.4 : 0.6)) / (2 * B);
    b2.set(wide ? view.width * depth * 0.2 : view.width * depth * 0.08, wide ? 0 : -view.height * depth * 0.22, -depth);
    b2.y += Math.sin(time * 1.1) * 0.03;
    camera.localToWorld(b2);
    qe.copy(camera.quaternion).multiply(q.setFromEuler(eu.set(-0.1 - mouse.y * 0.25 + Math.sin(time * 0.8) * 0.03, (wide ? -0.24 : -0.08) + mouse.x * 0.35 + Math.cos(time * 0.6) * 0.05, -0.08)));
    if (leaving) {
      const u = ease.in(span(t, 0, 0.45));
      hero.position.copy(b2).y += u * 9;
      hero.quaternion.copy(qe);
      hero.scale.setScalar(size * (1 - u * 0.4));
      if (u >= 1) { leaving = null; hero.visible = false; giveBack(); }
      return;
    }
    const up = ease.io(span(t, PICK, PICK + 0.6));
    a.copy(start);
    if (up < 0.6) a.lerp(d.set(0, R - B - 0.2, 0), up / 0.6); else a.set(0, mix(R - B - 0.2, R + 1.5, (up - 0.6) / 0.4), 0);
    rig.localToWorld(a);
    const u = ease.io(span(t, PICK + 0.6, PICK + 1.75));
    hero.position.copy(a).lerp(b2, u);
    hero.position.y += Math.sin(u * Math.PI) * 1.3;
    hero.scale.setScalar(mix(1, size, u * u));
    hero.quaternion.copy(startQ).slerp(qe, u).multiply(q.setFromAxisAngle(d.set(1, 0.25, 0).normalize(), (1 - u) * (up * 9)));
  }

  return {
    resize(v) {
      view = fitView(camera, v);
      wide = v.w / (v.h - v.top - v.bottom) > 1.05;
      dist = Math.max(8.3 / view.height, 6.5 / view.width);
      camera.position.set(0, dist * 0.17, dist * 0.985);
      camera.lookAt(0, -0.35, 0);
      camera.updateMatrixWorld();
    },
    show(values, spec) {
      giveBack(); leaving = null;
      stock(spec, values[0]);
      pick(values[0]);
      shown = values;
      tl.t = tl.end = END;
    },
    draw(values, spec) {
      leaving = picked;
      if (key !== spec.min + '-' + spec.max) { giveBack(); leaving = null; }
      stock(spec, values[0]);
      shown = values;
      sound.air(2.3);
      return tl.start(END, [[PICK, () => { leaving = null; giveBack(); pick(values[0]); sound.whoosh(0.16, 0.6); }], [PICK + 0.55, () => sound.pop(1.6)], [PICK + 1.7, () => sound.chime(values[0])]]);
    },
    skip() { if (tl.t < PICK) { leaving = null; giveBack(); pick(shown[0]); } tl.finish(); },
    set rate(r) { tl.rate = r; },
    pointer(x, y) { mouse.set(x, y); },
    update(dt, time) {
      tl.tick(dt);
      bumps = 0;
      const air = tl.running ? span(tl.t, 0.05, 0.35) * (1 - span(tl.t, PICK + 0.15, PICK + 0.7)) : 0;
      physics(Math.min(dt, 1 / 40), air, time);
      if (bumps && Math.random() < 0.55) sound.pop(Math.min(1, 0.25 + bumps * 0.08));
      pose(tl.t, time);
    },
    render() { renderer.render(scene, camera); },
    get shown() { return shown; },
  };
}
