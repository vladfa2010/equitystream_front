"use client";

// Хиро дашборда с табами метрик и WebGL-фоном. Основан на ReactBits Pro
// «hero-34» (лицензия проекта), адаптирован под пропсы greeting/metrics.
import { motion, useReducedMotion, type Variants } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import * as THREE from "three";

interface Sea {
  height: number;
  chop: number;
  speed: number;
  foam: number;
}

export interface DashboardHeroMetric {
  name: string;
  value: string;
  status: string;
  detail: string;
  sea: Sea;
  /** Подпись рядом с именем в табе; необязательно */
  place?: string;
}

export interface DashboardHeroProps {
  /** Приветствие над заголовком, напр. «Good evening, Vladislav» */
  greeting?: string;
  /** Статичный заголовок баннера. Если задан — не переключается табами:
   * «{name} is {status}.», табы меняют подпись и фон. */
  headline?: { name: string; status: string };
  /** Метрики-табы; без пропса — демо-данные блока */
  metrics?: DashboardHeroMetric[];
  className?: string;
}

const DEMO_METRICS: DashboardHeroMetric[] = [
  {
    name: "Uluwatu",
    place: "Bali",
    value: "1.8 m",
    status: "clean",
    detail: "1.8 m at 14 s with a light offshore wind. Best around 6:50 tomorrow.",
    sea: { height: 0.95, chop: 0.55, speed: 0.95, foam: 0.8 },
  },
  {
    name: "Hossegor",
    place: "France",
    value: "1.1 m",
    status: "choppy",
    detail: "1.1 m at 10 s with a cross-shore wind. Cleaner after lunch.",
    sea: { height: 0.62, chop: 1.2, speed: 1.15, foam: 1.25 },
  },
  {
    name: "Pipeline",
    place: "Hawaii",
    value: "2.7 m",
    status: "firing",
    detail: "2.7 m at 15 s with a steady offshore wind. Best around 7:40 tomorrow.",
    sea: { height: 1.3, chop: 0.8, speed: 0.88, foam: 1.1 },
  },
  {
    name: "Nazaré",
    place: "Portugal",
    value: "6.4 m",
    status: "huge",
    detail: "6.4 m at 18 s and almost no wind. Experienced surfers only.",
    sea: { height: 2.0, chop: 1.05, speed: 0.72, foam: 2.2 },
  },
];

const TROUGH = "#8796ad";
const CREST = "#ffa040";
const WAVES = 14;
const MAX_RIPPLES = 4;
const FOV = 50;
const CAMERA_HEIGHT = 1.35;
const FAR = 36;
const COLUMNS = 900;
const ROWS = 340;

interface Ocean {
  setSea: (sea: Sea) => void;
  destroy: () => void;
}

