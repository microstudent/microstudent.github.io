import * as THREE from './vendor/three.module.min.js';

// =========================================================
// Constants & Tuned Physics
// =========================================================
const BLOCK_HEIGHT = 1.65;
const BLOCK_GAP_MIN = 3.25;
const BLOCK_GAP_MAX = 5.65;
const CHARGE_RATE = 4.95; // world units per second of hold
const MAX_CHARGE_DIST = 8.4;
const MIN_CHARGE_TIME = 0.06;
const PERFECT_RADIUS = 0.34;
const MAX_BLOCKS_KEEP = 11;
const BEST_KEY = 'leaves_jump_jump_best';

// Serene daylight background palettes (cycle every 10 points)
const SKY_PALETTES = [
  { bg: 0xefe9df, hex: '#efe9df' }, // warm linen
  { bg: 0xe3edf0, hex: '#e3edf0' }, // morning mist
  { bg: 0xece5f0, hex: '#ece5f0' }, // soft lavender
  { bg: 0xe4efe8, hex: '#e4efe8' }, // sage breeze
  { bg: 0xf4e8dd, hex: '#f4e8dd' }, // apricot dusk
];

const BLOCK_COLORS = [
  { body: 0x8ec5b5, top: 0xf7f5ef, accent: 0x528f7f }, // sage
  { body: 0x7ea8be, top: 0xf5f8fa, accent: 0x4f788f }, // slate blue
  { body: 0xe5a58d, top: 0xfcf6f2, accent: 0xc26e52 }, // terracotta peach
  { body: 0xd9b86c, top: 0xfcf9f0, accent: 0xb08b36 }, // muted ochre
  { body: 0xa69ec4, top: 0xf7f5fb, accent: 0x756b96 }, // dusty lilac
  { body: 0x99a98f, top: 0xf6f8f4, accent: 0x677a5c }, // olive mist
];

// =========================================================
// Web Audio Synthesizer (zero external assets)
// =========================================================
class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.chargeOsc = null;
    this.chargeGain = null;
  }

  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopCharge();
    return this.muted;
  }

  startCharge() {
    const ctx = this.ensure();
    if (!ctx) return;
    this.stopCharge();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.055, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    this.chargeOsc = osc;
    this.chargeGain = gain;
  }

  updateCharge(ratio) {
    if (!this.chargeOsc || !this.ctx) return;
    const freq = 190 + ratio * 380;
    this.chargeOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.04);
  }

  stopCharge() {
    if (this.chargeGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.chargeGain.gain.cancelScheduledValues(now);
        this.chargeGain.gain.setTargetAtTime(0.0001, now, 0.02);
        this.chargeOsc.stop(now + 0.08);
      } catch (_) {}
    }
    this.chargeOsc = null;
    this.chargeGain = null;
  }

  playJump() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.12);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playLand(isPerfect, combo) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Soft wooden thock
    const thock = ctx.createOscillator();
    const tGain = ctx.createGain();
    thock.type = 'sine';
    thock.frequency.setValueAtTime(160, now);
    thock.frequency.exponentialRampToValueAtTime(75, now + 0.075);
    tGain.gain.setValueAtTime(0.14, now);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    thock.connect(tGain);
    tGain.connect(ctx.destination);
    thock.start(now);
    thock.stop(now + 0.1);

    if (isPerfect) {
      // Ascending pentatonic chime
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
      const base = scale[Math.min(Math.max(combo - 1, 0), scale.length - 1)];
      [base, base * 1.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.045);
        gain.gain.setValueAtTime(0.0001, now + i * 0.045);
        gain.gain.linearRampToValueAtTime(0.085, now + i * 0.045 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.045 + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.045);
        osc.stop(now + i * 0.045 + 0.45);
      });
    }
  }

  playFall() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.36);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);
  }
}

