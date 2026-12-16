import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LANGS } from './languages.js';
import { analyse } from './depth.js';

// ---- tweak these ----
// open http://localhost:5173/  (Rapunzel)   or   http://localhost:5173/?img=girl  (your portrait)
const PRESETS = {
  rapunzel: { src: '/rapunzel.jpeg', target: 35000, focus: [0.45, 0.38] },   // focus = face position (u,v) for the zoom-in
  girl:     { src: '/girl.jpeg',     target: 30000, focus: [0.62, 0.42] },
};
const P = PRESETS[new URLSearchParams(location.search).get('img')] || PRESETS.rapunzel;
const WIDTH = 10;             // world width of the portrait
const DEPTH = 3.6;            // how strongly the face pops out in 3D
const CUTOFF = 0.3;           // drop background points below this depth (AI mode only)
const BUILD_SECONDS = 6;      // time for words to fly in
const INTRO_SECONDS = 9;      // zoom-in then pull-back duration
// ---------------------

const CW = 1024, CH = 128, GX = 4, GY = 16;   // 4096x2048 text atlas = crisp words

function makeAtlas() {
  const c = document.createElement('canvas');
  c.width = CW * GX; c.height = CH * GY;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 76px "Noto Sans","Segoe UI","Nirmala UI","Arial Unicode MS",sans-serif`;
  LANGS.forEach(([, t], i) => g.fillText(t, (i % GX) * CW + CW / 2, Math.floor(i / GX) * CH + CH / 2, CW - 24));
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 16;
  return tex;
}

const VERT = `
attribute vec3 aStart; attribute vec3 aTarget; attribute vec3 aColor; attribute vec2 aCell; attribute float aRand;
uniform float uP; uniform float uTime; uniform float uSize; uniform float uBack;
varying vec2 vUv; varying vec3 vCol;
void main(){
  float t = clamp((uP - aRand * 0.4) / 0.6, 0., 1.);
  t = t * t * (3. - 2. * t);
  vec3 p = mix(aStart, aTarget, t);
  p.xy += (1. - t) * vec2(sin(uTime * 2. + aRand * 40.), cos(uTime * 1.7 + aRand * 30.)) * 0.3;
  p.z += sin(uTime * 1.2 + aTarget.x * 2. + aTarget.y * 2.) * 0.02 * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vec2 q = position.xy; if (uBack > .5) q.x *= 0.25;      // backing tile is square
  mv.xy += q * uSize * mix(2.5, 1., t);                    // billboard: always faces the camera
  mv.z -= uBack * 0.08;
  gl_Position = projectionMatrix * mv;
  vUv = (aCell + uv) / vec2(${GX}., ${GY}.);
  vCol = aColor;
}`;
const FRAG = `
uniform sampler2D uMap; uniform float uBack; varying vec2 vUv; varying vec3 vCol;
void main(){
  if (uBack > .5) { gl_FragColor = vec4(vCol * 0.42, 1.); return; }   // dim solid colour under the words
  if (texture2D(uMap, vUv).a < 0.3) discard;
  gl_FragColor = vec4(min(vCol * 1.15, 1.), 1.);
}`;

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const ease = (t) => t * t * (3 - 2 * t);

export async function start(el, { onStatus, onReady, onCount }) {
  onStatus('Loading portrait…');
  const img = await load(P.src);
  const { colorAt, depthAt, ml } = await analyse(img, onStatus, P.focus);
  onStatus('Placing words…');
  const aspect = img.naturalHeight / img.naturalWidth;
  const sample = (cols, out) => {
    const rows = Math.round(cols * aspect), cell = WIDTH / cols;
    let kept = 0;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const u = (x + 0.5) / cols, v = (y + 0.5) / rows, d = depthAt(u, v);
      if (ml && d < CUTOFF) continue;
      kept++;
      if (out) {
        out.T.push((u - 0.5) * WIDTH + (Math.random() - 0.5) * cell * 0.7, (0.5 - v) * WIDTH * aspect + (Math.random() - 0.5) * cell * 0.7, (d - 0.4) * DEPTH);
        out.C.push(...colorAt(u, v));
      }
    }
    return kept;
  };
  const probe = sample(240, null);                                  // how much of the photo survives the cutoff
  const COLS = Math.round(240 * Math.sqrt(P.target / Math.max(1, probe)));
  const T = [], C = [];
  sample(COLS, { T, C });
  const rows = Math.round(COLS * aspect), H = WIDTH * aspect, cell = WIDTH / COLS;
  const n = T.length / 3;
  const S = new Float32Array(n * 3), cells = new Float32Array(n * 2), R = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const r = 12 + Math.random() * 12, th = Math.random() * 6.283, ph = Math.acos(2 * Math.random() - 1);
    S.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph)], k * 3);
    const li = Math.floor(Math.random() * LANGS.length);
    cells.set([li % GX, GY - 1 - Math.floor(li / GX)], k * 2);
    R[k] = Math.random();
  }

  const geo = new THREE.InstancedBufferGeometry();
  const base = new THREE.PlaneGeometry(4, 1);
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  geo.instanceCount = n;
  const add = (name, arr, size) => geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(arr), size));
  add('aStart', S, 3); add('aTarget', T, 3); add('aColor', C, 3); add('aCell', cells, 2); add('aRand', R, 1);

  const uniforms = { uP: { value: 0 }, uTime: { value: 0 }, uSize: { value: cell * 1.3 }, uBack: { value: 0 }, uMap: { value: makeAtlas() } };
  const mk = (u) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG })); m.frustumCulled = false; return m; };
  const mesh = mk(uniforms);                                           // the words
  const backing = mk({ ...uniforms, uBack: { value: 1 } });            // dim colour tiles behind them

  const scene = new THREE.Scene();
  scene.add(backing, mesh);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x050205);
  el.appendChild(renderer.domElement);
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true; controls.enabled = false;
  controls.minAzimuthAngle = -0.9; controls.maxAzimuthAngle = 0.9;
  controls.minPolarAngle = 1.0; controls.maxPolarAngle = 2.1;
  const resize = () => { renderer.setSize(el.clientWidth, el.clientHeight); cam.aspect = el.clientWidth / el.clientHeight; cam.updateProjectionMatrix(); };
  resize(); addEventListener('resize', resize);

  const fx = (P.focus[0] - 0.5) * WIDTH, fy = (0.5 - P.focus[1]) * H;
  const face = new THREE.Vector3(fx, fy, 0), faceCam = new THREE.Vector3(fx, fy, 2.4);
  const farCam = new THREE.Vector3(0, 0, Math.max(14, H * 1.55));
  let t0 = performance.now(), raf;
  onReady(n);
  onStatus(ml ? 'AI depth ✓ — drag to rotate, scroll to zoom' : 'approximate depth — drag to rotate');

  const loop = (now) => {
    farCam.z = Math.max(14, H * 1.55, 13.3 / cam.aspect);
    raf = requestAnimationFrame(loop);
    const t = (now - t0) / 1000;
    uniforms.uTime.value = t;
    const p = Math.min(1, t / BUILD_SECONDS);
    uniforms.uP.value = p;
    onCount(Math.floor(ease(p) * n), Math.floor(ease(p) * LANGS.length));
    if (t < INTRO_SECONDS) {                       // zoom into the words, then pull back
      const k = ease(Math.max(0, (t - 2) / (INTRO_SECONDS - 2)));
      cam.position.lerpVectors(faceCam, farCam, k);
      controls.target.lerpVectors(face, new THREE.Vector3(), k);
      cam.lookAt(controls.target);
    } else if (!controls.enabled) { controls.enabled = true; }
    controls.update();
    renderer.render(scene, cam);
  };
  raf = requestAnimationFrame(loop);

  return {
    replay() { t0 = performance.now(); controls.enabled = false; },
    dispose() { cancelAnimationFrame(raf); removeEventListener('resize', resize); renderer.dispose(); renderer.domElement.remove(); },
  };
}
