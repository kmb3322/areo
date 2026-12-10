// Self-hosted Wii U 3D Mii renderer powered by FFL.js (WASM + Three.js FFLShaderMaterial).
// Runs 100% in the user's browser using a single shared offscreen WebGLRenderer (0% server CPU/RAM).
import * as THREE from '../vendor/three.module.min.js';
import { FFL, CharModel, FFLCharModelDescDefault } from '../vendor/ffl/ffl.js';
import FFLShaderMaterial from '../vendor/ffl/materials/FFLShaderMaterial.js';

// FFLShaderMaterial works exclusively in sRGB; disable Three.js r160 linear color management
// so skin, hair, and Wii U shading match official Wii U hardware instead of dark crushed gamma.
if (THREE.ColorManagement) THREE.ColorManagement.enabled = false;

const FFL_BASE = new URL('../vendor/ffl/', import.meta.url).href;
const RENDER_SIZE = 160;

// Map Aero's Mii editor indices to official 46-byte Mii Studio (AFL/FFL) part IDs.
const HAIR_COLORS = [8, 1, 2, 3, 5, 4, 6, 7];
const HEAD_TYPES = [0, 1, 2, 3];
const HAIR_TYPES = [33, 55, 62, 44, 71, 28, 36, 48];
const EYE_TYPES = [2, 4, 0, 17, 12];
const BROW_TYPES = [6, 0, 11];
const NOSE_TYPES = [1, 0, 2];
const MOUTH_TYPES = [22, 24, 19, 23, 12];

function buildStudioBytes(cfg) {
  const skin = Math.abs(cfg.skin | 0) % 6;
  const hairCol = HAIR_COLORS[Math.abs(cfg.hairColor | 0) % HAIR_COLORS.length];
  const shirt = Math.abs(cfg.shirt | 0) % 12;
  const head = HEAD_TYPES[Math.abs(cfg.head | 0) % HEAD_TYPES.length];
  const hair = HAIR_TYPES[Math.abs(cfg.hair | 0) % HAIR_TYPES.length];
  const eye = EYE_TYPES[Math.abs(cfg.eye | 0) % EYE_TYPES.length];
  const brow = BROW_TYPES[Math.abs(cfg.brow | 0) % BROW_TYPES.length];
  const nose = NOSE_TYPES[Math.abs(cfg.nose | 0) % NOSE_TYPES.length];
  const mouth = MOUTH_TYPES[Math.abs(cfg.mouth | 0) % MOUTH_TYPES.length];
  const glasses = cfg.glasses ? 1 : 0;
  const blush = cfg.blush ? 1 : 0;

  return new Uint8Array([
    8,        // 0: facial_hair_color (black)
    0,        // 1: beard_goatee (none)
    64,       // 2: body_weight
    3,        // 3: eye_stretch
    8,        // 4: eye_color (black)
    4,        // 5: eye_rotation
    4,        // 6: eye_size
    eye,      // 7: eye_type
    2,        // 8: eye_horizontal
    12,       // 9: eye_vertical
    3,        // 10: eyebrow_stretch
    hairCol,  // 11: eyebrow_color
    4,        // 12: eyebrow_rotation (friendly neutral)
    4,        // 13: eyebrow_size
    brow,     // 14: eyebrow_type
    2,        // 15: eyebrow_horizontal
    10,       // 16: eyebrow_vertical
    skin,     // 17: face_color
    blush,    // 18: face_makeup (1 = rosy cheeks)
    head,     // 19: face_type
    0,        // 20: face_wrinkles
    shirt,    // 21: favorite_color
    0,        // 22: gender
    8,        // 23: glasses_color
    4,        // 24: glasses_size
    glasses,  // 25: glasses_type
    10,       // 26: glasses_vertical
    hairCol,  // 27: hair_color
    0,        // 28: hair_flip
    hair,     // 29: hair_type
    64,       // 30: body_height
    4,        // 31: mole_size
    0,        // 32: mole_enable
    2,        // 33: mole_horizontal
    20,       // 34: mole_vertical
    3,        // 35: mouth_stretch
    19,       // 36: mouth_color
    4,        // 37: mouth_size
    mouth,    // 38: mouth_type
    13,       // 39: mouth_vertical
    4,        // 40: beard_size
    0,        // 41: beard_mustache
    10,       // 42: beard_vertical
    4,        // 43: nose_size
    nose,     // 44: nose_type
    9,        // 45: nose_vertical
  ]);
}

