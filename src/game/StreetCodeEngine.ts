import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import type {
  ActiveWorkoutState,
  CharacterData,
  CompassMarkerSnapshot,
  FloatingPopup,
  GameMode,
  GymStationId,
  HudSnapshot,
  InteractiveSeatDef,
  LocationDef,
  MapBlipSnapshot,
  PlayerStats,
  RectBox,
  WorkoutStrikeKind,
} from './types';
import { soundEngine } from './audio';
import { createMaterialLibrary, createSkyDome, type MaterialLibrary } from './textures';
import {
  animateCharacter,
  makeFighter,
  normalizeAngle,
  playCharacterAttack,
  resetCharacterPose,
  turnToward,
} from './characters';
import {
  arenaTiers,
  buildWorld,
  CROSS_HALF,
  crossStreets,
  getLocation,
  getNeighborhood,
  LANE_X,
  locations,
  outfits,
  WORLD,
  type WorldHandles,
} from './world';

// Classic 2010s-era open-world 1950s filmic shader (linear HDR contrast curve + warm-cool grading)
const Era1950sGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    vignetteStrength: { value: 0.2 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float vignetteStrength;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = max(tex.rgb, vec3(0.0));
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Gentle 2010s-style S-curve toe/shoulder depth without crushing darks or blowing whites
      float shadowRich = smoothstep(0.0, 0.16, lum);
      col *= mix(0.88, 1.0, shadowRich);

      // Warm golden-afternoon highlights + subtle cool atmospheric shadow tint
      vec3 shadowTint = vec3(0.94, 0.98, 1.05);
      vec3 highlightTint = vec3(1.05, 1.00, 0.92);
      col *= mix(shadowTint, highlightTint, smoothstep(0.04, 0.58, lum));

      // Natural Kodachrome midtone saturation boost
      col = mix(vec3(lum), col, 1.08);

      // Soft cinematic lens vignette
      vec2 d = vUv - vec2(0.5);
      float vig = 1.0 - dot(d, d) * vignetteStrength * 1.45;
      col *= clamp(vig, 0.74, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

const SAVE_KEY = 'streetCodeSave14';
const PLAYER_RADIUS = 0.48;
const CAMERA_SENSITIVITY = 0.006;
const CAMERA_MIN_PITCH = 0.12;
const CAMERA_MAX_PITCH = 1.15;
const CAMERA_DISTANCE = 8.2;

const HEAVY_BAG_COMBO: { kind: WorkoutStrikeKind; hand: 'left' | 'right'; label: string }[] = [
  { kind: 'jab_left', hand: 'left', label: 'LEFT JAB' },
  { kind: 'cross_right', hand: 'right', label: 'RIGHT CROSS' },
  { kind: 'hook_left', hand: 'left', label: 'LEFT HOOK' },
  { kind: 'cross_right', hand: 'right', label: 'RIGHT CROSS' },
  { kind: 'jab_left', hand: 'left', label: 'LEFT JAB' },
  { kind: 'hook_right', hand: 'right', label: 'RIGHT BODY HOOK' },
  { kind: 'uppercut_left', hand: 'left', label: 'LEFT UPPERCUT' },
  { kind: 'uppercut_right', hand: 'right', label: 'RIGHT UPPERCUT' },
];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => Math.random() * (b - a) + a;
const choose = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
const feetFromUnits = (u: number) => Math.round((u * 3.28) / 5) * 5;
const titleCase = (t: string) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

function validNumber(value: unknown, fallback: number, min: number, max: number) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}

function getDirectionName(dx: number, dz: number) {
  const degrees = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  if (degrees < 22.5 || degrees >= 337.5) return 'NORTH';
  if (degrees < 67.5) return 'NORTHEAST';
  if (degrees < 112.5) return 'EAST';
  if (degrees < 157.5) return 'SOUTHEAST';
  if (degrees < 202.5) return 'SOUTH';
  if (degrees < 247.5) return 'SOUTHWEST';
  if (degrees < 292.5) return 'WEST';
  return 'NORTHWEST';
}

interface CivilianActor {
  model: THREE.Group;
  type: string;
  health: number;
  maxHealth: number;
  strength: number;
  defense: number;
  speed: number;
  courage: number;
  alive: boolean;
  fleeing: boolean;
  fighting: boolean;
  attackTimer: number;
  mode: 'walk' | 'pause';
  modeTimer: number;
  walkSpeed: number;
  talker: boolean;
  direction: THREE.Vector3;
  fall: boolean;
  fallTimer: number;
  homeAnchor?: THREE.Vector3;
  homeRadius?: number;
  laneBand?: { minX: number; maxX: number };
  soloAction?: string;
}

interface StoreEmployeeActor {
  storeId: 'grill' | 'diner' | 'shop';
  label: string;
  model: THREE.Group;
  homePos: THREE.Vector3;
  homeYaw: number;
  workAction: string;
}

interface EnemyActor {
  model: THREE.Group;
  health: number;
  maxHealth: number;
  strength: number;
  defense: number;
  speed: number;
  active: boolean;
  defeated: boolean;
  arena: boolean;
  attackTimer: number;
  fall: boolean;
  fallTimer: number;
}

interface PoliceActor {
  model: THREE.Group;
  health: number;
  maxHealth: number;
  strength: number;
  defense: number;
  speed: number;
  attackTimer: number;
  alive: boolean;
  fall: boolean;
  fallTimer: number;
  lifetime: number;
  disengaging: boolean;
}

interface PickupItem {
  mesh: THREE.Mesh;
  type: 'cash' | 'health';
  amount: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface WorldPopup {
  id: number;
  text: string;
  color: string;
  pos: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface EngineCallbacks {
  onMessage: (text: string, duration?: number) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onOpenInteractionMenu: (kind: string) => void;
  onContextLostChange: (lost: boolean) => void;
}

export class StreetCodeEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private fxaaPass: ShaderPass | null = null;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private sunlight!: THREE.DirectionalLight;
  private libs!: MaterialLibrary;
  private world!: WorldHandles;
  private clock = new THREE.Clock();
  private isSoftwareGl = false;
  private frameId = 0;
  private disposed = false;

  private playerModel!: THREE.Group;
  public player!: PlayerStats;
  public ownedOutfits: number[] = [0];

  private civilians: CivilianActor[] = [];
  private storeEmployees: StoreEmployeeActor[] = [];
  private enemies: EnemyActor[] = [];
  private police: PoliceActor[] = [];
  private pickups: PickupItem[] = [];
  private particles: Particle[] = [];
  private worldPopups: WorldPopup[] = [];
  private nextPopupId = 1;

  public gameMode: GameMode = 'city';
  private arenaActive = false;
  private arenaOpponent: EnemyActor | null = null;
  private arenaWave = 0;
  private arenaReturnPosition: THREE.Vector3 | null = null;
  private doorAnimation = 0;

  private attackCooldown = 0;
  private kickCooldown = 0;
  private dodgeCooldown = 0;
  private playerBlocking = false;
  private blockTimer: number | null = null;
  private playerDodging = false;
  private playerVelY = 0;
  private playerGrounded = true;
  private isSprinting = false;
  private gameOver = false;
  private menuOpen = false;

  private policeTimer = 0;
  private wantedTimer = 0;
  private witnessTimer = 0;
  private staminaRegen = 0;
  private cameraShake = 0;

  private cameraAngle = 0;
  private cameraPitch = 0.44;
  private cameraPointerId: number | null = null;
  private cameraLastX = 0;
  private cameraLastY = 0;
  private indoorCameraBlend = 0;
  private currentCameraDist = CAMERA_DISTANCE;

  private joystickX = 0;
  private joystickY = 0;
  private keys: Record<string, boolean> = {};

  private pendingPlayerHit: {
    target: EnemyActor | CivilianActor;
    damage: number;
    type: string;
    timer: number;
  } | null = null;

  private currentInteraction: { label: string; kind: string; action: () => void } | null = null;

  private activeSeat: InteractiveSeatDef | null = null;
  private sitRestTimer = 0;
  private jukeboxCooldown = 0;
  private hydrantCooldown = 0;

  // Interactive 3D Gym workout state
  private activeWorkout: {
    state: ActiveWorkoutState;
    speed: number;
    comboIndex: number;
    jumpPhase: number;
    barLift: number;
    barTargetLift: number;
    pendingBagImpact: {
      timer: number;
      dirX: number;
      dirZ: number;
      power: number;
      hitY: number;
      isPerfect: boolean;
      label: string;
    } | null;
    finishTimer: number | null;
  } | null = null;

  private hudSyncTimer = 0;
  private compassWidth = 360;

  // Reusable math helpers (zero GC in loop)
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private particleGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.loadSave();
    this.initRendererAndScene();
    this.initActors();
    this.bindEvents();
    this.applyOutfit(clamp(this.player.outfit, 0, outfits.length - 1));
    this.say('STREET CODE — WELCOME TO EAST MAIN! VISIT THE CITY GYM TO TRAIN.', 4800);
    this.startLoop();
  }

  private loadSave() {
    const defaults: PlayerStats = {
      health: 100,
      maxHealth: 100,
      cash: 0,
      reputation: 0,
      strength: 1,
      defense: 1,
      stamina: 100,
      maxStamina: 100,
      speed: 1,
      heat: 0,
      arenaRank: 0,
      wins: 0,
      outfit: 0,
      gymSessions: 0,
      drive: 65,
    };

    const limits: Record<keyof PlayerStats, [number, number]> = {
      health: [0, 1000],
      maxHealth: [1, 1000],
      cash: [0, 99999999],
      reputation: [-99999, 999999],
      strength: [1, 100],
      defense: [1, 100],
      stamina: [0, 1000],
      maxStamina: [1, 1000],
      speed: [0.5, 4],
      heat: [0, 100],
      arenaRank: [0, 4],
      wins: [0, 999999],
      outfit: [0, 5],
      gymSessions: [0, 999999],
      drive: [0, 100],
    };

    let saved: Record<string, unknown> = {};
    try {
      saved = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {};
    } catch {
      saved = {};
    }

    const p = {} as PlayerStats;
    for (const key of Object.keys(defaults) as (keyof PlayerStats)[]) {
      p[key] = validNumber(saved[key], defaults[key], limits[key][0], limits[key][1]);
    }
    p.health = Math.min(p.health, p.maxHealth);
    p.stamina = Math.min(p.stamina, p.maxStamina);
    this.player = p;

    const rawOutfits = Array.isArray(saved.ownedOutfits) ? saved.ownedOutfits : [0];
    this.ownedOutfits = [...new Set(rawOutfits.filter((v): v is number => Number.isInteger(v) && v >= 0 && v < 6))];
    if (!this.ownedOutfits.includes(0)) this.ownedOutfits.push(0);
    if (!this.ownedOutfits.includes(this.player.outfit)) this.ownedOutfits.push(this.player.outfit);
  }

  public saveGame() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ ...this.player, ownedOutfits: this.ownedOutfits }));
    } catch {
      // ignore storage quota errors
    }
  }

  private say(text: string, duration = 2600) {
    this.callbacks.onMessage(text, duration);
  }

  private initRendererAndScene() {
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc2a37e);
    this.scene.fog = new THREE.FogExp2(0xbea17e, 0.0046);

    this.camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 320);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    // Subtle PBR reflection map (kept low-intensity so diffuse whites never blow out)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmremGenerator.dispose();

    // Sky dome
    this.scene.add(createSkyDome());

    // Warm golden-afternoon 1950s sun + cool sky fill/rim lighting (physically calibrated)
    const hemi = new THREE.HemisphereLight(0xc2d8ef, 0x4b3e31, 0.72);
    this.scene.add(hemi);

    this.sunlight = new THREE.DirectionalLight(0xffe0b5, 1.55);
    this.sunlight.position.set(-35, 50, 25);
    this.sunlight.castShadow = !this.isSoftwareGl;
    this.sunlight.shadow.mapSize.set(2048, 2048);
    this.sunlight.shadow.camera.left = -44;
    this.sunlight.shadow.camera.right = 44;
    this.sunlight.shadow.camera.top = 44;
    this.sunlight.shadow.camera.bottom = -44;
    this.sunlight.shadow.camera.near = 5;
    this.sunlight.shadow.camera.far = 140;
    this.sunlight.shadow.bias = -0.0004;
    this.sunlight.shadow.normalBias = 0.018;
    this.sunlight.shadow.radius = 2.4;
    this.scene.add(this.sunlight);
    this.scene.add(this.sunlight.target);

    const rimLight = new THREE.DirectionalLight(0x9dc2e8, 0.32);
    rimLight.position.set(35, 22, -40);
    this.scene.add(rimLight);

    this.libs = createMaterialLibrary(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildWorld(this.scene, this.libs);

    if (!this.isSoftwareGl) {
      const rt = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(w * dpr)),
        Math.max(1, Math.floor(h * dpr)),
        {
          type: THREE.HalfFloatType,
          samples: 4,
        }
      );
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      // Bloom threshold well above sunlit white surfaces so only intense lamps/headlights glow
      this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.14, 0.35, 1.45));
      this.composer.addPass(new ShaderPass(Era1950sGradeShader));
      this.composer.addPass(new OutputPass());
      this.fxaaPass = new ShaderPass(FXAAShader);
      this.fxaaPass.uniforms['resolution'].value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
      this.composer.addPass(this.fxaaPass);
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private pickSidewalkZ(): number {
    for (let attempt = 0; attempt < 20; attempt++) {
      const z = rand(-66, 66);
      if (!crossStreets.some((cs) => Math.abs(z - cs.z) < CROSS_HALF + 0.9)) return z;
    }
    return 6;
  }

  private initActors() {
    this.playerModel = makeFighter(this.libs, 0x253c56, 0xc58e68, 'greaser');
    this.playerModel.position.set(0, 0, 14);
    (this.playerModel.userData as CharacterData).isPlayer = true;
    this.scene.add(this.playerModel);

    this.camera.position.set(0, 6.5, 22.5);

    // Street pedestrians strictly on sidewalks (never standing/walking in middle of roads)
    for (let i = 0; i < 26; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const laneBand = side < 0 ? { minX: -10.7, maxX: -7.65 } : { minX: 7.65, maxX: 10.7 };
      const c = this.spawnCivilian(rand(laneBand.minX, laneBand.maxX), this.pickSidewalkZ());
      c.laneBand = laneBand;
      c.direction.set(rand(-0.16, 0.16), 0, choose([-1, 1])).normalize();
    }
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const laneBand = side < 0 ? { minX: -10.7, maxX: -7.65 } : { minX: 7.65, maxX: 10.7 };
      const x = side * 8.95;
      const z = this.pickSidewalkZ();
      const a = this.spawnCivilian(x, z);
      const b = this.spawnCivilian(x + side * 0.55, z + 0.78);
      for (const o of [a, b]) {
        o.laneBand = laneBand;
        o.mode = 'pause';
        o.modeTimer = rand(12, 28);
      }
      a.talker = true;
      b.talker = false;
    }
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const laneBand =
        side < 0
          ? { minX: LANE_X - 4.65, maxX: LANE_X - 3.45 }
          : { minX: LANE_X + 3.45, maxX: LANE_X + 4.65 };
      const c = this.spawnCivilian(rand(laneBand.minX, laneBand.maxX), this.pickSidewalkZ());
      c.laneBand = laneBand;
      c.direction.set(rand(-0.14, 0.14), 0, choose([-1, 1])).normalize();
    }

    // Store Employees behind each counter (Prime Cut Grill, Rocket Diner, Greaser Threads)
    const grillLoc = getLocation('grill');
    const dinerLoc = getLocation('diner');
    const shopLoc = getLocation('shop');
    const gymLoc = getLocation('gym');

    const addEmployee = (
      storeId: 'grill' | 'diner' | 'shop',
      label: string,
      x: number,
      z: number,
      yaw: number,
      style: 'chef' | 'diner_staff' | 'clerk',
      color: number,
      skin: number,
      workAction: string
    ) => {
      const model = makeFighter(this.libs, color, skin, style);
      model.position.set(x, 0, z);
      model.rotation.y = yaw;
      this.scene.add(model);
      this.storeEmployees.push({
        storeId,
        label,
        model,
        homePos: new THREE.Vector3(x, 0, z),
        homeYaw: yaw,
        workAction,
      });
    };

    addEmployee(
      'grill',
      'ORDER FROM CHEF — PRIME CUT GRILL',
      grillLoc.x - 4.35,
      grillLoc.z + 1.1,
      Math.PI / 2,
      'chef',
      0xf4f1ea,
      0xc58e68,
      'cook'
    );
    addEmployee(
      'diner',
      'ORDER AT COUNTER — ROCKET DINER',
      dinerLoc.x + 4.45,
      dinerLoc.z,
      -Math.PI / 2,
      'diner_staff',
      0x2f8f8a,
      0xd9a47c,
      'wipe'
    );
    addEmployee(
      'shop',
      'BROWSE WITH TAILOR — GREASER THREADS',
      shopLoc.x + 4.85,
      shopLoc.z,
      -Math.PI / 2,
      'clerk',
      0x344f70,
      0xc58e68,
      'wipe'
    );

    // Venue Patrons inside Prime Cut Grill, Rocket Diner, Greaser Threads, and City Gym
    const spawnVenuePair = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      anchorX: number,
      anchorZ: number,
      radius: number
    ) => {
      const a = this.spawnCivilian(ax, az);
      const b = this.spawnCivilian(bx, bz);
      const anchor = new THREE.Vector3(anchorX, 0, anchorZ);
      a.homeAnchor = anchor;
      a.homeRadius = radius;
      a.mode = 'pause';
      a.modeTimer = rand(10, 22);
      a.talker = true;
      b.homeAnchor = anchor;
      b.homeRadius = radius;
      b.mode = 'pause';
      b.modeTimer = rand(10, 22);
      b.talker = false;
    };

    // Prime Cut Grill: 2 indoor diners chatting + 1 patron browsing + 2 sidewalk regulars outside
    spawnVenuePair(
      grillLoc.x + 0.5,
      grillLoc.z - 1.3,
      grillLoc.x + 2.2,
      grillLoc.z - 1.1,
      grillLoc.x + 1.2,
      grillLoc.z - 0.6,
      2.6
    );
    const grillSolo = this.spawnCivilian(grillLoc.x - 1.1, grillLoc.z + 1.6);
    grillSolo.homeAnchor = new THREE.Vector3(grillLoc.x - 0.8, 0, grillLoc.z + 1.2);
    grillSolo.homeRadius = 2.4;
    grillSolo.mode = 'pause';
    grillSolo.modeTimer = rand(6, 14);
    spawnVenuePair(
      grillLoc.x + 7.4,
      grillLoc.z + 2.5,
      grillLoc.x + 7.4,
      grillLoc.z + 4.1,
      grillLoc.x + 7.5,
      grillLoc.z + 3.2,
      3.0
    );

    // Rocket Diner indoor patrons
    spawnVenuePair(
      dinerLoc.x - 1.2,
      dinerLoc.z - 1.2,
      dinerLoc.x + 0.5,
      dinerLoc.z - 0.8,
      dinerLoc.x - 0.2,
      dinerLoc.z,
      2.6
    );

    // Greaser Threads indoor shoppers
    spawnVenuePair(
      shopLoc.x - 1.6,
      shopLoc.z - 1.2,
      shopLoc.x + 0.4,
      shopLoc.z + 1.1,
      shopLoc.x - 0.4,
      shopLoc.z,
      2.8
    );

    // City Gym indoor members stretching & resting
    spawnVenuePair(
      gymLoc.x - 3.6,
      gymLoc.z + 3.0,
      gymLoc.x + 3.4,
      gymLoc.z - 3.2,
      gymLoc.x,
      gymLoc.z,
      4.5
    );

    // Street gangs (loitering on sidewalks & alley corners, never middle of road)
    for (let i = 0; i < 7; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const ex = side * rand(8.1, 12.1);
      const ez = this.pickSidewalkZ();
      const rival = this.spawnEnemy(ex, ez, rand(7, 15), 100, false);
      this.keepActorInCity(rival.model);
    }
  }

  private spawnCivilian(x: number, z: number): CivilianActor {
    const roll = Math.random();
    const type = roll < 0.25 ? 'weak' : roll < 0.72 ? 'average' : roll < 0.93 ? 'tough' : 'fighter';
    const ranges: Record<string, { health: [number, number]; strength: [number, number]; defense: [number, number]; speed: [number, number]; courage: [number, number] }> = {
      weak: { health: [35, 55], strength: [2, 5], defense: [1, 3], speed: [4, 7], courage: [1, 15] },
      average: { health: [55, 85], strength: [4, 9], defense: [3, 7], speed: [3, 6], courage: [20, 55] },
      tough: { health: [85, 120], strength: [8, 15], defense: [7, 12], speed: [3, 6], courage: [55, 85] },
      fighter: { health: [110, 150], strength: [13, 22], defense: [10, 18], speed: [4, 7], courage: [85, 100] },
    };
    const r = ranges[type];
    const health = rand(...r.health);

    const model = makeFighter(
      this.libs,
      choose([0x5b6872, 0x7c4438, 0x3b5948, 0x282c38, 0x8b8069]),
      choose([0xc58e68, 0x80583f, 0xe0b58e, 0xd9a47c, 0x9a6a48]),
      'civilian'
    );
    model.position.set(x, 0, z);
    model.rotation.y = rand(-Math.PI, Math.PI);
    this.scene.add(model);

    const actor: CivilianActor = {
      model,
      type,
      health,
      maxHealth: health,
      strength: rand(...r.strength),
      defense: rand(...r.defense),
      speed: rand(...r.speed),
      courage: rand(...r.courage),
      alive: true,
      fleeing: false,
      fighting: false,
      attackTimer: rand(0.5, 2),
      mode: Math.random() < 0.5 ? 'walk' : 'pause',
      modeTimer: rand(1, 6),
      walkSpeed: rand(1.1, 1.5),
      talker: Math.random() < 0.5,
      direction: new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize(),
      fall: false,
      fallTimer: 0,
      soloAction: choose(['weight', 'watch', 'hips', 'stretch']),
    };
    this.civilians.push(actor);
    return actor;
  }

  private spawnEnemy(x: number, z: number, strength = 12, health = 100, arena = false): EnemyActor {
    const style = Math.random() < 0.25 ? 'mobster' : 'greaser';
    const model = makeFighter(
      this.libs,
      arena ? 0x751f25 : style === 'mobster' ? 0x262626 : 0x49302a,
      0xb47a55,
      style
    );
    model.position.set(x, 0, z);
    this.scene.add(model);

    const e: EnemyActor = {
      model,
      health,
      maxHealth: health,
      strength,
      defense: arena ? rand(5, 12) : rand(2, 9),
      speed: arena ? rand(3, 4.5) : rand(2.5, 4.2),
      active: arena,
      defeated: false,
      arena,
      attackTimer: rand(0.5, 1.5),
      fall: false,
      fallTimer: 0,
    };
    this.enemies.push(e);
    return e;
  }

  private spawnPolice() {
    const model = makeFighter(this.libs, 0x183b70, 0xc58e68, 'police');
    const px = this.playerModel.position.x;
    const pz = this.playerModel.position.z;
    const candidates = [
      new THREE.Vector3(px + 12, 0, pz - 15),
      new THREE.Vector3(px - 12, 0, pz - 15),
      new THREE.Vector3(px + 15, 0, pz + 10),
      new THREE.Vector3(px - 15, 0, pz + 10),
    ];
    model.position.copy(choose(candidates));
    this.keepActorInCity(model);
    this.scene.add(model);

    this.police.push({
      model,
      health: 120,
      maxHealth: 120,
      strength: 15,
      defense: 10,
      speed: 4.5,
      attackTimer: 1,
      alive: true,
      fall: false,
      fallTimer: 0,
      lifetime: 90,
      disengaging: false,
    });
    this.say('POLICE HAVE ARRIVED!');
  }

  // =========================================================
  // PUBLIC API FOR REACT HUD
  // =========================================================

  public setMenuOpen(open: boolean) {
    this.menuOpen = open;
  }

  public setCompassWidth(w: number) {
    this.compassWidth = Math.max(200, w);
  }

  public setJoystick(x: number, y: number) {
    this.joystickX = x;
    this.joystickY = y;
  }

  public toggleMute() {
    soundEngine.muted = !soundEngine.muted;
    this.emitHud();
  }

  public triggerInteraction() {
    soundEngine.unlock();
    if (this.activeWorkout) {
      this.triggerWorkoutAction();
      return;
    }
    if (this.currentInteraction) {
      this.currentInteraction.action();
    }
  }

  public applyOutfit(index: number) {
    const outfit = outfits[index];
    if (!outfit) return;
    this.player.outfit = index;
    const data = this.playerModel.userData as CharacterData;
    data.mats.jacket.color.setHex(outfit.jacket);
    data.mats.pants.color.setHex(outfit.pants);
    this.saveGame();
    this.emitHud();
  }

  public buyOrEquipOutfit(index: number): string {
    const o = outfits[index];
    if (!o) return 'INVALID OUTFIT.';
    if (index === this.player.outfit) return 'YOU ARE ALREADY WEARING THIS.';
    if (!this.ownedOutfits.includes(index)) {
      if (this.player.cash < o.cost) return 'NOT ENOUGH CASH.';
      this.player.cash -= o.cost;
      this.ownedOutfits.push(index);
      soundEngine.playCash();
    }
    this.applyOutfit(index);
    this.say('OUTFIT EQUIPPED!');
    return 'OUTFIT EQUIPPED!';
  }

  public buyGymUpgrade(key: 'strength' | 'defense' | 'speed' | 'maxHealth' | 'maxStamina', cost: number, label: string) {
    soundEngine.unlock();
    if (this.player.cash < cost) return this.say('NOT ENOUGH CASH.');
    if (key === 'speed' && this.player.speed >= 4) return this.say('SPEED IS ALREADY MAXED OUT.');
    if (key === 'strength' && this.player.strength >= 100) return this.say('STRENGTH IS ALREADY MAXED OUT.');
    if (key === 'defense' && this.player.defense >= 100) return this.say('DEFENSE IS ALREADY MAXED OUT.');

    this.player.cash -= cost;
    if (key === 'maxHealth') {
      this.player.maxHealth = Math.min(1000, this.player.maxHealth + 15);
      this.player.health = this.player.maxHealth;
    } else if (key === 'maxStamina') {
      this.player.maxStamina = Math.min(1000, this.player.maxStamina + 15);
      this.player.stamina = this.player.maxStamina;
    } else {
      this.player[key] = Math.min(key === 'speed' ? 4 : 100, Number((this.player[key] + (key === 'speed' ? 0.25 : 1)).toFixed(2)));
    }
    soundEngine.playStatUp();
    this.saveGame();
    this.say(`${label} UPGRADED!`);
    this.emitHud();
  }

  public buyDinerItem(
    name: string,
    cost: number,
    health: number,
    staminaDelta: number,
    driveGain: number,
    heat: number
  ) {
    soundEngine.unlock();
    if (this.player.cash < cost) return this.say('NOT ENOUGH CASH.');
    const healthFull = this.player.health >= this.player.maxHealth - 0.5;
    const driveFull = this.player.drive >= 99.5;
    const useless = (health <= 0 || healthFull) && (driveGain <= 0 || driveFull) && heat === 0;
    if (useless) return this.say("YOU'RE ALREADY FIRED UP & STUFFED.");

    this.player.cash -= cost;
    if (health > 0) {
      this.player.health = Math.min(this.player.maxHealth, this.player.health + health);
    }
    this.player.stamina = clamp(this.player.stamina + staminaDelta, 0, this.player.maxStamina);
    this.player.drive = clamp(this.player.drive + driveGain, 0, 100);
    if (heat > 0) this.player.heat = Math.max(0, this.player.heat - heat);

    soundEngine.playCash();
    this.spawnBurst(this.playerModel.position.clone().setY(1.5), 0xf472b6, 8);
    this.addPopup(
      this.playerModel.position.clone().setY(2.05),
      `+${driveGain} DRIVE${staminaDelta < 0 ? ` · ${staminaDelta} STM` : ''}`,
      '#f472b6'
    );
    this.saveGame();
    this.say(`${name}: HIT THE SPOT! +${driveGain} DRIVE${staminaDelta < 0 ? ` (${staminaDelta} STAMINA)` : ''}.`);
    this.emitHud();
  }

  public buyGrillItem(
    name: string,
    cost: number,
    health: number,
    stamina: number,
    strengthGain: number,
    defenseGain: number,
    driveGain: number
  ) {
    soundEngine.unlock();
    if (this.player.cash < cost) return this.say('NOT ENOUGH CASH.');
    const healthFull = this.player.health >= this.player.maxHealth - 0.5;
    const staminaFull = this.player.stamina >= this.player.maxStamina - 0.5;
    const driveFull = this.player.drive >= 99.5;
    const noStats = strengthGain <= 0 && defenseGain <= 0;
    if (noStats && (health <= 0 || healthFull) && (stamina <= 0 || staminaFull) && (driveGain <= 0 || driveFull)) {
      return this.say("YOU'RE ALREADY PEAKED & FUELED UP.");
    }

    this.player.cash -= cost;
    if (health > 0) this.player.health = Math.min(this.player.maxHealth, this.player.health + health);
    if (stamina > 0) this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + stamina);
    if (strengthGain > 0) {
      this.player.strength = Math.min(100, this.player.strength + strengthGain);
    }
    if (defenseGain > 0) {
      this.player.defense = Math.min(100, this.player.defense + defenseGain);
    }
    if (driveGain > 0) {
      this.player.drive = clamp(this.player.drive + driveGain, 0, 100);
    }

    if (strengthGain > 0 || defenseGain > 0) soundEngine.playStatUp();
    else soundEngine.playCash();

    const parts: string[] = [];
    if (health > 0) parts.push(`+${health} HP`);
    if (stamina > 0) parts.push(`+${stamina} STM`);
    if (strengthGain > 0) parts.push(`+${strengthGain} STR`);
    if (defenseGain > 0) parts.push(`+${defenseGain} DEF`);
    if (driveGain > 0) parts.push(`+${driveGain} DRV`);

    this.spawnBurst(this.playerModel.position.clone().setY(1.5), 0x4ade80, 10);
    this.addPopup(this.playerModel.position.clone().setY(2.1), parts.join(' · '), '#4ade80');
    this.saveGame();
    this.say(`${name}: CLEAN FUEL! ${parts.join(', ')}.`, 3500);
    this.emitHud();
  }

  public startArena(index: number): boolean {
    soundEngine.unlock();
    if (this.arenaActive || this.gameMode !== 'city' || this.gameOver) return false;
    this.standUp(true);
    const tier = arenaTiers[index];
    if (!tier || index > this.player.arenaRank) return false;
    if (this.player.drive < 15) {
      this.say('LOW DRIVE! HIT ROCKET DINER FOR A TREAT TO REBUILD MOTIVATION.');
      return false;
    }
    if (this.player.health < 25) {
      this.say('RECOVER SOME HEALTH FIRST.');
      return false;
    }
    if (this.player.stamina < 20) {
      this.say('RECOVER YOUR STAMINA FIRST.');
      return false;
    }

    this.player.drive = Math.max(0, this.player.drive - 8);
    this.arenaReturnPosition = this.playerModel.position.clone();
    this.gameMode = 'arena';
    this.arenaActive = true;
    this.arenaWave = index;

    if (this.arenaOpponent) this.removeArenaOpponent();

    this.playerBlocking = false;
    this.playerDodging = false;

    const ac = this.world.arenaCenter;
    this.playerModel.position.set(ac.x, 0, ac.z + 3);
    this.playerModel.rotation.y = Math.PI;

    this.arenaOpponent = this.spawnEnemy(ac.x, ac.z - 3, tier.strength, tier.health, true);
    this.arenaOpponent.defense = tier.defense;
    this.arenaOpponent.speed = tier.speed;
    this.arenaOpponent.active = true;

    soundEngine.playBell();
    this.say(`ROUND: ${tier.name} | PRIZE: $${tier.prize}`, 4500);
    this.emitHud();
    return true;
  }

  public leaveArena() {
    if (!this.arenaActive) return;
    this.removeArenaOpponent();
    this.arenaActive = false;
    this.gameMode = 'city';
    if (this.arenaReturnPosition) this.playerModel.position.copy(this.arenaReturnPosition);
    resetCharacterPose(this.playerModel);
    this.say('RETURNED TO THE CITY.');
    this.emitHud();
  }

  public getLocationSummary(id: LocationDef['id']): string {
    const loc = getLocation(id);
    const info = this.describeLocation(loc);
    return info.feet <= 15
      ? `YOU ARE AT ${loc.name}.`
      : `${loc.name} — ${info.feet} FEET ${info.direction}.`;
  }

  // =========================================================
  // INTERACTIVE OBJECTS (BENCHES, STOOLS, JUKEBOX, HYDRANTS)
  // =========================================================

  public sitOnSeat(seat: InteractiveSeatDef) {
    soundEngine.unlock();
    if (this.gameMode !== 'city' || this.activeWorkout || this.gameOver) return;
    this.activeSeat = seat;
    this.sitRestTimer = 0;
    this.isSprinting = false;
    this.playerBlocking = false;
    this.playerGrounded = true;
    this.playerVelY = 0;
    this.playerModel.position.set(seat.x, 0, seat.z);
    this.playerModel.rotation.y = seat.facingYaw;
    const pData = this.playerModel.userData as CharacterData;
    pData.sitMode = { seatY: seat.seatY, kind: seat.kind };
    this.say(
      seat.kind === 'stool'
        ? 'TAKING A SEAT AT THE COUNTER — MOVE OR PRESS [E] TO STAND UP.'
        : 'TAKING A BREATHER — RESTING RESTORES STAMINA, HEALTH & DRIVE.',
      3400
    );
    this.emitHud();
  }

  public standUp(quiet = false) {
    if (!this.activeSeat) return;
    const prev = this.activeSeat;
    this.activeSeat = null;
    const pData = this.playerModel.userData as CharacterData;
    pData.sitMode = null;
    resetCharacterPose(this.playerModel);
    this.playerModel.position.set(prev.standX, 0, prev.standZ);
    this.enforceWorldBoundaries();
    this.saveGame();
    if (!quiet) this.say('BACK ON YOUR FEET.', 1600);
    this.emitHud();
  }

  private playJukebox() {
    soundEngine.unlock();
    if (this.jukeboxCooldown > 0) {
      this.say('JUKEBOX IS ALREADY SPINNING A RECORD.');
      return;
    }
    if (this.player.cash < 2) {
      this.say('NEED $2 FOR THE JUKEBOX.');
      return;
    }
    this.player.cash -= 2;
    this.jukeboxCooldown = 12;
    this.player.drive = clamp(this.player.drive + 15, 0, 100);
    soundEngine.playJukebox();
    this.spawnBurst(this.world.jukeboxPos.clone().setY(1.8), 0xfbbf24, 12);
    this.addPopup(this.world.jukeboxPos.clone().setY(2.3), '+15 DRIVE ♪', '#fbbf24');
    this.say('JUKEBOX SPINNING 1950s ROCK! +15 DRIVE.', 3200);
    this.saveGame();
    this.emitHud();
  }

  private openFireHydrant(hydrantPos: THREE.Vector3) {
    soundEngine.unlock();
    if (this.hydrantCooldown > 0) {
      this.say('HYDRANT PRESSURE RECHARGING...');
      return;
    }
    this.hydrantCooldown = 10;
    this.player.heat = Math.max(0, this.player.heat - 8);
    this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 10);
    soundEngine.playWaterSplash();
    this.spawnBurst(hydrantPos.clone().setY(0.85), 0x7dd3fc, 16);
    this.addPopup(hydrantPos.clone().setY(1.6), 'COOLED OFF! +10 STM', '#38bdf8');
    this.say(
      this.player.heat > 0 ? 'HYDRANT SPLASH! COOLED DOWN (-8 HEAT, +10 STAMINA).' : 'HYDRANT SPLASH! +10 STAMINA.',
      3000
    );
    this.saveGame();
    this.emitHud();
  }

  // =========================================================
  // INTERACTIVE 3D GYM TRAINING DRILLS
  // =========================================================

  public startGymWorkout(stationId: GymStationId) {
    soundEngine.unlock();
    if (this.activeWorkout || this.gameMode !== 'city' || this.gameOver) return;
    this.standUp(true);
    const station = this.world.gymSystem.stations.find((s) => s.id === stationId);
    if (!station) return;

    if (this.player.drive < 15) {
      this.say('BURNED OUT! GRAB A TREAT AT ROCKET DINER TO RECHARGE YOUR DRIVE.');
      return;
    }

    const staminaCost = this.player.drive < 30 ? Math.ceil(station.staminaCost * 1.3) : station.staminaCost;
    if (this.player.stamina < staminaCost) {
      this.say('TOO TIRED! DRINK WATER OR EAT AT PRIME CUT GRILL.');
      return;
    }

    this.player.stamina = Math.max(0, this.player.stamina - staminaCost);
    this.playerModel.position.set(station.worldX, 0, station.worldZ);
    this.playerModel.rotation.y = station.facingYaw;

    const pData = this.playerModel.userData as CharacterData;
    pData.workoutMode = stationId;
    pData.workoutPulse = 0;

    if (stationId === 'jump_rope') {
      this.world.gymSystem.setJumpRopePhase(0, true);
    }

    const isAlternating = stationId === 'heavy_bag' || stationId === 'speed_bag';
    const firstCombo = HEAVY_BAG_COMBO[0];
    const nextStrikeLabel =
      stationId === 'heavy_bag'
        ? firstCombo.label
        : stationId === 'speed_bag'
          ? 'LEFT SPEED SNAP'
          : stationId === 'bench_press'
            ? 'DRIVE UP'
            : 'TIMED HOP';

    const firedUp = this.player.drive >= 70;
    this.activeWorkout = {
      state: {
        station: stationId,
        title: station.name,
        rewardText: station.rewardText,
        repsDone: 0,
        targetReps: station.targetReps,
        perfectHits: 0,
        streak: 0,
        mode: isAlternating ? 'alternating_circles' : 'single_circle',
        activeHand: 'left',
        nextStrikeLabel,
        ringProgress: 0,
        sweetStart: firedUp ? 0.61 : 0.66,
        sweetEnd: firedUp ? 1.18 : 1.14,
        perfectCenter: 0.9,
        leftFlash: 0,
        rightFlash: 0,
        feedback: isAlternating
          ? 'ALTERNATE LEFT & RIGHT CIRCLES AS THE RING CLOSES!'
          : 'TAP THE CIRCLE AS THE RING CLOSES IN!',
        feedbackTone: 'neutral',
        lastHitAt: 0,
      },
      speed: stationId === 'speed_bag' ? 1.18 : stationId === 'heavy_bag' ? 0.98 : 0.92,
      comboIndex: 0,
      jumpPhase: 0,
      barLift: 0,
      barTargetLift: 0,
      pendingBagImpact: null,
      finishTimer: null,
    };

    this.say(
      isAlternating
        ? `${station.name} — TAP LEFT & RIGHT CIRCLES IN RHYTHM!`
        : `${station.name} — TAP AS THE RING LOCKS IN!`,
      3400
    );
    this.emitHud();
  }

  public cancelGymWorkout() {
    if (!this.activeWorkout) return;
    const prevStation = this.activeWorkout.state.station;
    const pData = this.playerModel.userData as CharacterData;
    pData.workoutMode = null;
    pData.workoutPulse = 0;
    this.world.gymSystem.setBenchBarOffset(0);
    this.world.gymSystem.setJumpRopePhase(0, false);
    resetCharacterPose(this.playerModel);
    // Step clear of bench press collider when standing up
    if (prevStation === 'bench_press') {
      this.playerModel.position.x += 1.25;
    }
    this.activeWorkout = null;
    this.emitHud();
  }

  public triggerWorkoutAction(hand?: 'left' | 'right') {
    if (!this.activeWorkout) return;
    const w = this.activeWorkout;
    if (w.finishTimer !== null) return;
    const s = w.state;
    const now = performance.now();
    if (now - s.lastHitAt < 140) return;
    s.lastHitAt = now;

    // Check alternating hand accuracy when playing Left/Right circle drills
    if (s.mode === 'alternating_circles' && hand && hand !== s.activeHand) {
      s.streak = 0;
      s.feedback = `WRONG HAND — THROW ${s.activeHand.toUpperCase()}!`;
      s.feedbackTone = 'miss';
      soundEngine.playBlock();
      this.emitHud();
      return;
    }

    const pData = this.playerModel.userData as CharacterData;
    const prog = s.ringProgress;
    const isGood = prog >= s.sweetStart && prog <= s.sweetEnd;
    const isPerfect = Math.abs(prog - s.perfectCenter) <= 0.12;

    if (!isGood) {
      s.streak = 0;
      s.feedback = prog < s.sweetStart ? 'TOO EARLY — WAIT FOR THE RING!' : 'TOO LATE — KEEP YOUR RHYTHM!';
      s.feedbackTone = 'miss';
      s.ringProgress = 0.04;
      soundEngine.playBlock();
      this.emitHud();
      return;
    }

    s.repsDone++;
    s.streak++;
    if (isPerfect) s.perfectHits++;

    if (s.mode === 'alternating_circles') {
      if (s.activeHand === 'left') s.leftFlash = 1;
      else s.rightFlash = 1;
    } else {
      s.leftFlash = 1;
    }

    pData.workoutPulse = 1;

    if (s.station === 'heavy_bag') {
      const strike = HEAVY_BAG_COMBO[w.comboIndex % HEAVY_BAG_COMBO.length];
      playCharacterAttack(this.playerModel, strike.kind);

      const fwdX = Math.sin(this.playerModel.rotation.y);
      const fwdZ = Math.cos(this.playerModel.rotation.y);
      const rightX = Math.cos(this.playerModel.rotation.y);
      const rightZ = -Math.sin(this.playerModel.rotation.y);

      let impX = fwdX;
      let impZ = fwdZ;
      let power = isPerfect ? 3.8 : 2.6;
      let hitY = 1.65;

      if (strike.kind === 'hook_left' || strike.kind === 'hook_right') {
        const lat = strike.kind === 'hook_left' ? -0.78 : 0.78;
        impX = fwdX * 0.7 + rightX * lat;
        impZ = fwdZ * 0.7 + rightZ * lat;
        power = isPerfect ? 4.6 : 3.2;
        hitY = strike.kind === 'hook_right' ? 1.32 : 1.62;
      } else if (strike.kind === 'uppercut_left' || strike.kind === 'uppercut_right') {
        power = isPerfect ? 5.1 : 3.5;
        hitY = 1.25;
      } else if (strike.kind === 'cross_right') {
        power = isPerfect ? 4.5 : 3.1;
      }

      w.pendingBagImpact = {
        timer: strike.kind.includes('hook') || strike.kind.includes('uppercut') ? 0.14 : 0.1,
        dirX: impX,
        dirZ: impZ,
        power,
        hitY,
        isPerfect,
        label: isPerfect ? `CRUSHING ${strike.label}!` : `${strike.label}!`,
      };

      s.feedback = isPerfect ? `CRUSHING ${strike.label}!` : `SOLID ${strike.label}!`;
      s.feedbackTone = isPerfect ? 'perfect' : 'good';

      w.comboIndex = (w.comboIndex + 1) % HEAVY_BAG_COMBO.length;
      const nextCombo = HEAVY_BAG_COMBO[w.comboIndex];
      s.activeHand = nextCombo.hand;
      s.nextStrikeLabel = nextCombo.label;
    } else if (s.station === 'speed_bag') {
      pData.attackSide = s.activeHand === 'left' ? -1 : 1;
      this.world.gymSystem.impulseSpeedBag(isPerfect ? 20 : 13);
      soundEngine.playSpeedBag(isPerfect);
      this.spawnBurst(this.playerModel.position.clone().setY(1.95), isPerfect ? 0xfbbf24 : 0xfde68a, 5);
      this.addPopup(
        this.playerModel.position.clone().setY(2.25),
        isPerfect ? 'LIGHTNING!' : 'SNAP!',
        isPerfect ? '#fbbf24' : '#93c5fd'
      );
      s.feedback = isPerfect ? 'LIGHTNING HANDS!' : 'CLEAN RHYTHM!';
      s.feedbackTone = isPerfect ? 'perfect' : 'good';
      s.activeHand = s.activeHand === 'left' ? 'right' : 'left';
      s.nextStrikeLabel = s.activeHand === 'left' ? 'LEFT SPEED SNAP' : 'RIGHT SPEED SNAP';
    } else if (s.station === 'bench_press') {
      w.barTargetLift = 0.44;
      soundEngine.playIronClank(isPerfect);
      this.spawnBurst(this.playerModel.position.clone().setY(1.3), 0xe2e8f0, 6);
      this.addPopup(
        this.playerModel.position.clone().setY(1.9),
        isPerfect ? 'POWER LOCKOUT!' : `REP ${s.repsDone}/${s.targetReps}`,
        isPerfect ? '#fbbf24' : '#86efac'
      );
      s.feedback = isPerfect ? 'EXPLOSIVE PRESS!' : 'IRON LOCKOUT!';
      s.feedbackTone = isPerfect ? 'perfect' : 'good';
    } else if (s.station === 'jump_rope') {
      soundEngine.playJumpSwish();
      this.spawnBurst(this.playerModel.position.clone().setY(0.15), 0x94a3b8, 5);
      this.addPopup(
        this.playerModel.position.clone().setY(2.1),
        isPerfect ? 'CLEAN FOOTWORK!' : `JUMP ${s.repsDone}/${s.targetReps}`,
        isPerfect ? '#fbbf24' : '#67e8f9'
      );
      s.feedback = isPerfect ? 'RAZOR FOOTWORK!' : 'GOOD HOP!';
      s.feedbackTone = isPerfect ? 'perfect' : 'good';
    }

    if (isPerfect) this.cameraShake = Math.max(this.cameraShake, 0.07);

    s.ringProgress = 0;
    w.speed = Math.min(1.52, w.speed + 0.045);

    if (s.repsDone >= s.targetReps) {
      w.finishTimer = s.station === 'heavy_bag' ? 0.36 : 0.25;
      this.emitHud();
      return;
    }

    this.emitHud();
  }

  private completeGymWorkout(stationId: GymStationId, bonus: boolean) {
    this.cancelGymWorkout();
    this.player.gymSessions++;
    let msg = '';

    if (stationId === 'heavy_bag') {
      const gain = bonus ? 2 : 1;
      this.player.strength = Math.min(100, this.player.strength + gain);
      msg = `+${gain} STRENGTH!`;
    } else if (stationId === 'bench_press') {
      const strGain = bonus ? 2 : 1;
      const hpGain = bonus ? 20 : 15;
      this.player.strength = Math.min(100, this.player.strength + strGain);
      this.player.maxHealth = Math.min(1000, this.player.maxHealth + hpGain);
      this.player.health = Math.min(this.player.maxHealth, this.player.health + hpGain);
      msg = `+${strGain} STR · +${hpGain} MAX HP!`;
    } else if (stationId === 'speed_bag') {
      const defGain = bonus ? 2 : 1;
      const spdGain = bonus ? 0.2 : 0.15;
      this.player.defense = Math.min(100, this.player.defense + defGain);
      this.player.speed = Math.min(4, Number((this.player.speed + spdGain).toFixed(2)));
      msg = `+${defGain} DEF · +${spdGain} SPD!`;
    } else {
      const stamGain = bonus ? 25 : 15;
      const spdGain = bonus ? 0.2 : 0.15;
      this.player.maxStamina = Math.min(1000, this.player.maxStamina + stamGain);
      this.player.speed = Math.min(4, Number((this.player.speed + spdGain).toFixed(2)));
      msg = `+${stamGain} MAX STAM · +${spdGain} SPD!`;
    }

    const firedUpBonus = this.player.drive >= 70 ? 2 : 0;
    this.player.reputation += (bonus ? 3 : 1) + firedUpBonus;
    this.player.drive = Math.max(0, this.player.drive - 14);
    soundEngine.playStatUp();
    this.spawnBurst(this.playerModel.position.clone().setY(1.4), 0x4ade80, 14);
    this.addPopup(this.playerModel.position.clone().setY(2.2), msg, '#4ade80');
    const lowDriveWarn = this.player.drive < 30 ? ' (DRIVE LOW — VISIT ROCKET DINER!)' : '';
    this.say((bonus ? `PERFECT SET! ${msg}` : `WORKOUT COMPLETE! ${msg}`) + lowDriveWarn, 4200);
    this.saveGame();
    this.emitHud();
  }

  // =========================================================
  // COMBAT ACTIONS
  // =========================================================

  public playerAttack(type: 'punch' | 'kick') {
    soundEngine.unlock();
    if (this.activeWorkout) {
      this.triggerWorkoutAction(type === 'punch' ? 'left' : 'right');
      return;
    }
    if (this.activeSeat) this.standUp(true);
    if (this.gameOver || this.menuOpen || this.pendingPlayerHit) return;

    const kick = type === 'kick';
    if (kick ? this.kickCooldown > 0 : this.attackCooldown > 0) return;

    const cost = kick ? 18 : 8;
    if (this.player.stamina < cost) {
      this.say('NOT ENOUGH STAMINA!');
      return;
    }

    this.player.stamina -= cost;
    if (kick) this.kickCooldown = 0.78;
    else this.attackCooldown = 0.38;

    // Allow punching the Heavy Bag directly in free play inside the gym!
    if (
      this.gameMode === 'city' &&
      this.playerModel.position.distanceTo(this.world.gymSystem.heavyBagPos) < 2.2
    ) {
      const bag = this.world.gymSystem.heavyBagPos;
      const dir = bag.clone().sub(this.playerModel.position);
      dir.y = 0;
      if (dir.length() > 0.01) {
        dir.normalize();
        this.playerModel.rotation.y = Math.atan2(dir.x, dir.z);
      }
      playCharacterAttack(this.playerModel, type);
      this.world.gymSystem.impulseHeavyBag(dir.x, dir.z, kick ? 4.2 : 2.8);
      soundEngine.playHeavyBag(kick);
      this.spawnBurst(bag.clone().setY(1.4), 0xd6cfc2, kick ? 8 : 5);
      return;
    }

    const target = this.findTarget();
    if (target) {
      const direction = target.model.position.clone().sub(this.playerModel.position);
      direction.y = 0;
      if (direction.length() > 0.01) {
        direction.normalize();
        this.playerModel.rotation.y = Math.atan2(direction.x, direction.z);
      }
    }

    playCharacterAttack(this.playerModel, type);

    if (!target) {
      return;
    }

    const driveMult = this.player.drive >= 70 ? 1.2 : this.player.drive < 30 ? 0.75 : 1;
    const damage = Math.max(
      1,
      Math.round((kick ? 16 + this.player.strength * 3 : 9 + this.player.strength * 2) * driveMult)
    );
    this.pendingPlayerHit = { target, damage, type, timer: 0.16 };
  }

  public triggerBlock(active = true) {
    soundEngine.unlock();
    if (this.activeSeat && active) this.standUp(true);
    if (this.activeWorkout || this.gameOver) return;
    this.playerBlocking = active;
    if (this.blockTimer) window.clearTimeout(this.blockTimer);
    if (active) {
      this.blockTimer = window.setTimeout(() => {
        this.playerBlocking = false;
      }, 650);
    }
  }

  public setSprinting(active: boolean) {
    this.isSprinting = active;
  }

  public orbitCameraBy(dx: number, dy: number) {
    this.cameraAngle -= dx * CAMERA_SENSITIVITY;
    this.cameraPitch = clamp(this.cameraPitch + dy * CAMERA_SENSITIVITY, CAMERA_MIN_PITCH, CAMERA_MAX_PITCH);
  }

  public pointCameraAt(worldX: number, worldZ: number) {
    const dx = worldX - this.playerModel.position.x;
    const dz = worldZ - this.playerModel.position.z;
    if (Math.hypot(dx, dz) < 0.1) return;
    this.cameraAngle = Math.atan2(-dx, -dz);
    this.emitHud();
  }

  public isInFight(): boolean {
    if (this.gameMode === 'arena') return true;
    if (this.pendingPlayerHit) return true;
    const pos = this.playerModel.position;
    for (const e of this.enemies) {
      if (!e.defeated && !e.fall && !e.arena && e.active && pos.distanceTo(e.model.position) < 9.5) {
        return true;
      }
    }
    for (const c of this.civilians) {
      if (c.alive && !c.fall && c.fighting && pos.distanceTo(c.model.position) < 9.5) {
        return true;
      }
    }
    for (const p of this.police) {
      if (p.alive && !p.fall && !p.disengaging && pos.distanceTo(p.model.position) < 9.5) {
        return true;
      }
    }
    return false;
  }

  public triggerJump() {
    soundEngine.unlock();
    if (this.activeSeat) {
      this.standUp(true);
    }
    if (this.gameOver || this.menuOpen || this.activeWorkout || !this.playerGrounded || this.isInFight()) {
      return;
    }
    this.playerVelY = 7.4;
    this.playerGrounded = false;
    soundEngine.playJumpSwish();
  }

  public triggerDodge() {
    soundEngine.unlock();
    if (this.activeSeat) this.standUp(true);
    if (this.activeWorkout || this.dodgeCooldown > 0 || this.player.stamina < 15 || this.gameOver) return;
    this.playerDodging = true;
    this.player.stamina -= 15;
    this.dodgeCooldown = 1.2;

    const dir = new THREE.Vector3(
      Math.sin(this.playerModel.rotation.y),
      0,
      Math.cos(this.playerModel.rotation.y)
    );
    this.playerModel.position.addScaledVector(dir, 3);
    this.enforceWorldBoundaries();
    this.spawnBurst(this.playerModel.position.clone().setY(0.2), 0xb8b2a6, 6);
    window.setTimeout(() => {
      this.playerDodging = false;
    }, 350);
  }

  // =========================================================
  // EVENTS & COLLISION
  // =========================================================

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.resize);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    canvas.addEventListener('pointermove', this.onCanvasPointerMove);
    canvas.addEventListener('pointerup', this.onCanvasPointerUp);
    canvas.addEventListener('pointercancel', this.onCanvasPointerUp);
    canvas.addEventListener('lostpointercapture', this.onCanvasPointerUp);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLostChange(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextLostChange(false);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.keys[k] = true;

    if (this.activeWorkout) {
      if (k === 'j' || k === 'a' || k === 'arrowleft') {
        e.preventDefault();
        this.triggerWorkoutAction('left');
        return;
      }
      if (k === 'k' || k === 'd' || k === 'arrowright') {
        e.preventDefault();
        this.triggerWorkoutAction('right');
        return;
      }
      if (k === ' ') {
        e.preventDefault();
        this.triggerWorkoutAction();
        return;
      }
      if (k === 'escape') {
        this.cancelGymWorkout();
        return;
      }
    }

    if (k === ' ' || k === 'j') {
      if (!this.menuOpen) {
        e.preventDefault();
        this.playerAttack('punch');
      }
    } else if (k === 'f' && !this.menuOpen) {
      e.preventDefault();
      this.triggerJump();
    } else if (k === 'k' && !this.menuOpen) {
      this.playerAttack('kick');
    } else if (k === 'l' && !this.menuOpen) {
      this.triggerBlock(true);
    } else if (k === 'c' && !this.menuOpen) {
      this.triggerDodge();
    } else if (k === 'e' && !this.menuOpen) {
      this.triggerInteraction();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.key.toLowerCase()] = false;
  };

  private onCanvasPointerDown = (e: PointerEvent) => {
    soundEngine.unlock();
    if (this.cameraPointerId !== null) return;
    this.cameraPointerId = e.pointerId;
    this.cameraLastX = e.clientX;
    this.cameraLastY = e.clientY;
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  private onCanvasPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.cameraPointerId) return;
    const dx = e.clientX - this.cameraLastX;
    const dy = e.clientY - this.cameraLastY;
    this.orbitCameraBy(dx, dy);
    this.cameraLastX = e.clientX;
    this.cameraLastY = e.clientY;
  };

  private onCanvasPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.cameraPointerId) this.cameraPointerId = null;
  };

  public resize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(dpr);
    if (this.composer && !this.isSoftwareGl) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      if (this.fxaaPass) {
        this.fxaaPass.uniforms['resolution'].value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
      }
    }
  };

  private resolveCircleRect(position: THREE.Vector3, radius: number, rect: RectBox) {
    const minX = rect.x - rect.w / 2,
      maxX = rect.x + rect.w / 2;
    const minZ = rect.z - rect.d / 2,
      maxZ = rect.z + rect.d / 2;
    const closestX = clamp(position.x, minX, maxX);
    const closestZ = clamp(position.z, minZ, maxZ);
    const dx = position.x - closestX,
      dz = position.z - closestZ;
    const d2 = dx * dx + dz * dz;

    if (d2 >= radius * radius) return false;
    if (d2 > 0.000001) {
      const d = Math.sqrt(d2),
        push = radius - d;
      position.x += (dx / d) * push;
      position.z += (dz / d) * push;
    } else {
      const left = Math.abs(position.x - minX);
      const right = Math.abs(maxX - position.x);
      const top = Math.abs(position.z - minZ);
      const bottom = Math.abs(maxZ - position.z);
      const smallest = Math.min(left, right, top, bottom);
      if (smallest === left) position.x = minX - radius;
      else if (smallest === right) position.x = maxX + radius;
      else if (smallest === top) position.z = minZ - radius;
      else position.z = maxZ + radius;
    }
    return true;
  }

  private resolveCityBuildingCollisions(position: THREE.Vector3, radius: number) {
    for (const b of this.world.staticColliders) {
      if (b.h !== undefined && (b.type === 'prop' || b.type === 'car') && position.y >= b.h - 0.14) {
        continue;
      }
      this.resolveCircleRect(position, radius, b);
    }

    // Walkable Gym walls & interior equipment colliders
    for (const gc of this.world.gymSystem.colliders) {
      this.resolveCircleRect(position, radius, gc);
    }

    // Store perimeter walls (with 3m open doorways) and interior counters/tables are already in staticColliders.
    this.resolveArenaBuildingCollision(position, radius);
  }

  private resolveArenaBuildingCollision(position: THREE.Vector3, radius: number) {
    const c = this.world.arenaCenter;
    this.resolveCircleRect(position, radius, { x: c.x, z: c.z - 9.2, w: 23, d: 1.2 });
    this.resolveCircleRect(position, radius, { x: c.x - 11.2, z: c.z, w: 1.2, d: 19 });
    this.resolveCircleRect(position, radius, { x: c.x + 11.2, z: c.z, w: 1.2, d: 19 });
    this.resolveCircleRect(position, radius, { x: c.x - 7, z: c.z + 9.1, w: 2, d: 1 });
    this.resolveCircleRect(position, radius, { x: c.x + 7, z: c.z + 9.1, w: 2, d: 1 });

    if (this.doorAnimation < 1.9) {
      this.resolveCircleRect(position, radius, { x: c.x - 2.3 - this.doorAnimation, z: c.z + 9.3, w: 4.4, d: 0.45 });
      this.resolveCircleRect(position, radius, { x: c.x + 2.3 + this.doorAnimation, z: c.z + 9.3, w: 4.4, d: 0.45 });
    }
  }

  private enforceWorldBoundaries() {
    if (this.gameMode === 'city') {
      this.playerModel.position.x = clamp(this.playerModel.position.x, WORLD.minX + PLAYER_RADIUS, WORLD.maxX - PLAYER_RADIUS);
      this.playerModel.position.z = clamp(this.playerModel.position.z, WORLD.minZ + PLAYER_RADIUS, WORLD.maxZ - PLAYER_RADIUS);
      if (!this.activeWorkout && !this.activeSeat) {
        this.resolveCityBuildingCollisions(this.playerModel.position, PLAYER_RADIUS);
      }
    } else if (this.gameMode === 'arena') {
      const c = this.world.arenaCenter;
      this.playerModel.position.x = clamp(this.playerModel.position.x, c.x - 6.85, c.x + 6.85);
      this.playerModel.position.z = clamp(this.playerModel.position.z, c.z - 5.25, c.z + 5.25);
      if (this.arenaOpponent) {
        this.arenaOpponent.model.position.x = clamp(this.arenaOpponent.model.position.x, c.x - 6.7, c.x + 6.7);
        this.arenaOpponent.model.position.z = clamp(this.arenaOpponent.model.position.z, c.z - 5.1, c.z + 5.1);
      }
    }
  }

  private keepActorInCity(model: THREE.Group) {
    model.position.x = clamp(model.position.x, WORLD.minX + 1, WORLD.maxX - 1);
    model.position.z = clamp(model.position.z, WORLD.minZ + 1, WORLD.maxZ - 1);
    this.resolveCityBuildingCollisions(model.position, 0.42);
  }

  private resolveActorPairs() {
    const actors: THREE.Group[] = [];
    if (this.gameMode === 'city') {
      for (const c of this.civilians) if (c.alive && !c.fall) actors.push(c.model);
      for (const e of this.enemies) if (!e.defeated && !e.fall && !e.arena) actors.push(e.model);
      for (const p of this.police) if (p.alive && !p.fall) actors.push(p.model);
      actors.push(this.world.gymSystem.coachModel);
    }
    if (this.gameMode === 'arena' && this.arenaOpponent && !this.arenaOpponent.fall) {
      actors.push(this.arenaOpponent.model);
    }
    if (!this.activeWorkout && !this.activeSeat) actors.push(this.playerModel);

    for (let i = 0; i < actors.length; i++) {
      for (let j = i + 1; j < actors.length; j++) {
        const a = actors[i],
          b = actors[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d = Math.hypot(dx, dz);
        const minimum = 1.05;
        if (d > 0.001 && d < minimum) {
          const push = (minimum - d) * 0.5;
          const nx = dx / d,
            nz = dz / d;
          a.position.x -= nx * push;
          a.position.z -= nz * push;
          b.position.x += nx * push;
          b.position.z += nz * push;
        }
      }
    }
  }

  // =========================================================
  // COMBAT, AI, LOOT & PARTICLES
  // =========================================================

  private spawnBurst(pos: THREE.Vector3, colorHex: number, count = 8) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat);
      m.position.copy(pos);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(rand(-2.8, 2.8), rand(1.4, 4.2), rand(-2.8, 2.8)),
        life: rand(0.25, 0.5),
        maxLife: 0.5,
      });
    }
  }

  private addPopup(pos: THREE.Vector3, text: string, color = '#ffffff') {
    this.worldPopups.push({
      id: this.nextPopupId++,
      text,
      color,
      pos: pos.clone(),
      life: 0.9,
      maxLife: 0.9,
    });
  }

  private knockDown(character: CivilianActor | EnemyActor | PoliceActor) {
    if (!character || character.fall) return;
    character.fall = true;
    character.fallTimer = 0;
    if ('defeated' in character) character.defeated = true;
    if ('fleeing' in character) character.fleeing = false;
    if ('fighting' in character) character.fighting = false;
    if ('active' in character) character.active = false;
    const data = character.model.userData as CharacterData;
    data.animState = 'down';
    data.fallDirection = Math.random() < 0.5 ? -1 : 1;
    resetCharacterPose(character.model);
    soundEngine.playKnockdown();
  }

  private updateFall(character: CivilianActor | EnemyActor | PoliceActor, dt: number) {
    if (!character.fall) return false;
    character.fallTimer += dt;
    const t = Math.min(1, character.fallTimer / 0.55);
    const smooth = t * t * (3 - 2 * t);
    const data = character.model.userData as CharacterData;
    if (data.rig) {
      data.rig.rotation.z = data.fallDirection * (Math.PI / 2) * smooth;
      data.rig.position.y = 0.95 - 0.7 * smooth;
    }
    data.animState = 'down';
    return true;
  }

  private dropLoot(position: THREE.Vector3, cashAmount: number, healthDrop = false) {
    const cash = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.12, 12), this.libs.mat.green);
    cash.position.set(position.x, 0.35, position.z);
    this.scene.add(cash);
    this.pickups.push({ mesh: cash, type: 'cash', amount: cashAmount });

    if (healthDrop) {
      const health = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), this.libs.mat.health);
      health.position.set(position.x + 0.8, 0.4, position.z + 0.5);
      this.scene.add(health);
      this.pickups.push({ mesh: health, type: 'health', amount: 25 });
    }
  }

  private increaseHeat(amount: number) {
    this.player.heat = Math.min(100, this.player.heat + amount);
    this.witnessTimer = 2.5;
    this.wantedTimer = 35;
    this.saveGame();
  }

  private damagePlayer(amount: number) {
    if (this.playerDodging || this.gameOver) return;
    if (this.playerBlocking) {
      amount *= 0.35;
      soundEngine.playBlock();
      this.addPopup(this.playerModel.position.clone().setY(1.9), 'BLOCKED', '#93c5fd');
    } else {
      soundEngine.playPunch(false);
    }

    const dmg = Math.max(1, Math.round(amount - this.player.defense * 0.4));
    this.player.health -= dmg;
    if (!this.playerBlocking) {
      this.cameraShake = Math.max(this.cameraShake, 0.12);
      this.addPopup(this.playerModel.position.clone().setY(1.9), `-${dmg}`, '#f87171');
    }

    if (this.player.health <= 0) {
      this.player.health = 0;
      this.player.drive = Math.max(0, this.player.drive - 12);
      this.gameOver = true;
      this.playerBlocking = false;
      this.playerDodging = false;
      this.standUp(true);
      this.cancelGymWorkout();
      this.say('YOU WERE KNOCKED OUT. RESPAWNING...', 3500);
      this.emitHud();

      window.setTimeout(() => {
        if (this.disposed) return;
        if (this.arenaActive) this.leaveArena();
        this.player.health = this.player.maxHealth;
        this.player.cash = Math.floor(this.player.cash * 0.75);
        this.playerModel.position.set(0, 0, 14);
        this.player.heat = Math.max(0, this.player.heat - 20);
        this.player.stamina = this.player.maxStamina;
        resetCharacterPose(this.playerModel);
        this.gameOver = false;
        this.saveGame();
        this.emitHud();
      }, 3500);
    }
  }

  private findTarget(): EnemyActor | CivilianActor | null {
    let best: EnemyActor | CivilianActor | null = null;
    let bestD = 3.2;
    const candidates: (EnemyActor | CivilianActor)[] =
      this.gameMode === 'arena'
        ? this.arenaOpponent && !this.arenaOpponent.fall
          ? [this.arenaOpponent]
          : []
        : [
            ...this.enemies.filter((e) => !e.defeated && !e.fall && !e.arena),
            ...this.civilians.filter((c) => c.alive && !c.fall),
          ];

    for (const t of candidates) {
      const d = this.playerModel.position.distanceTo(t.model.position);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  private updatePendingPlayerHit(dt: number) {
    if (!this.pendingPlayerHit) return;
    this.pendingPlayerHit.timer -= dt;
    if (this.pendingPlayerHit.timer > 0) return;

    const hit = this.pendingPlayerHit;
    this.pendingPlayerHit = null;

    if (!hit.target || hit.target.fall || ('defeated' in hit.target && hit.target.defeated)) return;
    if (this.playerModel.position.distanceTo(hit.target.model.position) > 3.6) return;

    const isKick = hit.type === 'kick';
    soundEngine.playPunch(isKick);
    this.cameraShake = Math.max(this.cameraShake, isKick ? 0.14 : 0.08);
    this.spawnBurst(hit.target.model.position.clone().setY(1.3), isKick ? 0xfbbf24 : 0xfef08a, isKick ? 9 : 6);

    if ('courage' in hit.target) {
      // Civilian
      const c = hit.target;
      const dmg = Math.max(1, Math.round(hit.damage - c.defense * 0.25));
      c.health -= dmg;
      this.addPopup(c.model.position.clone().setY(2.0), `-${dmg}`, '#fca5a5');
      this.increaseHeat(8);
      if (c.health <= 0) {
        c.health = 0;
        c.alive = false;
        this.knockDown(c);
        this.increaseHeat(15);
        this.player.reputation -= 5;
        this.saveGame();
        this.say('CIVILIAN DOWN. POLICE HAVE BEEN ALERTED.');
      } else if (Math.random() < c.courage / 100) {
        c.fighting = true;
        c.fleeing = false;
        this.say('THIS CIVILIAN IS FIGHTING BACK!');
      } else {
        c.fleeing = true;
        c.fighting = false;
        this.say('CIVILIAN RUNNING AWAY!');
      }
      return;
    }

    const target = hit.target;
    target.active = true;
    let finalDamage = Math.max(1, hit.damage - target.defense * 0.25);
    if (target.arena && Math.random() < 0.12) {
      finalDamage *= 0.55;
      soundEngine.playBlock();
      this.addPopup(target.model.position.clone().setY(2.0), 'BLOCKED', '#93c5fd');
      this.say('OPPONENT BLOCKED YOUR ATTACK!');
    } else {
      this.addPopup(target.model.position.clone().setY(2.0), `-${Math.round(finalDamage)}`, '#fbbf24');
    }

    target.health -= finalDamage;
    if (target.health <= 0) {
      target.health = 0;
      if (target.arena) {
        this.knockDown(target);
        this.finishArenaFight();
      } else {
        const position = target.model.position.clone();
        this.knockDown(target);
        this.dropLoot(position, Math.floor(rand(30, 90)), Math.random() < 0.25);
        this.player.reputation += 2;
        this.player.drive = Math.max(0, this.player.drive - 2);
        this.saveGame();
        this.say('RIVAL DEFEATED! COLLECT THE CASH.');
      }
    }
  }

  private removeArenaOpponent() {
    if (!this.arenaOpponent) return;
    this.scene.remove(this.arenaOpponent.model);
    const idx = this.enemies.indexOf(this.arenaOpponent);
    if (idx !== -1) this.enemies.splice(idx, 1);
    this.arenaOpponent = null;
  }

  private finishArenaFight() {
    if (!this.arenaActive || !this.arenaOpponent) return;
    const defeated = this.arenaOpponent;
    const tier = arenaTiers[this.arenaWave];

    this.player.cash += tier.prize;
    this.player.reputation += 25 + this.arenaWave * 15;
    this.player.wins++;
    this.player.drive = Math.min(100, this.player.drive + 10);
    this.player.arenaRank = Math.min(4, Math.max(this.player.arenaRank, this.arenaWave + 1));

    this.arenaOpponent = null;
    this.arenaActive = false;
    this.gameMode = 'city';
    if (this.arenaReturnPosition) this.playerModel.position.copy(this.arenaReturnPosition);

    soundEngine.playBell();
    soundEngine.playCash();
    this.saveGame();
    this.say(`ARENA VICTORY! YOU WON $${tier.prize}`, 5000);
    this.emitHud();

    window.setTimeout(() => {
      if (this.disposed) return;
      this.scene.remove(defeated.model);
      const index = this.enemies.indexOf(defeated);
      if (index !== -1) this.enemies.splice(index, 1);
    }, 1500);
  }

  private findChatBuddy(c: CivilianActor) {
    let best: CivilianActor | null = null,
      bestD = 3.4;
    for (const o of this.civilians) {
      if (o === c || !o.alive || o.fall || o.fleeing || o.fighting || o.mode !== 'pause') continue;
      const d = c.model.position.distanceTo(o.model.position);
      if (d < bestD && d > 0.9) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  private updateCivilian(c: CivilianActor, dt: number) {
    if (this.updateFall(c, dt)) return;
    if (!c.alive) return;

    const model = c.model;
    const data = model.userData as CharacterData;
    const d = model.position.distanceTo(this.playerModel.position);
    let movement = 0,
      state = 'idle';

    data.lookTarget = null;
    data.forceAction = null;

    if (c.fighting) {
      const dir = this._v1.copy(this.playerModel.position).sub(model.position);
      dir.y = 0;
      if (dir.length() > 0.1) {
        dir.normalize();
        model.position.addScaledVector(dir, c.speed * dt);
        model.rotation.y = Math.atan2(dir.x, dir.z);
        movement = 1;
      }
      state = 'fight';
      data.lookTarget = this.playerModel;
      c.attackTimer -= dt;
      if (d < 1.8 && c.attackTimer <= 0) {
        c.attackTimer = 1.5;
        playCharacterAttack(model, 'punch');
        this.damagePlayer(c.strength);
      }
    } else if (c.fleeing) {
      const dir = this._v1.copy(model.position).sub(this.playerModel.position);
      dir.y = 0;
      if (dir.length() > 0.1) {
        dir.normalize();
        model.position.addScaledVector(dir, c.speed * 1.5 * dt);
        model.rotation.y = Math.atan2(dir.x, dir.z);
        movement = 1;
      }
      state = 'run';
      if (d > 32) c.fleeing = false;
    } else {
      c.modeTimer -= dt;
      if (d < 4.5) {
        const dx = this.playerModel.position.x - model.position.x;
        const dz = this.playerModel.position.z - model.position.z;
        turnToward(model, Math.atan2(dx, dz), dt, 4);
        data.lookTarget = this.playerModel;
      } else {
        if (c.modeTimer <= 0) {
          if (c.mode === 'walk') {
            c.mode = 'pause';
            c.modeTimer = rand(3, 8);
            c.talker = Math.random() < 0.6;
            c.soloAction = choose(['weight', 'watch', 'hips', 'stretch']);
          } else {
            c.mode = 'walk';
            c.modeTimer = rand(4, 10);
            if (c.homeAnchor && c.homeRadius && model.position.distanceTo(c.homeAnchor) > c.homeRadius) {
              c.direction.copy(c.homeAnchor).sub(model.position).setY(0).normalize();
            } else if (c.homeAnchor) {
              c.direction.set(rand(-1, 1), 0, rand(-1, 1)).normalize();
            } else {
              c.direction.set(rand(-0.18, 0.18), 0, choose([-1, 1])).normalize();
            }
          }
        }
        // Keep pedestrians from stopping to chat in the middle of cross-street asphalt
        if (
          c.mode === 'pause' &&
          !c.homeAnchor &&
          crossStreets.some((cs) => Math.abs(model.position.z - cs.z) < CROSS_HALF + 0.55)
        ) {
          c.mode = 'walk';
          c.modeTimer = rand(3, 6);
          const nearCross = crossStreets.find((cs) => Math.abs(model.position.z - cs.z) < CROSS_HALF + 0.55)!;
          c.direction.set(0, 0, model.position.z >= nearCross.z ? 1 : -1);
        }
        if (c.mode === 'walk') {
          const pos = model.position;
          if (c.homeAnchor && c.homeRadius && pos.distanceTo(c.homeAnchor) > c.homeRadius + 0.6) {
            c.direction.copy(c.homeAnchor).sub(pos).setY(0).normalize();
          } else {
            if ((pos.z > WORLD.maxZ - 4 && c.direction.z > 0) || (pos.z < WORLD.minZ + 4 && c.direction.z < 0))
              c.direction.z *= -1;
            if (c.laneBand) {
              if ((pos.x <= c.laneBand.minX + 0.15 && c.direction.x < 0) || (pos.x >= c.laneBand.maxX - 0.15 && c.direction.x > 0)) {
                c.direction.x *= -1;
              }
            } else if ((pos.x > WORLD.maxX - 4 && c.direction.x > 0) || (pos.x < WORLD.minX + 4 && c.direction.x < 0)) {
              c.direction.x *= -1;
            }
          }
          turnToward(model, Math.atan2(c.direction.x, c.direction.z), dt, 6);
          model.position.addScaledVector(c.direction, c.walkSpeed * dt);
          movement = 0.55;
          state = 'walk';
          if (d < 8) data.lookTarget = this.playerModel;
        } else {
          const buddy = this.findChatBuddy(c);
          if (buddy) {
            const dx = buddy.model.position.x - model.position.x;
            const dz = buddy.model.position.z - model.position.z;
            turnToward(model, Math.atan2(dx, dz), dt, 4);
            data.lookTarget = buddy.model;
            data.forceAction = c.talker
              ? 'talk'
              : Math.sin(data.lifeTime * 0.6 + data.seed) > 0.35
                ? 'laugh'
                : 'weight';
          } else {
            if (d < 10) data.lookTarget = this.playerModel;
            data.forceAction = c.soloAction || 'weight';
          }
        }
      }
    }

    this.keepActorInCity(model);
    if (!c.fighting && !c.fleeing && !c.homeAnchor && c.laneBand) {
      model.position.x = clamp(model.position.x, c.laneBand.minX, c.laneBand.maxX);
    }
    animateCharacter(model, this.camera, dt, movement, state);
  }

  private updateStoreEmployees(dt: number) {
    for (const emp of this.storeEmployees) {
      emp.model.position.copy(emp.homePos);
      const data = emp.model.userData as CharacterData;
      const dx = this.playerModel.position.x - emp.model.position.x;
      const dz = this.playerModel.position.z - emp.model.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 6.5) {
        turnToward(emp.model, Math.atan2(dx, dz), dt, 5);
        data.lookTarget = this.playerModel;
        data.forceAction = dist < 3.8 ? 'talk' : emp.workAction;
      } else {
        turnToward(emp.model, emp.homeYaw, dt, 3);
        data.lookTarget = null;
        data.forceAction = emp.workAction;
      }
      animateCharacter(emp.model, this.camera, dt, 0, 'idle');
    }
  }

  private updateEnemy(e: EnemyActor, dt: number) {
    if (this.updateFall(e, dt)) return;
    if (e.defeated || !e.active) {
      const toPlayer = this._v1.copy(this.playerModel.position).sub(e.model.position);
      toPlayer.y = 0;
      const far = toPlayer.length();
      const data = e.model.userData as CharacterData;
      data.lookTarget = far < 18 ? this.playerModel : null;
      if (far < 14 && far > 0.1) turnToward(e.model, Math.atan2(toPlayer.x, toPlayer.z), dt, 2.5);
      animateCharacter(e.model, this.camera, dt, 0, 'idle');
      return;
    }

    (e.model.userData as CharacterData).lookTarget = this.playerModel;
    const dir = this._v1.copy(this.playerModel.position).sub(e.model.position);
    dir.y = 0;
    const d = dir.length();
    let movement = 0,
      state = 'idle';

    if (d > 1.8) {
      dir.normalize();
      e.model.position.addScaledVector(dir, e.speed * dt);
      e.model.rotation.y = Math.atan2(dir.x, dir.z);
      movement = 1;
      state = 'run';
    } else {
      e.attackTimer -= dt;
      state = 'fight';
      if (e.attackTimer <= 0) {
        e.attackTimer = rand(1, 1.5);
        playCharacterAttack(e.model, 'punch');
        this.damagePlayer(e.strength);
      }
    }

    if (!e.arena) this.keepActorInCity(e.model);
    animateCharacter(e.model, this.camera, dt, movement, state);
  }

  private updatePolice(p: PoliceActor, dt: number) {
    if (this.updateFall(p, dt)) return;
    if (!p.alive) return;

    p.lifetime -= dt;
    if (p.lifetime <= 0) p.disengaging = true;

    if (p.disengaging) {
      const away = this._v1.copy(p.model.position).sub(this.playerModel.position);
      away.y = 0;
      if (away.length() < 0.1) away.set(rand(-1, 1), 0, rand(-1, 1));
      away.normalize();
      p.model.position.addScaledVector(away, p.speed * dt);
      p.model.rotation.y = Math.atan2(away.x, away.z);
      this.keepActorInCity(p.model);
      animateCharacter(p.model, this.camera, dt, 1, 'run');
      if (p.model.position.distanceTo(this.playerModel.position) > 42) {
        p.alive = false;
        this.scene.remove(p.model);
      }
      return;
    }

    (p.model.userData as CharacterData).lookTarget = this.playerModel;
    const dir = this._v1.copy(this.playerModel.position).sub(p.model.position);
    dir.y = 0;
    const d = dir.length();
    let movement = 0,
      state = 'idle';

    if (d > 1.8) {
      dir.normalize();
      p.model.position.addScaledVector(dir, p.speed * dt);
      p.model.rotation.y = Math.atan2(dir.x, dir.z);
      movement = 1;
      state = 'run';
    } else {
      p.attackTimer -= dt;
      state = 'fight';
      if (p.attackTimer <= 0) {
        p.attackTimer = 1.1;
        playCharacterAttack(p.model, 'punch');
        this.damagePlayer(p.strength);
        this.say('POLICE BATON STRIKE!');
      }
    }

    this.keepActorInCity(p.model);
    animateCharacter(p.model, this.camera, dt, movement, state);
  }

  private updateWanted(dt: number) {
    if (this.player.heat <= 0) return;
    this.wantedTimer -= dt;
    this.witnessTimer -= dt;
    if (this.witnessTimer <= 0 && this.player.heat >= 15) {
      this.policeTimer -= dt;
      if (this.policeTimer <= 0 && this.police.length < 5) {
        this.policeTimer = 12;
        this.spawnPolice();
      }
    }

    for (let i = this.police.length - 1; i >= 0; i--) {
      const p = this.police[i];
      if (p.fall && p.fallTimer > 5) {
        this.scene.remove(p.model);
        this.police.splice(i, 1);
        continue;
      }
      if (!p.alive || p.model.parent !== this.scene) {
        this.scene.remove(p.model);
        this.police.splice(i, 1);
      }
    }
    if (this.wantedTimer <= 0 && this.police.length === 0) {
      this.player.heat = Math.max(0, this.player.heat - dt * 3);
    }
  }

  private updatePickups(dt: number) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const item = this.pickups[i];
      item.mesh.rotation.y += dt * 2.2;
      if (this.playerModel.position.distanceTo(item.mesh.position) < 1.55) {
        if (item.type === 'cash') {
          this.player.cash += item.amount;
          soundEngine.playCash();
          this.addPopup(item.mesh.position.clone().setY(1.2), `+$${item.amount}`, '#4ade80');
          this.say(`COLLECTED $${item.amount}`);
        } else {
          this.player.health = Math.min(this.player.maxHealth, this.player.health + item.amount);
          soundEngine.playStatUp();
          this.addPopup(item.mesh.position.clone().setY(1.2), `+${item.amount} HP`, '#f87171');
          this.say('HEALTH RESTORED!');
        }
        this.scene.remove(item.mesh);
        this.pickups.splice(i, 1);
        this.saveGame();
      }
    }
  }

  private updateParticlesAndPopups(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vel.y -= 9.8 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      const s = clamp(pt.life / pt.maxLife, 0.01, 1);
      pt.mesh.scale.setScalar(s);
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.worldPopups.length - 1; i >= 0; i--) {
      const wp = this.worldPopups[i];
      wp.life -= dt;
      wp.pos.y += dt * 0.9;
      if (wp.life <= 0) this.worldPopups.splice(i, 1);
    }
  }

  private getCivilianDirections() {
    const options = locations.map((l) => this.describeLocation(l)).filter((l) => l.feet > 30);
    if (!options.length) return "Looks like you're right where you want to be, kid.";
    const loc = choose(options);
    const name = titleCase(loc.name);
    const hood = titleCase(loc.neighborhood.name);
    const dir = loc.direction.toLowerCase();
    const feet = loc.feet;
    return choose([
      `You want the ${name}? It's about ${feet} feet ${dir} of here, over in ${hood}.`,
      `Head ${dir} about ${feet} feet and you'll find the ${name}.`,
      `The ${name}? ${hood}, ${feet} feet ${dir}. Can't miss it.`,
      `Keep your eyes open. The ${name} is ${dir} from here, in ${hood}.`,
    ]);
  }

  private findNearbyCivilian() {
    let closest: CivilianActor | null = null,
      best = 4;
    for (const c of this.civilians) {
      if (!c.alive || c.fall || c.fleeing || c.fighting) continue;
      const d = this.playerModel.position.distanceTo(c.model.position);
      if (d < best) {
        best = d;
        closest = c;
      }
    }
    return closest;
  }

  private findNearestSeat(maxDist: number): InteractiveSeatDef | null {
    const pos = this.playerModel.position;
    let best: InteractiveSeatDef | null = null;
    let bestD = maxDist;
    for (const s of this.world.seats) {
      const d = Math.hypot(pos.x - s.x, pos.z - s.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  private updateLocations() {
    if (this.gameMode !== 'city' || this.activeWorkout) {
      this.currentInteraction = null;
      return;
    }

    if (this.activeSeat) {
      this.currentInteraction = {
        label: 'STAND UP',
        kind: 'sit_stand',
        action: () => this.standUp(),
      };
      return;
    }

    const pos = this.playerModel.position;
    const gym = this.world.gymSystem;

    // 1. Inside City Gym: check individual interactive stations, water cooler, and Coach Mickey!
    const gymLoc = getLocation('gym');
    const insideGym =
      Math.abs(pos.x - gymLoc.x) < gymLoc.w / 2 + 0.5 && Math.abs(pos.z - gymLoc.z) < gymLoc.d / 2 + 0.5;

    if (insideGym) {
      // Check stations
      for (const st of gym.stations) {
        const d = Math.hypot(pos.x - st.worldX, pos.z - st.worldZ);
        if (d < 2.15) {
          this.currentInteraction = {
            label: `TRAIN: ${st.name}`,
            kind: `station:${st.id}`,
            action: () => this.startGymWorkout(st.id),
          };
          return;
        }
      }

      // Water cooler
      if (pos.distanceTo(gym.waterCoolerPos) < 2.2) {
        this.currentInteraction = {
          label: 'DRINK WATER (+35 STAMINA)',
          kind: 'water',
          action: () => {
            if (this.player.stamina >= this.player.maxStamina - 1) {
              this.say('YOUR STAMINA IS ALREADY FULL.');
              return;
            }
            this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 35);
            soundEngine.playStatUp();
            this.addPopup(this.playerModel.position.clone().setY(1.9), '+35 STAMINA', '#38bdf8');
            this.say('REFRESHING COLD WATER! +35 STAMINA.');
            this.saveGame();
          },
        };
        return;
      }

      // Coach Mickey
      if (pos.distanceTo(gym.coachPos) < 2.8) {
        this.currentInteraction = {
          label: 'TALK TO COACH MICKEY',
          kind: 'gym',
          action: () => this.callbacks.onOpenInteractionMenu('gym'),
        };
        return;
      }
    }

    // 2. Inside walk-in stores: interact with tables/stools/jukebox or order from employees!
    const grillLoc = getLocation('grill');
    const dinerLoc = getLocation('diner');
    const shopLoc = getLocation('shop');

    const insideGrill =
      Math.abs(pos.x - grillLoc.x) < grillLoc.w / 2 - 0.3 && Math.abs(pos.z - grillLoc.z) < grillLoc.d / 2 - 0.3;
    const insideDiner =
      Math.abs(pos.x - dinerLoc.x) < dinerLoc.w / 2 - 0.3 && Math.abs(pos.z - dinerLoc.z) < dinerLoc.d / 2 - 0.3;
    const insideShop =
      Math.abs(pos.x - shopLoc.x) < shopLoc.w / 2 - 0.3 && Math.abs(pos.z - shopLoc.z) < shopLoc.d / 2 - 0.3;

    if (insideGrill) {
      const seat = this.findNearestSeat(1.55);
      if (seat && seat.id.startsWith('grill_')) {
        this.currentInteraction = {
          label: seat.label,
          kind: 'sit',
          action: () => this.sitOnSeat(seat),
        };
        return;
      }
      this.currentInteraction = {
        label: 'ORDER FROM CHEF — PRIME CUT GRILL',
        kind: 'grill',
        action: () => this.callbacks.onOpenInteractionMenu('grill'),
      };
      return;
    }

    if (insideDiner) {
      if (pos.distanceTo(this.world.jukeboxPos) < 2.15) {
        this.currentInteraction = {
          label: 'PLAY JUKEBOX — $2 (+15 DRIVE)',
          kind: 'jukebox',
          action: () => this.playJukebox(),
        };
        return;
      }
      const seat = this.findNearestSeat(1.25);
      const nearCenterCounter = Math.abs(pos.z - dinerLoc.z) < 0.85 && pos.x > dinerLoc.x + 1.0;
      if (seat && seat.id.startsWith('diner_') && !nearCenterCounter) {
        this.currentInteraction = {
          label: seat.label,
          kind: 'sit',
          action: () => this.sitOnSeat(seat),
        };
        return;
      }
      this.currentInteraction = {
        label: 'ORDER AT COUNTER — ROCKET DINER',
        kind: 'diner',
        action: () => this.callbacks.onOpenInteractionMenu('diner'),
      };
      return;
    }

    if (insideShop) {
      this.currentInteraction = {
        label: 'TRY ON & BUY — GREASER THREADS',
        kind: 'shop',
        action: () => this.callbacks.onOpenInteractionMenu('shop'),
      };
      return;
    }

    // 3. Outdoor interactive street objects (benches & fire hydrants) before broad storefront prompts
    const streetSeat = this.findNearestSeat(2.15);
    if (streetSeat && streetSeat.id.startsWith('bench_')) {
      this.currentInteraction = {
        label: streetSeat.label,
        kind: 'sit',
        action: () => this.sitOnSeat(streetSeat),
      };
      return;
    }

    for (const hPos of this.world.hydrants) {
      if (Math.hypot(pos.x - hPos.x, pos.z - hPos.z) < 1.8) {
        this.currentInteraction = {
          label: 'OPEN FIRE HYDRANT (COOL OFF)',
          kind: 'hydrant',
          action: () => this.openFireHydrant(hPos),
        };
        return;
      }
    }

    // Outside / storefront prompts
    if (pos.distanceTo(this.world.arenaCenter) < 15) {
      this.currentInteraction = {
        label: 'ENTER UNDERGROUND ARENA',
        kind: 'arena',
        action: () => this.callbacks.onOpenInteractionMenu('arena'),
      };
    } else if (pos.distanceTo(this.world.gymPosition) < 10.5 && !insideGym) {
      this.currentInteraction = {
        label: 'CITY GYM — COACH MICKEY',
        kind: 'gym',
        action: () => this.callbacks.onOpenInteractionMenu('gym'),
      };
    } else if (pos.distanceTo(this.world.grillPosition) < 8.5) {
      this.currentInteraction = {
        label: 'PRIME CUT GRILL (WALK IN OR ORDER)',
        kind: 'grill',
        action: () => this.callbacks.onOpenInteractionMenu('grill'),
      };
    } else if (pos.distanceTo(this.world.dinerPosition) < 8.5) {
      this.currentInteraction = {
        label: 'ROCKET DINER (WALK IN OR ORDER)',
        kind: 'diner',
        action: () => this.callbacks.onOpenInteractionMenu('diner'),
      };
    } else if (pos.distanceTo(this.world.shopPosition) < 8.5) {
      this.currentInteraction = {
        label: 'GREASER THREADS (WALK IN OR SHOP)',
        kind: 'shop',
        action: () => this.callbacks.onOpenInteractionMenu('shop'),
      };
    } else {
      const civ = this.findNearbyCivilian();
      if (civ) {
        this.currentInteraction = {
          label: 'ASK FOR DIRECTIONS',
          kind: 'directions',
          action: () => this.say(this.getCivilianDirections(), 5000),
        };
      } else {
        this.currentInteraction = null;
      }
    }
  }

  private getPlayerSupportY(x: number, z: number, curY: number): number {
    if (this.gameMode !== 'city') return 0;
    let supportY = 0;
    for (const b of this.world.staticColliders) {
      if ((b.type === 'prop' || b.type === 'car') && b.h !== undefined) {
        if (
          curY >= b.h - 0.25 &&
          Math.abs(x - b.x) < b.w * 0.5 + 0.14 &&
          Math.abs(z - b.z) < b.d * 0.5 + 0.14
        ) {
          if (b.h > supportY) supportY = b.h;
        }
      }
    }
    return supportY;
  }

  private movePlayer(dt: number) {
    if (this.activeWorkout) {
      this.playerModel.position.y = 0;
      this.playerVelY = 0;
      this.playerGrounded = true;
      animateCharacter(this.playerModel, this.camera, dt, 0, 'idle');
      return;
    }

    if (this.gameOver || this.menuOpen) {
      animateCharacter(this.playerModel, this.camera, dt, 0, 'idle');
      return;
    }

    let x = this.joystickX,
      z = this.joystickY;
    if (this.keys.w || this.keys.arrowup) z -= 1;
    if (this.keys.s || this.keys.arrowdown) z += 1;
    if (this.keys.a || this.keys.arrowleft) x -= 1;
    if (this.keys.d || this.keys.arrowright) x += 1;

    const forward = -z;
    let moveX = x * Math.cos(this.cameraAngle) - forward * Math.sin(this.cameraAngle);
    let moveZ = -x * Math.sin(this.cameraAngle) - forward * Math.cos(this.cameraAngle);

    const length = Math.hypot(moveX, moveZ);
    if (length > 1) {
      moveX /= length;
      moveZ /= length;
    }

    if (this.activeSeat) {
      if (length > 0.25) {
        this.standUp(true);
      } else {
        this.playerModel.position.set(this.activeSeat.x, 0, this.activeSeat.z);
        turnToward(this.playerModel, this.activeSeat.facingYaw, dt, 10);
        this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 8 * dt);
        if (this.player.drive < 85) {
          this.player.drive = Math.min(85, this.player.drive + 2.5 * dt);
        }
        if (this.player.health < this.player.maxHealth) {
          this.player.health = Math.min(this.player.maxHealth, this.player.health + 1.5 * dt);
        }
        this.sitRestTimer += dt;
        if (this.sitRestTimer >= 3.0) {
          this.sitRestTimer = 0;
          this.addPopup(this.playerModel.position.clone().setY(1.8), 'RESTING +STM · +DRV', '#86efac');
        }
        animateCharacter(this.playerModel, this.camera, dt, 0, 'sit');
        return;
      }
    }

    const wantSprint = (this.isSprinting || !!this.keys.shift) && length > 0.05 && !this.playerBlocking;
    const sprinting = wantSprint && this.player.stamina > 1;
    if (sprinting) {
      this.player.stamina = Math.max(0, this.player.stamina - 7.5 * dt);
    }

    let movement = 0,
      state = 'idle';
    if (length > 0.05) {
      const speed = (sprinting ? 7.6 : 4.7) * this.player.speed;
      this.playerModel.position.x += moveX * speed * dt;
      this.playerModel.position.z += moveZ * speed * dt;
      this.playerModel.rotation.y = Math.atan2(moveX, moveZ);
      movement = Math.min(1, length);
      state = sprinting ? 'sprint' : 'run';
    }

    // Vertical jump & landing physics
    const supportY = this.getPlayerSupportY(
      this.playerModel.position.x,
      this.playerModel.position.z,
      this.playerModel.position.y
    );
    if (!this.playerGrounded || this.playerModel.position.y > supportY + 0.01) {
      this.playerGrounded = false;
      this.playerVelY -= 20 * dt;
      this.playerModel.position.y += this.playerVelY * dt;
      if (this.playerModel.position.y <= supportY) {
        this.playerModel.position.y = supportY;
        this.playerVelY = 0;
        this.playerGrounded = true;
      }
    } else {
      this.playerModel.position.y = supportY;
    }

    if (!this.playerGrounded) state = 'jump';
    else if (this.playerBlocking) state = 'block';

    this.enforceWorldBoundaries();
    animateCharacter(this.playerModel, this.camera, dt, movement, state);

    if (!sprinting) {
      this.staminaRegen += dt;
      const regenInterval = this.player.drive >= 70 ? 0.17 : this.player.drive < 30 ? 0.38 : 0.25;
      if (this.staminaRegen > regenInterval) {
        this.staminaRegen = 0;
        this.player.stamina = Math.min(this.player.maxStamina, this.player.stamina + 1);
      }
    }
  }

  private updateActiveWorkout(dt: number) {
    if (!this.activeWorkout) return;
    const w = this.activeWorkout;
    const s = w.state;

    s.leftFlash = Math.max(0, s.leftFlash - dt * 4.5);
    s.rightFlash = Math.max(0, s.rightFlash - dt * 4.5);

    if (w.pendingBagImpact) {
      w.pendingBagImpact.timer -= dt;
      if (w.pendingBagImpact.timer <= 0) {
        const imp = w.pendingBagImpact;
        w.pendingBagImpact = null;
        this.world.gymSystem.impulseHeavyBag(imp.dirX, imp.dirZ, imp.power);
        soundEngine.playHeavyBag(imp.isPerfect);
        this.spawnBurst(
          this.world.gymSystem.heavyBagPos.clone().setY(imp.hitY),
          imp.isPerfect ? 0xf59e0b : 0xd6cfc2,
          imp.isPerfect ? 10 : 5
        );
        this.addPopup(
          this.world.gymSystem.heavyBagPos.clone().setY(2.2),
          imp.label,
          imp.isPerfect ? '#fbbf24' : '#e5e7eb'
        );
      }
    }

    if (w.finishTimer !== null) {
      w.finishTimer -= dt;
      if (w.finishTimer <= 0) {
        const station = s.station;
        const bonus = s.perfectHits >= Math.ceil(s.targetReps * 0.55);
        this.completeGymWorkout(station, bonus);
      }
      return;
    }

    s.ringProgress += w.speed * dt;
    if (s.ringProgress > 1.28) {
      s.ringProgress = 0;
      s.streak = 0;
      s.feedback = 'TOO SLOW — SNAP ON THE RING!';
      s.feedbackTone = 'miss';
    }

    if (s.station === 'bench_press') {
      w.barLift += (w.barTargetLift - w.barLift) * Math.min(1, dt * 16);
      w.barTargetLift = Math.max(0, w.barTargetLift - dt * 1.4);
      this.world.gymSystem.setBenchBarOffset(w.barLift);
    } else if (s.station === 'jump_rope') {
      w.jumpPhase += dt * 11;
      this.world.gymSystem.setJumpRopePhase(w.jumpPhase, true);
    }
  }

  private raycastBoxDistance(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    bx: number,
    bz: number,
    bw: number,
    bd: number,
    bh: number
  ): number {
    const minX = bx - bw * 0.5;
    const maxX = bx + bw * 0.5;
    const minY = 0;
    const maxY = bh;
    const minZ = bz - bd * 0.5;
    const maxZ = bz + bd * 0.5;

    // Skip if origin itself is already inside this box
    if (ox >= minX && ox <= maxX && oy >= minY && oy <= maxY && oz >= minZ && oz <= maxZ) {
      return maxDist;
    }

    let tmin = 0;
    let tmax = maxDist;

    if (Math.abs(dx) < 1e-6) {
      if (ox < minX || ox > maxX) return maxDist;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ox) * inv;
      let t2 = (maxX - ox) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return maxDist;
    }

    if (Math.abs(dy) < 1e-6) {
      if (oy < minY || oy > maxY) return maxDist;
    } else {
      const inv = 1 / dy;
      let t1 = (minY - oy) * inv;
      let t2 = (maxY - oy) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return maxDist;
    }

    if (Math.abs(dz) < 1e-6) {
      if (oz < minZ || oz > maxZ) return maxDist;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - oz) * inv;
      let t2 = (maxZ - oz) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return maxDist;
    }

    return tmin > 0.05 && tmin < maxDist ? tmin : maxDist;
  }

  private updateCamera(dt: number) {
    const target = this.playerModel.position;

    const gymLoc = getLocation('gym');
    const grillLoc = getLocation('grill');
    const dinerLoc = getLocation('diner');
    const shopLoc = getLocation('shop');
    const arenaLoc = getLocation('arena');

    const insideGym =
      this.gameMode === 'city' &&
      Math.abs(target.x - gymLoc.x) < gymLoc.w * 0.5 + 0.75 &&
      Math.abs(target.z - gymLoc.z) < gymLoc.d * 0.5 + 0.4;
    const insideGrill =
      this.gameMode === 'city' &&
      Math.abs(target.x - grillLoc.x) < grillLoc.w * 0.5 + 0.65 &&
      Math.abs(target.z - grillLoc.z) < grillLoc.d * 0.5 + 0.35;
    const insideDiner =
      this.gameMode === 'city' &&
      Math.abs(target.x - dinerLoc.x) < dinerLoc.w * 0.5 + 0.65 &&
      Math.abs(target.z - dinerLoc.z) < dinerLoc.d * 0.5 + 0.35;
    const insideShop =
      this.gameMode === 'city' &&
      Math.abs(target.x - shopLoc.x) < shopLoc.w * 0.5 + 0.65 &&
      Math.abs(target.z - shopLoc.z) < shopLoc.d * 0.5 + 0.35;
    const insideArena =
      this.gameMode === 'arena' ||
      (Math.abs(target.x - arenaLoc.x) < 11.2 && Math.abs(target.z - arenaLoc.z) < 9.2);

    const isSmallInterior = insideGym || insideGrill || insideDiner || insideShop;
    const targetBlend = isSmallInterior ? 1 : 0;
    const blendRate = isSmallInterior ? 7 : 5;
    this.indoorCameraBlend += (targetBlend - this.indoorCameraBlend) * (1 - Math.exp(-dt * blendRate));

    const outdoorDist = insideArena ? 7.2 : CAMERA_DISTANCE;
    const indoorDist = this.activeWorkout ? 3.85 : 4.55;
    const baseDist = THREE.MathUtils.lerp(outdoorDist, indoorDist, this.indoorCameraBlend);

    const clampedIndoorPitch = clamp(this.cameraPitch, 0.24, 0.62);
    const effectivePitch = THREE.MathUtils.lerp(this.cameraPitch, clampedIndoorPitch, this.indoorCameraBlend);
    const lookY = target.y + THREE.MathUtils.lerp(1.15, 1.24, this.indoorCameraBlend);

    const cosP = Math.cos(effectivePitch);
    const dirX = Math.sin(this.cameraAngle) * cosP;
    const dirY = Math.sin(effectivePitch);
    const dirZ = Math.cos(this.cameraAngle) * cosP;

    // Pull camera inward if an exterior building or wall sits between player and camera
    let allowedDist = baseDist;
    for (const b of this.world.staticColliders) {
      if (b.type !== 'building' && b.type !== 'house') continue;
      const hit = this.raycastBoxDistance(
        target.x,
        lookY,
        target.z,
        dirX,
        dirY,
        dirZ,
        allowedDist,
        b.x,
        b.z,
        b.w,
        b.d,
        b.h ?? 16
      );
      if (hit < allowedDist) allowedDist = Math.max(1.85, hit - 0.35);
    }

    // When outdoors, also avoid camera clipping inside Gym / Diner / Shop / Arena shells from outside
    if (!insideGym) {
      const hit = this.raycastBoxDistance(
        target.x,
        lookY,
        target.z,
        dirX,
        dirY,
        dirZ,
        allowedDist,
        gymLoc.x,
        gymLoc.z,
        gymLoc.w,
        gymLoc.d,
        6.4
      );
      if (hit < allowedDist) allowedDist = Math.max(1.85, hit - 0.35);
    }
    if (!insideGrill) {
      const hit = this.raycastBoxDistance(
        target.x,
        lookY,
        target.z,
        dirX,
        dirY,
        dirZ,
        allowedDist,
        grillLoc.x,
        grillLoc.z,
        grillLoc.w,
        grillLoc.d,
        6.4
      );
      if (hit < allowedDist) allowedDist = Math.max(1.85, hit - 0.35);
    }
    if (!insideDiner) {
      const hit = this.raycastBoxDistance(
        target.x,
        lookY,
        target.z,
        dirX,
        dirY,
        dirZ,
        allowedDist,
        dinerLoc.x,
        dinerLoc.z,
        dinerLoc.w,
        dinerLoc.d,
        6.4
      );
      if (hit < allowedDist) allowedDist = Math.max(1.85, hit - 0.35);
    }
    if (!insideShop) {
      const hit = this.raycastBoxDistance(
        target.x,
        lookY,
        target.z,
        dirX,
        dirY,
        dirZ,
        allowedDist,
        shopLoc.x,
        shopLoc.z,
        shopLoc.w,
        shopLoc.d,
        6.4
      );
      if (hit < allowedDist) allowedDist = Math.max(1.85, hit - 0.35);
    }
    if (!insideArena) {
      const hit = this.raycastBoxDistance(
        target.x,
        lookY,
        target.z,
        dirX,
        dirY,
        dirZ,
        allowedDist,
        arenaLoc.x,
        arenaLoc.z,
        22.4,
        18.4,
        8.4
      );
      if (hit < allowedDist) allowedDist = Math.max(1.85, hit - 0.35);
    }

    const distRate = allowedDist < this.currentCameraDist ? 16 : 7;
    this.currentCameraDist += (allowedDist - this.currentCameraDist) * (1 - Math.exp(-dt * distRate));

    const desired = this._v1.set(
      target.x + dirX * this.currentCameraDist,
      lookY + dirY * this.currentCameraDist,
      target.z + dirZ * this.currentCameraDist
    );

    const followAmount = 1 - Math.exp(-dt * (isSmallInterior ? 12 : 9));
    this.camera.position.lerp(desired, followAmount);

    if (this.cameraShake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 0.6);
    }

    this.camera.lookAt(target.x, lookY, target.z);
    this.world.updateInteriors(target.x, target.z, this.camera.position.x, this.camera.position.z);
  }

  private describeLocation(loc: (typeof locations)[number]) {
    const dx = loc.x - this.playerModel.position.x;
    const dz = loc.z - this.playerModel.position.z;
    const edgeX = Math.max(0, Math.abs(dx) - loc.w / 2);
    const edgeZ = Math.max(0, Math.abs(dz) - loc.d / 2);
    const distance = Math.hypot(edgeX, edgeZ);
    return {
      ...loc,
      distance,
      feet: feetFromUnits(distance),
      direction: getDirectionName(dx, dz),
      neighborhood: getNeighborhood(loc.z, loc.x),
    };
  }

  private emitHud() {
    const heading = Math.atan2(-Math.sin(this.cameraAngle), Math.cos(this.cameraAngle));
    const width = this.compassWidth;
    const center = width / 2;
    const halfRange = (75 * Math.PI) / 180;
    const pxPerRad = (width * 0.44) / halfRange;

    const compassMarkers: CompassMarkerSnapshot[] = locations.map((loc) => {
      const dx = loc.x - this.playerModel.position.x;
      const dz = loc.z - this.playerModel.position.z;
      const bearing = Math.atan2(dx, -dz);
      const rel = normalizeAngle(bearing - heading);
      const clampedRel = clamp(rel, -halfRange, halfRange);
      const xPx = clamp(center + clampedRel * pxPerRad, 14, width - 14);
      const info = this.describeLocation(loc);
      return {
        id: loc.id,
        name: loc.name,
        icon: loc.icon,
        xPx,
        inRange: Math.abs(rel) <= halfRange,
        near: info.feet < 15,
        feet: info.feet,
        direction: info.direction,
      };
    });

    const target = this.gameMode === 'arena' ? this.arenaOpponent : this.findTarget();
    const w = this.renderer.domElement.clientWidth || window.innerWidth;
    const h = this.renderer.domElement.clientHeight || window.innerHeight;

    const popups: FloatingPopup[] = [];
    for (const wp of this.worldPopups) {
      this._v2.copy(wp.pos).project(this.camera);
      if (this._v2.z < 1) {
        popups.push({
          id: wp.id,
          text: wp.text,
          color: wp.color,
          x: (this._v2.x * 0.5 + 0.5) * w,
          y: (-this._v2.y * 0.5 + 0.5) * h,
          opacity: clamp(wp.life / wp.maxLife, 0, 1),
        });
      }
    }

    const hood = getNeighborhood(this.playerModel.position.z, this.playerModel.position.x);

    const mapBlips: MapBlipSnapshot[] = [];
    for (const s of this.world.seats) {
      if (s.id.startsWith('bench_')) {
        mapBlips.push({ x: s.x, z: s.z, kind: 'bench' });
      }
    }
    for (const e of this.enemies) {
      if (!e.defeated && !e.fall && !e.arena) {
        mapBlips.push({ x: e.model.position.x, z: e.model.position.z, kind: 'enemy' });
      }
    }
    for (const p of this.police) {
      if (p.alive && !p.fall) {
        mapBlips.push({ x: p.model.position.x, z: p.model.position.z, kind: 'police' });
      }
    }

    this.callbacks.onHudUpdate({
      player: { ...this.player },
      ownedOutfits: [...this.ownedOutfits],
      gameMode: this.gameMode,
      arenaWave: this.arenaWave,
      enemyHealth: target ? target.health : null,
      enemyMaxHealth: target ? target.maxHealth : null,
      enemyLabel: target ? (this.gameMode === 'arena' ? arenaTiers[this.arenaWave].name : 'TARGET') : null,
      neighborhood: hood.name,
      interactionLabel: this.currentInteraction ? this.currentInteraction.label : null,
      interactionKind: this.currentInteraction ? this.currentInteraction.kind : null,
      activeWorkout: this.activeWorkout ? { ...this.activeWorkout.state } : null,
      inFight: this.isInFight(),
      compassHeading: heading,
      compassMarkers,
      playerPos: {
        x: this.playerModel.position.x,
        z: this.playerModel.position.z,
        yaw: this.playerModel.rotation.y,
      },
      mapBlips,
      popups,
      muted: soundEngine.muted,
      gameOver: this.gameOver,
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;

      const dt = Math.min(this.clock.getDelta(), 0.04);
      const elapsed = this.clock.elapsedTime;

      if (!this.gameOver) {
        this.attackCooldown = Math.max(0, this.attackCooldown - dt);
        this.kickCooldown = Math.max(0, this.kickCooldown - dt);
        this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
        this.jukeboxCooldown = Math.max(0, this.jukeboxCooldown - dt);
        this.hydrantCooldown = Math.max(0, this.hydrantCooldown - dt);

        this.updateActiveWorkout(dt);
        this.movePlayer(dt);
        this.updatePendingPlayerHit(dt);

        if (this.gameMode === 'city') {
          this.civilians.forEach((c) => this.updateCivilian(c, dt));
          this.updateStoreEmployees(dt);
          this.enemies.forEach((e) => this.updateEnemy(e, dt));
          this.police.forEach((p) => this.updatePolice(p, dt));
          this.updateWanted(dt);
          this.updateLocations();

          // Arena door animation
          const nearArena = this.playerModel.position.distanceTo(this.world.arenaCenter) < 17;
          const targetDoor = nearArena ? 2.35 : 0;
          this.doorAnimation += (targetDoor - this.doorAnimation) * Math.min(1, dt * 4);
          this.world.leftArenaDoor.position.x = -2.3 - this.doorAnimation;
          this.world.rightArenaDoor.position.x = 2.3 + this.doorAnimation;

          // Coach Mickey looks at player & animates subtly
          const coach = this.world.gymSystem.coachModel;
          const coachDist = coach.position.distanceTo(this.playerModel.position);
          const cData = coach.userData as CharacterData;
          cData.lookTarget = coachDist < 8 ? this.playerModel : null;
          if (coachDist < 7) {
            const dx = this.playerModel.position.x - coach.position.x;
            const dz = this.playerModel.position.z - coach.position.z;
            turnToward(coach, Math.atan2(dx, dz), dt, 3);
          }
          animateCharacter(coach, this.camera, dt, 0, 'idle');
        } else if (this.gameMode === 'arena') {
          if (this.arenaOpponent) this.updateEnemy(this.arenaOpponent, dt);
          this.currentInteraction = null;
        }

        this.world.gymSystem.update(dt, elapsed);
        this.updatePickups(dt);
        this.updateParticlesAndPopups(dt);
        this.resolveActorPairs();
        if (this.gameMode === 'city') {
          for (const c of this.civilians) {
            if (c.alive && !c.fall && !c.fighting && !c.fleeing && !c.homeAnchor && c.laneBand) {
              c.model.position.x = clamp(c.model.position.x, c.laneBand.minX, c.laneBand.maxX);
            }
          }
        }
        this.enforceWorldBoundaries();
        this.updateCamera(dt);
      }

      this.sunlight.target.position.set(this.playerModel.position.x, 0, this.playerModel.position.z);
      this.sunlight.position.set(
        this.playerModel.position.x - 35,
        50,
        this.playerModel.position.z + 25
      );

      this.hudSyncTimer += dt;
      if (this.hudSyncTimer >= (this.activeWorkout ? 0.016 : 0.05)) {
        this.hudSyncTimer = 0;
        this.emitHud();
      }

      if (this.composer && !this.isSoftwareGl) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 0);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.blockTimer) clearTimeout(this.blockTimer);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.resize);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    canvas.removeEventListener('pointermove', this.onCanvasPointerMove);
    canvas.removeEventListener('pointerup', this.onCanvasPointerUp);
    canvas.removeEventListener('pointercancel', this.onCanvasPointerUp);
    canvas.removeEventListener('lostpointercapture', this.onCanvasPointerUp);
    canvas.removeEventListener('webglcontextlost', this.onContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.composer?.dispose();
    this.renderer.dispose();
  }
}
