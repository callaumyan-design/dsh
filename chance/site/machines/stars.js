// 星群：一个旋涡星系塌缩、爆发，星尘重新聚成数字。位置全部在显卡上算。
import { THREE, Timeline, clamp, ease, fitView, span } from '../stage.js';

const VERT = `
attribute vec4 orbit;   // 半径, 角度, 高度, 随机
attribute vec3 goal;    // 数字上的位置；z<-50 表示留在星空里
attribute vec3 goal0;   // 上一个数字
attribute vec3 burst;
attribute vec4 look;    // 颜色 rgb, 大小
uniform float uTime, uSpin, uCollapse, uBurst, uForm, uOld, uPx, uSwirl, uTight;
uniform vec2 uMouse;
varying vec3 vCol;
varying float vSoft;
mat3 rx(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
mat3 rz(float a){ float c=cos(a),s=sin(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }
void main(){
  float r = orbit.x * mix(1., .03 + .05*orbit.w, uCollapse);
  float a = orbit.y + uSpin / (orbit.x*.55 + .5);
  vec3 g = vec3(cos(a)*r, sin(a)*r, orbit.z*(1.-uCollapse*.9));
  g = rz(.42) * rx(-1.08 + uMouse.y*.12) * g;
  g.x += uMouse.x*.15;

  vec3 b = burst * (1. + .12*sin(uTime*.3 + orbit.w*40.));
  vec3 far = b;
  far.xy += vec2(sin(uTime*.05+orbit.w*50.), cos(uTime*.04+orbit.w*70.))*.25;

  vec3 p = mix(g, b, uBurst);
  float member = step(-50., goal.z), was = step(-50., goal0.z);
  float w = orbit.w;
  float f = smoothstep(w*.55, w*.55+.45, uForm);
  float o = smoothstep((1.-w)*.5, (1.-w)*.5+.5, uOld);
  vec3 wob = vec3(sin(uTime*1.3+w*90.), cos(uTime*1.1+w*130.), sin(uTime*.9+w*60.))*.012;
  float turn = (1.-f)*uSwirl*(1.5+w*2.);
  vec3 t = goal + wob, t0 = goal0 + wob;
  vec3 q = mix(p, t, f*member);
  q = mix(q, far, f*(1.-member)*uBurst);
  q.xy = mat2(cos(turn*f), sin(turn*f), -sin(turn*f), cos(turn*f)) * q.xy;
  q = mix(q, was>.5 ? t0 : far, o);
  q.x += uMouse.x*q.z*.12; q.y += uMouse.y*q.z*.08;

  vec4 mv = modelViewMatrix * vec4(q, 1.);
  gl_Position = projectionMatrix * mv;
  float on = max(f*member, o*was);
  float tw = .72 + .28*sin(uTime*(1.+3.*fract(w*17.)) + w*300.);
  float size = look.w * mix(1., (look.w>2.6 ? .85 : .74)*uTight, on) * (1. + uCollapse*(1.-uBurst)*.6);
  gl_PointSize = clamp(size * uPx / -mv.z, 1., 90.);
  float dim = mix(1., .42, max(f*(1.-member), o*(1.-was)));
  vec3 wash = mix(vec3(.50,.70,1.), vec3(1.,.66,.42), smoothstep(-3.2,3.2,q.x+q.y*.7));
  vCol = mix(look.rgb, mix(look.rgb*.75, wash*1.1, .74), on) * tw * dim;
  vSoft = look.w;
}`;
const FRAG = `
varying vec3 vCol; varying float vSoft;
void main(){
  vec2 p = gl_PointCoord*2.-1.;
  float d = length(p);
  float core = exp(-d*d*(vSoft>2.6?26.:7.));
  float halo = vSoft>2.6 ? exp(-d*5.)*.4*smoothstep(1.,.4,d) : 0.;
  float ray = vSoft>2.6 ? (exp(-abs(p.x)*42.)*exp(-abs(p.y)*4.5)+exp(-abs(p.y)*42.)*exp(-abs(p.x)*4.5))*.75*smoothstep(1.,.5,d) : 0.;
  float a = core+halo+ray;
  if(a<.004) discard;
  gl_FragColor = vec4(vCol*a, 1.);
  #include <colorspace_fragment>
}`;
const SKY_F = `
varying vec2 vUv; uniform float uFlash, uAspect, uGlow; uniform vec2 uC;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+7.1; a*=.5; } return s; }
void main(){
  vec2 p = (vUv-uC)*vec2(uAspect,1.);
  float d = length(p*vec2(1.,1.35));
  float c = fbm(p*2.6+3.), c2 = fbm(p*4.+c*2.+9.);
  vec3 col = vec3(.0006,.0008,.0016);
  col += vec3(.030,.010,.010)*pow(c2,3.)*exp(-d*1.6);
  col += vec3(.004,.012,.022)*pow(c,2.6)*exp(-d*1.)*1.6;
  col += vec3(.30,.19,.12)*exp(-d*d*26.)*uGlow;
  col += vec3(1.,.86,.7)*uFlash*(exp(-d*d*9.)+.02);
  gl_FragColor = vec4(col + (h(gl_FragCoord.xy)-.5)*.0016, 1.);
  #include <colorspace_fragment>
}`;

