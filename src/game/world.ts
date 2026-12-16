import * as THREE from 'three';
import type { ArenaTierDef, InteractiveSeatDef, LocationDef, OutfitDef, RectBox } from './types';
import type { MaterialLibrary } from './textures';
import { buildCityGym, type GymSystem } from './gym';

const rand = (a: number, b: number) => Math.random() * (b - a) + a;
const choose = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export const WORLD = { minX: -75, maxX: 42, minZ: -78, maxZ: 78 };

export const neighborhoods = [
  { name: 'RIVER STREET', street: 'RIVER STREET', minZ: -78, maxZ: -48 },
  { name: 'BROADWAY DISTRICT', street: 'BROADWAY', minZ: -48, maxZ: -15 },
  { name: 'DOWNTOWN', street: 'EAST MAIN', minZ: -15, maxZ: 35 },
  { name: 'OLD TOWN', street: 'OLD TOWN', minZ: 35, maxZ: 78 },
];

export const crossStreets = [
  { name: 'MAPLE AVENUE', z: -29 },
  { name: 'ELM STREET', z: 19 },
  { name: 'CEDAR STREET', z: 43 },
];

export const CROSS_HALF = 2.8;
export const LANE_X = -52;
export const suburb = { name: 'LINDEN HEIGHTS', street: 'LINDEN LANE', minX: -75, maxX: -30 };

export const locations: LocationDef[] = [
  { id: 'gym', name: 'CITY GYM', icon: '🏋️', x: -25, z: 8, w: 14, d: 12, color: '#345a42' },
  { id: 'grill', name: 'PRIME CUT GRILL', icon: '🥩', x: -25, z: -17, w: 12, d: 10, color: '#8f4726' },
  { id: 'shop', name: 'CLOTHING SHOP', icon: '👕', x: 25, z: 8, w: 12, d: 10, color: '#344f70' },
  { id: 'arena', name: 'UNDERGROUND ARENA', icon: '🥊', x: 25, z: -42, w: 23, d: 19, color: '#85352c' },
  { id: 'diner', name: 'ROCKET DINER', icon: '🍔', x: 25, z: -17, w: 12, d: 10, color: '#2f8f8a' },
];

export const outfits: OutfitDef[] = [
  { name: 'CLASSIC BLACK LEATHER', cost: 0, jacket: 0x211b18, pants: 0x263c55 },
  { name: 'BROWN LEATHER', cost: 250, jacket: 0x56351f, pants: 0x273b52 },
  { name: 'RED GREASER JACKET', cost: 450, jacket: 0x7c2825, pants: 0x20242a },
  { name: 'WHITE T-SHIRT', cost: 350, jacket: 0xc2bdb0, pants: 0x263c55 },
  { name: 'DARK DENIM', cost: 600, jacket: 0x273b52, pants: 0x171b20 },
  { name: 'GOLD CHAMPION', cost: 1200, jacket: 0x927438, pants: 0x202020 },
];

export const arenaTiers: ArenaTierDef[] = [
  { name: 'AMATEUR', prize: 250, health: 75, strength: 8, defense: 3, speed: 3 },
  { name: 'CONTENDER', prize: 750, health: 100, strength: 13, defense: 6, speed: 3.5 },
  { name: 'PRO', prize: 2000, health: 125, strength: 18, defense: 9, speed: 4 },
  { name: 'BOSS', prize: 5000, health: 165, strength: 24, defense: 12, speed: 4.2 },
  { name: 'LEGEND', prize: 15000, health: 220, strength: 30, defense: 16, speed: 4.5 },
];

export function getLocation(id: LocationDef['id']): LocationDef {
  return locations.find((l) => l.id === id)!;
}

export function getNeighborhood(z: number, x = 0) {
  if (x <= suburb.maxX) return suburb;
  return (
    neighborhoods.find((n) => z >= n.minZ && z <= n.maxZ) ||
    neighborhoods[z < 0 ? 0 : neighborhoods.length - 1]
  );
}

export interface WorldHandles {
  staticColliders: RectBox[];
  seats: InteractiveSeatDef[];
  hydrants: THREE.Vector3[];
  jukeboxPos: THREE.Vector3;
  arenaCenter: THREE.Vector3;
  gymPosition: THREE.Vector3;
  grillPosition: THREE.Vector3;
  shopPosition: THREE.Vector3;
  dinerPosition: THREE.Vector3;
  leftArenaDoor: THREE.Mesh;
  rightArenaDoor: THREE.Mesh;
  gymSystem: GymSystem;
  updateInteriors: (playerX: number, playerZ: number, camX: number, camZ: number) => void;
}

