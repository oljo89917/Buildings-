import * as THREE from 'three';
import type { GymStationId, GymStationInfo, RectBox } from './types';
import type { MaterialLibrary } from './textures';
import { makeFighter } from './characters';

export interface GymSystem {
  group: THREE.Group;
  stations: GymStationInfo[];
  colliders: RectBox[];
  waterCoolerPos: THREE.Vector3;
  coachPos: THREE.Vector3;
  coachModel: THREE.Group;
  heavyBagPos: THREE.Vector3;
  impulseHeavyBag: (dirX: number, dirZ: number, power: number) => void;
  impulseSpeedBag: (power: number) => void;
  setBenchBarOffset: (yOffset: number) => void;
  setJumpRopePhase: (phase: number, active: boolean) => void;
  setCutaway: (playerX: number, playerZ: number, camX: number, camZ: number) => void;
  update: (dt: number, elapsed: number) => void;
}

function makeNeonTextPlane(
  text: string,
  subtext: string,
  bgHex: string,
  borderHex: string,
  titleHex: string,
  subHex: string,
  width = 512,
  height = 128
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 7;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  ctx.fillStyle = titleHex;
  ctx.font = 'bold 52px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height * 0.4);

  ctx.fillStyle = subHex;
  ctx.font = 'bold 24px Georgia, serif';
  ctx.fillText(subtext, width / 2, height * 0.78);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePosterTexture(title: string, sub: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5dac1';
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = '#1d1b18';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 364);
  ctx.fillStyle = accent;
  ctx.fillRect(24, 24, 208, 76);
  ctx.fillStyle = '#f6eedb';
  ctx.font = 'bold 28px Georgia';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 72);
  ctx.fillStyle = '#1d1b18';
  ctx.font = 'bold 24px Georgia';
  ctx.fillText(sub, 128, 165);
  // Stylized boxing glove silhouette emblem
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(128, 258, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e5dac1';
  ctx.font = 'bold 22px Georgia';
  ctx.fillText('1954', 128, 265);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildCityGym(
  scene: THREE.Scene,
  libs: MaterialLibrary,
  gymX: number,
  gymZ: number
): GymSystem {
  const { mat } = libs;
  const gym = new THREE.Group();
  gym.position.set(gymX, 0, gymZ);
  scene.add(gym);

  const addBox = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
    shadow = true
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const addCyl = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    r1: number,
    r2: number,
    h: number,
    material: THREE.Material,
    segs = 14
  ) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, segs), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // Building shell: 14m wide (-7..+7), 12m deep (-6..+6), 6m tall
  // Organize into wall & roof groups for automatic indoor camera cutaway
  const westWallGroup = new THREE.Group();
  const northWallGroup = new THREE.Group();
  const southWallGroup = new THREE.Group();
  const eastWallGroup = new THREE.Group();
  const roofGroup = new THREE.Group();
  gym.add(westWallGroup, northWallGroup, southWallGroup, eastWallGroup, roofGroup);

  // Back wall (-X), North/South walls (-Z/+Z), Roof
  addBox(westWallGroup, -7, 3, 0, 0.4, 6, 12, mat.gymWall);
  addBox(northWallGroup, 0, 3, -6, 14, 6, 0.4, mat.gymWall);
  addBox(southWallGroup, 0, 3, 6, 14, 6, 0.4, mat.gymWall);
  addBox(roofGroup, 0, 6.2, 0, 14.8, 0.35, 12.8, mat.black);

  // Front wall (+X at +7) with wide walk-in doorway (-1.5..+1.5) and large storefront windows
  addBox(eastWallGroup, 7, 1.1, -3.75, 0.4, 2.2, 4.5, mat.gymWall);
  addBox(eastWallGroup, 7, 1.1, 3.75, 0.4, 2.2, 4.5, mat.gymWall);
  addBox(eastWallGroup, 7, 4.9, -3.75, 0.4, 2.2, 4.5, mat.gymWall);
  addBox(eastWallGroup, 7, 4.9, 3.75, 0.4, 2.2, 4.5, mat.gymWall);
  // Header above doorway
  addBox(eastWallGroup, 7, 4.8, 0, 0.45, 2.4, 3.2, mat.gymWall);
  // Brick pilasters & storefront mullions
  for (const pz of [-5.8, -1.75, 1.75, 5.8]) {
    addBox(eastWallGroup, 7.12, 3, pz, 0.2, 6, 0.4, mat.concrete);
  }
  for (const wz of [-3.75, 3.75]) {
    addBox(eastWallGroup, 7, 3, wz, 0.08, 1.8, 4.1, mat.glass, false);
    addBox(eastWallGroup, 7.12, 2.1, wz, 0.16, 0.12, 4.3, mat.trim);
    addBox(eastWallGroup, 7.12, 3.9, wz, 0.16, 0.12, 4.3, mat.trim);
  }

  // Open double entrance doors swung inward
  for (const side of [-1, 1]) {
    const door = new THREE.Group();
    door.position.set(6.8, 1.8, side * 1.45);
    door.rotation.y = side * -1.25;
    addBox(door, -0.55, 0, 0, 1.1, 3.5, 0.1, mat.wood);
    addBox(door, -0.55, 0.4, 0, 0.8, 1.4, 0.12, mat.glass, false);
    eastWallGroup.add(door);
  }

  // Exterior marquee sign & striped awning facing East Main
  const marqueeTex = makeNeonTextPlane(
    'CITY GYM',
    'IRON · HEAVY BAGS · BOXING',
    '#16291e',
    '#e4b95b',
    '#fff2cf',
    '#9be2b0'
  );
  const marquee = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 1.9, 7.8),
    new THREE.MeshStandardMaterial({
      map: marqueeTex,
      emissiveMap: marqueeTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.75,
      roughness: 0.35,
    })
  );
  marquee.position.set(7.35, 5.8, 0);
  eastWallGroup.add(marquee);

  // Entrance awning & warm outdoor sign lamp
  const awning = new THREE.Group();
  awning.position.set(7.75, 3.85, 0);
  awning.rotation.z = -0.32;
  eastWallGroup.add(awning);
  for (let i = 0; i < 4; i++) {
    addBox(awning, 0, 0, -1.35 + i * 0.9, 1.4, 0.1, 0.88, i % 2 === 0 ? mat.green : mat.white);
  }

  // Gym interior floor: rubberized dark mat + hardwood speed/conditioning strip
  const mainFloor = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 11.6), mat.gymFloorMat);
  mainFloor.rotation.x = -Math.PI / 2;
  mainFloor.position.set(0, 0.03, 0);
  mainFloor.receiveShadow = true;
  gym.add(mainFloor);

  const woodDeck = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 11.2), mat.woodFloor);
  woodDeck.rotation.x = -Math.PI / 2;
  woodDeck.position.set(3.8, 0.045, 0);
  woodDeck.receiveShadow = true;
  gym.add(woodDeck);

  // Welcome rubber threshold
  addBox(gym, 6.7, 0.055, 0, 1.2, 0.03, 2.8, mat.red, false);

  // Overhead industrial pendant lights (grouped with roof so they don't float or block camera)
  for (const [lx, lz] of [
    [-3.6, -2.6],
    [-3.6, 2.6],
    [2.6, 0],
  ]) {
    addCyl(roofGroup, lx, 5.4, lz, 0.03, 0.03, 1.4, mat.black);
    addCyl(roofGroup, lx, 4.7, lz, 0.15, 0.55, 0.32, mat.green);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), mat.lamp);
    bulb.position.set(lx, 4.55, lz);
    roofGroup.add(bulb);
  }

  const gymLight1 = new THREE.PointLight(0xffdfb0, 1.65, 16, 1.4);
  gymLight1.position.set(-3.2, 4.4, 0);
  gym.add(gymLight1);

  const gymLight2 = new THREE.PointLight(0xffebc8, 1.35, 15, 1.4);
  gymLight2.position.set(3.0, 4.4, 0);
  gym.add(gymLight2);

  // Wall mirrors along -Z wall
  const mirrorMat = new THREE.MeshStandardMaterial({
    color: 0xb9cad4,
    metalness: 0.94,
    roughness: 0.08,
  });
  for (const mx of [-4.2, -1.4]) {
    addBox(northWallGroup, mx, 2.5, -5.75, 2.4, 2.8, 0.08, mat.wood);
    addBox(northWallGroup, mx, 2.5, -5.7, 2.2, 2.6, 0.04, mirrorMat, false);
  }

  // Vintage boxing posters on back wall (-X)
  const poster1Tex = makePosterTexture('HEAVYWEIGHT', 'MAIN EVENT', '#8b2928');
  const poster2Tex = makePosterTexture('IRON CLUB', 'EAST MAIN', '#2f5a42');
  for (const [pz, tex] of [
    [-2.4, poster1Tex],
    [2.4, poster2Tex],
  ] as const) {
    const poster = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 1.8, 1.2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })
    );
    poster.position.set(-6.75, 3.1, pz);
    westWallGroup.add(poster);
  }

  // Steel lockers along back wall center
  const lockerMat = new THREE.MeshStandardMaterial({ color: 0x3b4d45, metalness: 0.45, roughness: 0.55 });
  for (let i = 0; i < 3; i++) {
    const lz = -0.8 + i * 0.8;
    addBox(gym, -6.4, 1.3, lz, 0.65, 2.5, 0.72, lockerMat);
    addBox(gym, -6.06, 1.3, lz + 0.2, 0.04, 0.25, 0.04, mat.chrome);
  }

  // Chalk bowl stand
  addCyl(gym, -1.2, 0.5, -0.2, 0.14, 0.22, 1.0, mat.castIron);
  addCyl(gym, -1.2, 1.04, -0.2, 0.26, 0.2, 0.16, mat.chrome);
  addBox(gym, -1.2, 1.12, -0.2, 0.22, 0.08, 0.22, mat.white);

  // =========================================================
  // STATION 1: HEAVY PUNCHING BAG (-4.2, -3.2)
  // =========================================================
  const hbX = -4.2;
  const hbZ = -3.2;
  const heavyRig = new THREE.Group();
  heavyRig.position.set(hbX, 0, hbZ);
  gym.add(heavyRig);

  // Steel support frame
  addBox(heavyRig, -0.95, 1.75, 0, 0.14, 3.5, 0.14, mat.castIron);
  addBox(heavyRig, -0.45, 3.45, 0, 1.2, 0.14, 0.14, mat.castIron);
  addBox(heavyRig, -0.95, 0.06, -0.7, 0.2, 0.12, 1.5, mat.castIron);

  const heavyBagPivot = new THREE.Group();
  heavyBagPivot.position.set(0.05, 3.38, 0);
  heavyRig.add(heavyBagPivot);

  // Chain + swivel + sculpted rounded-crown leather heavy bag
  addCyl(heavyBagPivot, 0, -0.5, 0, 0.03, 0.03, 1.0, mat.chrome, 10);
  const heavyBagGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -2.3),
      new THREE.Vector2(0.22, -2.26),
      new THREE.Vector2(0.3, -2.14),
      new THREE.Vector2(0.31, -1.16),
      new THREE.Vector2(0.24, -1.0),
      new THREE.Vector2(0.08, -0.96),
      new THREE.Vector2(0.0, -0.95),
    ],
    20
  );
  const heavyBagMesh = new THREE.Mesh(heavyBagGeo, mat.redLeather);
  heavyBagMesh.castShadow = true;
  heavyBagMesh.receiveShadow = true;
  heavyBagPivot.add(heavyBagMesh);
  // Leather straps / reinforcement bands
  addCyl(heavyBagPivot, 0, -1.06, 0, 0.285, 0.295, 0.09, mat.black, 18);
  addCyl(heavyBagPivot, 0, -2.16, 0, 0.305, 0.27, 0.1, mat.black, 18);

  let bagAngleX = 0;
  let bagAngleZ = 0;
  let bagVelX = 0;
  let bagVelZ = 0;

  // =========================================================
  // STATION 2: BENCH PRESS & BARBELL RACK (-4.2, 3.2)
  // =========================================================
  const bpX = -4.2;
  const bpZ = 3.2;
  const benchStation = new THREE.Group();
  benchStation.position.set(bpX, 0, bpZ);
  gym.add(benchStation);

  // Padded leather bench
  addBox(benchStation, 0.1, 0.5, 0, 1.45, 0.14, 0.46, mat.leather);
  addBox(benchStation, -0.45, 0.25, 0, 0.1, 0.48, 0.36, mat.castIron);
  addBox(benchStation, 0.65, 0.25, 0, 0.1, 0.48, 0.36, mat.castIron);

  // Upright rack posts
  for (const side of [-1, 1]) {
    addBox(benchStation, -0.42, 0.72, side * 0.56, 0.1, 1.4, 0.1, mat.castIron);
    addBox(benchStation, -0.34, 1.24, side * 0.56, 0.14, 0.06, 0.12, mat.chrome);
  }

  // Animated barbell + iron plates
  const benchBarGroup = new THREE.Group();
  benchBarGroup.position.set(-0.36, 1.28, 0);
  benchStation.add(benchBarGroup);

  const barMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.1, 12), mat.chrome);
  barMesh.rotation.x = Math.PI / 2;
  barMesh.castShadow = true;
  benchBarGroup.add(barMesh);

  const olympicPlateGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.035, -0.03),
      new THREE.Vector2(0.18, -0.02),
      new THREE.Vector2(0.22, -0.035),
      new THREE.Vector2(0.25, -0.035),
      new THREE.Vector2(0.25, 0.035),
      new THREE.Vector2(0.22, 0.035),
      new THREE.Vector2(0.18, 0.02),
      new THREE.Vector2(0.035, 0.03),
    ],
    20
  );
  olympicPlateGeo.rotateX(Math.PI / 2);

  for (const side of [-1, 1]) {
    const p1 = new THREE.Mesh(olympicPlateGeo, mat.castIron);
    p1.position.z = side * 0.78;
    p1.castShadow = true;
    benchBarGroup.add(p1);
    const p2 = new THREE.Mesh(olympicPlateGeo, mat.red);
    p2.scale.set(0.78, 0.78, 0.8);
    p2.position.z = side * 0.87;
    p2.castShadow = true;
    benchBarGroup.add(p2);
    addCyl(benchBarGroup, 0, 0, side * 0.94, 0.045, 0.045, 0.04, mat.chrome, 12).rotation.x = Math.PI / 2;
  }

  // =========================================================
  // STATION 3: SPEED BAG PLATFORM (2.2, -4.3)
  // =========================================================
  const sbX = 2.2;
  const sbZ = -4.5;
  const speedStation = new THREE.Group();
  speedStation.position.set(sbX, 0, sbZ);
  gym.add(speedStation);

  // Wall brackets & round wooden rebound board
  addBox(speedStation, 0, 2.35, -1.1, 0.12, 0.9, 0.9, mat.castIron);
  addCyl(speedStation, 0, 2.35, -0.45, 0.48, 0.48, 0.08, mat.wood, 18);
  addCyl(speedStation, 0, 2.27, -0.45, 0.05, 0.05, 0.08, mat.chrome, 10);

  const speedBagPivot = new THREE.Group();
  speedBagPivot.position.set(0, 2.23, -0.45);
  speedStation.add(speedBagPivot);

  const speedBagGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, -0.34),
      new THREE.Vector2(0.09, -0.32),
      new THREE.Vector2(0.145, -0.22),
      new THREE.Vector2(0.125, -0.11),
      new THREE.Vector2(0.055, -0.04),
      new THREE.Vector2(0.0, -0.02),
    ],
    18
  );
  const teardrop = new THREE.Mesh(speedBagGeo, mat.gold);
  teardrop.castShadow = true;
  speedBagPivot.add(teardrop);

  let speedBagAng = 0;
  let speedBagVel = 0;

  // =========================================================
  // STATION 4: JUMP ROPE & CONDITIONING MAT (2.2, 3.6)
  // =========================================================
  const jrX = 2.2;
  const jrZ = 3.6;
  const condStation = new THREE.Group();
  condStation.position.set(jrX, 0, jrZ);
  gym.add(condStation);

  // Conditioning mat
  addBox(condStation, 0, 0.07, 0, 2.2, 0.06, 2.0, new THREE.MeshStandardMaterial({ color: 0x2a4f6e, roughness: 0.85 }));
  // Kettlebells & medicine ball beside mat
  for (const [kx, kz, r] of [
    [-0.95, 0.8, 0.14],
    [-0.6, 0.88, 0.11],
  ]) {
    const kb = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat.castIron);
    kb.position.set(kx, 0.08 + r, kz);
    kb.castShadow = true;
    condStation.add(kb);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(r * 0.65, 0.02, 6, 12), mat.castIron);
    handle.position.set(kx, 0.08 + r * 2.05, kz);
    condStation.add(handle);
  }
  const medBall = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), mat.redLeather);
  medBall.position.set(0.95, 0.25, 0.85);
  medBall.castShadow = true;
  condStation.add(medBall);

  // Animated jump rope arc (visible while player is jumping rope)
  const ropeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.95, 0),
    new THREE.Vector3(-0.4, 0.18, 0.45),
    new THREE.Vector3(0, 0.05, 0.6),
    new THREE.Vector3(0.4, 0.18, 0.45),
    new THREE.Vector3(0.62, 0.95, 0),
  ]);
  const ropeGeo = new THREE.TubeGeometry(ropeCurve, 18, 0.014, 6, false);
  const jumpRopePivot = new THREE.Group();
  jumpRopePivot.position.set(0, 0.98, 0);
  const ropeMesh = new THREE.Mesh(ropeGeo, mat.white);
  ropeMesh.position.set(0, -0.98, 0);
  jumpRopePivot.add(ropeMesh);
  jumpRopePivot.visible = false;
  condStation.add(jumpRopePivot);

  // =========================================================
  // WATER COOLER & COACH DESK (for stamina drink + coaching)
  // =========================================================
  const wcX = 4.9;
  const wcZ = 4.6;
  addBox(gym, wcX, 0.5, wcZ, 0.55, 1.0, 0.55, mat.white);
  const carboyGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0),
      new THREE.Vector2(0.22, 0),
      new THREE.Vector2(0.23, 0.42),
      new THREE.Vector2(0.14, 0.56),
      new THREE.Vector2(0.07, 0.64),
      new THREE.Vector2(0.0, 0.65),
    ],
    18
  );
  const jug = new THREE.Mesh(carboyGeo, mat.glass);
  jug.position.set(wcX, 1.0, wcZ);
  jug.castShadow = true;
  gym.add(jug);
  addBox(gym, wcX - 0.28, 0.85, wcZ, 0.08, 0.08, 0.14, mat.chrome);

  // Front reception counter
  addBox(gym, 4.3, 0.55, -2.1, 0.85, 1.1, 2.4, mat.wood);
  addBox(gym, 4.3, 1.12, -2.1, 0.95, 0.08, 2.5, mat.trim);

  // Coach Mickey NPC
  const coachModel = makeFighter(libs, 0x2e4a38, 0xc8906a, 'coach');
  coachModel.position.set(gymX + 3.2, 0, gymZ - 2.0);
  coachModel.rotation.y = Math.PI * 0.42;
  scene.add(coachModel);

  // Wall & interior prop colliders (world coordinates)
  const colliders: RectBox[] = [
    // Outer gym walls leaving +X doorway (-1.5..+1.5 local Z) open!
    { x: gymX - 7, z: gymZ, w: 0.5, d: 12 },
    { x: gymX, z: gymZ - 6, w: 14, d: 0.5 },
    { x: gymX, z: gymZ + 6, w: 14, d: 0.5 },
    { x: gymX + 7, z: gymZ - 3.75, w: 0.5, d: 4.5 },
    { x: gymX + 7, z: gymZ + 3.75, w: 0.5, d: 4.5 },
    // Equipment physical footprint colliders
    { x: gymX + hbX - 0.5, z: gymZ + hbZ, w: 1.5, d: 1.2 }, // heavy bag stand & bag
    { x: gymX + bpX, z: gymZ + bpZ, w: 1.7, d: 1.3 }, // bench press
    { x: gymX + 4.3, z: gymZ - 2.1, w: 1.0, d: 2.5 }, // reception desk
    { x: gymX + wcX, z: gymZ + wcZ, w: 0.7, d: 0.7 }, // water cooler
  ];

  const stations: GymStationInfo[] = [
    {
      id: 'heavy_bag',
      name: 'HEAVY PUNCHING BAG',
      subtitle: 'Alternate Left & Right punches as the timing ring closes',
      rewardText: '+1 STRENGTH',
      staminaCost: 22,
      targetReps: 8,
      worldX: gymX + hbX + 0.92,
      worldZ: gymZ + hbZ,
      facingYaw: -Math.PI / 2,
    },
    {
      id: 'bench_press',
      name: 'IRON BENCH PRESS',
      subtitle: 'Time your drive as the ring locks in to press cast iron',
      rewardText: '+1 STRENGTH & +15 MAX HP',
      staminaCost: 26,
      targetReps: 5,
      worldX: gymX + bpX + 0.18,
      worldZ: gymZ + bpZ,
      facingYaw: Math.PI / 2,
    },
    {
      id: 'speed_bag',
      name: 'SPEED BAG PLATFORM',
      subtitle: 'Rhythm jabs sharpen reflexes and guard',
      rewardText: '+1 DEFENSE & +0.15 SPEED',
      staminaCost: 20,
      targetReps: 8,
      worldX: gymX + sbX,
      worldZ: gymZ + sbZ + 0.85,
      facingYaw: Math.PI,
    },
    {
      id: 'jump_rope',
      name: 'CONDITIONING & JUMP ROPE',
      subtitle: 'Footwork drills boost wind and leg speed',
      rewardText: '+15 MAX STAMINA & +0.15 SPEED',
      staminaCost: 20,
      targetReps: 8,
      worldX: gymX + jrX,
      worldZ: gymZ + jrZ,
      facingYaw: Math.PI / 2,
    },
  ];

  return {
    group: gym,
    stations,
    colliders,
    waterCoolerPos: new THREE.Vector3(gymX + wcX, 0, gymZ + wcZ),
    coachPos: new THREE.Vector3(gymX + 3.2, 0, gymZ - 2.0),
    coachModel,
    heavyBagPos: new THREE.Vector3(gymX + hbX + 0.05, 0, gymZ + hbZ),
    impulseHeavyBag(dirX: number, dirZ: number, power: number) {
      bagVelX += dirZ * power;
      bagVelZ -= dirX * power;
    },
    impulseSpeedBag(power: number) {
      speedBagVel += power;
    },
    setBenchBarOffset(yOffset: number) {
      benchBarGroup.position.y = 1.28 + yOffset;
    },
    setJumpRopePhase(phase: number, active: boolean) {
      jumpRopePivot.visible = active;
      if (active) {
        jumpRopePivot.rotation.x = phase;
      }
    },
    setCutaway(playerX: number, playerZ: number, camX: number, camZ: number) {
      const wx = gymX - 7;
      const ex = gymX + 7;
      const nz = gymZ - 6;
      const sz = gymZ + 6;

      const playerInside =
        playerX > wx - 0.35 && playerX < ex + 0.75 && playerZ > nz - 0.35 && playerZ < sz + 0.35;
      const camInside =
        camX > wx - 0.5 && camX < ex + 0.5 && camZ > nz - 0.5 && camZ < sz + 0.5;
      const active = playerInside || camInside;

      if (!active) {
        roofGroup.visible = true;
        westWallGroup.visible = true;
        eastWallGroup.visible = true;
        northWallGroup.visible = true;
        southWallGroup.visible = true;
        return;
      }

      roofGroup.visible = false;

      const crossesWest = (camX <= wx + 0.7 && playerX >= wx - 0.7) || (playerX <= wx + 0.7 && camX >= wx - 0.7);
      const crossesEast = (camX >= ex - 0.7 && playerX <= ex + 0.7) || (playerX >= ex - 0.7 && camX <= ex + 0.7);
      const crossesNorth = (camZ <= nz + 0.7 && playerZ >= nz - 0.7) || (playerZ <= nz + 0.7 && camZ >= nz - 0.7);
      const crossesSouth = (camZ >= sz - 0.7 && playerZ <= sz + 0.7) || (playerZ >= sz - 0.7 && camZ <= sz + 0.7);

      westWallGroup.visible = !(crossesWest || (camX < playerX - 0.3 && camX < gymX - 4.4));
      eastWallGroup.visible = !(crossesEast || (camX > playerX + 0.3 && camX > gymX + 4.4));
      northWallGroup.visible = !(crossesNorth || (camZ < playerZ - 0.3 && camZ < gymZ - 3.6));
      southWallGroup.visible = !(crossesSouth || (camZ > playerZ + 0.3 && camZ > gymZ + 3.6));
    },
    update(dt: number, elapsed: number) {
      // Spring-damper heavy bag physics
      const kBag = 26;
      const dampBag = 2.4;
      bagVelX += (-kBag * bagAngleX - dampBag * bagVelX) * dt;
      bagVelZ += (-kBag * bagAngleZ - dampBag * bagVelZ) * dt;
      bagAngleX += bagVelX * dt;
      bagAngleZ += bagVelZ * dt;
      heavyBagPivot.rotation.x = bagAngleX + Math.sin(elapsed * 0.9) * 0.015;
      heavyBagPivot.rotation.z = bagAngleZ;

      // Speed bag rapid swivel bounce
      const kSpeed = 95;
      const dampSpeed = 6.5;
      speedBagVel += (-kSpeed * speedBagAng - dampSpeed * speedBagVel) * dt;
      speedBagAng += speedBagVel * dt;
      speedBagPivot.rotation.x = speedBagAng;
    },
  };
}