export default function stars({ renderer, sound, small }) {
  const N = small ? 18000 : 32000;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.z = 9;
  const U = { uTime: { value: 0 }, uSpin: { value: 0 }, uCollapse: { value: 0 }, uBurst: { value: 0 }, uForm: { value: 0 }, uOld: { value: 0 }, uPx: { value: 1 }, uSwirl: { value: 1 }, uTight: { value: 1 }, uMouse: { value: new THREE.Vector2() } };
  const orbit = new Float32Array(N * 4), goal = new Float32Array(N * 3), goal0 = new Float32Array(N * 3), burst = new Float32Array(N * 3), look = new Float32Array(N * 4);
  const TINTS = [[0.62, 0.76, 1], [0.8, 0.88, 1], [1, 0.97, 0.92], [1, 0.84, 0.6], [1, 0.58, 0.42]];
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 1.2;
  for (let i = 0; i < N; i++) {
    const core = Math.random() < 0.24, r = core ? Math.abs(gauss()) * 0.75 : 0.35 + Math.random() ** 0.72 * 3.7;
    const arm = Math.floor(Math.random() * 2) * Math.PI, spread = gauss() * (0.5 - r * 0.045);
    const a = core ? Math.random() * 6.283 : arm + Math.log(r + 0.25) * 2.55 + spread + (Math.random() < 0.16 ? Math.random() * 6.283 : 0);
    orbit.set([r, a, gauss() * (core ? 0.32 : 0.09), Math.random()], i * 4);
    const th = Math.random() * 6.283, ph = Math.acos(2 * Math.random() - 1), R = 2.2 + Math.random() ** 0.6 * 6.5;
    burst.set([Math.sin(ph) * Math.cos(th) * R * 1.25, Math.sin(ph) * Math.sin(th) * R, Math.cos(ph) * R * 0.55 - 1], i * 3);
    // 核心偏暖，旋臂偏蓝，夹一点粉色星云
    const t = core ? TINTS[2 + Math.floor(Math.random() * 3)] : TINTS[Math.min(4, Math.floor(Math.abs(gauss()) * 3.2))];
    const pow = Math.random(), size = pow > 0.997 ? 5.5 + Math.random() * 3 : pow > 0.95 ? 1.7 + Math.random() * 0.8 : 0.55 + Math.random() * 0.75;
    const lum = (size > 3 ? 0.95 : 0.34 + Math.random() * 0.46) * (small ? 1.15 : 1);
    look.set([t[0] * lum, t[1] * lum, t[2] * lum, size], i * 4);
  }
  goal.fill(-99); goal0.fill(-99);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('orbit', new THREE.BufferAttribute(orbit, 4));
  geo.setAttribute('goal', new THREE.BufferAttribute(goal, 3));
  geo.setAttribute('goal0', new THREE.BufferAttribute(goal0, 3));
  geo.setAttribute('burst', new THREE.BufferAttribute(burst, 3));
  geo.setAttribute('look', new THREE.BufferAttribute(look, 4));
  const pts = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
  pts.frustumCulled = false;
  const SK = { uFlash: { value: 0 }, uAspect: { value: 1 }, uGlow: { value: 1 }, uC: { value: new THREE.Vector2(0.5, 0.5) } };
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: SK, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }', fragmentShader: SKY_F, depthTest: false, depthWrite: false }));
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky, pts);

  let view = { width: 1, height: 1 }, shown = null;
  const tl = new Timeline(), END = 4.6;

  /** 在画布上写出数字，从笔画里随机取点当作星星的去处 */
  function aim(n) {
    const text = String(n), W = 900, H = 420, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    let size = 380;
    g.font = `700 ${size}px Outfit, sans-serif`;
    const w0 = g.measureText(text).width;
    if (w0 > W - 20) size *= (W - 20) / w0;
    g.font = `700 ${size}px Outfit, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(text, W / 2, H / 2 + size * 0.35);
    const d = g.getImageData(0, 0, W, H).data, at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[(y * W + x) * 4 + 3]);
    const fill = [], edge = [];
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (at(x, y) > 120) {
      fill.push([x, y]);
      if (at(x - 7, y) < 120 || at(x + 7, y) < 120 || at(x, y - 7) < 120 || at(x, y + 7) < 120) edge.push([x, y]);
    }
    const tw = Math.min(w0, W - 20) / size * 1, box = 9;
    const s = Math.min((view.width * box * 0.84) / tw, (view.height * box * 0.74) / 0.72, 5.4) / size;
    goal0.set(goal);
    // 笔画面积小就少用一些星，免得糊成一片白
    const share = clamp(fill.length * 4 * s * s * 0.105, 0.3, 0.72);
    U.uTight.value = clamp(share / 0.6, 0.72, 1);
    for (let i = 0; i < N; i++) {
      if (Math.random() < share) {
        const list = Math.random() < 0.3 ? edge : fill, [x, y] = list[Math.floor(Math.random() * list.length)];
        const big = look[i * 4 + 3] > 3 ? 1.02 : 1;
        goal.set([((x + Math.random() * 2 - W / 2) * s) * big, -((y + Math.random() * 2 - H / 2) * s) * big, gauss() * 0.16], i * 3);
      } else goal.set([0, 0, -99], i * 3);
    }
    geo.attributes.goal.needsUpdate = geo.attributes.goal0.needsUpdate = true;
  }

  function pose(t) {
    U.uOld.value = shown && hadOld ? 1 - ease.io(span(t, 0, 0.75)) : 0;
    U.uCollapse.value = ease.in(span(t, 0.85, 1.9));
    U.uSpin.value = spin + 11 * ease.in(span(t, 0.1, 1.95));
    U.uBurst.value = ease.out(span(t, 1.9, 3.1));
    U.uForm.value = span(t, 2.2, 4.1);
    U.uSwirl.value = 1 - ease.out(span(t, 2.4, 4.4));
    SK.uFlash.value = t < 1.85 ? 0 : Math.exp(-(t - 1.85) * 3.4) * span(t, 1.85, 1.93) * 0.9;
    SK.uGlow.value = 0.55 * (1 - span(t, 2, 3)) * (1 - U.uOld.value) + ease.in(span(t, 1, 1.9)) * (1 - span(t, 1.9, 2.4)) * 1.6;
  }
  let hadOld = false, spin = 0;
  const target = new THREE.Vector2();

  return {
    resize(v) {
      view = fitView(camera, v);
      const k = clamp(1.05 / view.width, 1, 1.9);
      U.uPx.value = v.h * v.dpr * 0.0125 * 4.2 * (small ? 0.95 : 1);
      camera.position.z = 9;
      SK.uAspect.value = v.w / v.h;
      SK.uC.value.set(0.5, 0.5 + (v.bottom - v.top) / 2 / v.h);
      pts.scale.setScalar(1);
      orbitScale(k);
      if (shown) aim(shown[0]);
    },
    show(values) { shown = values; aim(values[0]); hadOld = false; tl.t = tl.end = END; },
    draw(values) {
      hadOld = !!shown;
      shown = values;
      aim(values[0]);
      return tl.start(END, [
        [0.2, () => sound.gather(1.6)],
        [1.88, () => sound.boom()],
        ...Array.from({ length: 16 }, (_, i) => [2.3 + i * 0.11, () => sound.star()]),
        [3.9, () => sound.chime(values[0])],
      ]);
    },
    skip: () => tl.finish(),
    set rate(r) { tl.rate = r; },
    pointer(x, y) { target.set(x, y); },
    update(dt, time) {
      tl.tick(dt);
      spin += dt * 0.12;
      U.uTime.value = time;
      U.uMouse.value.lerp(target, 1 - Math.exp(-dt * 3));
      pose(tl.t);
    },
    render() { renderer.render(scene, camera); },
    get shown() { return shown; },
  };
  // 竖屏时把星系缩小到能看全
  function orbitScale(k) {
    if (orbitScale.k === k) return;
    const f = (orbitScale.k ?? 1) / k;
    for (let i = 0; i < N; i++) orbit[i * 4] *= f;
    geo.attributes.orbit.needsUpdate = true;
    orbitScale.k = k;
  }
}

