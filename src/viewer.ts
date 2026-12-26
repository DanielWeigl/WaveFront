import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { MeshData } from './geometry';

const css = (n: string) => {
  const d = document.createElement('i'); d.style.color = `var(${n})`; document.body.append(d);
  const c = getComputedStyle(d).color; d.remove(); return new THREE.Color(c);
};
const AX = [['X', '#d8362a'], ['Y', '#2f9a3f'], ['Z', '#2f66e0']] as const;

export class Viewer {
  private r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(32, 1, 1, 20000);
  private ctl: OrbitControls;
  private mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#cf9355', roughness: 0.62 }));
  private ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#3d6bff', transparent: true, opacity: 0.3, depthWrite: false }));
  private deco = new THREE.Group();
  private size: [number, number, number] = [100, 100, 20];
  private queued = false;
  private shown: { mesh?: MeshData | null; ghost?: MeshData | null } = {};

  constructor(private el: HTMLElement, private free: () => { l: number; r: number; t: number; b: number }) {
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    el.append(this.r.domElement);
    this.cam.up.set(0, 0, 1);
    const sun = new THREE.DirectionalLight('#fff3e0', 3.6), fill = new THREE.DirectionalLight('#ffeedd', 1.5);
    sun.position.set(-0.9, 0.7, 0.75); fill.position.set(0.35, -1, 0.3);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#6b5a4a', 1.1), sun, fill, this.mesh, this.ghost, this.deco);
    this.ctl = new OrbitControls(this.cam, this.r.domElement);
    this.ctl.addEventListener('change', () => this.draw());
    new ResizeObserver(() => this.resize()).observe(el);
    matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => this.setSize(this.size));
    new MutationObserver(() => this.setSize(this.size)).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  }
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.r.setSize(w, h); const f = this.free();
    this.cam.aspect = w / h;
    // Modell in der freien Fläche zwischen den Leisten zentrieren
    this.cam.setViewOffset(w, h, (f.r - f.l) / 2, (f.b - f.t) / 2, w, h);
    this.draw();
  }
  draw() {
    if (this.queued) return; this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.r.render(this.scene, this.cam); });
  }
  set(which: 'mesh' | 'ghost', m: MeshData | null, cls?: Uint8Array) {
    if (this.shown[which] === m) return; this.shown[which] = m;
    const g = new THREE.BufferGeometry();
    if (m) { g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); }
    if (m && cls) {
      const pal = [new THREE.Color('#cf9355'), css('--narrow'), css('--hidden')], c = new Float32Array(cls.length * 3);
      cls.forEach((k, i) => pal[k].toArray(c, i * 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (which === 'mesh') { const q = this.mesh.material; if (q.vertexColors !== !!cls) { q.vertexColors = !!cls; q.color.set(cls ? '#ffffff' : '#cf9355'); q.needsUpdate = true; } }
    this[which].geometry.dispose(); this[which].geometry = g; this[which].visible = !!m; this.draw();
  }
  setSize(s: [number, number, number]) {
    this.size = [...s];
    this.deco.traverse((o: any) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); this.deco.clear();
    const [x, y, z] = s, m = Math.max(...s);
    const step = [1, 2, 5, 10, 20, 50, 100, 200].find((q) => m / q <= 22) ?? 500, n = Math.ceil((m * 0.75) / step) * 2;
    const c = css('--grid'), grid = new THREE.GridHelper(n * step, n, c, c); grid.rotation.x = Math.PI / 2; grid.position.z = -0.02 * m;
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(x, y, z)), new THREE.LineBasicMaterial({ color: css('--box'), transparent: true, opacity: 0.7 }));
    box.position.z = z / 2; this.deco.add(grid, box);
    const g = m * 0.045, o = new THREE.Vector3(-x / 2 - g, -y / 2 - g, 0);
    AX.forEach(([name, col], i) => {
      const dir = new THREE.Vector3().setComponent(i, 1), len = Math.max(s[i], m * 0.12) + g;
      this.deco.add(new THREE.ArrowHelper(dir, o, len, col, m * 0.03, m * 0.014));
      const t = label(`${name} ${+s[i].toFixed(1)}`, col, m * 0.05); t.position.copy(o).addScaledVector(dir, i === 2 ? len + g * 0.7 : len / 2);
      if (i === 0) t.position.y -= g * 0.8; if (i === 1) t.position.x -= g * 1.3;
      this.deco.add(t);
    });
    this.draw();
  }
  look(v: 'frei' | 'oben' | 'vorne' | 'seite') {
    const d = { frei: [-0.5, -0.95, 0.95], oben: [0, -0.0001, 1], vorne: [0, -1, 0], seite: [1, 0, 0] }[v] as [number, number, number];
    const f = this.free(), w = Math.max(this.el.clientWidth - f.l - f.r, 100), h = Math.max(this.el.clientHeight - f.t - f.b, 100);
    const half = Math.tan((this.cam.fov * Math.PI) / 360), H = this.el.clientHeight || 1;
    const rad = Math.hypot(...this.size) / 2, dist = (rad * 1.12) / half / Math.min(w / H, h / H);
    this.ctl.target.set(0, 0, this.size[2] / 2);
    this.cam.position.set(...d).normalize().multiplyScalar(dist).add(this.ctl.target);
    this.cam.near = dist / 100; this.cam.far = dist * 20; this.cam.updateProjectionMatrix(); this.ctl.update(); this.draw();
  }
}
function label(text: string, color: string, h: number) {
  const c = document.createElement('canvas'), k = c.getContext('2d')!, font = '600 44px "Instrument Sans Variable",sans-serif';
  k.font = font; c.width = Math.ceil(k.measureText(text).width) + 12; c.height = 60;
  k.font = font; k.fillStyle = color; k.textBaseline = 'middle'; k.fillText(text, 6, 31);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false })); s.scale.set((h * c.width) / c.height, h, 1); return s;
}