// =========================================================
// DOM Refs
// =========================================================
const canvas = document.getElementById('game-canvas');
const scoreBlock = document.getElementById('scoreBlock');
const scoreValEl = document.getElementById('scoreVal');
const bestChipEl = document.getElementById('bestChip');
const comboChipEl = document.getElementById('comboChip');
const hintPillEl = document.getElementById('hintPill');
const chargeBarWrap = document.getElementById('chargeBarWrap');
const chargeBarFill = document.getElementById('chargeBarFill');
const popupLayer = document.getElementById('popupLayer');
const startOverlay = document.getElementById('startOverlay');
const startBtn = document.getElementById('startBtn');
const gameoverOverlay = document.getElementById('gameoverOverlay');
const finalScoreEl = document.getElementById('finalScore');
const finalBestEl = document.getElementById('finalBest');
const restartBtn = document.getElementById('restartBtn');
const muteBtn = document.getElementById('muteBtn');
const iconSoundOn = document.getElementById('iconSoundOn');
const iconSoundOff = document.getElementById('iconSoundOff');

// =========================================================
// Three.js Scene Setup
// =========================================================
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;

const scene = new THREE.Scene();
const currentBgColor = new THREE.Color(SKY_PALETTES[0].bg);
const targetBgColor = new THREE.Color(SKY_PALETTES[0].bg);
scene.background = currentBgColor;
scene.fog = new THREE.Fog(SKY_PALETTES[0].bg, 32, 72);

// Orthographic Isometric Camera
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -20, 100);
const CAM_OFFSET = new THREE.Vector3(14, 15.5, 14);
const camTarget = new THREE.Vector3(0, 0, 0);
const camDesiredTarget = new THREE.Vector3(0, 0, 0);

function updateCameraProjection() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / Math.max(h, 1);
  // Keep comfortable framing on portrait 9:16 AND wide desktop viewports
  const viewWidth = aspect < 0.75 ? 11.4 : aspect < 1.1 ? 12.6 : 15.0;
  const frustumHalfW = viewWidth * 0.5;
  const frustumHalfH = frustumHalfW / aspect;
  camera.left = -frustumHalfW;
  camera.right = frustumHalfW;
  camera.top = frustumHalfH;
  camera.bottom = -frustumHalfH;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
updateCameraProjection();

// Lighting — warm key + cool sky bounce
const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0xc7c2ba, 0.92);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff5e4, 1.12);
dirLight.position.set(12, 24, 14);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 2;
dirLight.shadow.camera.far = 55;
const sd = 14;
dirLight.shadow.camera.left = -sd;
dirLight.shadow.camera.right = sd;
dirLight.shadow.camera.top = sd;
dirLight.shadow.camera.bottom = -sd;
dirLight.shadow.bias = -0.0005;
dirLight.shadow.radius = 2.5;
scene.add(dirLight);
scene.add(dirLight.target);

const rimLight = new THREE.DirectionalLight(0xd9e8f5, 0.35);
rimLight.position.set(-14, 10, -10);
scene.add(rimLight);

// Shadow-receiving invisible floor
const floorGeo = new THREE.PlaneGeometry(160, 160);
const floorMat = new THREE.ShadowMaterial({ opacity: 0.14 });
const floorMesh = new THREE.Mesh(floorGeo, floorMat);
floorMesh.rotation.x = -Math.PI / 2;
floorMesh.position.y = -BLOCK_HEIGHT;
floorMesh.receiveShadow = true;
scene.add(floorMesh);

// =========================================================
// Player Figurine (glossy tactile pawn)
// =========================================================
const playerRoot = new THREE.Group();
const playerSquash = new THREE.Group();
const playerFlip = new THREE.Group();
const playerVisual = new THREE.Group();

playerRoot.add(playerSquash);
playerSquash.add(playerFlip);
playerFlip.add(playerVisual);
scene.add(playerRoot);

const pawnBodyMat = new THREE.MeshStandardMaterial({
  color: 0x2d3648,
  roughness: 0.28,
  metalness: 0.08,
});
const pawnAccentMat = new THREE.MeshStandardMaterial({
  color: 0xe06a4b,
  roughness: 0.25,
  metalness: 0.05,
});
const pawnCollarMat = new THREE.MeshStandardMaterial({
  color: 0xf7f3ec,
  roughness: 0.42,
  metalness: 0.02,
});
const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf7f3ec });

// Wide foot cushion
const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.22, 24), pawnBodyMat);
baseMesh.position.y = 0.11;
baseMesh.castShadow = true;
baseMesh.receiveShadow = true;
playerVisual.add(baseMesh);