const surfaceChunk = `
#define WAVES ${WAVES}
#define MAX_RIPPLES ${MAX_RIPPLES}

uniform float uTime;
uniform float uNear;
uniform float uFar;
uniform float uSpread;
uniform float uSpreadBase;
uniform vec4 uWave[WAVES];
uniform vec4 uWaveMotion[WAVES];
uniform float uHeight;
uniform vec4 uCursor;
uniform float uCursorRadius;
uniform vec4 uRipple[MAX_RIPPLES];

float gridDepth(float v) {
  float inverse = 1.0 / uFar + (1.0 / uNear - 1.0 / uFar) * pow(clamp(1.0 - v, 0.0, 1.0), 1.8);
  return 1.0 / inverse;
}

vec3 surfacePoint(vec2 ground, out vec3 normal, out float fold, out float swell) {
  vec3 offset = vec3(0.0);
  normal = vec3(0.0, 1.0, 0.0);
  fold = 1.0;
  float calm = mix(0.3, 1.0, smoothstep(uNear * 0.9, uNear * 4.0, -ground.y));
  for (int i = 0; i < WAVES; i++) {
    vec4 wave = uWave[i];
    vec4 motion = uWaveMotion[i];
    float phase = wave.z * dot(wave.xy, ground) - motion.x * uTime + motion.y;
    float s = sin(phase);
    float c = cos(phase);
    float amplitude = wave.w * uHeight * calm;
    float steep = motion.z;
    offset.x += steep * amplitude * wave.x * c;
    offset.z += steep * amplitude * wave.y * c;
    offset.y += amplitude * s;
    float ka = wave.z * amplitude;
    normal.x -= wave.x * ka * c;
    normal.z -= wave.y * ka * c;
    normal.y -= steep * ka * s;
    fold -= steep * ka * s;
  }

  vec2 toCursor = ground - uCursor.xy;
  float radius2 = max(uCursorRadius * uCursorRadius, 1e-4);
  swell = uCursor.z * exp(-dot(toCursor, toCursor) / radius2);
  offset.y += swell;
  normal.x += swell * 2.0 * toCursor.x / radius2;
  normal.z += swell * 2.0 * toCursor.y / radius2;

  for (int k = 0; k < MAX_RIPPLES; k++) {
    vec4 ripple = uRipple[k];
    if (ripple.w <= 0.001) continue;
    vec2 away = ground - ripple.xy;
    float r = max(length(away), 1e-4);
    float band = r - ripple.z;
    float envelope = exp(-band * band * 3.0) * ripple.w * 0.26;
    offset.y += sin(band * 9.0) * envelope;
    float slope = (9.0 * cos(band * 9.0) - 6.0 * band * sin(band * 9.0)) * envelope;
    normal.x -= slope * away.x / r;
    normal.z -= slope * away.y / r;
  }

  return vec3(ground.x + offset.x, offset.y, ground.y + offset.z);
}
`;

const depthVertexShader = `
${surfaceChunk}

attribute vec2 aGrid;

void main() {
  float depth = gridDepth(aGrid.y);
  float halfWidth = uSpreadBase + depth * uSpread;
  vec2 ground = vec2(aGrid.x * halfWidth * 1.03, -depth);
  vec3 normal;
  float fold;
  float swell;
  vec3 world = surfacePoint(ground, normal, fold, swell);
  world.y -= 0.035 + depth * 0.004;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const depthFragmentShader = `
void main() {
  gl_FragColor = vec4(0.0);
}
`;

const vertexShader = `
${surfaceChunk}

attribute vec2 aGrid;
attribute vec2 aJitter;

uniform float uRows;
uniform float uColumns;
uniform vec3 uSun;
uniform float uFogDistance;
uniform float uFoam;
uniform float uSize;
uniform float uFocal;
uniform float uPixelRatio;
uniform float uGlow;

varying float vBright;
varying float vTone;

