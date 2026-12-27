// 掷骰子的物理：先把整段滚动在后台算完、记下每一帧，再拿去播放。
// 这样落地后哪一面朝上是已知的，画面里只要把数字贴到对的面上。
import * as CANNON from './vendor/cannon-es.js';
import { SOLIDS } from './solids.js';

export const STEP = 1 / 120;

function shapeOf(sides) {
  if (sides === 6) { const h = -SOLIDS[6].verts[0][0]; return new CANNON.Box(new CANNON.Vec3(h, h, h)); }
  const s = SOLIDS[sides];
  return new CANNON.ConvexPolyhedron({ vertices: s.verts.map((v) => new CANNON.Vec3(...v)), faces: s.faces.map((f) => [...f.idx]) });
}

/** 桌面像个浅托盘：边上微微翘起，骰子会滚回中间；挨得太近的会互相滑开，
 *  这样就不会叠着、靠着停下来。力只在需要时加，滚动的样子不受影响。 */
const APART = { 6: 2.1, 10: 2.25, 20: 2.45 };
function steer(bodies, sides, x, z) {
  const push = (b, ax, az) => { b.wakeUp(); b.velocity.x += ax * STEP; b.velocity.z += az * STEP; };
  bodies.forEach((b, i) => {
    const p = b.position;
    if (Math.abs(p.x) > x) push(b, -Math.sign(p.x) * 34, 0);
    if (Math.abs(p.z) > z) push(b, 0, -Math.sign(p.z) * 34);
    for (let j = i + 1; j < bodies.length; j++) {
      const o = bodies[j], dx = o.position.x - p.x, dz = o.position.z - p.z, d = Math.hypot(dx, dz), k = d / APART[sides];
      if (k >= 1) continue;
      const a = d > 0.05 ? Math.atan2(dz, dx) : i * 2.4, f = 20 + 46 * (1 - k);
      push(b, -Math.cos(a) * f, -Math.sin(a) * f);
      push(o, Math.cos(a) * f, Math.sin(a) * f);
    }
  });
}

function attempt(sides, n, { x, z }, rand) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -52, 0) });
  world.allowSleep = true;
  world.solver.iterations = 16;
  world.defaultContactMaterial.friction = 0.28;
  world.defaultContactMaterial.restitution = 0.42;
  // 骰子之间要滑一些，才不容易叠在一起
  const skin = new CANNON.Material(), felt = new CANNON.Material();
  world.addContactMaterial(new CANNON.ContactMaterial(skin, skin, { friction: 0.01, restitution: 0.5 }));
  world.addContactMaterial(new CANNON.ContactMaterial(skin, felt, { friction: 0.28, restitution: 0.42 }));
  const plane = (px, py, pz, ax, ay) => {
    const b = new CANNON.Body({ mass: 0, material: felt, shape: new CANNON.Plane() });
    b.position.set(px, py, pz);
    b.quaternion.setFromEuler(ax, ay, 0);
    world.addBody(b);
  };
  plane(0, 0, 0, -Math.PI / 2, 0);
  plane(-x - 1.5, 0, 0, 0, Math.PI / 2);
  plane(x + 1.5, 0, 0, 0, -Math.PI / 2);
  plane(0, 0, -z - 1.5, 0, 0);
  plane(0, 0, z + 6, 0, Math.PI);

  const r = (a, b) => a + rand() * (b - a);
  const hits = [], per = Math.max(1, Math.min(4, Math.floor(x / 1.3)));
  let step = 0;
  const bodies = Array.from({ length: n }, (_, i) => {
    const b = new CANNON.Body({ mass: 1, material: skin, shape: shapeOf(sides), linearDamping: 0.12, angularDamping: 0.14, sleepSpeedLimit: 0.35, sleepTimeLimit: 0.25 });
    const col = i % per, row = Math.floor(i / per);
    b.position.set((col - (Math.min(per, n) - 1) / 2) * 2.5 + r(-0.1, 0.1), 3.2 + (row % 2) * 2.5, z + 1 + row * 1.4);
    b.quaternion.setFromEuler(r(0, 6.3), r(0, 6.3), r(0, 6.3));
    b.velocity.set(r(-7, 7), r(-3, 3), -r(15, 24) / (1 + n * 0.05));
    b.angularVelocity.set(r(-22, -8), r(-12, 12), r(-14, 14));
    b.addEventListener('collide', (e) => {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 1.2) hits.push({ t: step * STEP, v: Math.min(1, v / 22) });
    });
    world.addBody(b);
    return b;
  });

  const frames = [];
  let still = 0;
  for (; step < 7 / STEP && still < 12; step++) {
    if (step * STEP > 0.55) steer(bodies, sides, x, z);
    world.step(STEP);
    const f = new Float32Array(n * 7);
    bodies.forEach((b, i) => f.set([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], i * 7));
    frames.push(f);
    still = bodies.every((b) => b.sleepState === 2 || (b.velocity.lengthSquared() < 0.01 && b.angularVelocity.lengthSquared() < 0.01)) ? still + 1 : 0;
  }

  // 每颗骰子最朝上的面
  const S = SOLIDS[sides];
  let flat = 1;
  const tops = bodies.map((b) => {
    let best = -2, face = 0;
    S.faces.forEach((f, i) => {
      const w = b.quaternion.vmult(new CANNON.Vec3(...f.n)).y;
      if (w > best) { best = w; face = i; }
    });
    flat = Math.min(flat, best);
    return face;
  });
  const inside = bodies.every((b) => Math.abs(b.position.z) < z + 0.6 && Math.abs(b.position.x) < x + 0.6 && b.position.y < 1.6);
  return { frames, tops, hits, duration: frames.length * STEP, flat, inside, ok: flat > 0.985 && inside && still >= 12 };
}

/** 靠着、叠着或滚出画面的重来，最多花 budget 毫秒；实在不行就用最平的那次
 *  （之后骰子会浮起来排队，斜一点不影响读数）。 */
export function simulate(sides, n, area, budget = 110) {
  const stop = performance.now() + budget;
  let best = null;
  do {
    const r = attempt(sides, n, area, Math.random);
    if (r.ok) return r;
    if (!best || r.flat + r.inside > best.flat + best.inside) best = r;
  } while (performance.now() < stop);
  return best;
}
