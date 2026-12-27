// 翻点：整面墙的磁翻点。每个圆片一面黄一面黑，一波波翻过去，最后停成数字。
import { THREE, Timeline, clamp, span } from '../stage.js';

const DISC_V = `
attribute vec2 cell; attribute float ang; attribute float rnd;
uniform vec2 uRes, uLight; uniform float uPitch;
varying vec2 vP; varying float vFront, vNdl, vSpec, vRnd;
void main(){
  float c=cos(ang), s=sin(ang);
  vec2 ax=normalize(vec2(1.,1.)), up=vec2(-ax.y,ax.x);
  vec2 L=position.xy; float u=dot(L,ax), v=dot(L,up);
  float r=uPitch*.455;
  vec3 p=vec3(ax*u+up*v*c, v*s)*r;
  vec3 N=vec3(-up*s, c); vFront=N.z; if(N.z<0.) N=-N;
  vec2 q=cell+p.xy; vec2 m=(cell-.5*uRes)/uRes.y;
  vec3 Ld=normalize(vec3(uLight-m,.95)); vec3 H=normalize(Ld+vec3(0.,0.,1.));
  vNdl=max(dot(N,Ld),0.); vSpec=pow(max(dot(N,H),0.),38.);
  vP=L; vRnd=rnd;
  vec2 ndc=(q/uRes*2.-1.)*(1.+p.z*.0011);
  gl_Position=vec4(ndc*vec2(1.,-1.),-p.z/uRes.y*.5,1.);
}`;
const DISC_F = `
varying vec2 vP; varying float vFront,vNdl,vSpec,vRnd; uniform vec3 uOn,uOff;
void main(){
  float d=length(vP); float rim=smoothstep(.8,.97,d), k=dot(vP,normalize(vec2(-1.,-1.)));
  bool dark=vFront<0.; vec3 base=dark?uOn:uOff*(.965+.06*vRnd);
  float lit=.4+.72*vNdl;
  vec3 c=base*lit + (dark?vec3(.13,.115,.09):vec3(.30,.26,.14))*vSpec*(dark?.55:.35);
  c+=rim*k*(dark?.05:.10)*vec3(1.,.95,.7);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
const BOARD_F = `
varying vec2 vUv; uniform vec2 uRes,uOrg,uLight; uniform float uPitch; uniform vec3 uOff;
void main(){
  vec2 s=vec2(vUv.x,1.-vUv.y)*uRes; vec2 g=(s-uOrg)/uPitch; vec2 f=fract(g+.5)-.5;
  float d=length(f), hole=smoothstep(.5,.47,d);
  float sh=smoothstep(.12,.52,length(f-vec2(.05,.07)));
  vec2 m=(s-.5*uRes)/uRes.y; float glow=1.03-.2*length(m-uLight*vec2(.35,.35));
  vec3 c=uOff*glow*mix(.985,.62+.2*sh,hole);
  c*=1.-.16*smoothstep(.66,.47,length(f-vec2(.045,.06)))*(1.-hole);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

export default function flips({ renderer, sound }) {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const light = new THREE.Vector2(-0.45, -0.55);
  const U = { uRes: { value: new THREE.Vector2(1, 1) }, uOrg: { value: new THREE.Vector2() }, uPitch: { value: 16 }, uLight: { value: light.clone() }, uOn: { value: new THREE.Color('#17120a') }, uOff: { value: new THREE.Color('#ffc814') } };
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: U, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,.9,1.); }', fragmentShader: BOARD_F, depthTest: false, depthWrite: false }));
  board.frustumCulled = false;
  board.renderOrder = -1;
  scene.add(board);
  const discMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: DISC_V, fragmentShader: DISC_F, side: THREE.DoubleSide });

  let mesh = null, v, cols = 0, rows = 0, pitch = 16, n = 0, X, Y, on, from, t0, dur, ang, noise, bits, live, clock = 0, shown = null, seed = 0;
  const tl = new Timeline(), END = 4.0, WAVE = 2.75;

  function layout(nv) {
    v = nv;
    const freeW = v.w, freeH = v.h - v.top - v.bottom;
    pitch = clamp(Math.sqrt((v.w * v.h) / 4300), 9.5, 19);
    pitch = Math.min(pitch, freeW / 32, freeH / 26);
    cols = Math.ceil(v.w / pitch) + 1; rows = Math.ceil(v.h / pitch) + 1; n = cols * rows;
    const ox = (v.w - (cols - 1) * pitch) / 2, oy = (v.h - (rows - 1) * pitch) / 2;
    X = new Float32Array(n); Y = new Float32Array(n); from = new Float32Array(n); t0 = new Float32Array(n).fill(-9); dur = new Float32Array(n); ang = new Float32Array(n); noise = new Float32Array(n); live = new Float32Array(n); on = new Uint8Array(n); bits = new Uint8Array(n);
    const cell = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      X[i] = ox + (i % cols) * pitch; Y[i] = oy + Math.floor(i / cols) * pitch;
      cell.set([X[i], Y[i]], i * 2); noise[i] = Math.random(); dur[i] = 0.2 + noise[i] * 0.12;
      // 界面文字那一带不翻，免得黑点压住黑字
      live[i] = clamp((v.h - v.bottom - Y[i]) / (pitch * 4)) * clamp((Y[i] - v.top) / (pitch * 3));
    }
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    const g = new THREE.InstancedBufferGeometry(), base = new THREE.CircleGeometry(1, 28);
    g.index = base.index; g.setAttribute('position', base.attributes.position);
    g.setAttribute('cell', new THREE.InstancedBufferAttribute(cell, 2));
    g.setAttribute('rnd', new THREE.InstancedBufferAttribute(noise, 1));
    g.setAttribute('ang', new THREE.InstancedBufferAttribute(ang, 1).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = n;
    mesh = new THREE.Mesh(g, discMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    U.uRes.value.set(v.w, v.h); U.uPitch.value = pitch; U.uOrg.value.set(ox, oy);
  }

  /** 把文字按翻点的格子画成黑白图 */
  function raster(text) {
    const c = document.createElement('canvas'), K = 6;
    c.width = cols * K; c.height = rows * K;
    const g = c.getContext('2d', { willReadFrequently: true }), out = new Uint8Array(n);
    const font = (s) => `900 ${s}px Archivo, "Arial Black", sans-serif`;
    g.font = font(100);
    const w = g.measureText(text).width / 100, freeH = (v.h - v.top - v.bottom) / pitch * K;
    const size = Math.min((cols * K * 0.86) / w, (freeH * 0.8) / 0.7, 44 * K), cy = ((v.top + (v.h - v.top - v.bottom) / 2 - Y[0]) / pitch + 0.5) * K;
    g.font = font(size); g.textAlign = 'center'; g.fillText(text, c.width / 2, cy + size * 0.345);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < n; i++) {
      const x0 = (i % cols) * K, y0 = Math.floor(i / cols) * K;
      let s = 0;
      for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) s += d[((y0 + y) * c.width + x0 + x) * 4 + 3];
      out[i] = s > 255 * K * K * 0.5 ? 1 : 0;
    }
    return out;
  }

  /** 揭晓前的花样：旋涡、涟漪、斜纹依次扫过 */
  function pattern(i, t) {
    const cx = v.w / 2, cy = v.top + (v.h - v.top - v.bottom) / 2, S = Math.min(v.w, v.h);
    const x = (X[i] - cx) / S, y = (Y[i] - cy) / S, r = Math.hypot(x, y), a = Math.atan2(y, x);
    if (r > t * 1.5) return on[i];
    if (t < 1.15) return Math.sin(r * 24 - t * 13) > 0.25 ? 1 : 0;
    if (t < 2.05) return Math.sin(a * 3 + r * 13 - t * 9 + seed) > 0.3 ? 1 : 0;
    return Math.sin((x + y * 0.6) * 9 + Math.sin(y * 7 + t * 4) * 2 - t * 10) > 0.35 ? 1 : 0;
  }

  function flip(i, to, at) { on[i] = to; from[i] = ang[i]; t0[i] = at; }
  const goalAngle = (i) => (on[i] ? Math.PI : 0);
  function settle() {
    for (let i = 0; i < n; i++) { on[i] = bits[i]; ang[i] = goalAngle(i); t0[i] = -9; from[i] = ang[i]; }
    mesh.geometry.attributes.ang.needsUpdate = true;
  }

  const hover = { x: -999, y: -999, live: 0 };
  return {
    resize(nv) { layout(nv); if (shown) { bits = raster(String(shown[0])); tl.finish(); settle(); } },
    show(values) { shown = values; bits = raster(String(values[0])); tl.t = tl.end = END; settle(); },
    draw(values) {
      shown = values; seed = Math.random() * 6; bits = raster(String(values[0]));
      return tl.start(END, [[WAVE + 0.85, () => sound.chime(values[0])]]);
    },
    skip() { tl.finish(); settle(); },
    set rate(r) { tl.rate = r; },
    pointer(x, y, px, py) { hover.x = px; hover.y = py; hover.live = 0.35; },
    update(dt) {
      clock += dt * (tl.running ? tl.rate : 1);
      tl.tick(dt);
      hover.live -= dt;
      let count = 0;
      const t = tl.t, play = tl.running, cx = v.w / 2, cy = v.top + (v.h - v.top - v.bottom) / 2, S = Math.max(v.w, v.h);
      for (let i = 0; i < n; i++) {
        const age = clock - t0[i];
        if (age >= dur[i]) {
          let want = bits[i];
          if (play && live[i] > noise[i] * 0.98 + 0.01) {
            const reach = WAVE + (Math.hypot(X[i] - cx, Y[i] - cy) / S) * 1.1 + noise[i] * 0.12;
            if (t < reach) want = pattern(i, t);
          } else if (!play && hover.live > 0 && live[i] >= 1 && Math.hypot(X[i] - hover.x, Y[i] - hover.y) < pitch * 2.1) want = 1 - bits[i];
          if (want !== on[i]) { flip(i, want, clock); count++; }
        }
        const k = span(clock - t0[i], 0, dur[i]);
        // 啪地翻过去，略微过头再弹回来
        const e = k >= 1 ? 1 : 1 + 2.1 * (k - 1) ** 3 + 1.1 * (k - 1) ** 2;
        ang[i] = on[i] ? from[i] + (Math.PI - from[i]) * e : from[i] * (1 - e);
      }
      if (count) sound.ticks(count);
      mesh.geometry.attributes.ang.needsUpdate = true;
    },
    render() { renderer.render(scene, cam); },
    get shown() { return shown; },
  };
}