void main() {
  float depth = gridDepth(aGrid.y + aJitter.y / uRows);
  float halfWidth = uSpreadBase + depth * uSpread;
  vec2 ground = vec2((aGrid.x + aJitter.x / uColumns) * halfWidth, -depth);
  float side = 1.0 - smoothstep(0.9, 1.0, abs(aGrid.x));
  vec3 normal;
  float fold;
  float swell;
  vec3 world = surfacePoint(ground, normal, fold, swell);
  vec3 offset = vec3(world.x - ground.x, world.y, world.z - ground.y);
  vec4 view = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * view;

  vec3 n = normalize(normal);
  vec3 toEye = normalize(cameraPosition - world);
  float lit = max(dot(n, uSun), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, toEye), 0.0), 5.0);
  vec2 seed = aGrid * vec2(913.7, 377.1) + aJitter * 17.3;
  float h1 = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453);
  float h2 = fract(sin(dot(seed, vec2(39.3468, 11.1351))) * 24634.6345);
  float turn = uTime * (0.8 + 2.4 * h1) + h2 * 6.2831853;
  vec3 facet = normalize(n + vec3(cos(turn), 0.0, sin(turn)) * (0.06 + 0.16 * h2));
  float soft = pow(max(dot(reflect(-uSun, n), toEye), 0.0), 40.0);
  float spark = pow(max(dot(reflect(-uSun, facet), toEye), 0.0), 260.0);
  float glint = (soft * 0.5 + spark * 3.0) * (0.4 + 3.6 * fresnel);
  float crest = smoothstep(0.25, 1.0, offset.y / max(uHeight * 0.5, 0.01));
  float froth = smoothstep(0.7, 0.2, fold) * uFoam;
  float near = smoothstep(uNear * 0.95, uNear * 1.2, depth) * side;
  float distant = smoothstep(uNear * 1.1, uNear * 5.0, depth);
  float far = exp(-depth / max(uFogDistance, 0.5)) * (1.0 - smoothstep(uFar * 0.4, uFar * 0.95, depth));

  float edgeOn = clamp(abs(dot(n, toEye)) / 0.35, 0.06, 1.0);
  float pileUp = mix(edgeOn, 1.0, smoothstep(uNear * 3.0, uNear * 14.0, depth));
  float brightness = (0.035 + 0.03 * lit + 0.55 * fresnel * distant + glint * 7.0 + (3.0 * crest * crest * crest + froth * 2.6) * mix(0.35, 1.0, distant)) * pileUp * near * far;
  vTone = clamp(glint * 0.9 + crest * 0.6 + froth, 0.0, 1.0);

  float pixels = uSize * uFocal / max(-view.z, 0.05) * (1.0 + crest * 0.35 + min(spark, 1.0) * 0.8) * uPixelRatio;
  float coverage = min(pixels, 1.0);
  vBright = brightness * coverage;
  gl_PointSize = clamp(pixels, 1.0, 6.0 * uPixelRatio) * (1.0 + uGlow * 1.6);
}
`;

const fragmentShader = `
precision highp float;

uniform vec3 uTrough;
uniform vec3 uCrest;
uniform float uGlow;
uniform float uInk;
uniform float uIntensity;

