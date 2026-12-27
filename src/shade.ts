/** Helps to read heights: a tint by height, contact shading and a soft light on everything that faces down. All of it only changes the display, never the model. */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export interface Look { shadow: boolean; tint: boolean; contact: boolean }
export const LOOK: Look = { shadow: true, tint: true, contact: false };

/** Lowest and highest z of all points that face upwards, so that a thick plate does not use up the range of the tint. With `down`, of all points that face downwards. */
export function heightRange(pos: ArrayLike<number>, nor: ArrayLike<number>, down = false): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let i = 2; i < pos.length; i += 3) if (down ? nor[i] < -0.5 : nor[i] > 0.5) { if (pos[i] < lo) lo = pos[i]; if (pos[i] > hi) hi = pos[i]; }
  return lo <= hi ? [lo, hi] : [0, 0];
}

const uv = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
export class Shade {
  private u = {
    range: { value: new THREE.Vector2() }, tint: { value: 0 }, below: { value: new THREE.Vector2() }, tintBelow: { value: 0 }, contact: { value: 0 }, map: { value: null as THREE.Texture | null },
    area: { value: new THREE.Vector2(1, 1) }, reach: { value: 1 }, texel: { value: 1 },
  };
  private heights = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private result = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private above = new THREE.OrthographicCamera();
  private scene = new THREE.Scene();
  private solid = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    uniforms: { top: { value: 1 } }, side: THREE.DoubleSide,
    vertexShader: 'varying float h; uniform float top; void main() { h = position.z / top; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying float h; void main() { gl_FragColor = vec4(h, 0., 0., 1.); }',
  }));
  /** For every point of the height map: how much of the sky is hidden by its surroundings within `reach` */
  private quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, area: this.u.area, reach: this.u.reach, top: { value: 1 } }, vertexShader: uv, depthTest: false, depthWrite: false,
    fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform vec2 area; uniform float reach, top;
      void main() {
        float h = texture2D(map, vUv).r * top, hidden = 0.;
        for (int i = 0; i < 16; i++) {
          float a = 6.2831853 * float(i) / 16., most = 0.; vec2 d = vec2(cos(a), sin(a));
          for (int k = 1; k <= 8; k++) {
            float t = float(k) / 8., r = reach * t * sqrt(t), up = texture2D(map, vUv + d * r / area).r * top - h;
            if (up > 0.) most = max(most, up * up / (up * up + r * r) * (1. - t * t * t));
          }
          hidden += most / 16.;
        }
        gl_FragColor = vec4(1. - hidden, h, 0., 1.);
      }`,
  }));

  constructor(m: THREE.MeshStandardMaterial) {
    this.solid.frustumCulled = false; this.scene.add(this.solid); this.u.map.value = this.result.texture;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { sRange: this.u.range, sTint: this.u.tint, sBelow: this.u.below, sTintBelow: this.u.tintBelow, sContact: this.u.contact, sMap: this.u.map, sArea: this.u.area, sReach: this.u.reach, sTexel: this.u.texel });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sPos, sNor;').replace('#include <begin_vertex>', '#include <begin_vertex>\nsPos = position; sNor = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 sPos, sNor; uniform vec2 sRange, sBelow, sArea; uniform float sTint, sTintBelow, sContact, sReach, sTexel; uniform sampler2D sMap;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        // Seen from below it is the other way around: the lowest areas are the nearest, recesses get darker
        float sDown = smoothstep(.1, .6, -normalize(sNor).z);
        diffuseColor.rgb *= mix(mix(1., mix(.42, 1.18, clamp((sPos.z - sRange.x) / max(sRange.y - sRange.x, 1e-4), 0., 1.)), sTint),
          mix(1., mix(1.12, .45, clamp((sPos.z - sBelow.x) / max(sBelow.y - sBelow.x, 1e-4), 0., 1.)), sTintBelow), sDown);`)
        .replace('#include <opaque_fragment>', `if (sContact > 0. && sNor.z > -.3) {
          // Walls look at the floor in front of them; the higher above it, the less is hidden
          vec3 n = normalize(sNor); vec2 q = texture2D(sMap, (sPos.xy + n.xy * sTexel * 1.5) / sArea + .5).rg; float up = sPos.z - q.g;
          float open = mix(q.r, 1., clamp(up / sReach, 0., 1.)); // under an overhang it gets darker with depth
          outgoingLight *= mix(1., open * mix(1., .6, smoothstep(.0, 1., (-up - sTexel) / sReach)), sContact);
        }
        // Soft light from below at an angle, so that slopes stand out. It does not reach anything that faces up
        outgoingLight += diffuseColor.rgb * sDown * (.14 + .4 * max(dot(normalize(sNor), vec3(.55, -.4, -.73)), 0.));
        #include <opaque_fragment>`);
    };
  }
  set(look: Look, size: [number, number, number], g: THREE.BufferGeometry, r: THREE.WebGLRenderer) {
    const [x, y, z] = size, big = Math.max(x, y), pos = g.getAttribute('position'), [lo, hi] = pos ? heightRange(pos.array, g.getAttribute('normal').array) : [0, 0];
    this.u.range.value.set(lo, hi);
    // Hardly any difference in height should not turn into strong contrast
    this.u.tint.value = look.tint ? Math.min(1, (hi - lo) / (big * 0.02)) : 0;
    const [lo2, hi2] = pos ? heightRange(pos.array, g.getAttribute('normal').array, true) : [0, 0];
    this.u.below.value.set(lo2, hi2); this.u.tintBelow.value = look.tint ? Math.min(1, (hi2 - lo2) / (big * 0.02)) : 0;
    this.u.contact.value = look.contact && pos ? 0.9 : 0; if (!this.u.contact.value) return;
    const px = Math.min(1536, r.capabilities.maxTextureSize), pad = 1.04, w = Math.max(8, Math.round((px * x) / big)), h = Math.max(8, Math.round((px * y) / big)), old = r.getRenderTarget(), c = new THREE.Color(), a = r.getClearAlpha(); r.getClearColor(c);
    this.u.area.value.set(x * pad, y * pad); this.u.texel.value = (big * pad) / px; this.u.reach.value = Math.min(Math.max((hi - lo) * 0.7, big * 0.012), big * 0.05);
    this.heights.setSize(w, h); this.result.setSize(w, h);
    Object.assign(this.above, { left: (-x * pad) / 2, right: (x * pad) / 2, bottom: (-y * pad) / 2, top: (y * pad) / 2, near: 0, far: z + 2 }); this.above.position.set(0, 0, z + 1); this.above.updateProjectionMatrix();
    this.solid.geometry = g; this.solid.material.uniforms.top.value = z;
    r.setClearColor(0, 1); r.setRenderTarget(this.heights); r.clear(); r.render(this.scene, this.above);
    const q = (this.quad.material as THREE.ShaderMaterial).uniforms; q.map.value = this.heights.texture; q.top.value = z;
    r.setRenderTarget(this.result); this.quad.render(r); r.setRenderTarget(old); r.setClearColor(c, a);
  }
}