function configKey(cfg) {
  return [
    cfg.skin | 0, cfg.hairColor | 0, cfg.shirt | 0, cfg.head | 0,
    cfg.hair | 0, cfg.eye | 0, cfg.brow | 0, cfg.nose | 0, cfg.mouth | 0,
    cfg.glasses ? 1 : 0, cfg.blush ? 1 : 0,
  ].join(',');
}

function loadEmscriptenScript() {
  if (typeof globalThis.ModuleFFL === 'function') return Promise.resolve(globalThis.ModuleFFL);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-ffl-emscripten]');
    if (existing) {
      existing.addEventListener('load', () => resolve(globalThis.ModuleFFL), { once: true });
      existing.addEventListener('error', reject, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = FFL_BASE + 'ffl-emscripten.cjs';
    script.dataset.fflEmscripten = '1';
    script.onload = () => {
      if (typeof globalThis.ModuleFFL === 'function') resolve(globalThis.ModuleFFL);
      else reject(new Error('ModuleFFL not found after loading ffl-emscripten.cjs'));
    };
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

let enginePromise = null;
const headCache = new Map();
let renderQueue = Promise.resolve();

async function initEngine() {
  const [ModuleFFLFactory, resResp] = await Promise.all([
    loadEmscriptenScript(),
    fetch(FFL_BASE + 'AFLResHigh_2_3.dat'),
  ]);
  if (!resResp.ok) throw new Error(`Failed to fetch AFLResHigh_2_3.dat (${resResp.status})`);
  const resBuf = new Uint8Array(await resResp.arrayBuffer());

  // Provide locateFile so Emscripten always finds ffl-emscripten.wasm under vendor/ffl/.
  const wrappedFactory = (opts = {}) => ModuleFFLFactory({
    ...opts,
    locateFile: (file) => FFL_BASE + file,
  });

  const ffl = await FFL.initWithResource(resBuf, wrappedFactory);

  const canvas = document.createElement('canvas');
  canvas.width = RENDER_SIZE;
  canvas.height = RENDER_SIZE;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power',
  });
  renderer.setSize(RENDER_SIZE, RENDER_SIZE, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  if ('outputColorSpace' in renderer && THREE.LinearSRGBColorSpace) {
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  }
  ffl.setRenderer(renderer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(15, 1, 1, 5000);
  camera.position.set(0, 32, 345);
  camera.lookAt(0, 30, 0);

  return { ffl, renderer, scene, camera, canvas };
}

function getEngine() {
  if (!enginePromise) {
    enginePromise = initEngine().catch(err => {
      enginePromise = null;
      throw err;
    });
  }
  return enginePromise;
}

export function renderMiiHead(cfg, { yaw = 0 } = {}) {
  const yawDeg = Math.round(yaw);
  const key = configKey(cfg) + '@' + yawDeg;
  if (headCache.has(key)) return Promise.resolve(headCache.get(key));

  const task = renderQueue.then(async () => {
    if (headCache.has(key)) return headCache.get(key);
    const { ffl, renderer, scene, camera, canvas } = await getEngine();
    const bytes = buildStudioBytes(cfg);
    const model = new CharModel(ffl, bytes, FFLCharModelDescDefault, FFLShaderMaterial, renderer);
    try {
      model.meshes.rotation.y = (yawDeg * Math.PI) / 180;
      scene.add(model.meshes);
      renderer.clear();
      renderer.render(scene, camera);
      const dataUrl = canvas.toDataURL('image/png');
      if (headCache.size > 200) headCache.delete(headCache.keys().next().value);
      headCache.set(key, dataUrl);
      return dataUrl;
    } finally {
      scene.remove(model.meshes);
      model.dispose();
    }
  });
  renderQueue = task.catch(() => {});
  return task;
}

export function hydrateMiiSVG(container, cfg, opts = {}) {
  if (!container || !cfg) return;
  const key = configKey(cfg) + '@' + Math.round(opts.yaw || 0);
  container.dataset.miiKey = key;
  void renderMiiHead(cfg, opts).then(dataUrl => {
    if (!dataUrl || container.dataset.miiKey !== key) return;
    const headGroup = container.querySelector('.mii-head-layer');
    if (!headGroup) return;
    const ns = 'http://www.w3.org/2000/svg';
    const img = document.createElementNS(ns, 'image');
    img.setAttribute('href', dataUrl);
    img.setAttribute('x', '2');
    img.setAttribute('y', '6');
    img.setAttribute('width', '60');
    img.setAttribute('height', '60');
    img.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    headGroup.replaceChildren(img);
  }).catch(() => {
    // Keep crisp SVG fallback if WebGL is unavailable.
  });
}