// Tapered torso
const torsoMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.36, 0.88, 24), pawnBodyMat);
torsoMesh.position.y = 0.62;
torsoMesh.castShadow = true;
torsoMesh.receiveShadow = true;
playerVisual.add(torsoMesh);

// Collar ring
const collarMesh = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.045, 12, 24), pawnCollarMat);
collarMesh.rotation.x = Math.PI / 2;
collarMesh.position.y = 1.06;
collarMesh.castShadow = true;
playerVisual.add(collarMesh);

// Head sphere
const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.30, 28, 28), pawnBodyMat);
headMesh.position.y = 1.38;
headMesh.castShadow = true;
headMesh.receiveShadow = true;
playerVisual.add(headMesh);

// Cute coral beanie dot / crown accent
const crownMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), pawnAccentMat);
crownMesh.position.y = 1.66;
crownMesh.castShadow = true;
playerVisual.add(crownMesh);

// Minimal eyes pointing along local +X
const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), eyeMat);
eyeL.position.set(0.25, 1.40, -0.095);
const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), eyeMat);
eyeR.position.set(0.25, 1.40, 0.095);
playerVisual.add(eyeL, eyeR);

// Ground charge ring under player
const chargeRingGeo = new THREE.RingGeometry(0.45, 0.56, 36);
const chargeRingMat = new THREE.MeshBasicMaterial({
  color: 0xe06a4b,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const chargeRing = new THREE.Mesh(chargeRingGeo, chargeRingMat);
chargeRing.rotation.x = -Math.PI / 2;
chargeRing.position.y = 0.025;
scene.add(chargeRing);

// =========================================================
// Platform / Block Factory
// =========================================================
function disposeObject(obj) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material.dispose();
      }
    }
  });
}

function createBlock(x, z, index) {
  const group = new THREE.Group();
  const isFirst = index === 0;
  const isBonus = !isFirst && index % 7 === 0;
  const palette = BLOCK_COLORS[(index * 5 + Math.floor(Math.random() * 2)) % BLOCK_COLORS.length];

  let shape = 'box';
  if (!isFirst) {
    const r = Math.random();
    if (isBonus) shape = 'gold';
    else if (r < 0.32) shape = 'cylinder';
    else if (r < 0.50) shape = 'record';
    else if (r < 0.68) shape = 'wooden';
    else shape = 'box';
  }

  const size = isFirst ? 2.85 : 2.15 + Math.random() * 0.58;
  const halfSize = size * 0.5;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: shape === 'gold' ? 0xeab348 : shape === 'wooden' ? 0xc89f76 : shape === 'record' ? 0x363d4d : palette.body,
    roughness: shape === 'gold' ? 0.32 : 0.72,
    metalness: shape === 'gold' ? 0.45 : 0.04,
  });

  const topMat = new THREE.MeshStandardMaterial({
    color: shape === 'gold' ? 0xfff3c4 : shape === 'record' ? 0x262b36 : shape === 'wooden' ? 0xf5ebd9 : palette.top,
    roughness: shape === 'record' ? 0.4 : 0.6,
    metalness: shape === 'gold' ? 0.25 : 0.02,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: shape === 'gold' ? 0xd98a1c : shape === 'record' ? 0xe06a4b : shape === 'wooden' ? 0x9b6e46 : palette.accent,
    roughness: 0.55,
    metalness: 0.06,
  });

  if (shape === 'cylinder') {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(halfSize * 0.96, halfSize * 0.96, BLOCK_HEIGHT, 32),
      bodyMat
    );
    body.position.y = -BLOCK_HEIGHT * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Side decorative band
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(halfSize * 0.975, halfSize * 0.975, 0.22, 32),
      accentMat
    );
    band.position.y = -BLOCK_HEIGHT * 0.42;
    group.add(band);

    // Crisp top lid
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(halfSize * 0.88, halfSize * 0.88, 0.08, 32),
      topMat
    );
    cap.position.y = -0.02;
    cap.receiveShadow = true;
    group.add(cap);
  } else {
    // Main cuboid
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(size, BLOCK_HEIGHT, size),
      bodyMat
    );
    body.position.y = -BLOCK_HEIGHT * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Contrasting inset top pad
    const padSize = size * 0.86;
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(padSize, 0.07, padSize),
      topMat
    );
    cap.position.y = -0.02;
    cap.receiveShadow = true;
    group.add(cap);

    // Side trim stripe
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(size + 0.02, 0.16, size + 0.02),
      accentMat
    );
    trim.position.y = -BLOCK_HEIGHT * 0.34;
    group.add(trim);

    if (shape === 'record') {
      // Vinyl disc on top
      const groove = new THREE.Mesh(
        new THREE.RingGeometry(size * 0.18, size * 0.32, 32),
        new THREE.MeshBasicMaterial({ color: 0x3b4252, side: THREE.DoubleSide })
      );
      groove.rotation.x = -Math.PI / 2;
      groove.position.y = 0.02;
      group.add(groove);
    }
  }

  // Subtle center target dot so players can aim for combos
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(shape === 'gold' ? 0.22 : 0.14, 24),
    new THREE.MeshBasicMaterial({
      color: shape === 'gold' ? 0xf59e0b : shape === 'record' ? 0xe06a4b : palette.accent,
      transparent: true,
      opacity: isFirst ? 0.35 : 0.65,
    })
  );
  dot.rotation.x = -Math.PI / 2;
  dot.position.y = 0.022;
  group.add(dot);

  group.position.set(x, isFirst ? 0 : 2.6, z);
  scene.add(group);

  return {
    group,
    x,
    z,
    size,
    halfSize: shape === 'cylinder' ? halfSize * 0.96 : halfSize,
    isCylinder: shape === 'cylinder',
    isBonus,
    accentHex: shape === 'gold' ? 0xf59e0b : palette.accent,
    dropY: isFirst ? 0 : 2.6,
    dropVel: 0,
    settled: isFirst,
    pressOffset: 0,
  };
}

