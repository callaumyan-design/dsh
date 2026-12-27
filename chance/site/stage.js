// 3D 机器共用的小工具：镜头取景、环境光、画布贴图，以及 time.js 里的缓动和时间线。
import * as THREE from './vendor/three.js';
export { THREE };

export * from './time.js';

/** 让画面中心落在界面文字以外的空白区域正中，并返回空白区域在距离 1 处能看到的宽高。 */
export function fitView(camera, { w, h, top, bottom }) {
  camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
  camera.updateProjectionMatrix();
  const full = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  return { width: full * camera.aspect, height: full * Math.max(0.3, (h - top - bottom) / h) };
}

/** 用几块柔光板搭一个影棚，做成环境贴图，给光滑材质反射。 */
export function studio(renderer, base, panels) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: base, side: THREE.BackSide })));
  for (const [pos, size, color, power] of panels) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  }
  const gen = new THREE.PMREMGenerator(renderer);
  const tex = gen.fromScene(s, 0.015).texture;
  gen.dispose();
  return tex;
}

export function canvasTexture(w, h, paint, { srgb = true, aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** 平面上的柔和投影：一盏带阴影的主灯加只接收阴影的地面。 */
export function floorAndSun(scene, { shadow, opacity, sun = 0xffffff, power = 3, pos = [-6, 14, 5], area = 12, blur = 6, y = 0 }) {
  const light = new THREE.DirectionalLight(sun, power);
  light.position.set(...pos);
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  Object.assign(light.shadow.camera, { left: -area, right: area, top: area, bottom: -area, near: 1, far: 50 });
  light.shadow.radius = blur;
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = 0.03;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ color: shadow, opacity }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = y;
  floor.receiveShadow = true;
  scene.add(light, light.target, floor);
  return { light, floor };
}