export function buildWorld(scene: THREE.Scene, libs: MaterialLibrary): WorldHandles {
  const { mat, facadeTextures, lampGlowTex } = libs;

  const box = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: THREE.Material
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const cylinder = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    r1: number,
    r2: number,
    h: number,
    material: THREE.Material,
    segs = 12
  ) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, segs), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  // Ground & main road
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), mat.sidewalk);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.12;
  ground.receiveShadow = true;
  scene.add(ground);

  const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 156), mat.road);
  road.rotation.x = -Math.PI / 2;
  road.position.y = -0.055;
  road.receiveShadow = true;
  scene.add(road);

  // Dashed center line & crosswalks
  for (let z = -70; z < 75; z += 9) {
    if (crossStreets.some((cs) => Math.abs(z - cs.z) < 5)) continue;
    box(scene, 0, 0.005, z, 0.18, 0.025, 4, mat.gold);
  }
  for (const cs of crossStreets) {
    for (const side of [-1, 1]) {
      for (let x = -5.5; x <= 5.5; x += 1.4) {
        box(scene, x, 0.032, cs.z + side * (CROSS_HALF + 0.7), 0.55, 0.02, 1.3, mat.white);
      }
    }
  }
  // Manhole covers along East Main
  for (const [mx, mz] of [
    [-2.4, -40],
    [2.6, -6],
    [-2.2, 26],
    [2.4, 54],
  ]) {
    cylinder(scene, mx, -0.04, mz, 0.55, 0.55, 0.03, mat.castIron, 16);
  }

  // Main sidewalks & curbs
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 156), mat.sidewalk);
    walk.rotation.x = -Math.PI / 2;
    walk.position.set(side * 9.1, 0.005, 0);
    walk.receiveShadow = true;
    scene.add(walk);
    let curbStart = -75;
    for (const cs of crossStreets) {
      const a = curbStart,
        b = cs.z - CROSS_HALF;
      if (b > a) box(scene, side * 7, 0.08, (a + b) / 2, 0.22, 0.16, b - a, mat.concrete);
      curbStart = cs.z + CROSS_HALF;
    }
    if (75 > curbStart) box(scene, side * 7, 0.08, (curbStart + 75) / 2, 0.22, 0.16, 75 - curbStart, mat.concrete);
  }

  for (let z = -66; z < 70; z += 24) {
    for (const side of [-1, 1]) box(scene, side * 6.6, 0.025, z, 0.55, 0.035, 1.2, mat.trim);
  }

  const staticColliders: RectBox[] = [];
  const seats: InteractiveSeatDef[] = [];
  const hydrants: THREE.Vector3[] = [];

  function overlapsLocation(x: number, z: number, w: number, d: number) {
    return locations.some(
      (l) => Math.abs(x - l.x) < (w + l.w) / 2 + 1.5 && Math.abs(z - l.z) < (d + l.d) / 2 + 1.5
    );
  }

  function makeBuilding(x: number, z: number, w: number, h: number, d: number, color: number, index = 0) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    scene.add(group);

    staticColliders.push({ x, z, w, d, h, type: 'building' });

    const facade = new THREE.MeshStandardMaterial({
      map: facadeTextures[index % facadeTextures.length],
      bumpMap: libs.brickBumpTex,
      bumpScale: 0.045,
      roughnessMap: libs.facadeRoughTex,
      color,
      roughness: 0.9,
      envMapIntensity: 1.05,
    });

    const side = new THREE.MeshStandardMaterial({
      color,
      bumpMap: libs.brickBumpTex,
      bumpScale: 0.025,
      roughness: 0.92,
    });
    const roof = new THREE.MeshStandardMaterial({ color: 0x3b3f42, roughness: 0.96 });

    const materials = x < 0 ? [facade, side, roof, side, side, side] : [side, facade, roof, side, side, side];

    const building = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), materials);
    building.position.y = h / 2;
    building.castShadow = true;
    building.receiveShadow = true;
    group.add(building);

    // Granite ground plinth & upper brick cornice
    box(group, 0, 0.3, 0, w + 0.14, 0.6, d + 0.14, mat.concrete);
    box(group, 0, h + 0.2, 0, w + 0.45, 0.42, d + 0.45, roof);
    // 1950s brick stair/elevator penthouse & chimney stack
    box(group, rand(-w / 4, w / 4), h + 0.85, rand(-d / 4, d / 4), 2.4, 1.3, 2.0, side);
    box(group, w * 0.28, h + 1.05, -d * 0.28, 0.85, 1.7, 0.85, mat.red);
    if (index % 2 === 0) {
      // Classic 1950s rooftop wooden water tank on steel stilts
      const wtX = rand(-w / 4, w / 4);
      const wtZ = rand(-d / 4, d / 4);
      for (const sx of [-0.6, 0.6])
        for (const sz of [-0.6, 0.6]) cylinder(group, wtX + sx, h + 0.9, wtZ + sz, 0.06, 0.06, 1.5, mat.castIron, 6);
      cylinder(group, wtX, h + 2.35, wtZ, 0.95, 1.0, 1.6, mat.wood, 12);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.65, 12), mat.trim);
      cone.position.set(wtX, h + 3.45, wtZ);
      group.add(cone);
    }

    const frontX = x < 0 ? w / 2 + 0.055 : -w / 2 - 0.055;
    const faceDir = x < 0 ? 1 : -1;

    for (let y = 3; y < h - 1; y += 3.5) {
      for (let zz = -d / 2 + 2; zz < d / 2 - 1; zz += 3) {
        box(group, frontX, y, zz, 0.12, 1.65, 1.25, mat.trim);
        box(group, frontX + faceDir * 0.075, y, zz, 0.035, 1.35, 1, mat.glass);
        box(group, frontX + faceDir * 0.12, y - 0.9, zz, 0.2, 0.09, 1.45, mat.concrete);
      }
    }

    // Authentic 1950s wrought-iron fire escape balconies on alternating tenements
    if (index % 2 === 1 && h >= 14) {
      const feZ = index % 4 === 1 ? -2.2 : 2.2;
      for (let fy = 4.6; fy < h - 2.4; fy += 3.5) {
        box(group, frontX + faceDir * 0.55, fy, feZ, 0.95, 0.08, 3.0, mat.castIron);
        box(group, frontX + faceDir * 1.0, fy + 0.45, feZ, 0.06, 0.85, 3.0, mat.castIron);
        for (const ez of [-1.45, 1.45]) {
          box(group, frontX + faceDir * 0.55, fy + 0.45, feZ + ez, 0.92, 0.85, 0.06, mat.castIron);
        }
        const ladder = box(group, frontX + faceDir * 0.72, fy - 1.55, feZ, 0.08, 3.4, 0.45, mat.castIron);
        ladder.rotation.z = faceDir * 0.24;
      }
    }

    // Vertical brick pilasters framing facade bays & stone stringcourse belt
    for (const pz of [-d / 2 + 0.35, 0, d / 2 - 0.35]) {
      box(group, frontX + faceDir * 0.06, h * 0.5, pz, 0.16, h, 0.42, side);
    }
    box(group, frontX + faceDir * 0.1, 3.65, 0, 0.22, 0.24, d + 0.15, mat.concrete);

    const storefront = new THREE.MeshStandardMaterial({
      color: index % 2 === 0 ? 0x354650 : 0x4b4037,
      roughness: 0.52,
    });

    box(group, frontX + faceDir * 0.08, 1.6, 0, 0.16, 3, d - 1, storefront);

    for (let zz = -d / 2 + 2; zz < d / 2 - 1; zz += 3.1) {
      box(group, frontX + faceDir * 0.18, 1.65, zz, 0.035, 2.25, 1.2, mat.darkGlass);
    }

    // Classic 1950s angled canvas shop awning + hanging storefront blade sign
    const awningStripeA = new THREE.MeshStandardMaterial({
      color: index % 2 === 0 ? 0x822625 : 0x26445b,
      roughness: 0.78,
    });
    const awningStripeB = new THREE.MeshStandardMaterial({ color: 0xc9c0af, roughness: 0.82 });
    const shopAwning = new THREE.Group();
    shopAwning.position.set(frontX + faceDir * 0.65, 3.22, 0);
    shopAwning.rotation.z = faceDir * -0.34;
    group.add(shopAwning);
    const awSteps = 8;
    const awStepD = (d - 2.2) / awSteps;
    for (let si = 0; si < awSteps; si++) {
      box(
        shopAwning,
        0,
        0,
        -((d - 2.2) / 2) + awStepD * (si + 0.5),
        1.18,
        0.09,
        awStepD * 0.98,
        si % 2 ? awningStripeB : awningStripeA
      );
    }

    const bladeNames = ['BARBER SHOP', 'HARDWARE', 'REX DRUGS', 'TAILOR', 'BAKERY', 'THEATER'];
    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 128;
    const bctx = bc.getContext('2d')!;
    bctx.fillStyle = index % 2 === 0 ? '#1c242b' : '#2a1916';
    bctx.fillRect(0, 0, 256, 128);
    bctx.strokeStyle = '#d4b36a';
    bctx.lineWidth = 6;
    bctx.strokeRect(5, 5, 246, 118);
    bctx.fillStyle = '#efe4cc';
    bctx.font = 'bold 30px Georgia';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText(bladeNames[index % bladeNames.length], 128, 64);
    const bTex = new THREE.CanvasTexture(bc);
    bTex.colorSpace = THREE.SRGBColorSpace;
    const bladeSign = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.72, 0.14),
      new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.55 })
    );
    bladeSign.position.set(frontX + faceDir * 0.92, 4.35, -d / 2 + 2.2);
    bladeSign.castShadow = true;
    group.add(bladeSign);
    box(group, frontX + faceDir * 0.45, 4.72, -d / 2 + 2.2, 0.95, 0.05, 0.05, mat.castIron);

    box(
      group,
      frontX + faceDir * 0.2,
      3.35,
      0,
      0.28,
      0.45,
      d - 0.8,
      new THREE.MeshStandardMaterial({
        color: index % 2 === 0 ? 0x8e2929 : 0x304c65,
        roughness: 0.52,
      })
    );

    return group;
  }

  let buildingIndex = 0;
  for (let z = -65; z <= 65; z += 24) {
    for (const side of [-1, 1]) {
      const x = side * 21;
      if (overlapsLocation(x, z, 13, 17)) continue;
      makeBuilding(x, z, 13, rand(12, 25), 17, side < 0 ? 0xa3a19b : 0xa89f92, buildingIndex++);
    }
  }

  // Graceful 1950s Cast-Iron Gooseneck Streetlights
  const haloMat = new THREE.SpriteMaterial({
    map: lampGlowTex,
    color: 0xffcf88,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const lampPedestalGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.28, 0),
      new THREE.Vector2(0.27, 0.16),
      new THREE.Vector2(0.22, 0.34),
      new THREE.Vector2(0.24, 0.42),
      new THREE.Vector2(0.16, 0.72),
      new THREE.Vector2(0.13, 0.92),
    ],
    14
  );
  const lampBellGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.06, 0.32),
      new THREE.Vector2(0.28, 0.16),
      new THREE.Vector2(0.32, 0.02),
      new THREE.Vector2(0.14, 0),
    ],
    14
  );
  const lampGlobeGeo = new THREE.SphereGeometry(0.22, 12, 10);
  const gooseneckCurvePos = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 6.25, 0),
    new THREE.Vector3(0.08, 6.95, 0),
    new THREE.Vector3(0.55, 7.36, 0),
    new THREE.Vector3(1.18, 7.26, 0),
    new THREE.Vector3(1.42, 6.98, 0),
  ]);
  const gooseneckGeoPos = new THREE.TubeGeometry(gooseneckCurvePos, 14, 0.065, 8, false);

  function makeStreetlight(x: number, z: number, dirArg?: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const dir = dirArg || (x < 0 ? 1 : -1);
    if (dir < 0) g.rotation.y = Math.PI;
    scene.add(g);

    const ped = new THREE.Mesh(lampPedestalGeo, mat.castIron);
    ped.castShadow = true;
    g.add(ped);

    cylinder(g, 0, 3.6, 0, 0.085, 0.125, 5.5, mat.castIron, 12);

    const arm = new THREE.Mesh(gooseneckGeoPos, mat.castIron);
    arm.castShadow = true;
    g.add(arm);

    const bell = new THREE.Mesh(lampBellGeo, mat.castIron);
    bell.position.set(1.42, 6.72, 0);
    g.add(bell);

    const globe = new THREE.Mesh(lampGlobeGeo, mat.lamp);
    globe.position.set(1.42, 6.62, 0);
    globe.scale.set(1, 1.25, 1);
    g.add(globe);

    const halo = new THREE.Sprite(haloMat);
    halo.position.set(1.42, 6.55, 0);
    halo.scale.set(2.8, 2.8, 1);
    g.add(halo);
  }

  for (let z = -65; z <= 65; z += 18) {
    makeStreetlight(-11, z);
    makeStreetlight(11, z);
  }

  // Street signs
  function makeStreetSign(x: number, z: number, text: string, rotation = 0) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotation;
    scene.add(group);

    cylinder(group, 0, 1.6, 0, 0.08, 0.1, 3.2, mat.black);

    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#244a3d';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#e6d7a8';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, 502, 118);
    ctx.fillStyle = '#f1e6c8';
    ctx.font = 'bold 42px Georgia';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.toUpperCase(), 256, 65);

    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.8, 0.12),
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 })
    );
    sign.position.y = 2.8;
    group.add(sign);
  }

  neighborhoods.forEach((n, i) => makeStreetSign(i % 2 === 0 ? -8 : 8, (n.minZ + n.maxZ) / 2, n.street));

  // Sidewalk props: sculpted 1950s fire hydrants, curved cast-iron benches, mailboxes, trash bins & parking meters
  const hydrantGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.22, 0),
      new THREE.Vector2(0.22, 0.08),
      new THREE.Vector2(0.16, 0.14),
      new THREE.Vector2(0.15, 0.52),
      new THREE.Vector2(0.19, 0.56),
      new THREE.Vector2(0.19, 0.64),
      new THREE.Vector2(0.155, 0.68),
      new THREE.Vector2(0.12, 0.78),
      new THREE.Vector2(0.055, 0.83),
      new THREE.Vector2(0.0, 0.85),
    ],
    14
  );

  function makeHydrant(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const body = new THREE.Mesh(hydrantGeo, mat.red);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    cylinder(g, 0, 0.58, 0, 0.175, 0.175, 0.06, mat.chrome, 12);
    // Side hose nozzles & steamer cap
    for (const sx of [-1, 1]) {
      cylinder(g, sx * 0.18, 0.48, 0, 0.055, 0.065, 0.1, mat.chrome, 10).rotation.z = Math.PI / 2;
    }
    cylinder(g, 0, 0.45, 0.16, 0.07, 0.08, 0.09, mat.chrome, 10).rotation.x = Math.PI / 2;
    scene.add(g);
    staticColliders.push({ x, z, w: 0.5, d: 0.5, h: 0.85, type: 'prop' });
    hydrants.push(new THREE.Vector3(x, 0, z));
  }

  const benchFrameShape = new THREE.Shape();
  benchFrameShape.moveTo(-0.26, 0);
  benchFrameShape.lineTo(-0.18, 0);
  benchFrameShape.lineTo(-0.14, 0.4);
  benchFrameShape.lineTo(0.22, 0.4);
  benchFrameShape.lineTo(0.26, 0);
  benchFrameShape.lineTo(0.32, 0);
  benchFrameShape.lineTo(0.28, 0.48);
  benchFrameShape.quadraticCurveTo(0.28, 0.62, 0.12, 0.62);
  benchFrameShape.lineTo(-0.14, 0.62);
  benchFrameShape.lineTo(-0.22, 0.96);
  benchFrameShape.lineTo(-0.3, 0.96);
  benchFrameShape.lineTo(-0.26, 0.44);
  benchFrameShape.lineTo(-0.26, 0);
  const benchFrameGeo = new THREE.ExtrudeGeometry(benchFrameShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  benchFrameGeo.translate(0, 0, -0.03);

  function makeBench(x: number, z: number, rotY: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    // Slatted hardwood seat planks & backrest slats
    for (let sx = -0.14; sx <= 0.22; sx += 0.115) {
      box(g, sx, 0.44, 0, 0.09, 0.04, 1.82, mat.wood);
    }
    for (let sy = 0.62; sy <= 0.9; sy += 0.13) {
      const sb = box(g, -0.22 - (sy - 0.62) * 0.16, sy, 0, 0.04, 0.09, 1.82, mat.wood);
      sb.rotation.z = 0.16;
    }
    for (const bz of [-0.76, 0.76]) {
      const frame = new THREE.Mesh(benchFrameGeo, mat.castIron);
      frame.position.z = bz;
      frame.castShadow = true;
      g.add(frame);
    }
    scene.add(g);
    staticColliders.push({ x, z, w: 0.75, d: 1.9, h: 0.52, type: 'prop' });

    const facingYaw = rotY + Math.PI / 2;
    const fwdX = Math.sin(facingYaw);
    const fwdZ = Math.cos(facingYaw);
    seats.push({
      id: `bench_${seats.length}`,
      label: 'SIT ON BENCH (REST & RECOVER)',
      kind: 'bench',
      x: x + fwdX * 0.06,
      z: z + fwdZ * 0.06,
      seatY: 0.5,
      facingYaw,
      standX: x + fwdX * 1.0,
      standZ: z + fwdZ * 1.0,
    });
  }

  const mailboxMat = new THREE.MeshStandardMaterial({ color: 0x2c4b37, roughness: 0.58, metalness: 0.28 }); // Classic 1950s olive-green U.S. Mail collection box
  function makeMailbox(x: number, z: number, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    for (const lx of [-0.19, 0.19])
      for (const lz of [-0.19, 0.19]) {
        const leg = cylinder(g, lx, 0.14, lz, 0.032, 0.045, 0.28, mailboxMat, 8);
        leg.rotation.z = lx > 0 ? -0.1 : 0.1;
      }
    box(g, 0, 0.64, 0, 0.46, 0.72, 0.46, mailboxMat);
    const dome = cylinder(g, 0, 1.0, 0, 0.23, 0.23, 0.46, mailboxMat, 14);
    dome.rotation.z = Math.PI / 2;
    box(g, 0.24, 0.86, 0, 0.05, 0.18, 0.36, mat.chrome);
    box(g, 0.27, 0.92, 0, 0.03, 0.04, 0.16, mat.gold);
    scene.add(g);
    staticColliders.push({ x, z, w: 0.55, d: 0.55, h: 1.2, type: 'prop' });
  }

  function makeTrashBin(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    cylinder(g, 0, 0.42, 0, 0.24, 0.2, 0.84, mat.castIron, 16);
    cylinder(g, 0, 0.86, 0, 0.26, 0.26, 0.06, mat.chrome, 16);
    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48),
      mat.castIron
    );
    hood.position.y = 0.88;
    g.add(hood);
    scene.add(g);
    staticColliders.push({ x, z, w: 0.55, d: 0.55, h: 0.9, type: 'prop' });
  }

  const meterHeadGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.03, 0),
      new THREE.Vector2(0.065, 0.04),
      new THREE.Vector2(0.072, 0.18),
      new THREE.Vector2(0.055, 0.24),
      new THREE.Vector2(0.0, 0.26),
    ],
    14
  );
  function makeParkingMeter(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    cylinder(g, 0, 0.56, 0, 0.032, 0.038, 1.12, mat.castIron, 10);
    const head = new THREE.Mesh(meterHeadGeo, mat.chrome);
    head.position.y = 1.1;
    head.castShadow = true;
    g.add(head);
    box(g, x < 0 ? 0.05 : -0.05, 1.24, 0, 0.03, 0.08, 0.07, mat.glass);
    scene.add(g);
  }

  const sigRed = new THREE.MeshStandardMaterial({ color: 0xcc2222, emissive: 0xaa1515, emissiveIntensity: 1.1 });
  const sigAmber = new THREE.MeshStandardMaterial({ color: 0xd9921c, emissive: 0x995800, emissiveIntensity: 0.45 });
  const sigGreen = new THREE.MeshStandardMaterial({ color: 0x269e46, emissive: 0x157a30, emissiveIntensity: 0.95 });
  function makeTrafficSignal(x: number, z: number, armDirX: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    cylinder(g, 0, 2.35, 0, 0.08, 0.11, 4.7, mat.castIron, 12);
    cylinder(g, 0, 0.2, 0, 0.18, 0.22, 0.4, mat.castIron, 12);
    box(g, armDirX * 1.15, 4.55, 0, 2.3, 0.12, 0.12, mat.castIron);
    const headX = armDirX * 2.05;
    box(g, headX, 4.1, 0, 0.36, 0.92, 0.36, mat.gold);
    for (const [ly, lmat] of [
      [4.36, sigRed],
      [4.1, sigAmber],
      [3.84, sigGreen],
    ] as const) {
      for (const sz of [-0.18, 0.18]) {
        cylinder(g, headX, ly, sz, 0.09, 0.09, 0.05, lmat, 10).rotation.x = Math.PI / 2;
      }
      for (const sx of [-0.18, 0.18]) {
        cylinder(g, headX + sx, ly, 0, 0.09, 0.09, 0.05, sigGreen === lmat ? sigRed : sigGreen, 10).rotation.z =
          Math.PI / 2;
      }
    }
    scene.add(g);
  }

  for (const [hx, hz] of [
    [-7.6, -21],
    [7.6, 2],
    [-7.6, 36],
    [7.6, -54],
  ]) {
    makeHydrant(hx, hz);
  }
  for (const [mx, mz] of [
    [-7.35, -18.5],
    [-7.35, -13.5],
    [7.35, -7.5],
    [7.35, -2.5],
    [-7.35, 26.5],
    [-7.35, 31.5],
    [7.35, 45.5],
    [7.35, 50.5],
  ]) {
    makeParkingMeter(mx, mz);
  }
  for (const cs of crossStreets) {
    makeTrafficSignal(-7.4, cs.z - CROSS_HALF - 0.8, 1);
    makeTrafficSignal(7.4, cs.z + CROSS_HALF + 0.8, -1);
  }
  makeMailbox(-7.6, -24.5, 0);
  makeMailbox(7.6, 14.5, Math.PI);
  makeMailbox(-7.6, 47.5, 0);
  makeTrashBin(-10.6, -12);
  makeTrashBin(10.6, 2);
  makeTrashBin(-10.6, 26);
  makeTrashBin(10.6, -34);

  makeBench(-10.2, 14, 0);
  makeBench(-10.2, -4, 0);
  makeBench(10.2, -9, Math.PI);
  makeBench(10.2, 18, Math.PI);
  makeBench(-10.2, -36, 0);

  // Sculpted 1950s Cruiser Geometries (shared across parked cruisers)
  const carBodyShape = new THREE.Shape();
  carBodyShape.moveTo(-2.22, 0.32);
  carBodyShape.lineTo(-1.84, 0.32);
  carBodyShape.absarc(-1.42, 0.34, 0.42, Math.PI, 0, true);
  carBodyShape.lineTo(1.0, 0.28);
  carBodyShape.absarc(1.42, 0.34, 0.42, Math.PI, 0, true);
  carBodyShape.lineTo(2.24, 0.34);
  carBodyShape.quadraticCurveTo(2.38, 0.6, 2.22, 0.8);
  carBodyShape.quadraticCurveTo(1.56, 0.95, 0.68, 0.9);
  carBodyShape.lineTo(-1.05, 0.89);
  carBodyShape.quadraticCurveTo(-1.82, 0.95, -2.26, 1.07);
  carBodyShape.quadraticCurveTo(-2.34, 0.68, -2.22, 0.32);

  const carBodyGeo = new THREE.ExtrudeGeometry(carBodyShape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 14,
  });
  carBodyGeo.translate(0, 0, -0.86);
  carBodyGeo.rotateY(-Math.PI / 2);

  const carCabinShape = new THREE.Shape();
  carCabinShape.moveTo(-1.14, 0.86);
  carCabinShape.lineTo(0.76, 0.86);
  carCabinShape.quadraticCurveTo(0.46, 1.38, 0.16, 1.41);
  carCabinShape.lineTo(-0.56, 1.41);
  carCabinShape.quadraticCurveTo(-0.92, 1.35, -1.14, 0.86);

  const carCabinGeo = new THREE.ExtrudeGeometry(carCabinShape, {
    depth: 1.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 4,
    curveSegments: 12,
  });
  carCabinGeo.translate(0, 0, -0.71);
  carCabinGeo.rotateY(-Math.PI / 2);

  const carRoofCapShape = new THREE.Shape();
  carRoofCapShape.moveTo(-0.62, 1.35);
  carRoofCapShape.lineTo(0.24, 1.35);
  carRoofCapShape.quadraticCurveTo(0.02, 1.49, -0.22, 1.49);
  carRoofCapShape.quadraticCurveTo(-0.46, 1.49, -0.62, 1.35);

  const carRoofCapGeo = new THREE.ExtrudeGeometry(carRoofCapShape, {
    depth: 1.44,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 10,
  });
  carRoofCapGeo.translate(0, 0, -0.72);
  carRoofCapGeo.rotateY(-Math.PI / 2);

  const carTireGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.2, -0.11),
      new THREE.Vector2(0.31, -0.115),
      new THREE.Vector2(0.35, -0.06),
      new THREE.Vector2(0.35, 0.06),
      new THREE.Vector2(0.31, 0.115),
      new THREE.Vector2(0.2, 0.11),
    ],
    20
  );
  carTireGeo.rotateZ(Math.PI / 2);

  // Classic 1950s Parked Cruisers (smooth sculpted Bel Air / Caddy bodies)
  function makeClassicCar(x: number, z: number, rotY: number, bodyHex: number, roofHex: number) {
    const car = new THREE.Group();
    car.position.set(x, 0, z);
    car.rotation.y = rotY;
    scene.add(car);

    const paint = new THREE.MeshPhysicalMaterial({
      color: bodyHex,
      metalness: 0.56,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.25,
    });
    const twoTone = new THREE.MeshPhysicalMaterial({
      color: roofHex,
      metalness: 0.22,
      roughness: 0.26,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.1,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.88 });
    const whitewallMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b4, roughness: 0.65 });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xcc2222,
      emissive: 0x881111,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: 0xffd580,
      emissiveIntensity: 1.55,
      roughness: 0.18,
    });

    const bodyMesh = new THREE.Mesh(carBodyGeo, paint);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    car.add(bodyMesh);

    const cabinMesh = new THREE.Mesh(carCabinGeo, mat.darkGlass);
    cabinMesh.castShadow = true;
    car.add(cabinMesh);

    const roofCap = new THREE.Mesh(carRoofCapGeo, twoTone);
    roofCap.castShadow = true;
    car.add(roofCap);

    // Chrome hood ornament, split V-windshield divider & A/C-pillars
    box(car, 0, 0.96, 1.98, 0.07, 0.06, 0.36, mat.chrome);
    const splitBar = box(car, 0, 1.15, 0.58, 0.04, 0.54, 0.04, mat.chrome);
    splitBar.rotation.x = -0.56;
    for (const sx of [-0.74, 0.74]) {
      const aPil = box(car, sx, 1.15, 0.55, 0.07, 0.56, 0.07, twoTone);
      aPil.rotation.x = -0.52;
      const cPil = box(car, sx, 1.15, -0.88, 0.11, 0.56, 0.11, twoTone);
      cPil.rotation.x = 0.52;
      const swell = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 3.6, 4, 8), paint);
      swell.rotation.x = Math.PI / 2;
      swell.scale.set(0.5, 1, 1);
      swell.position.set(sx * 1.24, 0.62, -0.05);
      car.add(swell);
    }

    // Rounded chrome bumpers + Dagmar bullets + vertical radiator grille + vintage license plates
    const frontBump = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 1.88, 6, 12), mat.chrome);
    frontBump.rotation.z = Math.PI / 2;
    frontBump.position.set(0, 0.36, 2.34);
    frontBump.castShadow = true;
    car.add(frontBump);

    const rearBump = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 1.88, 6, 12), mat.chrome);
    rearBump.rotation.z = Math.PI / 2;
    rearBump.position.set(0, 0.36, -2.34);
    rearBump.castShadow = true;
    car.add(rearBump);

    for (const pz of [-2.43, 2.43]) {
      box(car, 0, 0.34, pz, 0.36, 0.16, 0.03, mat.gold);
    }

    for (const sx of [-0.55, 0.55]) {
      cylinder(car, sx, 0.44, 2.4, 0.065, 0.095, 0.18, mat.chrome, 12).rotation.x = Math.PI / 2;
    }
    box(car, 0, 0.6, 2.3, 1.38, 0.25, 0.08, mat.black);
    for (let gx = -0.58; gx <= 0.58; gx += 0.145) {
      box(car, gx, 0.6, 2.33, 0.032, 0.23, 0.06, mat.chrome);
    }

    // Side chrome trim spear, door handles & round wing mirrors
    for (const sx of [-0.99, 0.99]) {
      box(car, sx, 0.64, -0.05, 0.04, 0.065, 4.15, mat.chrome);
      box(car, sx * 1.01, 0.78, -0.18, 0.035, 0.035, 0.18, mat.chrome);
      cylinder(car, sx * 1.06, 0.95, 0.72, 0.065, 0.065, 0.04, mat.chrome, 12).rotation.x = Math.PI / 2;
    }

    // Dual chrome exhaust tips
    for (const ex of [-0.55, 0.55]) {
      cylinder(car, ex, 0.23, -2.38, 0.048, 0.048, 0.2, mat.chrome, 10).rotation.x = Math.PI / 2;
    }

    // Chrome tailfin rocket trim, taillights & hooded chrome headlamps
    for (const sx of [-0.84, 0.84]) {
      box(car, sx, 1.06, -1.96, 0.045, 0.045, 0.72, mat.chrome);
      const rocket = cylinder(car, sx, 1.06, -2.33, 0.03, 0.05, 0.12, mat.chrome, 10);
      rocket.rotation.x = -Math.PI / 2;
      box(car, sx, 0.8, -2.3, 0.12, 0.22, 0.08, tailMat);
      cylinder(car, sx * 0.84, 0.68, 2.27, 0.15, 0.15, 0.14, mat.chrome, 16).rotation.x = Math.PI / 2;
      cylinder(car, sx * 0.84, 0.68, 2.32, 0.115, 0.115, 0.06, headMat, 14).rotation.x = Math.PI / 2;
    }

    // Contoured whitewall tires + domed chrome hubcaps + knock-off spinner
    for (const wx of [-0.88, 0.88]) {
      for (const wz of [-1.42, 1.42]) {
        const wheel = new THREE.Mesh(carTireGeo, tireMat);
        wheel.position.set(wx, 0.34, wz);
        wheel.castShadow = true;
        car.add(wheel);
        const ww = cylinder(car, wx + (wx > 0 ? 0.095 : -0.095), 0.34, wz, 0.235, 0.235, 0.04, whitewallMat, 18);
        ww.rotation.z = Math.PI / 2;
        const hub = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), mat.chrome);
        hub.position.set(wx + (wx > 0 ? 0.105 : -0.105), 0.34, wz);
        hub.scale.set(0.35, 1, 1);
        car.add(hub);
        cylinder(car, wx + (wx > 0 ? 0.14 : -0.14), 0.34, wz, 0.04, 0.04, 0.04, mat.red, 10).rotation.z = Math.PI / 2;
      }
    }

    staticColliders.push({ x, z, w: 2.15, d: 4.9, h: 1.1, type: 'car' });
  }

  makeClassicCar(-5.2, -16, 0, 0x2f8f8a, 0xeae2cf); // Turquoise & Cream Bel Air
  makeClassicCar(5.2, -5, Math.PI, 0x8f2424, 0xebe5d8); // Cherry Red & White
  makeClassicCar(-5.2, 29, 0, 0x1e2c44, 0xcad0d6); // Midnight Blue & Silver
  makeClassicCar(5.2, 48, Math.PI, 0x456956, 0xe8dfd0); // Mint Green & Cream
  makeClassicCar(-46.8, -8, 0, 0x7c532d, 0xebdcb9); // Parked in Linden Heights

  // Cross streets + Linden Heights
  const roadTextureH = libs.roadTexture.clone();
  roadTextureH.repeat.set(18, 1);
  roadTextureH.needsUpdate = true;
  const roadBumpH = libs.roadBumpTexture.clone();
  roadBumpH.repeat.set(18, 1);
  roadBumpH.needsUpdate = true;
  const roadRoughH = libs.roadRoughTexture.clone();
  roadRoughH.repeat.set(18, 1);
  roadRoughH.needsUpdate = true;
  const roadMatH = new THREE.MeshStandardMaterial({
    map: roadTextureH,
    bumpMap: roadBumpH,
    bumpScale: 0.045,
    roughnessMap: roadRoughH,
    roughness: 0.85,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });

  const CROSS_X0 = WORLD.minX,
    CROSS_X1 = WORLD.maxX;
  const CROSS_LEN = CROSS_X1 - CROSS_X0;
  const CROSS_CX = (CROSS_X0 + CROSS_X1) / 2;
  const LANE_LEN = WORLD.maxZ - WORLD.minZ;
  const LANE_CZ = (WORLD.minZ + WORLD.maxZ) / 2;

  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(46, LANE_LEN + 4), mat.grass);
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.set(-52, -0.04, LANE_CZ);
  lawn.receiveShadow = true;
  scene.add(lawn);

  for (const cs of crossStreets) {
    const roadStrip = new THREE.Mesh(new THREE.PlaneGeometry(CROSS_LEN, CROSS_HALF * 2), roadMatH);
    roadStrip.rotation.x = -Math.PI / 2;
    roadStrip.position.set(CROSS_CX, 0.02, cs.z);
    roadStrip.receiveShadow = true;
    scene.add(roadStrip);

    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(CROSS_LEN, 2), mat.sidewalk);
      walk.rotation.x = -Math.PI / 2;
      walk.position.set(CROSS_CX, 0.01, cs.z + side * (CROSS_HALF + 1));
      walk.receiveShadow = true;
      scene.add(walk);
    }

    for (let x = CROSS_X0 + 3; x < CROSS_X1 - 2; x += 9) {
      if (Math.abs(x) < 9 || Math.abs(x - LANE_X) < 4.5) continue;
      box(scene, x, 0.035, cs.z, 4, 0.025, 0.16, mat.gold);
    }

    makeStreetSign(11.5, cs.z - CROSS_HALF - 1.4, cs.name);
  }

  const lane = new THREE.Mesh(new THREE.PlaneGeometry(6, LANE_LEN), mat.road);
  lane.rotation.x = -Math.PI / 2;
  lane.position.set(LANE_X, 0.015, LANE_CZ);
  lane.receiveShadow = true;
  scene.add(lane);

  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(2, LANE_LEN), mat.sidewalk);
    walk.rotation.x = -Math.PI / 2;
    walk.position.set(LANE_X + side * 4, 0.011, LANE_CZ);
    walk.receiveShadow = true;
    scene.add(walk);
  }

  for (let z = WORLD.minZ + 3; z < WORLD.maxZ - 2; z += 9) {
    if (crossStreets.some((cs) => Math.abs(z - cs.z) < 5.5)) continue;
    box(scene, LANE_X, 0.03, z, 0.16, 0.025, 4, mat.gold);
  }

  for (let z = -66; z <= 70; z += 22) {
    if (crossStreets.some((cs) => Math.abs(z - cs.z) < 6)) continue;
    makeStreetlight(LANE_X - 4.6, z, 1);
    makeStreetlight(LANE_X + 4.6, z + 11, -1);
  }

  makeStreetSign(LANE_X + 4.2, crossStreets[1].z + CROSS_HALF + 1.6, suburb.street);
  makeStreetSign(-30, crossStreets[1].z + CROSS_HALF + 1.6, suburb.name);

  // Houses & trees in Linden Heights (clapboard siding, overhanging gable roofs & organic foliage)
  const houseWallMats = [0xc8bc98, 0xaec2aa, 0xc7a8ab, 0xb2c2ca, 0xcac0af, 0xbca789].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, bumpMap: libs.sidingBumpTex, bumpScale: 0.025, roughness: 0.9 })
  );
  const houseRoofMats = [0x54382e, 0x3b4044, 0x47382b].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, bumpMap: libs.shingleBumpTex, bumpScale: 0.03, roughness: 0.94 })
  );
  const houseDoorColors = [0x822827, 0x2d5472, 0x386342, 0x624528];
  const shutterColors = [0x264432, 0x243b55, 0x5c2624, 0x2f3235];
  const brickMat = new THREE.MeshStandardMaterial({ color: 0x733a2d, bumpMap: libs.brickBumpTex, bumpScale: 0.03, roughness: 0.94 });
  const whiteTrim = new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.82 });
  const hedgeMat = new THREE.MeshStandardMaterial({
    color: 0x2d4e2a,
    bumpMap: libs.foliageBumpTex,
    bumpScale: 0.04,
    roughness: 0.96,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x463122,
    bumpMap: libs.barkBumpTex,
    bumpScale: 0.045,
    roughness: 0.96,
  });
  const leafMats = [0x39562e, 0x436233, 0x4c6834].map(
    (c) =>
      new THREE.MeshStandardMaterial({
        color: c,
        bumpMap: libs.foliageBumpTex,
        bumpScale: 0.045,
        roughness: 0.92,
      })
  );

  const HOUSE_W = 8,
    HOUSE_D = 9,
    HOUSE_H = 3.6;

  // Sculpted overhanging gable roof
  const gableRoofShape = new THREE.Shape();
  gableRoofShape.moveTo(-4.75, 0);
  gableRoofShape.lineTo(0, 2.25);
  gableRoofShape.lineTo(4.75, 0);
  gableRoofShape.lineTo(4.75, 0.16);
  gableRoofShape.lineTo(0, 2.42);
  gableRoofShape.lineTo(-4.75, 0.16);
  gableRoofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(gableRoofShape, {
    depth: HOUSE_D + 1.1,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  roofGeo.translate(0, 0, -(HOUSE_D + 1.1) / 2);

  // Gable wall filler triangle
  const gableTriangleShape = new THREE.Shape();
  gableTriangleShape.moveTo(-HOUSE_W / 2, 0);
  gableTriangleShape.lineTo(0, 2.05);
  gableTriangleShape.lineTo(HOUSE_W / 2, 0);
  gableTriangleShape.closePath();
  const gableWallGeo = new THREE.ExtrudeGeometry(gableTriangleShape, { depth: HOUSE_D - 0.1, bevelEnabled: false });
  gableWallGeo.translate(0, 0, -(HOUSE_D - 0.1) / 2);

  const crownGeo = new THREE.IcosahedronGeometry(1.45, 2);
  const crownPos = crownGeo.attributes.position;
  for (let i = 0; i < crownPos.count; i++) {
    const vx = crownPos.getX(i);
    const vy = crownPos.getY(i);
    const vz = crownPos.getZ(i);
    const wobble = 1 + 0.18 * Math.sin(vx * 3.1 + vy * 2.4) * Math.cos(vz * 2.9 - vx * 1.7);
    crownPos.setXYZ(i, vx * wobble, vy * wobble, vz * wobble);
  }
  crownGeo.computeVertexNormals();

  function makeTree(x: number, z: number, scale = 1) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    scene.add(g);

    cylinder(g, 0, 1.35, 0, 0.17, 0.32, 2.7, trunkMat, 12);
    const br1 = cylinder(g, 0.36, 2.55, 0.15, 0.08, 0.13, 1.25, trunkMat, 8);
    br1.rotation.z = -0.58;
    const br2 = cylinder(g, -0.34, 2.45, -0.18, 0.08, 0.13, 1.2, trunkMat, 8);
    br2.rotation.z = 0.54;

    const leaf = choose(leafMats);
    for (const [ox, oy, oz, s] of [
      [0, 3.85, 0, 1.08],
      [1.0, 3.1, 0.55, 0.78],
      [-0.9, 3.2, -0.45, 0.82],
      [-0.45, 3.6, 0.88, 0.72],
      [0.58, 3.5, -0.82, 0.74],
    ]) {
      const m = new THREE.Mesh(crownGeo, leaf);
      m.position.set(ox, oy, oz);
      m.scale.set(s * 1.1, s * 0.88, s * 1.05);
      m.rotation.y = (ox + oz) * 1.4;
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  function makeHouse(x: number, z: number, facing: number) {
    staticColliders.push({ x, z, w: HOUSE_W, d: HOUSE_D, h: HOUSE_H + 1.8, type: 'house' });

    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = facing === 1 ? 0 : Math.PI;
    scene.add(g);

    const wall = choose(houseWallMats);
    const roofMat = choose(houseRoofMats);
    const shutterMat = new THREE.MeshStandardMaterial({ color: choose(shutterColors), roughness: 0.72 });

    box(g, 0, HOUSE_H / 2, 0, HOUSE_W, HOUSE_H, HOUSE_D, wall);
    box(g, 0, 0.36, 0, HOUSE_W + 0.1, 0.72, HOUSE_D + 0.1, brickMat);
    const gable = new THREE.Mesh(gableWallGeo, wall);
    gable.position.y = HOUSE_H - 0.05;
    gable.castShadow = true;
    g.add(gable);

    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.y = HOUSE_H - 0.1;
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);

    box(g, -1.6, HOUSE_H + 1.85, 2.4, 1.0, 2.6, 1.0, brickMat);
    box(g, -1.6, HOUSE_H + 3.2, 2.4, 1.18, 0.14, 1.18, mat.concrete);

    const fx = HOUSE_W / 2;
    box(
      g,
      fx + 0.06,
      1.15,
      0,
      0.14,
      2.2,
      1.1,
      new THREE.MeshStandardMaterial({ color: choose(houseDoorColors), roughness: 0.68 })
    );
    box(g, fx + 0.15, 1.1, 0.38, 0.06, 0.12, 0.06, mat.gold);
    box(g, fx + 0.16, 2.05, 0.78, 0.14, 0.24, 0.14, mat.lamp);

    for (const wz of [-2.8, 2.8]) {
      box(g, fx + 0.05, 1.9, wz, 0.12, 1.48, 1.92, whiteTrim);
      box(g, fx + 0.11, 1.9, wz, 0.08, 1.14, 1.54, mat.darkGlass);
      box(g, fx + 0.14, 1.9, wz, 0.06, 0.06, 1.58, whiteTrim);
      box(g, fx + 0.14, 1.9, wz, 0.06, 1.18, 0.06, whiteTrim);
      for (const sz of [-1.18, 1.18]) {
        box(g, fx + 0.08, 1.9, wz + sz, 0.08, 1.46, 0.42, shutterMat);
      }
      box(g, fx + 0.18, 1.12, wz, 0.26, 0.18, 1.75, whiteTrim);
    }

    box(g, fx + 1.15, 0.14, 0, 2.3, 0.28, 3.4, mat.concrete);
    box(g, fx + 2.45, 0.06, 0, 0.55, 0.12, 2.2, mat.concrete);
    const porchRoof = box(g, fx + 1.2, 2.98, 0, 2.55, 0.16, 3.6, roofMat);
    porchRoof.rotation.z = -0.18;
    for (const pz of [-1.42, 1.42]) {
      cylinder(g, fx + 2.05, 1.54, pz, 0.075, 0.095, 2.8, whiteTrim, 12);
    }

    box(g, fx + 3.0, 0.02, 0, 2.8, 0.03, 1.35, mat.concrete);
    for (const hz of [-1, 1]) {
      for (let bi = 0; bi < 4; bi++) {
        const bush = new THREE.Mesh(crownGeo, hedgeMat);
        bush.position.set(fx + 2.4, 0.42, hz * (1.2 + bi * 0.72));
        bush.scale.set(0.36, 0.34, 0.38);
        bush.rotation.y = bi * 1.1;
        bush.castShadow = true;
        bush.receiveShadow = true;
        g.add(bush);
      }
    }

    if (Math.random() < 0.6) {
      const lz = rand(-2, 2);
      makeTree(x - facing * 6.4, z + facing * lz, rand(0.85, 1.2));
    }

    return g;
  }

  for (let z = -73; z <= 72; z += 11) {
    if (crossStreets.some((cs) => Math.abs(z - cs.z) < CROSS_HALF + HOUSE_D / 2 + 1.3)) continue;
    makeHouse(LANE_X - 11.5, z, 1);
    makeHouse(LANE_X + 11.5, z, -1);
  }

  for (const cs of crossStreets)
    for (const tx of [-70, -60, -44, -35]) makeTree(tx, cs.z + CROSS_HALF + 3, rand(0.8, 1));

  // Rocket Diner (with cutaway groups)
  const dinerLoc = getLocation('diner');
  const dinerPosition = new THREE.Vector3(dinerLoc.x, 0, dinerLoc.z);
  const diner = new THREE.Group();
  diner.position.copy(dinerPosition);
  scene.add(diner);
  const dinerShell = {
    east: new THREE.Group(),
    west: new THREE.Group(),
    north: new THREE.Group(),
    south: new THREE.Group(),
    roof: new THREE.Group(),
  };
  diner.add(dinerShell.east, dinerShell.west, dinerShell.north, dinerShell.south, dinerShell.roof);
  {
    const cream = new THREE.MeshStandardMaterial({ color: 0xcfc5aa, roughness: 0.84 });
    const teal = new THREE.MeshStandardMaterial({ color: 0x2f8f8a, roughness: 0.48 });
    const vinyl = new THREE.MeshPhysicalMaterial({ color: 0x9c2626, roughness: 0.36, clearcoat: 0.3 });
    const counterTop = new THREE.MeshStandardMaterial({ color: 0xc2beb2, roughness: 0.36 });

    box(dinerShell.east, 6, 3, 0, 0.35, 6, 10, cream);
    box(dinerShell.west, -6, 3, -3.5, 0.35, 6, 3, cream);
    box(dinerShell.west, -6, 3, 3.5, 0.35, 6, 3, cream);
    box(dinerShell.west, -6, 4.9, 0, 0.35, 2.2, 4.0, cream);
    box(dinerShell.north, 0, 3, -5, 12, 6, 0.35, cream);
    box(dinerShell.south, 0, 3, 5, 12, 6, 0.35, cream);
    box(dinerShell.roof, 0, 6.2, 0, 13, 0.3, 11, teal);
    box(dinerShell.roof, 0, 5.4, 0, 12.4, 0.5, 10.4, mat.stainless);
    // Authentic 1950s fluted stainless steel lower wainscot, corner round columns & trim bands
    box(dinerShell.west, -6.16, 0.6, -3.5, 0.08, 1.2, 3.05, mat.stainless);
    box(dinerShell.west, -6.16, 0.6, 3.5, 0.08, 1.2, 3.05, mat.stainless);
    box(dinerShell.north, 0, 0.6, -5.18, 12.1, 1.2, 0.08, mat.stainless);
    box(dinerShell.south, 0, 0.6, 5.18, 12.1, 1.2, 0.08, mat.stainless);
    box(dinerShell.west, -6.18, 4.35, 0, 0.1, 0.14, 10.2, mat.chrome);
    for (const cz of [-5, 5]) cylinder(dinerShell.west, -6.05, 3, cz, 0.28, 0.28, 6.0, mat.stainless, 14);

    // Diner walk-in wall colliders (3m open doorway on -X) + interior counters & booths
    staticColliders.push(
      { x: dinerLoc.x + 6, z: dinerLoc.z, w: 0.5, d: 10, h: 6, type: 'wall' },
      { x: dinerLoc.x, z: dinerLoc.z - 5, w: 12, d: 0.5, h: 6, type: 'wall' },
      { x: dinerLoc.x, z: dinerLoc.z + 5, w: 12, d: 0.5, h: 6, type: 'wall' },
      { x: dinerLoc.x - 6, z: dinerLoc.z - 3.35, w: 0.5, d: 3.3, h: 6, type: 'wall' },
      { x: dinerLoc.x - 6, z: dinerLoc.z + 3.35, w: 0.5, d: 3.3, h: 6, type: 'wall' },
      { x: dinerLoc.x + 3.2, z: dinerLoc.z, w: 1.4, d: 7.2, h: 1.15, type: 'prop' },
      { x: dinerLoc.x - 3.5, z: dinerLoc.z - 3.6, w: 2.3, d: 1.8, h: 1.1, type: 'prop' },
      { x: dinerLoc.x - 3.5, z: dinerLoc.z + 3.6, w: 2.3, d: 1.8, h: 1.1, type: 'prop' },
      { x: dinerLoc.x - 1, z: dinerLoc.z - 4.4, w: 1.2, d: 0.9, h: 2.4, type: 'prop' }
    );

    for (const tz of [-3.6, 3.6]) box(dinerShell.west, -6.12, 1.2, tz, 0.1, 0.2, 2.8, mat.chrome);
    for (const wz of [-3.5, 3.5]) box(dinerShell.west, -6.15, 3, wz, 0.08, 2.2, 2.6, mat.glass);

    const floorC = document.createElement('canvas');
    floorC.width = floorC.height = 512;
    const fctx = floorC.getContext('2d')!;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        fctx.fillStyle = (x + y) % 2 ? '#1c1c1c' : '#cbc4b6';
        fctx.fillRect((x * 512) / 8, (y * 512) / 8, 512 / 8, 512 / 8);
      }
    const floorTex = new THREE.CanvasTexture(floorC);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(3, 3);
    floorTex.colorSpace = THREE.SRGBColorSpace;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 9.6),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.04, 0);
    floor.receiveShadow = true;
    diner.add(floor);

    box(diner, 3.2, 0.55, 0, 1.1, 1.1, 7, mat.stainless);
    box(diner, 3.2, 1.12, 0, 1.3, 0.1, 7.2, counterTop);
    box(diner, 2.55, 1.12, 0, 0.06, 0.1, 7.22, mat.chrome);
    // Retro chrome cash register, plates & milkshake cups on counter
    box(diner, 3.2, 1.34, 1.6, 0.55, 0.38, 0.5, mat.chrome);
    for (const pz of [-2.2, -0.7, 0.6]) {
      cylinder(diner, 3.0, 1.22, pz, 0.22, 0.18, 0.07, cream, 14);
      cylinder(diner, 3.35, 1.33, pz + 0.3, 0.06, 0.045, 0.22, mat.glass, 12);
    }

    const stoolSeatGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0),
        new THREE.Vector2(0.28, 0),
        new THREE.Vector2(0.31, 0.04),
        new THREE.Vector2(0.31, 0.1),
        new THREE.Vector2(0.26, 0.14),
        new THREE.Vector2(0.0, 0.15),
      ],
      18
    );
    for (let z = -2.6; z <= 2.6; z += 1.3) {
      cylinder(diner, 2.1, 0.4, z, 0.05, 0.07, 0.8, mat.chrome, 12);
      cylinder(diner, 2.1, 0.06, z, 0.2, 0.24, 0.05, mat.chrome, 14);
      const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.018, 8, 18), mat.chrome);
      footRing.rotation.x = Math.PI / 2;
      footRing.position.set(2.1, 0.28, z);
      diner.add(footRing);
      const seatMesh = new THREE.Mesh(stoolSeatGeo, vinyl);
      seatMesh.position.set(2.1, 0.78, z);
      seatMesh.castShadow = true;
      diner.add(seatMesh);
      cylinder(diner, 2.1, 0.83, z, 0.315, 0.315, 0.03, mat.chrome, 18);
      seats.push({
        id: `diner_stool_${seats.length}`,
        label: 'SIT ON DINER STOOL',
        kind: 'stool',
        x: dinerLoc.x + 2.1,
        z: dinerLoc.z + z,
        seatY: 0.92,
        facingYaw: Math.PI / 2,
        standX: dinerLoc.x + 1.25,
        standZ: dinerLoc.z + z,
      });
    }
    for (const bz of [-3.6, 3.6]) {
      box(diner, -3.8, 0.44, bz, 1.4, 0.86, 1.6, vinyl);
      box(diner, -4.5, 0.92, bz, 0.22, 1.12, 1.6, vinyl);
      cylinder(diner, -4.5, 1.48, bz, 0.11, 0.11, 1.6, vinyl, 10).rotation.x = Math.PI / 2;
      box(diner, -2.4, 0.72, bz, 0.95, 0.08, 1.5, counterTop);
      cylinder(diner, -2.4, 0.36, bz, 0.07, 0.09, 0.72, mat.chrome, 10);
    }
    // Wurlitzer arched 1950s jukebox
    box(diner, -1, 1.0, -4.5, 1.1, 2.0, 0.72, mat.wood);
    const jukeArch = cylinder(diner, -1, 2.0, -4.5, 0.55, 0.55, 0.72, mat.gold, 16);
    jukeArch.rotation.x = Math.PI / 2;
    box(diner, -1, 1.5, -4.1, 0.78, 0.75, 0.08, mat.lamp);
    for (const sx of [-1.52, -0.48]) {
      cylinder(diner, sx, 1.15, -4.16, 0.05, 0.05, 1.8, mat.lamp, 10);
    }

    const warm = new THREE.PointLight(0xffd9a0, 1.25, 14);
    warm.position.set(0, 4.5, 0);
    diner.add(warm);

    const awning = new THREE.Group();
    awning.position.set(-6.8, 3.6, 0);
    awning.rotation.z = 0.35;
    dinerShell.west.add(awning);
    for (let i = 0; i < 7; i++) box(awning, 0, 0, -3 + i, 1.6, 0.12, 0.98, i % 2 ? whiteTrim : mat.red);

    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#17181a';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#ff5a4a';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = '#ffd9a0';
    ctx.font = 'bold 54px Georgia';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ROCKET DINER', 256, 52);
    ctx.fillStyle = '#7fe0d6';
    ctx.font = 'italic 28px Georgia';
    ctx.fillText('Burgers · Shakes · Pie', 256, 98);

    const signTex = new THREE.CanvasTexture(c);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 1.9, 7.4),
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.8,
      })
    );
    sign.position.set(-6.3, 7.3, 0);
    dinerShell.west.add(sign);
  }

  // Clothing Shop (with cutaway groups)
  const shopLoc = getLocation('shop');
  const shopPosition = new THREE.Vector3(shopLoc.x, 0, shopLoc.z);
  const shop = new THREE.Group();
  shop.position.copy(shopPosition);
  scene.add(shop);
  const shopShell = {
    east: new THREE.Group(),
    west: new THREE.Group(),
    north: new THREE.Group(),
    south: new THREE.Group(),
    roof: new THREE.Group(),
  };
  shop.add(shopShell.east, shopShell.west, shopShell.north, shopShell.south, shopShell.roof);
  {
    const slate = new THREE.MeshStandardMaterial({
      color: 0x2c3c4f,
      bumpMap: libs.brickBumpTex,
      bumpScale: 0.02,
      roughness: 0.76,
    });
    const counterWood = new THREE.MeshStandardMaterial({ color: 0x5c3c26, roughness: 0.56 });
    box(shopShell.east, 6, 3, 0, 0.35, 6, 10, slate);
    box(shopShell.west, -6, 3, -3.5, 0.35, 6, 3, slate);
    box(shopShell.west, -6, 3, 3.5, 0.35, 6, 3, slate);
    box(shopShell.west, -6, 4.9, 0, 0.35, 2.2, 4.0, slate);
    box(shopShell.north, 0, 3, -5, 12, 6, 0.35, slate);
    box(shopShell.south, 0, 3, 5, 12, 6, 0.35, slate);
    box(shopShell.roof, 0, 6.2, 0, 13, 0.3, 11, mat.black);
    box(shopShell.west, -6.16, 4.1, 0, 0.16, 0.25, 10.4, mat.concrete);
    for (const pz of [-4.8, -1.9, 1.9, 4.8]) box(shopShell.west, -6.1, 3, pz, 0.2, 6, 0.42, mat.concrete);

    for (const wz of [-3.5, 3.5]) {
      box(shopShell.west, -6.12, 1.2, wz, 0.1, 0.2, 2.8, mat.chrome);
      box(shopShell.west, -6.15, 3, wz, 0.08, 2.2, 2.6, mat.glass);
    }

    // Walk-in wall colliders + interior racks & checkout counter
    staticColliders.push(
      { x: shopLoc.x + 6, z: shopLoc.z, w: 0.5, d: 10, h: 6, type: 'wall' },
      { x: shopLoc.x, z: shopLoc.z - 5, w: 12, d: 0.5, h: 6, type: 'wall' },
      { x: shopLoc.x, z: shopLoc.z + 5, w: 12, d: 0.5, h: 6, type: 'wall' },
      { x: shopLoc.x - 6, z: shopLoc.z - 3.35, w: 0.5, d: 3.3, h: 6, type: 'wall' },
      { x: shopLoc.x - 6, z: shopLoc.z + 3.35, w: 0.5, d: 3.3, h: 6, type: 'wall' },
      { x: shopLoc.x + 0.8, z: shopLoc.z - 3.2, w: 3.2, d: 0.7, h: 1.5, type: 'prop' },
      { x: shopLoc.x + 0.8, z: shopLoc.z + 3.2, w: 3.2, d: 0.7, h: 1.5, type: 'prop' },
      { x: shopLoc.x + 3.8, z: shopLoc.z, w: 1.3, d: 3.6, h: 1.15, type: 'prop' }
    );

    const shopFloor = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 9.6), mat.woodFloor);
    shopFloor.rotation.x = -Math.PI / 2;
    shopFloor.position.set(0, 0.04, 0);
    shopFloor.receiveShadow = true;
    shop.add(shopFloor);

    // Sculpted jackets & leather coats on chrome racks
    for (const rz of [-3.2, 3.2]) {
      box(shop, 0.8, 0.08, rz, 3.2, 0.08, 0.4, mat.chrome);
      cylinder(shop, -0.6, 0.75, rz, 0.04, 0.04, 1.5, mat.chrome, 10);
      cylinder(shop, 2.2, 0.75, rz, 0.04, 0.04, 1.5, mat.chrome, 10);
      cylinder(shop, 0.8, 1.48, rz, 0.03, 0.03, 3.0, mat.chrome, 10).rotation.z = Math.PI / 2;
      for (let i = 0; i < 4; i++) {
        const jx = -0.2 + i * 0.65;
        const jMat = i % 2 ? mat.redLeather : mat.leather;
        cylinder(shop, jx, 1.12, rz, 0.13, 0.11, 0.58, jMat, 10).scale.set(0.55, 1, 1.65);
        cylinder(shop, jx, 1.14, rz + 0.21, 0.045, 0.038, 0.48, jMat, 8);
        cylinder(shop, jx, 1.14, rz - 0.21, 0.045, 0.038, 0.48, jMat, 8);
      }
    }

    // Checkout counter + brass cash register + full-length dressing mirror
    box(shop, 3.8, 0.55, 0, 1.15, 1.1, 3.6, counterWood);
    box(shop, 3.8, 1.12, 0, 1.3, 0.08, 3.8, whiteTrim);
    box(shop, 3.8, 1.34, -0.9, 0.52, 0.36, 0.48, mat.gold);
    box(shop, -3.8, 1.3, -4.4, 1.5, 2.4, 0.14, mat.chrome);
    box(shop, -3.8, 1.3, -4.32, 1.25, 2.15, 0.05, mat.glass);

    const shopLight = new THREE.PointLight(0xffe6c2, 1.2, 14);
    shopLight.position.set(0, 4.6, 0);
    shop.add(shopLight);

    const sc = document.createElement('canvas');
    sc.width = 512;
    sc.height = 128;
    const sctx = sc.getContext('2d')!;
    sctx.fillStyle = '#151c24';
    sctx.fillRect(0, 0, 512, 128);
    sctx.strokeStyle = '#73a9d8';
    sctx.lineWidth = 6;
    sctx.strokeRect(6, 6, 500, 116);
    sctx.fillStyle = '#f2ece1';
    sctx.font = 'bold 46px Georgia';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillText('GREASER THREADS', 256, 50);
    sctx.fillStyle = '#d4b36a';
    sctx.font = 'italic 26px Georgia';
    sctx.fillText('Leather · Denim · Style', 256, 95);
    const shopSignTex = new THREE.CanvasTexture(sc);
    shopSignTex.colorSpace = THREE.SRGBColorSpace;
    const shopSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 1.8, 7.2),
      new THREE.MeshStandardMaterial({
        map: shopSignTex,
        emissiveMap: shopSignTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.72,
      })
    );
    shopSign.position.set(-6.25, 5.4, 0);
    shopShell.west.add(shopSign);
  }

  // Underground Arena (with cutaway groups so fighting indoors never clips camera)
  const arenaLoc = getLocation('arena');
  const arenaCenter = new THREE.Vector3(arenaLoc.x, 0, arenaLoc.z);
  const arenaBuilding = new THREE.Group();
  arenaBuilding.position.copy(arenaCenter);
  scene.add(arenaBuilding);

  const arenaShell = {
    east: new THREE.Group(),
    west: new THREE.Group(),
    north: new THREE.Group(),
    south: new THREE.Group(),
    roof: new THREE.Group(),
  };
  arenaBuilding.add(arenaShell.east, arenaShell.west, arenaShell.north, arenaShell.south, arenaShell.roof);

  box(arenaShell.north, 0, 4, -9.2, 23, 8, 1.2, mat.black);
  box(arenaShell.west, -11.2, 4, 0, 1.2, 8, 19, mat.black);
  box(arenaShell.east, 11.2, 4, 0, 1.2, 8, 19, mat.black);
  box(arenaShell.roof, 0, 8.1, 0, 23, 0.5, 19, mat.black);

  box(arenaShell.south, -7, 3.5, 9.1, 2, 7, 1, mat.concrete);
  box(arenaShell.south, 7, 3.5, 9.1, 2, 7, 1, mat.concrete);
  box(arenaShell.south, 0, 7, 9.1, 12, 1.5, 1, mat.red);

  // Arena sign
  {
    const ac = document.createElement('canvas');
    ac.width = 512;
    ac.height = 128;
    const actx = ac.getContext('2d')!;
    actx.fillStyle = '#1b0d0d';
    actx.fillRect(0, 0, 512, 128);
    actx.strokeStyle = '#d4a64a';
    actx.lineWidth = 6;
    actx.strokeRect(6, 6, 500, 116);
    actx.fillStyle = '#ffdf9e';
    actx.font = 'bold 46px Georgia';
    actx.textAlign = 'center';
    actx.textBaseline = 'middle';
    actx.fillText('UNDERGROUND ARENA', 256, 64);
    const aTex = new THREE.CanvasTexture(ac);
    aTex.colorSpace = THREE.SRGBColorSpace;
    const aSign = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 1.3, 0.25),
      new THREE.MeshStandardMaterial({
        map: aTex,
        emissiveMap: aTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.75,
      })
    );
    aSign.position.set(0, 7.0, 9.68);
    arenaShell.south.add(aSign);
  }

  const arenaDoors = new THREE.Group();
  arenaShell.south.add(arenaDoors);
  const leftArenaDoor = box(arenaDoors, -2.3, 2.7, 9.3, 4.4, 5.4, 0.35, mat.red);
  const rightArenaDoor = box(arenaDoors, 2.3, 2.7, 9.3, 4.4, 5.4, 0.35, mat.red);

  const ring = new THREE.Group();
  ring.position.copy(arenaCenter);
  scene.add(ring);

  box(ring, 0, 0.05, 0, 15, 0.25, 12, mat.arenaFloor);
  box(ring, 0, 0.19, -5.9, 15, 0.12, 0.2, mat.gold);
  box(ring, 0, 0.19, 5.9, 15, 0.12, 0.2, mat.gold);
  box(ring, -7.4, 0.19, 0, 0.2, 0.12, 12, mat.gold);
  box(ring, 7.4, 0.19, 0, 0.2, 0.12, 12, mat.gold);

  for (const x of [-7.5, 7.5])
    for (const z of [-6, 6]) {
      cylinder(ring, x, 1.6, z, 0.22, 0.22, 3.2, mat.castIron, 14);
      const pad = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.9, 6, 10), x < 0 ? mat.red : mat.trim);
      pad.position.set(x * 0.96, 1.95, z * 0.94);
      ring.add(pad);
    }

  for (let y = 1; y <= 3; y++) {
    cylinder(ring, 0, y, -6, 0.045, 0.045, 15, mat.ropes, 8).rotation.z = Math.PI / 2;
    cylinder(ring, 0, y, 6, 0.045, 0.045, 15, mat.ropes, 8).rotation.z = Math.PI / 2;
    cylinder(ring, -7.5, y, 0, 0.045, 0.045, 12, mat.ropes, 8).rotation.x = Math.PI / 2;
    cylinder(ring, 7.5, y, 0, 0.045, 0.045, 12, mat.ropes, 8).rotation.x = Math.PI / 2;
  }

  for (const x of [-10, 10]) {
    for (const z of [-8, 8]) {
      cylinder(ring, x, 5, z, 0.12, 0.12, 10, mat.black);
      const light = new THREE.PointLight(0xffe3b0, 1.2, 16);
      light.position.set(x, 8, z);
      ring.add(light);
    }
  }

  for (const side of [-1, 1]) box(arenaBuilding, side * 9, 1.2, 0, 2, 2, 13, mat.concrete);

  // Prime Cut Grill — Healthy Steakhouse & Protein Kitchen (-25, -17, doorway on +X wall)
  const grillLoc = getLocation('grill');
  const grillPosition = new THREE.Vector3(grillLoc.x, 0, grillLoc.z);
  const grill = new THREE.Group();
  grill.position.copy(grillPosition);
  scene.add(grill);
  const grillShell = {
    east: new THREE.Group(),
    west: new THREE.Group(),
    north: new THREE.Group(),
    south: new THREE.Group(),
    roof: new THREE.Group(),
  };
  grill.add(grillShell.east, grillShell.west, grillShell.north, grillShell.south, grillShell.roof);
  {
    const warmBrick = new THREE.MeshStandardMaterial({
      color: 0x7a3d2a,
      bumpMap: libs.brickBumpTex,
      bumpScale: 0.03,
      roughness: 0.88,
    });
    const sageTrim = new THREE.MeshStandardMaterial({ color: 0x3f6a48, roughness: 0.6 });
    const butcherBlock = new THREE.MeshStandardMaterial({
      color: 0xc29864,
      bumpMap: mat.woodFloor.bumpMap,
      bumpScale: 0.015,
      roughness: 0.45,
    });

    // Back (-X), North (-Z), South (+Z), Roof, and Front (+X with doorway gap -1.5..+1.5)
    box(grillShell.west, -6, 3, 0, 0.35, 6, 10, warmBrick);
    box(grillShell.east, 6, 3, -3.5, 0.35, 6, 3, warmBrick);
    box(grillShell.east, 6, 3, 3.5, 0.35, 6, 3, warmBrick);
    box(grillShell.east, 6, 4.9, 0, 0.35, 2.2, 3.2, warmBrick);
    box(grillShell.north, 0, 3, -5, 12, 6, 0.35, warmBrick);
    box(grillShell.south, 0, 3, 5, 12, 6, 0.35, warmBrick);
    box(grillShell.roof, 0, 6.2, 0, 13, 0.3, 11, sageTrim);
    box(grillShell.roof, 0, 5.45, 0, 12.4, 0.45, 10.4, sageTrim);
    for (const pz of [-4.8, -1.85, 1.85, 4.8]) box(grillShell.east, 6.1, 3, pz, 0.22, 6, 0.4, mat.concrete);

    // Walk-in wall colliders (3m open doorway on +X) + butcher counter, chargrill & tables
    staticColliders.push(
      { x: grillLoc.x - 6, z: grillLoc.z, w: 0.5, d: 10, h: 6, type: 'wall' },
      { x: grillLoc.x, z: grillLoc.z - 5, w: 12, d: 0.5, h: 6, type: 'wall' },
      { x: grillLoc.x, z: grillLoc.z + 5, w: 12, d: 0.5, h: 6, type: 'wall' },
      { x: grillLoc.x + 6, z: grillLoc.z - 3.35, w: 0.5, d: 3.3, h: 6, type: 'wall' },
      { x: grillLoc.x + 6, z: grillLoc.z + 3.35, w: 0.5, d: 3.3, h: 6, type: 'wall' },
      { x: grillLoc.x - 3.2, z: grillLoc.z, w: 1.4, d: 7.0, h: 1.15, type: 'prop' },
      { x: grillLoc.x - 4.4, z: grillLoc.z - 1.6, w: 1.1, d: 2.5, h: 1.1, type: 'prop' },
      { x: grillLoc.x + 1.6, z: grillLoc.z - 3.2, w: 2.8, d: 1.4, h: 0.65, type: 'prop' },
      { x: grillLoc.x + 1.6, z: grillLoc.z + 3.2, w: 2.8, d: 1.4, h: 0.65, type: 'prop' }
    );

    for (const wz of [-3.5, 3.5]) {
      box(grillShell.east, 6.12, 1.2, wz, 0.1, 0.2, 2.8, mat.wood);
      box(grillShell.east, 6.15, 3, wz, 0.08, 2.2, 2.6, mat.glass);
    }

    const grillFloor = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 9.6), mat.woodFloor);
    grillFloor.rotation.x = -Math.PI / 2;
    grillFloor.position.set(0, 0.04, 0);
    grillFloor.receiveShadow = true;
    grill.add(grillFloor);

    // Kitchen counter + flat-top chargrill, steaks, greens & register
    box(grill, -3.2, 0.55, 0, 1.2, 1.1, 6.8, sageTrim);
    box(grill, -3.2, 1.12, 0, 1.35, 0.1, 7.0, butcherBlock);
    box(grill, -3.15, 1.34, 2.1, 0.52, 0.36, 0.48, mat.gold);
    box(grill, -4.4, 0.5, -1.6, 1.0, 1.0, 2.4, mat.castIron);
    box(grill, -4.4, 1.04, -1.6, 0.82, 0.06, 2.0, mat.chrome);
    // Sizzling steaks on flat-top + salad bowls on counter
    for (const sz of [-2.0, -1.2]) {
      box(grill, -4.4, 1.1, sz, 0.42, 0.07, 0.52, warmBrick);
    }
    for (const bz of [-1.4, 0.2]) {
      cylinder(grill, -3.1, 1.22, bz, 0.26, 0.18, 0.1, mat.green, 10);
    }

    // Healthy salad & citrus bar display + wooden dining tables
    for (const tz of [-3.2, 3.2]) {
      box(grill, 1.6, 0.45, tz, 1.4, 0.08, 1.3, butcherBlock);
      cylinder(grill, 1.6, 0.22, tz, 0.1, 0.16, 0.44, mat.castIron, 10);
      box(grill, 0.5, 0.3, tz, 0.55, 0.55, 1.2, mat.wood);
      box(grill, 2.7, 0.3, tz, 0.55, 0.55, 1.2, mat.wood);
      cylinder(grill, 1.35, 0.52, tz, 0.22, 0.2, 0.05, whiteTrim, 12);
      cylinder(grill, 1.85, 0.52, tz, 0.22, 0.2, 0.05, whiteTrim, 12);
      seats.push(
        {
          id: `grill_bench_w_${seats.length}`,
          label: 'SIT AT TABLE — PRIME CUT GRILL',
          kind: 'bench',
          x: grillLoc.x + 0.5,
          z: grillLoc.z + tz,
          seatY: 0.575,
          facingYaw: Math.PI / 2,
          standX: grillLoc.x - 0.35,
          standZ: grillLoc.z + tz,
        },
        {
          id: `grill_bench_e_${seats.length + 1}`,
          label: 'SIT AT TABLE — PRIME CUT GRILL',
          kind: 'bench',
          x: grillLoc.x + 2.7,
          z: grillLoc.z + tz,
          seatY: 0.575,
          facingYaw: -Math.PI / 2,
          standX: grillLoc.x + 3.55,
          standZ: grillLoc.z + tz,
        }
      );
    }

    const grillLight = new THREE.PointLight(0xffdfb8, 1.35, 14);
    grillLight.position.set(0, 4.5, 0);
    grill.add(grillLight);

    const gAwning = new THREE.Group();
    gAwning.position.set(6.75, 3.65, 0);
    gAwning.rotation.z = -0.34;
    grillShell.east.add(gAwning);
    for (let i = 0; i < 7; i++) {
      box(gAwning, 0, 0, -3 + i, 1.5, 0.12, 0.96, i % 2 ? whiteTrim : mat.green);
    }

    const gc = document.createElement('canvas');
    gc.width = 512;
    gc.height = 128;
    const gctx = gc.getContext('2d')!;
    gctx.fillStyle = '#182419';
    gctx.fillRect(0, 0, 512, 128);
    gctx.strokeStyle = '#d4b36a';
    gctx.lineWidth = 6;
    gctx.strokeRect(6, 6, 500, 116);
    gctx.fillStyle = '#f9ebd2';
    gctx.font = 'bold 48px Georgia';
    gctx.textAlign = 'center';
    gctx.textBaseline = 'middle';
    gctx.fillText('PRIME CUT GRILL', 256, 50);
    gctx.fillStyle = '#8ee09c';
    gctx.font = 'italic 26px Georgia';
    gctx.fillText('Steaks · Protein · Greens', 256, 95);

    const gTex = new THREE.CanvasTexture(gc);
    gTex.colorSpace = THREE.SRGBColorSpace;
    const gSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 1.85, 7.4),
      new THREE.MeshStandardMaterial({
        map: gTex,
        emissiveMap: gTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.78,
      })
    );
    gSign.position.set(6.3, 6.9, 0);
    grillShell.east.add(gSign);
  }

  // Fully Operational City Gym
  const gymLoc = getLocation('gym');
  const gymPosition = new THREE.Vector3(gymLoc.x, 0, gymLoc.z);
  const gymSystem = buildCityGym(scene, libs, gymLoc.x, gymLoc.z);

  const updateShellCutaway = (
    shell: { east: THREE.Group; west: THREE.Group; north: THREE.Group; south: THREE.Group; roof: THREE.Group },
    cx: number,
    cz: number,
    halfW: number,
    halfD: number,
    playerX: number,
    playerZ: number,
    camX: number,
    camZ: number
  ) => {
    const wx = cx - halfW;
    const ex = cx + halfW;
    const nz = cz - halfD;
    const sz = cz + halfD;
    const playerInside =
      playerX > wx - 0.65 && playerX < ex + 0.65 && playerZ > nz - 0.5 && playerZ < sz + 0.5;
    const camInside =
      camX > wx - 0.4 && camX < ex + 0.4 && camZ > nz - 0.4 && camZ < sz + 0.4;

    if (!playerInside && !camInside) {
      shell.roof.visible = true;
      shell.west.visible = true;
      shell.east.visible = true;
      shell.north.visible = true;
      shell.south.visible = true;
      return;
    }

    shell.roof.visible = false;
    const crossesWest = (camX <= wx + 0.7 && playerX >= wx - 0.7) || (playerX <= wx + 0.7 && camX >= wx - 0.7);
    const crossesEast = (camX >= ex - 0.7 && playerX <= ex + 0.7) || (playerX >= ex - 0.7 && camX <= ex + 0.7);
    const crossesNorth = (camZ <= nz + 0.7 && playerZ >= nz - 0.7) || (playerZ <= nz + 0.7 && camZ >= nz - 0.7);
    const crossesSouth = (camZ >= sz - 0.7 && playerZ <= sz + 0.7) || (playerZ >= sz - 0.7 && camZ <= sz + 0.7);

    shell.west.visible = !(crossesWest || (camX < playerX - 0.3 && camX < cx - halfW * 0.6));
    shell.east.visible = !(crossesEast || (camX > playerX + 0.3 && camX > cx + halfW * 0.6));
    shell.north.visible = !(crossesNorth || (camZ < playerZ - 0.3 && camZ < cz - halfD * 0.6));
    shell.south.visible = !(crossesSouth || (camZ > playerZ + 0.3 && camZ > cz + halfD * 0.6));
  };

  const jukeboxPos = new THREE.Vector3(dinerLoc.x - 1, 0, dinerLoc.z - 4.1);

  return {
    staticColliders,
    seats,
    hydrants,
    jukeboxPos,
    arenaCenter,
    gymPosition,
    grillPosition,
    shopPosition,
    dinerPosition,
    leftArenaDoor,
    rightArenaDoor,
    gymSystem,
    updateInteriors(playerX: number, playerZ: number, camX: number, camZ: number) {
      gymSystem.setCutaway(playerX, playerZ, camX, camZ);
      updateShellCutaway(grillShell, grillLoc.x, grillLoc.z, grillLoc.w / 2, grillLoc.d / 2, playerX, playerZ, camX, camZ);
      updateShellCutaway(dinerShell, dinerLoc.x, dinerLoc.z, dinerLoc.w / 2, dinerLoc.d / 2, playerX, playerZ, camX, camZ);
      updateShellCutaway(shopShell, shopLoc.x, shopLoc.z, shopLoc.w / 2, shopLoc.d / 2, playerX, playerZ, camX, camZ);
      updateShellCutaway(arenaShell, arenaLoc.x, arenaLoc.z, 11.2, 9.2, playerX, playerZ, camX, camZ);
    },
  };
}