// =========================================================
// Effects: Particles & Shockwave Rings
// =========================================================
const particles = [];
const rings = [];

function spawnParticles(x, y, z, colorHex, count = 12, speed = 2.6, upward = 2.8) {
  for (let i = 0; i < count; i++) {
    const geo = new THREE.SphereGeometry(0.06 + Math.random() * 0.055, 8, 8);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    const angle = Math.random() * Math.PI * 2;
    const mag = (0.4 + Math.random() * 0.8) * speed;
    scene.add(mesh);
    particles.push({
      mesh,
      vx: Math.cos(angle) * mag,
      vy: (0.55 + Math.random() * 0.7) * upward,
      vz: Math.sin(angle) * mag,
      life: 0,
      maxLife: 0.48 + Math.random() * 0.25,
    });
  }
}

function spawnShockwave(x, y, z, colorHex, maxScale = 2.8) {
  const geo = new THREE.RingGeometry(0.24, 0.34, 36);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y + 0.03, z);
  scene.add(mesh);
  rings.push({
    mesh,
    life: 0,
    maxLife: 0.56,
    maxScale,
  });
}

function showScorePopup(text, isPerfect) {
  const el = document.createElement('div');
  el.className = isPerfect ? 'score-pop perfect' : 'score-pop';
  el.textContent = text;
  popupLayer.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

// =========================================================
// Game State
// =========================================================
const sound = new SoundFX();

let state = 'ready'; // ready | idle | charging | jumping | falling | gameover
let blocks = [];
let blockCount = 0;
let score = 0;
let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
let combo = 0;
let jumpDir = 'x'; // 'x' (+X) or 'z' (-Z)
let chargeTime = 0;
let chargeParticleTimer = 0;
let hasMovedOnce = false;

// Active jump animation data
let jumpData = null;
// Active fall animation data
let fallData = null;
// Bounce settle animation
let landBounce = 0;

function updateBestUI(highlight = false) {
  bestChipEl.textContent = `最高 ${bestScore}`;
  finalBestEl.textContent = highlight ? `新纪录 ${bestScore} 🎉` : `最高纪录 ${bestScore}`;
  finalBestEl.classList.toggle('new-record', highlight);
}
updateBestUI(false);

function updateScoreUI(bump = false) {
  scoreValEl.textContent = String(score);
  if (bump) {
    scoreValEl.classList.remove('bump');
    void scoreValEl.offsetWidth;
    scoreValEl.classList.add('bump');
  }
  if (combo >= 2) {
    comboChipEl.textContent = `连击 ×${combo}`;
    comboChipEl.classList.add('show');
  } else {
    comboChipEl.classList.remove('show');
  }

  // Smooth palette transition every 8 points
  const pal = SKY_PALETTES[Math.floor(score / 8) % SKY_PALETTES.length];
  targetBgColor.setHex(pal.bg);
}

function orientPlayerTowardNext() {
  // Pawn eyes are built on local +X
  playerVisual.rotation.y = jumpDir === 'x' ? 0 : Math.PI * 0.5;
}

function spawnNextBlock() {
  const prev = blocks[blocks.length - 1];
  const dist = BLOCK_GAP_MIN + Math.random() * (BLOCK_GAP_MAX - BLOCK_GAP_MIN);
  jumpDir = Math.random() < 0.5 ? 'x' : 'z';
  const nx = jumpDir === 'x' ? prev.x + dist : prev.x;
  const nz = jumpDir === 'z' ? prev.z - dist : prev.z;
  const blk = createBlock(nx, nz, blockCount++);
  blocks.push(blk);

  while (blocks.length > MAX_BLOCKS_KEEP) {
    const old = blocks.shift();
    disposeObject(old.group);
    scene.remove(old.group);
  }

  orientPlayerTowardNext();
  updateCameraDesiredTarget();
}

function updateCameraDesiredTarget() {
  if (blocks.length >= 2) {
    const cur = blocks[blocks.length - 2];
    const nxt = blocks[blocks.length - 1];
    camDesiredTarget.set((cur.x + nxt.x) * 0.5, 0.35, (cur.z + nxt.z) * 0.5);
  } else if (blocks.length === 1) {
    camDesiredTarget.set(blocks[0].x, 0.35, blocks[0].z);
  }
}

function resetWorld() {
  blocks.forEach((b) => {
    disposeObject(b.group);
    scene.remove(b.group);
  });
  blocks = [];
  blockCount = 0;

  particles.splice(0).forEach((p) => {
    disposeObject(p.mesh);
    scene.remove(p.mesh);
  });
  rings.splice(0).forEach((r) => {
    disposeObject(r.mesh);
    scene.remove(r.mesh);
  });

  score = 0;
  combo = 0;
  chargeTime = 0;
  hasMovedOnce = false;
  jumpData = null;
  fallData = null;
  landBounce = 0;

  const first = createBlock(0, 0, blockCount++);
  blocks.push(first);
  spawnNextBlock();

  playerRoot.position.set(0, 0, 0);
  playerSquash.scale.set(1, 1, 1);
  playerFlip.rotation.set(0, 0, 0);
  chargeRingMat.opacity = 0;
  chargeBarWrap.classList.remove('active');
  chargeBarFill.style.width = '0%';

  camTarget.copy(camDesiredTarget);
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.lookAt(camTarget);

  updateScoreUI(false);
}

function startGame() {
  sound.ensure();
  startOverlay.classList.add('hidden');
  gameoverOverlay.classList.add('hidden');
  scoreBlock.style.opacity = '1';
  hintPillEl.classList.remove('hidden');
  state = 'idle';
}

function restartGame() {
  sound.ensure();
  resetWorld();
  gameoverOverlay.classList.add('hidden');
  startOverlay.classList.add('hidden');
  scoreBlock.style.opacity = '1';
  hintPillEl.classList.remove('hidden');
  state = 'idle';
}

// =========================================================
// Input Handling (Mouse / Touch / Spacebar)
// =========================================================
let pointerDown = false;

function beginCharge() {
  if (state === 'ready') {
    startGame();
  }
  if (state !== 'idle') return;
  state = 'charging';
  chargeTime = 0;
  chargeParticleTimer = 0;
  chargeBarWrap.classList.add('active');
  sound.startCharge();
}

function releaseCharge() {
  if (state !== 'charging') return;
  sound.stopCharge();
  chargeBarWrap.classList.remove('active');
  chargeBarFill.style.width = '0%';
  chargeRingMat.opacity = 0;

  const currentBlock = blocks[blocks.length - 2];
  const nextBlock = blocks[blocks.length - 1];
  currentBlock.pressOffset = 0;

  if (chargeTime < MIN_CHARGE_TIME) {
    // Micro tap: harmless settle back on block
    state = 'idle';
    playerSquash.scale.set(1, 1, 1);
    return;
  }

  hasMovedOnce = true;
  hintPillEl.classList.add('hidden');

  const dist = Math.min(chargeTime * CHARGE_RATE, MAX_CHARGE_DIST);
  const startX = playerRoot.position.x;
  const startZ = playerRoot.position.z;
  const endX = jumpDir === 'x' ? startX + dist : startX;
  const endZ = jumpDir === 'z' ? startZ - dist : startZ;

  // Evaluate landing outcome
  const evalResult = evaluateLanding(endX, endZ, currentBlock, nextBlock);

  jumpData = {
    startX,
    startZ,
    endX,
    endZ,
    elapsed: 0,
    duration: THREE.MathUtils.clamp(0.40 + dist * 0.022, 0.42, 0.58),
    peakHeight: THREE.MathUtils.clamp(2.35 + dist * 0.28, 2.5, 4.3),
    dir: jumpDir,
    result: evalResult,
  };

  state = 'jumping';
  sound.playJump();
}

function evaluateLanding(x, z, cur, nxt) {
  // Check distance to current block center
  const dxCur = x - cur.x;
  const dzCur = z - cur.z;
  const onCurrent = cur.isCylinder
    ? Math.hypot(dxCur, dzCur) <= cur.halfSize + 0.10
    : Math.abs(dxCur) <= cur.halfSize + 0.08 && Math.abs(dzCur) <= cur.halfSize + 0.08;

  if (onCurrent) {
    return { type: 'stay' };
  }

  // Check distance to next block center
  const dxNxt = x - nxt.x;
  const dzNxt = z - nxt.z;
  const radialDist = Math.hypot(dxNxt, dzNxt);
  const edgeLimit = nxt.halfSize + 0.08;
  const tipLimit = nxt.halfSize + 0.42;

  const insideNext = nxt.isCylinder
    ? radialDist <= edgeLimit
    : Math.abs(dxNxt) <= edgeLimit && Math.abs(dzNxt) <= edgeLimit;

  if (insideNext) {
    const isPerfect = radialDist <= PERFECT_RADIUS;
    return { type: 'land', isPerfect, dist: radialDist };
  }

  // Slightly overhanging the edge -> dramatic tip-over fall
  const overEdge = nxt.isCylinder
    ? radialDist <= tipLimit
    : Math.abs(dxNxt) <= tipLimit && Math.abs(dzNxt) <= tipLimit;

  if (overEdge) {
    const tipAxis = jumpDir === 'x' ? 'z' : 'x';
    const tipSign = jumpDir === 'x' ? (dxNxt >= 0 ? -1 : 1) : (dzNxt >= 0 ? 1 : -1);
    return { type: 'edge_fall', tipAxis, tipSign, pushX: dxNxt * 0.9, pushZ: dzNxt * 0.9 };
  }

  return { type: 'miss_fall' };
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  e.preventDefault();
  pointerDown = true;
  beginCharge();
});

