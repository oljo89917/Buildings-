import type * as THREE from 'three';

export type GameMode = 'city' | 'arena';

export type GymStationId = 'heavy_bag' | 'bench_press' | 'speed_bag' | 'jump_rope';

export interface PlayerStats {
  health: number;
  maxHealth: number;
  cash: number;
  reputation: number;
  strength: number;
  defense: number;
  stamina: number;
  maxStamina: number;
  drive: number;
  speed: number;
  heat: number;
  arenaRank: number;
  wins: number;
  outfit: number;
  gymSessions: number;
}

export interface LocationDef {
  id: 'gym' | 'shop' | 'arena' | 'diner' | 'grill';
  name: string;
  icon: string;
  x: number;
  z: number;
  w: number;
  d: number;
  color: string;
}

export interface OutfitDef {
  name: string;
  cost: number;
  jacket: number;
  pants: number;
  accent?: number;
}

export interface ArenaTierDef {
  name: string;
  prize: number;
  health: number;
  strength: number;
  defense: number;
  speed: number;
}

export interface GymStationInfo {
  id: GymStationId;
  name: string;
  subtitle: string;
  rewardText: string;
  staminaCost: number;
  targetReps: number;
  worldX: number;
  worldZ: number;
  facingYaw: number;
}

export type WorkoutStrikeKind =
  | 'jab_left'
  | 'cross_right'
  | 'hook_left'
  | 'hook_right'
  | 'uppercut_left'
  | 'uppercut_right';

export interface ActiveWorkoutState {
  station: GymStationId;
  title: string;
  rewardText: string;
  repsDone: number;
  targetReps: number;
  perfectHits: number;
  streak: number;
  mode: 'alternating_circles' | 'single_circle';
  activeHand: 'left' | 'right';
  nextStrikeLabel: string;
  ringProgress: number; // 0 (outer) -> 1.0 (inner ring) -> 1.35 (expired)
  sweetStart: number;
  sweetEnd: number;
  perfectCenter: number;
  leftFlash: number; // 0..1
  rightFlash: number; // 0..1
  feedback: string;
  feedbackTone: 'good' | 'perfect' | 'miss' | 'neutral';
  lastHitAt: number;
}

export interface CompassMarkerSnapshot {
  id: LocationDef['id'];
  name: string;
  icon: string;
  xPx: number;
  inRange: boolean;
  near: boolean;
  feet: number;
  direction: string;
}

export interface FloatingPopup {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  opacity: number;
}

export interface MapBlipSnapshot {
  x: number;
  z: number;
  kind: 'bench' | 'enemy' | 'police';
}

export interface HudSnapshot {
  player: PlayerStats;
  ownedOutfits: number[];
  gameMode: GameMode;
  arenaWave: number;
  enemyHealth: number | null;
  enemyMaxHealth: number | null;
  enemyLabel: string | null;
  neighborhood: string;
  interactionLabel: string | null;
  interactionKind: string | null;
  activeWorkout: ActiveWorkoutState | null;
  inFight: boolean;
  compassHeading: number;
  compassMarkers: CompassMarkerSnapshot[];
  playerPos: { x: number; z: number; yaw: number };
  mapBlips: MapBlipSnapshot[];
  popups: FloatingPopup[];
  muted: boolean;
  gameOver: boolean;
}

export type ActiveMenuType =
  | null
  | 'player'
  | 'map'
  | 'gym'
  | 'shop'
  | 'diner'
  | 'grill'
  | 'arena';

export interface RectBox {
  x: number;
  z: number;
  w: number;
  d: number;
  h?: number;
  type?: string;
}

export interface InteractiveSeatDef {
  id: string;
  label: string;
  kind: 'bench' | 'stool';
  x: number;
  z: number;
  seatY: number;
  facingYaw: number;
  standX: number;
  standZ: number;
}

export interface CharacterData {
  parts: Record<string, THREE.Object3D>;
  rig: THREE.Group;
  bodyY: number;
  headY: number;
  mats: {
    jacket: THREE.MeshStandardMaterial;
    pants: THREE.MeshStandardMaterial;
  };
  details: THREE.Object3D[];
  hands: { fingers: THREE.Group; thumb: THREE.Group; side: number }[];
  lids: THREE.Mesh[];
  contactShadow?: THREE.Mesh;
  farLOD: boolean;
  animTime: number;
  lifeTime: number;
  animState: string;
  attackTimer: number;
  attackType: string;
  attackSide: number;
  fallDirection: number;
  style: string;
  female: boolean;
  seed: number;
  gait: number;
  stride: number;
  armScale: number;
  blinkTimer: number;
  blink: number;
  glanceTimer: number;
  glanceYaw: number;
  glancePitch: number;
  headYaw: number;
  headPitch: number;
  idleList: string[];
  idleAction: string;
  currentAction: string;
  idleTimer: number;
  actionBlend: number;
  lookTarget: THREE.Object3D | null;
  forceAction: string | null;
  isPlayer: boolean;
  baton?: THREE.Group;
  workoutMode: GymStationId | null;
  workoutPulse: number;
  sitMode: { seatY: number; kind: 'bench' | 'stool' } | null;
}
