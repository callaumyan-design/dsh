// 水墨：真的在显卡上解一遍流体。墨滴入水、散开、打旋，最后聚成毛笔字，盖一方朱印。
import { THREE, Timeline, clamp, ease, span } from '../stage.js';
import { hanzi } from '../rng.js';

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const NOISE = `
float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=mat2(.8,.6,-.6,.8)*p*2.03; a*=.5; } return s; }`;
const head = 'varying vec2 vUv; uniform vec2 px; uniform float asp; uniform sampler2D uVel;';
const P = {
  // 墨滴：向外推开的速度，外加一点不规则
  splatV: `${head}${NOISE} uniform vec4 drop; uniform float amp, seed;
    void main(){ vec2 v=texture2D(uVel,vUv).xy; vec2 d=(vUv-drop.xy)*vec2(asp,1.); float r=length(d)/drop.z;
      float a=atan(d.y,d.x); float k=.55+.9*fbm(vec2(a*1.6+seed,seed));
      v+=normalize(d+1e-5)*exp(-r*r)*r*amp*k + vec2(-d.y,d.x)/drop.z*exp(-r*r*.6)*amp*drop.w;
      gl_FragColor=vec4(v,0.,1.); }`,
  splatD: `${head}${NOISE} uniform sampler2D uDye; uniform vec4 drop; uniform float amp, seed;
    void main(){ float q=texture2D(uDye,vUv).x; vec2 d=(vUv-drop.xy)*vec2(asp,1.); float a=atan(d.y,d.x);
      float r=length(d)/drop.z*(1.+.35*(fbm(vec2(a*1.3+seed*3.,length(d)*30.+seed))-.5));
      gl_FragColor=vec4(q+amp*smoothstep(1.,.55,r),0.,0.,1.); }`,
  curl: `${head} void main(){ float l=texture2D(uVel,vUv-vec2(px.x,0)).y,r=texture2D(uVel,vUv+vec2(px.x,0)).y,b=texture2D(uVel,vUv-vec2(0,px.y)).x,t=texture2D(uVel,vUv+vec2(0,px.y)).x;
      gl_FragColor=vec4(r-l-t+b,0.,0.,1.); }`,
  force: `${head}${NOISE} uniform sampler2D uCurl; uniform float dt, conf, stir, time;
    void main(){ vec2 v=texture2D(uVel,vUv).xy;
      float l=texture2D(uCurl,vUv-vec2(px.x,0)).x,r=texture2D(uCurl,vUv+vec2(px.x,0)).x,b=texture2D(uCurl,vUv-vec2(0,px.y)).x,t=texture2D(uCurl,vUv+vec2(0,px.y)).x,c=texture2D(uCurl,vUv).x;
      vec2 f=vec2(abs(t)-abs(b),abs(l)-abs(r)); f/=length(f)+1e-4; v+=f*vec2(1.,1.)*c*conf*dt;
      vec2 q=vUv*vec2(asp,1.)*2.6; float e=.05;
      vec2 cn=vec2(n(q+vec2(0,e)+time*.3)-n(q-vec2(0,e)+time*.3),-(n(q+vec2(e,0)+time*.3)-n(q-vec2(e,0)+time*.3)))/e;
      v+=cn*stir*dt; gl_FragColor=vec4(v,0.,1.); }`,
  div: `${head} void main(){ float l=texture2D(uVel,vUv-vec2(px.x,0)).x,r=texture2D(uVel,vUv+vec2(px.x,0)).x,b=texture2D(uVel,vUv-vec2(0,px.y)).y,t=texture2D(uVel,vUv+vec2(0,px.y)).y;
      gl_FragColor=vec4(.5*(r-l+t-b),0.,0.,1.); }`,
  press: `${head} uniform sampler2D uP,uDiv; void main(){ float l=texture2D(uP,vUv-vec2(px.x,0)).x,r=texture2D(uP,vUv+vec2(px.x,0)).x,b=texture2D(uP,vUv-vec2(0,px.y)).x,t=texture2D(uP,vUv+vec2(0,px.y)).x;
      gl_FragColor=vec4((l+r+b+t-texture2D(uDiv,vUv).x)*.25,0.,0.,1.); }`,
  grad: `${head} uniform sampler2D uP; void main(){ float l=texture2D(uP,vUv-vec2(px.x,0)).x,r=texture2D(uP,vUv+vec2(px.x,0)).x,b=texture2D(uP,vUv-vec2(0,px.y)).x,t=texture2D(uP,vUv+vec2(0,px.y)).x;
      gl_FragColor=vec4(texture2D(uVel,vUv).xy-.5*vec2(r-l,t-b),0.,1.); }`,
  moveV: `${head} uniform float dt,keep; void main(){ vec2 v=texture2D(uVel,vUv).xy; gl_FragColor=vec4(texture2D(uVel,vUv-dt*v/vec2(asp,1.)).xy*keep,0.,1.); }`,
  // 墨随水走；pull 让它按不规则的先后聚向目标字形
  moveD: `${head}${NOISE} uniform sampler2D uDye,uGoal; uniform float dt,keep,pull,form;
    void main(){ vec2 v=texture2D(uVel,vUv).xy; float q=texture2D(uDye,vUv-dt*v/vec2(asp,1.)).x*keep;
      float late=fbm(vUv*vec2(asp,1.)*4.+3.); float k=smoothstep(late*.75,late*.75+.3,form);
      vec2 w=(vec2(fbm(vUv*vec2(asp,1.)*70.),fbm(vUv*vec2(asp,1.)*70.+9.))-.5)*.006;
      float g=texture2D(uGoal,vUv+w/vec2(asp,1.)).x;
      q=mix(q,g*1.5,clamp(k*pull*dt,0.,1.)); gl_FragColor=vec4(q,0.,0.,1.); }`,
  show: `${head}${NOISE} uniform sampler2D uDye,uGoal,uSoft,uSeal; uniform float crisp,floorY,sealK; uniform vec4 seal; uniform vec3 paper;
    void main(){ vec2 p=vUv*vec2(asp,1.);
      float fib=fbm(p*vec2(9.,34.)+fbm(p*14.)*5.)*.6+fbm(p*vec2(70.,16.)+fbm(p*11.)*4.)*.4, grain=fbm(p*260.);
      vec2 w=(vec2(fbm(p*48.),fbm(p*48.+7.))-.5)*.011*(.35+grain);
      float q=texture2D(uDye,vUv+w/vec2(asp,1.)*.8).x;
      vec2 e=px*1.5; float gx=texture2D(uDye,vUv+vec2(e.x,0)).x-texture2D(uDye,vUv-vec2(e.x,0)).x, gy=texture2D(uDye,vUv+vec2(0,e.y)).x-texture2D(uDye,vUv-vec2(0,e.y)).x;
      float edge=clamp(length(vec2(gx,gy))*1.3,0.,.5);
      float g=texture2D(uGoal,vUv+w*.25/vec2(asp,1.)).x;
      // 干笔飞白：顺着笔画方向漏一点纸
      vec2 o=vec2(.055/asp,.055); float hor=texture2D(uSoft,vUv+vec2(o.x,0)).x+texture2D(uSoft,vUv-vec2(o.x,0)).x, ver=texture2D(uSoft,vUv+vec2(0,o.y)).x+texture2D(uSoft,vUv-vec2(0,o.y)).x;
      float streak=mix(fbm(p*vec2(120.,13.)+fbm(p*5.)*4.+11.),fbm(p*vec2(13.,120.)+fbm(p*5.)*4.+11.),smoothstep(-.25,.25,hor-ver));
      float dry=smoothstep(.54,.68,streak)*smoothstep(.42,.66,fbm(p*3.2+5.));
      // 墨有浓淡：大片的水痕、边上积墨、笔画外一圈洇开的淡墨
      float tone=smoothstep(.22,.74,fbm(p*3.4+fbm(p*7.)*1.6)), body=smoothstep(.3,.6,g-.35*(fbm(p*90.)-.5));
      float rim=body*(1.-smoothstep(.62,.98,texture2D(uSoft,vUv).x));
      float word=body*(1.-dry*.7)*(1.12+1.05*tone+rim*.4);
      float bleed=smoothstep(.02,.5,texture2D(uSoft,vUv+w*2.2/vec2(asp,1.)).x)*(.05+.22*fbm(p*9.+2.));
      float d=mix(q+edge*q, max(word,max(bleed,q*.55)), crisp);
      d*=smoothstep(floorY-.03,floorY+.12,vUv.y)*(.86+.28*fib);
      vec3 pap=paper*(1.-.055*(fib-.45)-.02*(grain-.5));
      vec3 c=pap*exp(-d*vec3(2.05,2.02,1.92));
      vec2 s=(vUv-seal.xy)*vec2(asp,1.)/(seal.z*mix(1.7,1.,sealK));
      if(abs(s.x)<.5&&abs(s.y)<.5&&sealK>0.){ float m=texture2D(uSeal,s+.5).x*smoothstep(.2,.38,fbm(p*70.)+.1*grain)*sealK; c=mix(c,vec3(.60,.035,.02)*(.9+.2*fib),m*.96); }
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
};

export default function ink({ renderer, sound, small }) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const G = { asp: { value: 1 }, uVel: { value: null } };
  const mats = Object.fromEntries(Object.entries(P).map(([k, f]) => {
    const u = { ...G, px: { value: new THREE.Vector2() } };
    for (const m of f.matchAll(/uniform (sampler2D|float|vec4|vec3) ([\w,\s]+);/g)) for (const name of m[2].split(',').map((s) => s.trim())) u[name] ??= { value: m[1] === 'vec4' ? new THREE.Vector4() : m[1] === 'vec3' ? new THREE.Vector3() : m[1] === 'float' ? 0 : null };
    return [k, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: f, depthTest: false, depthWrite: false })];
  }));
  const rt = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const pair = (w, h) => ({ a: rt(w, h), b: rt(w, h), swap() { [this.a, this.b] = [this.b, this.a]; } });
  let vel, prs, dye, curl, div, v = null, goal = blank(), soft = blank(), shown = null, now = 0;
  const seal = sealTexture(), paper = new THREE.Color('#f4f3ef');

  function blank() { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; }
  function run(name, out, set = {}) {
    const m = mats[name];
    for (const k in set) m.uniforms[k].value = set[k];
    if (out) m.uniforms.px.value.set(1 / out.width, 1 / out.height);
    quad.material = m;
    renderer.setRenderTarget(out);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
  }

  function sealTexture() {
    const c = document.createElement('canvas'), S = 384;
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#fff'; g.beginPath(); g.roundRect(10, 10, S - 20, S - 20, 34); g.fill();
    g.strokeStyle = '#000'; g.lineWidth = 7; g.beginPath(); g.roundRect(30, 30, S - 60, S - 60, 20); g.stroke();
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '205px Brush, STKaiti, KaiTi, serif';
    // 印文从右往左读
    g.save(); g.translate(S * 0.69, S / 2); g.scale(0.82, 1.4); g.fillText('偶', 0, 6); g.restore();
    g.save(); g.translate(S * 0.31, S / 2); g.scale(0.82, 1.4); g.fillText('得', 0, 6); g.restore();
    const t = new THREE.CanvasTexture(c);
    t.generateMipmaps = true;
    return t;
  }

  /** 把字写成一张和画面同比例的灰度图 */
  function write(n) {
    const S = small ? 1400 : 1800, W = v.w >= v.h ? S : Math.round(S * v.w / v.h), H = v.w >= v.h ? Math.round(S * v.h / v.w) : S;
    const k = W / v.w, free = { w: v.w * k, h: (v.h - v.top - v.bottom) * k }, cy = (v.top + (v.h - v.top - v.bottom) / 2) * k;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d'), chars = [...hanzi(n)], down = free.h > free.w * 1.05 && chars.length > 1;
    const m = chars.length, size = down ? Math.min(free.w * 0.62, (free.h * 0.94) / m / 0.92) : Math.min(free.h * 0.86, (free.w * 0.84) / m / 0.9);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${size}px Brush, STKaiti, KaiTi, serif`;
    chars.forEach((ch, i) => {
      const o = (i - (m - 1) / 2) * size * (down ? 0.92 : 0.9);
      g.save();
      g.translate(W / 2 + (down ? (i % 2 ? 0.03 : -0.02) * size : o), cy + (down ? o : (i % 2 ? 0.025 : -0.02) * size));
      g.rotate((((n * 7 + i * 13) % 9) - 4) * 0.008);
      g.fillText(ch, 0, 0);
      g.restore();
    });
    goal.dispose();
    goal = new THREE.CanvasTexture(c);
    goal.generateMipmaps = false;
    goal.minFilter = THREE.LinearFilter;
    // 一份糊掉的小图：算笔画边缘的积墨和洇墨
    const b = document.createElement('canvas'), z = 4;
    b.width = Math.round(W / z); b.height = Math.round(H / z);
    const bg = b.getContext('2d');
    for (const r of [0.012, 0.022, 0.034]) for (let i = 0; i < 12; i++) {
      bg.globalAlpha = 1 / (i + 1 + (r > 0.012 ? 12 : 0) + (r > 0.022 ? 12 : 0));
      bg.drawImage(c, Math.cos(i * 0.5236) * r * size / z, Math.sin(i * 0.5236) * r * size / z, b.width, b.height);
    }
    soft.dispose();
    soft = new THREE.CanvasTexture(b);
    soft.generateMipmaps = false;
    soft.minFilter = THREE.LinearFilter;
    // 印章落在最后一个字的右下
    const s = clamp(size * 0.24, 44 * k, 110 * k);
    const sx = down ? W / 2 + size * 0.5 + s * 0.35 : W / 2 + (m / 2) * size * 0.9 + s * 0.42, sy = down ? cy + ((m - 1) / 2) * size * 0.92 + size * 0.28 : cy + size * 0.33;
    mats.show.uniforms.seal.value.set(clamp(sx, 0, W - s * 0.8) / W, 1 - sy / H, s / H, 0);
  }

  const tl = new Timeline(), END = 4.4;
  let drops = [], settled = false;
  function splash(d) {
    const drop = new THREE.Vector4(d.x, d.y, d.r, d.spin);
    run('splatV', vel.b, { uVel: vel.a.texture, drop, amp: d.push, seed: d.seed }); vel.swap();
    run('splatD', dye.b, { uDye: dye.a.texture, uVel: vel.a.texture, drop: new THREE.Vector4(d.x, d.y, d.r * 0.52, 0), amp: d.ink, seed: d.seed }); dye.swap();
    sound.drop(d.r * 6);
  }

  function step(dt, t) {
    const calm = span(t, 1.9, 2.9);
    run('curl', curl, { uVel: vel.a.texture });
    run('force', vel.b, { uVel: vel.a.texture, uCurl: curl.texture, dt, conf: 5 * (1 - calm), stir: tl.running ? 1.5 * (1 - calm) : 0, time: now }); vel.swap();
    run('div', div, { uVel: vel.a.texture });
    for (let i = 0; i < 14; i++) { run('press', prs.b, { uP: prs.a.texture, uDiv: div.texture }); prs.swap(); }
    run('grad', vel.b, { uVel: vel.a.texture, uP: prs.a.texture }); vel.swap();
    run('moveV', vel.b, { uVel: vel.a.texture, dt, keep: Math.exp(-dt * (0.7 + calm * 5)) }); vel.swap();
    run('moveD', dye.b, { uVel: vel.a.texture, uDye: dye.a.texture, uGoal: goal, dt, keep: Math.exp(-dt * (0.12 + calm * 1.1)), pull: 7, form: span(t, 1.8, 3.4) * 1.1 }); dye.swap();
  }

  return {
    resize(nv) {
      v = nv;
      G.asp.value = v.w / v.h;
      const dims = (short) => (v.w < v.h ? [short, Math.round(short * v.h / v.w)] : [Math.round(short * v.w / v.h), short]);
      for (const t of [vel, prs, dye]) { t?.a.dispose(); t?.b.dispose(); }
      curl?.dispose(); div?.dispose();
      const s = dims(small ? 112 : 144), d = dims(small ? 420 : 640);
      vel = pair(...s); prs = pair(...s); curl = rt(...s); div = rt(...s); dye = pair(...d);
      const col = new THREE.Color(), alpha = renderer.getClearAlpha();
      renderer.getClearColor(col);
      renderer.setClearColor(0, 1);
      for (const t of [vel.a, vel.b, prs.a, prs.b, dye.a, dye.b, curl, div]) { renderer.setRenderTarget(t); renderer.clear(); }
      renderer.setRenderTarget(null);
      renderer.setClearColor(col, alpha);
      if (shown) { write(shown[0]); if (tl.running) tl.finish(); }
    },
    show(values) { shown = values; write(values[0]); drops = []; tl.t = tl.end = END; },
    draw(values) {
      const cx = 0.5, cy = 0.5 + (v.bottom - v.top) / 2 / v.h, fh = (v.h - v.top - v.bottom) / v.h;
      // 把已经写好的字还给水，让它先化开
      if (shown) { run('moveD', dye.b, { uVel: vel.a.texture, uDye: dye.a.texture, uGoal: goal, dt: 1, keep: 1, pull: 1, form: 9 }); dye.swap(); }
      shown = values;
      write(values[0]);
      drops = Array.from({ length: 7 }, (_, i) => ({ at: 0.08 + i * 0.2 + Math.random() * 0.08, x: cx + (Math.random() - 0.5) * (i ? 0.72 : 0.1), y: cy + (Math.random() - 0.5) * fh * (i ? 0.7 : 0.15), r: (0.1 + Math.random() * 0.12) * (i ? 1 : 1.5), push: 0.75 + Math.random() * 0.75, spin: (Math.random() - 0.5) * 1.3, ink: 0.8 + Math.random() * 0.9, seed: Math.random() * 60 }));
      return tl.start(END, [...drops.map((d) => [d.at, () => splash(d)]), [3.72, () => sound.stamp()], [3.85, () => sound.chime(values[0])]]);
    },
    skip: () => tl.finish(),
    set rate(r) { tl.rate = r; },
    pointer() {},
    /** 静止时不必每帧重画 */
    get idle() { return !tl.running && settled; },
    update(dt, time) {
      now = time;
      settled = !tl.running;
      tl.tick(dt);
      if (tl.running) step(Math.min(dt, 1 / 40), tl.t);
    },
    render() {
      const t = tl.t, hadWord = shown;
      run('show', null, {
        uDye: dye.a.texture, uVel: vel.a.texture, uGoal: goal, uSoft: soft, uSeal: seal, paper,
        crisp: hadWord ? (tl.running ? ease.io(span(t, 3.0, 3.9)) : 1) : 0,
        floorY: v.bottom / v.h, sealK: hadWord ? (tl.running ? ease.in(span(t, 3.55, 3.75)) : 1) : 0, px: new THREE.Vector2(1 / dye.a.width, 1 / dye.a.height),
      });
    },
    get shown() { return shown; },
  };
}