window.addEventListener('pointerup', () => {
  if (!pointerDown) return;
  pointerDown = false;
  releaseCharge();
});

window.addEventListener('pointercancel', () => {
  pointerDown = false;
  if (state === 'charging') releaseCharge();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault();
    if (state === 'gameover') {
      restartGame();
    } else if (state === 'ready') {
      startGame();
    } else {
      beginCharge();
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    releaseCharge();
  }
});

startBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  startGame();
});

restartBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  restartGame();
});

muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const muted = sound.toggleMute();
  iconSoundOn.style.display = muted ? 'none' : 'block';
  iconSoundOff.style.display = muted ? 'block' : 'none';
});

window.addEventListener('resize', updateCameraProjection);
window.addEventListener('contextmenu', (e) => e.preventDefault());

// =========================================================
// Main Animation Loop
// =========================================================
const clock = new THREE.Clock();

function triggerGameOver() {
  state = 'gameover';
  const isNew = score > bestScore && score > 0;
  if (isNew) {
    bestScore = score;
    localStorage.setItem(BEST_KEY, String(bestScore));
  }
  finalScoreEl.textContent = String(score);
  updateBestUI(isNew);
  gameoverOverlay.classList.remove('hidden');
}

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = clock.elapsedTime;

  // Smooth sky & fog color transition
  currentBgColor.lerp(targetBgColor, dt * 1.4);
  scene.fog.color.copy(currentBgColor);

  // Subtle drop-in animation for new blocks
  for (const blk of blocks) {
    if (!blk.settled) {
      blk.dropVel -= 38 * dt;
      blk.dropY += blk.dropVel * dt;
      if (blk.dropY <= 0) {
        blk.dropY = 0;
        if (Math.abs(blk.dropVel) > 2.2) {
          blk.dropVel = -blk.dropVel * 0.24;
        } else {
          blk.dropVel = 0;
          blk.settled = true;
        }
      }
    }
    blk.group.position.y = blk.dropY - blk.pressOffset;
  }

  // State machine updates
  if (state === 'ready') {
    // Gentle alive breathing idle
    const bob = Math.sin(now * 2.4) * 0.03;
    playerSquash.scale.set(1 - bob * 0.4, 1 + bob, 1 - bob * 0.4);
  } else if (state === 'idle') {
    if (landBounce > 0) {
      landBounce = Math.max(0, landBounce - dt * 4.5);
      const s = Math.sin(landBounce * Math.PI);
      playerSquash.scale.set(1 + s * 0.16, 1 - s * 0.20, 1 + s * 0.16);
    } else {
      playerSquash.scale.lerp(new THREE.Vector3(1, 1, 1), dt * 12);
    }
    playerFlip.rotation.set(0, 0, 0);
  } else if (state === 'charging') {
    const maxTime = MAX_CHARGE_DIST / CHARGE_RATE;
    chargeTime = Math.min(chargeTime + dt, maxTime);
    const ratio = chargeTime / maxTime;

    // Squash pawn & gently sink current block
    const scaleY = 1 - ratio * 0.44;
    const scaleXZ = 1 + ratio * 0.28;
    playerSquash.scale.set(scaleXZ, scaleY, scaleXZ);

    const curBlk = blocks[blocks.length - 2];
    curBlk.pressOffset = ratio * 0.22;
    playerRoot.position.y = -curBlk.pressOffset;

    // Charge ring feedback
    chargeRing.position.set(playerRoot.position.x, -curBlk.pressOffset + 0.025, playerRoot.position.z);
    const ringScale = 0.9 + Math.sin(now * 14) * 0.08 + ratio * 0.85;
    chargeRing.scale.set(ringScale, ringScale, 1);
    chargeRingMat.opacity = 0.28 + ratio * 0.55;

    // Charge gauge bar
    chargeBarFill.style.width = `${Math.round(ratio * 100)}%`;

    // Ambient charge particles
    chargeParticleTimer += dt;
    if (chargeParticleTimer > 0.08) {
      chargeParticleTimer = 0;
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.5 + Math.random() * 0.35;
      spawnParticles(
        playerRoot.position.x + Math.cos(ang) * rad,
        playerRoot.position.y + 0.06,
        playerRoot.position.z + Math.sin(ang) * rad,
        curBlk.accentHex,
        1,
        0.5,
        1.7
      );
    }

    sound.updateCharge(ratio);
  } else if (state === 'jumping' && jumpData) {
    jumpData.elapsed += dt;
    const t = Math.min(jumpData.elapsed / jumpData.duration, 1);

    // Parabolic path
    const x = THREE.MathUtils.lerp(jumpData.startX, jumpData.endX, t);
    const z = THREE.MathUtils.lerp(jumpData.startZ, jumpData.endZ, t);
    const y = 4 * jumpData.peakHeight * t * (1 - t);
    playerRoot.position.set(x, y, z);

    // Stretch at launch, relax near apex
    const stretch = Math.sin(t * Math.PI) * 0.18;
    playerSquash.scale.set(1 - stretch * 0.45, 1 + stretch, 1 - stretch * 0.45);

    // Crisp 360° forward flip
    const flipAngle = t * Math.PI * 2;
    if (jumpData.dir === 'x') {
      playerFlip.rotation.set(0, 0, -flipAngle);
    } else {
      playerFlip.rotation.set(-flipAngle, 0, 0);
    }

    if (t >= 1) {
      playerFlip.rotation.set(0, 0, 0);
      playerRoot.position.y = 0;
      const res = jumpData.result;
      jumpData = null;

      if (res.type === 'stay') {
        state = 'idle';
        landBounce = 0.7;
        sound.playLand(false, 0);
      } else if (res.type === 'land') {
        const nxt = blocks[blocks.length - 1];
        if (res.isPerfect) {
          combo += 1;
          const pts = combo * 2 + (nxt.isBonus ? 2 : 0);
          score += pts;
          showScorePopup(`+${pts}`, true);
          spawnShockwave(x, 0, z, 0xf59e0b, 3.2);
          spawnParticles(x, 0.12, z, 0xf6c453, 18, 3.4, 3.2);
          sound.playLand(true, combo);
        } else {
          combo = 0;
          const pts = nxt.isBonus ? 3 : 1;
          score += pts;
          showScorePopup(`+${pts}`, nxt.isBonus);
          spawnParticles(x, 0.08, z, nxt.accentHex, 8, 2.0, 1.8);
          sound.playLand(nxt.isBonus, 1);
        }

        if (score > bestScore) {
          bestScore = score;
          localStorage.setItem(BEST_KEY, String(bestScore));
          updateBestUI(false);
        }

        updateScoreUI(true);
        landBounce = 1.0;
        spawnNextBlock();
        state = 'idle';
      } else {
        // Falling off!
        sound.playFall();
        state = 'falling';
        fallData = {
          vy: res.type === 'edge_fall' ? 1.4 : -0.6,
          vx: res.type === 'edge_fall' ? (res.pushX || 0) * 1.3 : 0,
          vz: res.type === 'edge_fall' ? (res.pushZ || 0) * 1.3 : 0,
          tipAxis: res.tipAxis || (jumpDir === 'x' ? 'z' : 'x'),
          tipSign: res.tipSign || -1,
          elapsed: 0,
        };
      }
    }
  } else if (state === 'falling' && fallData) {
    fallData.elapsed += dt;
    fallData.vy -= 26 * dt;
    playerRoot.position.x += fallData.vx * dt;
    playerRoot.position.z += fallData.vz * dt;
    playerRoot.position.y += fallData.vy * dt;

    const targetFloor = -BLOCK_HEIGHT;
    if (playerRoot.position.y <= targetFloor) {
      playerRoot.position.y = targetFloor;
      fallData.vy = 0;
    }

    const tilt = Math.min(fallData.elapsed * 3.2, Math.PI * 0.46) * fallData.tipSign;
    if (fallData.tipAxis === 'z') {
      playerFlip.rotation.z = tilt;
    } else {
      playerFlip.rotation.x = tilt;
    }

    if (fallData.elapsed > 0.72) {
      fallData = null;
      triggerGameOver();
    }
  }

  // Smooth camera tracking
  camTarget.lerp(camDesiredTarget, Math.min(dt * 4.5, 1));
  camera.position.copy(camTarget).add(CAM_OFFSET);
  camera.lookAt(camTarget);
  dirLight.position.set(camTarget.x + 12, 24, camTarget.z + 14);
  dirLight.target.position.copy(camTarget);

  // Update particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      disposeObject(p.mesh);
      scene.remove(p.mesh);
      particles.splice(i, 1);
      continue;
    }
    p.vy -= 9.8 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    const progress = p.life / p.maxLife;
    p.mesh.material.opacity = 1 - progress;
    const s = 1 - progress * 0.65;
    p.mesh.scale.set(s, s, s);
  }

  // Update shockwave rings
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.life += dt;
    if (r.life >= r.maxLife) {
      disposeObject(r.mesh);
      scene.remove(r.mesh);
      rings.splice(i, 1);
      continue;
    }
    const progress = r.life / r.maxLife;
    const eased = 1 - Math.pow(1 - progress, 3);
    const s = 0.6 + eased * r.maxScale;
    r.mesh.scale.set(s, s, 1);
    r.mesh.material.opacity = (1 - progress) * 0.85;
  }

  renderer.render(scene, camera);
}

// =========================================================
// Boot
// =========================================================
resetWorld();
tick();