varying float vBright;
varying float vTone;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float edge = 1.0 / (1.0 + uGlow * 1.6);
  float core = 1.0 - smoothstep(edge * 0.45, edge, r);
  float halo = exp(-r * r * 7.0) * uGlow * 0.28;
  float amount = (core + halo) * vBright * uIntensity;
  if (amount < 0.002) discard;
  vec3 color = mix(uTrough, uCrest, vTone);
  if (uInk > 0.5) {
    float alpha = clamp(amount * 2.2, 0.0, 1.0);
    gl_FragColor = vec4(color * alpha, alpha);
  } else {
    float alpha = clamp(amount, 0.0, 1.0);
    gl_FragColor = vec4(color * amount, alpha);
  }
}
`;

const random = (seed: number) => {
  let state = (Math.floor(seed * 9973) ^ 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

const buildGrid = () => {
  const count = COLUMNS * ROWS;
  const grid = new Float32Array(count * 2);
  const jitter = new Float32Array(count * 2);
  const next = random(0.5);
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLUMNS; i++) {
      const index = j * COLUMNS + i;
      grid[index * 2] = (i / (COLUMNS - 1)) * 2 - 1;
      grid[index * 2 + 1] = 1 - j / (ROWS - 1);
      jitter[index * 2] = (next() - 0.5) * 0.7;
      jitter[index * 2 + 1] = (next() - 0.5) * 0.7;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aGrid", new THREE.BufferAttribute(grid, 2));
  geometry.setAttribute("aJitter", new THREE.BufferAttribute(jitter, 2));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return geometry;
};

const buildSurface = (columns: number, rows: number) => {
  const grid = new Float32Array(columns * rows * 2);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const index = j * columns + i;
      grid[index * 2] = (i / (columns - 1)) * 2 - 1;
      grid[index * 2 + 1] = j / (rows - 1);
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = j * columns + i;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(columns * rows * 3), 3));
  geometry.setAttribute("aGrid", new THREE.BufferAttribute(grid, 2));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return geometry;
};

const readColor = (target: THREE.Vector3, hex: string) => {
  const color = new THREE.Color(hex);
  const rgb = { r: 0, g: 0, b: 0 };
  color.getRGB(rgb, THREE.SRGBColorSpace);
  target.set(rgb.r, rgb.g, rgb.b);
};

function createOcean(root: HTMLElement, stage: HTMLElement, anchor: HTMLElement, initial: Sea): Ocean | null {
  const doc = root.ownerDocument;
  const view = doc.defaultView ?? window;
  const canvas = doc.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: "high-performance",
    });
  } catch {
    return null;
  }
  stage.appendChild(canvas);
  renderer.setClearColor(0x000000, 0);

  const motionQuery = view.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = motionQuery.matches;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);
  camera.rotation.order = "YXZ";
  const uniforms = {
    uTime: { value: 30 },
    uNear: { value: 1.5 },
    uFar: { value: FAR },
    uSpread: { value: 0.85 },
    uSpreadBase: { value: 0.85 },
    uRows: { value: ROWS },
    uColumns: { value: COLUMNS },
    uWave: { value: Array.from({ length: WAVES }, () => new THREE.Vector4()) },
    uWaveMotion: { value: Array.from({ length: WAVES }, () => new THREE.Vector4()) },
    uHeight: { value: initial.height },
    uSun: { value: new THREE.Vector3(0.36, 0.42, -1).normalize() },
    uFogDistance: { value: 40 },
    uFoam: { value: initial.foam },
    uSize: { value: 0.0028 },
    uFocal: { value: 900 },
    uPixelRatio: { value: 1 },
    uGlow: { value: 0.35 },
    uCursor: { value: new THREE.Vector4(0, -8, 0, 0) },
    uCursorRadius: { value: 1 },
    uRipple: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4()) },
    uTrough: { value: new THREE.Vector3() },
    uCrest: { value: new THREE.Vector3() },
    uInk: { value: 0 },
    uIntensity: { value: 1 },
  };
  readColor(uniforms.uTrough.value, TROUGH);
  readColor(uniforms.uCrest.value, CREST);

  const next = random(1.7);
  const amplitudes: number[] = [];
  let total = 0;
  for (let i = 0; i < WAVES; i++) {
    const t = i / (WAVES - 1);
    const length = 11 * Math.pow(0.4 / 11, t) * (0.85 + next() * 0.3);
    const angle = (next() - 0.5) * toRadians(150) * (0.45 + t * 0.55);
    const k = (Math.PI * 2) / length;
    const amplitude = Math.pow(length, 1.2) * 0.012 * (0.7 + next() * 0.6);
    amplitudes.push(amplitude);
    total += amplitude;
    uniforms.uWave.value[i].set(Math.sin(angle), Math.cos(angle), k, amplitude);
    uniforms.uWaveMotion.value[i].set(Math.sqrt(9.8 * k) * 0.55, next() * Math.PI * 2, 0, 0);
  }
  const steepness = uniforms.uWave.value.map((wave, i) => {
    wave.w = (amplitudes[i] / Math.max(total, 1e-5)) * 0.8;
    return 0.9 / Math.max(wave.z * wave.w * WAVES, 1e-4);
  });

  const points = buildGrid();
  const surface = buildSurface(200, 150);
  const depthMaterial = new THREE.ShaderMaterial({
    vertexShader: depthVertexShader,
    fragmentShader: depthFragmentShader,
    uniforms,
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const pointMaterial = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const scene = new THREE.Scene();
  const surfaceMesh = new THREE.Mesh(surface, depthMaterial);
  surfaceMesh.frustumCulled = false;
  surfaceMesh.renderOrder = 0;
  const cloud = new THREE.Points(points, pointMaterial);
  cloud.frustumCulled = false;
  cloud.renderOrder = 1;
  scene.add(surfaceMesh, cloud);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const ripples = Array.from({ length: MAX_RIPPLES }, () => ({ x: 0, z: 0, age: 99 }));
  const probe = doc.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const sea = { ...initial };
  let goal = { ...initial };
  let nextRipple = 0;
  let colorKey = "";
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let horizon = 0.3;
  let lookX = 0;
  let lookY = 0;
  let targetX = 0;
  let targetY = 0;
  let raf = 0;
  let last = 0;
  let visible = false;
  let destroyed = false;
  let lost = false;

  const syncColors = () => {
    if (!probe) return false;
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = "#0a0a0a";
    probe.fillStyle = view.getComputedStyle(root).backgroundColor;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
    const key = `${r},${g},${b}`;
    if (key === colorKey) return false;
    colorKey = key;
    const ink = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.35;
    uniforms.uInk.value = ink ? 1 : 0;
    pointMaterial.blendDst = ink ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
    pointMaterial.needsUpdate = true;
    return true;
  };

  const measure = () => {
    const box = root.getBoundingClientRect();
    const text = anchor.getBoundingClientRect();
    horizon = clamp((text.top + text.height * 0.62 - box.top) / Math.max(box.height, 1), 0.08, 0.45);
  };

  const resize = () => {
    const nextWidth = Math.round(root.clientWidth);
    const nextHeight = Math.round(root.clientHeight);
    if (nextWidth < 2 || nextHeight < 2) return false;
    width = nextWidth;
    height = nextHeight;
    pixelRatio = Math.min(view.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    measure();
    return true;
  };

  const update = (dt: number) => {
    const ease = reduced ? 1 : 1 - Math.exp(-dt / 0.9);
    sea.height += (goal.height - sea.height) * ease;
    sea.chop += (goal.chop - sea.chop) * ease;
    sea.speed += (goal.speed - sea.speed) * ease;
    sea.foam += (goal.foam - sea.foam) * ease;
    if (!reduced) uniforms.uTime.value += dt * sea.speed;
    const time = uniforms.uTime.value;
    const follow = 1 - Math.exp(-dt * 2.2);
    lookX += ((reduced ? 0 : targetX) - lookX) * follow;
    lookY += ((reduced ? 0 : targetY) - lookY) * follow;
    const aspect = width / Math.max(height, 1);
    const tanHalf = Math.tan(toRadians(FOV) / 2);
    const pitch = Math.atan((1 - 2 * horizon) * tanHalf);
    camera.fov = FOV;
    camera.aspect = aspect;
    camera.position.set(lookX * 0.06, CAMERA_HEIGHT + Math.sin(time * 0.35) * 0.04, 0);
    camera.rotation.set(-pitch + lookY * 0.0125, -lookX * 0.022, Math.sin(time * 0.27) * 0.006);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    let rippling = false;
    ripples.forEach((ripple, index) => {
      if (ripple.age < 6) ripple.age += dt;
      const strength = ripple.age < 6 ? Math.exp(-ripple.age * 0.75) : 0;
      if (strength > 0.002) rippling = true;
      uniforms.uRipple.value[index].set(ripple.x, ripple.z, ripple.age * 2.2, strength);
    });
    const bottomAngle = pitch + toRadians(FOV) / 2 + 0.0125 + 0.03;
    const reach = aspect * tanHalf * 1.2;
    uniforms.uNear.value = (CAMERA_HEIGHT / Math.tan(bottomAngle)) * 0.8;
    uniforms.uSpread.value = Math.cos(pitch) * reach + Math.tan(0.03);
    uniforms.uSpreadBase.value = CAMERA_HEIGHT * Math.sin(pitch) * reach + 0.07 + 0.35;
    uniforms.uHeight.value = sea.height;
    uniforms.uFoam.value = sea.foam;
    uniforms.uWaveMotion.value.forEach((motion, index) => {
      motion.z = Math.min(sea.chop * steepness[index], 4);
    });
    uniforms.uFocal.value = height / 2 / tanHalf;
    uniforms.uPixelRatio.value = pixelRatio;
    const settling =
      Math.abs(goal.height - sea.height) + Math.abs(goal.chop - sea.chop) + Math.abs(goal.foam - sea.foam) > 0.002 ||
      Math.abs(lookX - (reduced ? 0 : targetX)) + Math.abs(lookY - (reduced ? 0 : targetY)) > 0.001;
    return rippling || settling;
  };

  const schedule = () => {
    if (destroyed || lost || !visible || raf) return;
    raf = view.requestAnimationFrame(frame);
  };

  function frame(now: number) {
    raf = 0;
    if (destroyed || lost) return;
    const dt = last && now - last < 100 ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    if (!width) resize();
    const busy = update(dt);
    renderer.render(scene, camera);
    if (!reduced || busy) schedule();
    else last = 0;
  }

  const isControl = (target: EventTarget | null) =>
    !!(target as Element | null)?.closest?.("a,button,input,select,textarea,label,[role=radio]");

  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const box = root.getBoundingClientRect();
    targetX = ((event.clientX - box.left) / Math.max(box.width, 1) - 0.5) * 2;
    targetY = (0.5 - (event.clientY - box.top) / Math.max(box.height, 1)) * 2;
    schedule();
  };

  const onLeave = () => {
    targetX = 0;
    targetY = 0;
    schedule();
  };

  const onDown = (event: PointerEvent) => {
    if (reduced || !event.isPrimary || isControl(event.target)) return;
    const box = root.getBoundingClientRect();
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.ray.intersectPlane(plane, hit) || hit.z > -0.5) return;
    const ripple = ripples[nextRipple];
    ripple.x = hit.x;
    ripple.z = hit.z;
    ripple.age = 0;
    nextRipple = (nextRipple + 1) % MAX_RIPPLES;
    schedule();
  };

  const refresh = () => {
    if (syncColors()) {
      if (!raf && visible) {
        update(0);
        renderer.render(scene, camera);
      }
      schedule();
    }
  };

  const onMotion = () => {
    reduced = motionQuery.matches;
    last = 0;
    schedule();
  };

  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    view.cancelAnimationFrame(raf);
    raf = 0;
  };

  const onRestored = () => {
    lost = false;
    colorKey = "";
    syncColors();
    schedule();
  };

  const resizeObserver = new ResizeObserver(() => {
    if (resize()) {
      if (!raf && visible) {
        update(0);
        renderer.render(scene, camera);
      }
      schedule();
    }
  });
  const intersection = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      last = 0;
      schedule();
    },
    { rootMargin: "80px" },
  );
  const themes = new MutationObserver(refresh);
  const scheme = view.matchMedia("(prefers-color-scheme: dark)");
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerleave", onLeave);
  root.addEventListener("pointerdown", onDown);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  motionQuery.addEventListener("change", onMotion);
  scheme.addEventListener("change", refresh);
  themes.observe(doc.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
  resizeObserver.observe(root);
  resizeObserver.observe(anchor);
  intersection.observe(root);
  syncColors();
  resize();

  return {
    setSea: (state: Sea) => {
      goal = { ...state };
      schedule();
    },
    destroy: () => {
      destroyed = true;
      view.cancelAnimationFrame(raf);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      root.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      motionQuery.removeEventListener("change", onMotion);
      scheme.removeEventListener("change", refresh);
      themes.disconnect();
      resizeObserver.disconnect();
      intersection.disconnect();
      points.dispose();
      surface.dispose();
      depthMaterial.dispose();
      pointMaterial.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

const sequence: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
};

const rise: Variants = {
  hidden: { opacity: 0, y: 14, filter: "blur(6px)" },
  show: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] },
  },
};

export function DashboardHero({ greeting, headline, metrics, className }: DashboardHeroProps = {}) {
  const items = metrics ?? DEMO_METRICS;
  const reduceMotion = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLHeadingElement>(null);
  const oceanRef = useRef<Ocean | null>(null);
  const optionsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const intentRef = useRef(0);
  const [active, setActive] = useState(metrics ? 0 : 2);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    const anchor = anchorRef.current;
    if (!section || !stage || !anchor) return;
    const initial = itemsRef.current[metrics ? 0 : 2] ?? itemsRef.current[0];
    const ocean = createOcean(section, stage, anchor, initial.sea);
    oceanRef.current = ocean;
    return () => {
      window.clearTimeout(intentRef.current);
      ocean?.destroy();
      oceanRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    oceanRef.current?.setSea(items[active]?.sea ?? items[0].sea);
  }, [active, items]);

  // Акселерометр: наклон телефона модулирует параметры моря.
  // iOS 13+ требует разрешения по жесту пользователя — показываем
  // кнопку «Enable tilt». На Android/Desktop события идут без разрешения.
  const [tiltPrompt, setTiltPrompt] = useState(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    // requestPermission есть и в десктопном Chrome — показываем кнопку
    // только на iOS (где без жеста события ориентации не приходят)
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOS && DOE && typeof DOE.requestPermission === "function") {
      setTiltPrompt(true); // iOS: ждём жест
    }

    const tilt = { g: 0, b: 0, seen: false };
    const smooth = { g: 0, b: 0 };
    let raf = 0;

    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      tilt.g = Math.max(-1, Math.min(1, e.gamma / 45));
      tilt.b = Math.max(-1, Math.min(1, (e.beta - 90) / 45));
      tilt.seen = true;
    };
    window.addEventListener("deviceorientation", onOrient);

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const ocean = oceanRef.current;
      if (!ocean || !tilt.seen) return;
      const sg = smooth.g + (tilt.g - smooth.g) * 0.08;
      const sb = smooth.b + (tilt.b - smooth.b) * 0.08;
      if (Math.abs(sg - smooth.g) < 0.001 && Math.abs(sb - smooth.b) < 0.001) return;
      smooth.g = sg;
      smooth.b = sb;
      const base = (itemsRef.current[activeRef.current] ?? itemsRef.current[0]).sea;
      // наклон вперёд-назад — высота волн, влево-вправо — скорость и рябь
      ocean.setSea({
        height: base.height * (1 + Math.abs(sb) * 0.35),
        chop: base.chop * (1 + Math.abs(sg) * 0.4),
        speed: base.speed * (1 + sg * 0.35),
        foam: base.foam * (1 + (Math.abs(sg) + Math.abs(sb)) * 0.15),
      });
    };
    raf = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("deviceorientation", onOrient);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Ambient-взаимодействие с океаном (НЕ с табами/метриками): раз в
  // 5–9 с (случайно, без ритма) в случайной точке поля анимации
  // «вспахивается» ряби — тот же механизм, что при реальном касании
  // пользователя. Событие dispatch-ится на фон океана, UI-контролы не
  // трогаем, реальный указатель пользователя — в приоритете.
  useEffect(() => {
    if (reduceMotion) return;
    const section = sectionRef.current;
    if (!section) return;
    let timer = 0;
    let lastRealMove = 0;
    const onRealMove = () => { lastRealMove = performance.now(); };
    section.addEventListener("pointermove", onRealMove, { passive: true });

    const fire = () => {
      const rect = section.getBoundingClientRect();
      // середина поля анимации: не залезая на заголовок и табы
      const x = rect.left + rect.width * (0.15 + Math.random() * 0.7);
      const y = rect.top + rect.height * (0.35 + Math.random() * 0.4);
      // не перебиваем живое взаимодействие
      if (performance.now() - lastRealMove > 2500) {
        section.dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerId: 99001,
          pointerType: "mouse",
          clientX: x,
          clientY: y,
        }));
      }
      timer = window.setTimeout(fire, 5000 + Math.random() * 4000);
    };
    timer = window.setTimeout(fire, 4500);
    return () => {
      window.clearTimeout(timer);
      section.removeEventListener("pointermove", onRealMove);
    };
  }, [reduceMotion]);

  const enableTilt = async () => {
    try {
      const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
      const res = DOE && DOE.requestPermission ? await DOE.requestPermission() : "granted";
      if (res === "granted") setTiltPrompt(false);
    } catch {
      /* пользователь отказал — кнопка остаётся */
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const keys: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    let next = -1;
    if (event.key in keys) next = (active + keys[event.key] + items.length) % items.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    setActive(next);
    optionsRef.current[next]?.focus();
  };

  const current = items[active];

  return (
    <section
      ref={sectionRef}
      className={
        "relative isolate flex min-h-[560px] w-full flex-col overflow-hidden bg-white px-4 pb-10 pt-14 text-neutral-950 dark:bg-neutral-950 dark:text-white sm:px-6 lg:px-8 lg:pb-12 " +
        (className ?? "")
      }
    >
      <div ref={stageRef} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" />
      <motion.div
        variants={sequence}
        initial={reduceMotion ? false : "hidden"}
        whileInView="show"
        viewport={{ once: true }}
        className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col justify-between gap-12 [text-shadow:0_0_24px_rgba(255,255,255,0.95)] dark:[text-shadow:0_0_24px_rgba(10,10,10,0.95)]"
      >
        <div className="max-w-[52rem]">
          {greeting && (
            <motion.p
              variants={rise}
              className="mb-3 text-sm uppercase tracking-[0.14em] text-neutral-500 dark:text-neutral-400"
            >
              {greeting}
            </motion.p>
          )}
          <motion.h1
            ref={anchorRef}
            variants={rise}
            className="grid items-end text-[clamp(2.6rem,5.8vw,5rem)] font-medium leading-[1] tracking-[-0.05em]"
          >
            {headline ? (
              <span>
                {headline.name} is{" "}
                <span className="text-[#c4650a] dark:text-[#ffb04f] privacy-amount">{headline.status}</span>
              </span>
            ) : (
              items.map((item, index) => (
                <span
                  key={item.name}
                  aria-hidden={index !== active}
                  className={`col-start-1 row-start-1 transition-opacity duration-300 ${
                    index === active ? "opacity-100" : "opacity-0"
                  }`}
                >
                  {item.name} is <span className="text-[#c4650a] dark:text-[#ffb04f] privacy-amount">{item.status}</span>
                </span>
              ))
            )}
          </motion.h1>
          <motion.p
            variants={rise}
            aria-live="polite"
            className="mt-5 max-w-[38ch] text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-300"
          >
            {current.detail}
          </motion.p>
        </div>

        <motion.div
          variants={rise}
          role="radiogroup"
          aria-label="Surf breaks"
          className="grid w-full grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4 lg:max-w-[52rem]"
        >
          {items.map((item, index) => {
            const selected = index === active;
            return (
              <button
                key={item.name}
                ref={(element) => {
                  optionsRef.current[index] = element;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(index)}
                onKeyDown={onKeyDown}
                onPointerEnter={(event) => {
                  if (event.pointerType !== "mouse") return;
                  window.clearTimeout(intentRef.current);
                  intentRef.current = window.setTimeout(() => setActive(index), 160);
                }}
                onPointerLeave={() => window.clearTimeout(intentRef.current)}
                className="group flex cursor-pointer flex-col items-start rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
              >
                <span
                  className={`text-2xl font-medium tabular-nums tracking-[-0.03em] transition-colors duration-300 sm:text-3xl ${
                    selected
                      ? "text-[#c4650a] dark:text-[#ffb04f]"
                      : "text-neutral-400 group-hover:text-neutral-700 dark:text-neutral-500 dark:group-hover:text-neutral-300"
                  }${selected ? " privacy-amount" : ""}`}
                >
                  {item.value}
                </span>
                <span
                  className={`mt-1 text-sm transition-colors duration-300 ${
                    selected ? "text-neutral-950 dark:text-white" : "text-neutral-500 dark:text-neutral-400"
                  }`}
                >
                  {item.place ? `${item.name}, ${item.place}` : item.name}
                </span>
              </button>
            );
          })}
        </motion.div>
      </motion.div>

      {/* iOS: разрешение на доступ к акселерометру требует жеста */}
      {tiltPrompt && (
        <button
          type="button"
          onClick={enableTilt}
          className="absolute bottom-4 right-4 z-20 inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[12px] font-medium"
          style={{
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.14)",
            color: "#F5F5F0",
            backdropFilter: "blur(8px)",
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 2v4M12 18v4M2 12h4M18 12h4" strokeLinecap="round" />
          </svg>
          Enable tilt
        </button>
      )}
    </section>
  );
}

export default DashboardHero;
