import * as THREE from 'three';
import type { CharacterData } from './types';
import type { MaterialLibrary } from './textures';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rand = (a: number, b: number) => Math.random() * (b - a) + a;
const choose = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const geoCache: Record<string, THREE.BufferGeometry> = {};
const sharedMatCache: Record<string, THREE.MeshStandardMaterial> = {};

function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  return geoCache[key] || (geoCache[key] = make());
}

function sharedMat(color: number, roughness = 0.85, metalness = 0): THREE.MeshStandardMaterial {
  const key = `${color}_${roughness}_${metalness}`;
  return (
    sharedMatCache[key] ||
    (sharedMatCache[key] = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
    }))
  );
}

function shade(hex: number, f: number): number {
  const c = new THREE.Color(hex);
  if (f <= 1) c.multiplyScalar(f);
  else c.lerp(new THREE.Color(0xffffff), clamp(f - 1, 0, 1));
  return c.getHex();
}

function bodyBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  shadow = false
) {
  const m = new THREE.Mesh(
    cachedGeo(`box${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d)),
    material
  );
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

function bodyTube(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  shadow = false,
  segments = 20
) {
  const key = `tube${rt}_${rb}_${h}_${segments}`;
  const m = new THREE.Mesh(
    cachedGeo(key, () => new THREE.CylinderGeometry(rt, rb, h, segments)),
    material
  );
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

function bodyBall(
  parent: THREE.Object3D,
  r: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  shadow = false
) {
  const m = new THREE.Mesh(
    cachedGeo(`ball${r}`, () => new THREE.SphereGeometry(r, 20, 14)),
    material
  );
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

function torsoLayer(
  parent: THREE.Object3D,
  material: THREE.Material,
  a0: number,
  a1: number,
  offset: number,
  xScale: number
) {
  const arc = a1 - a0;
  const rows = [
    { rt: 0.27, rb: 0.225, h: 0.34, y: 0.13 },
    { rt: 0.225, rb: 0.2, h: 0.32, y: -0.14 },
  ];
  const out: THREE.Mesh[] = [];

  for (const r of rows) {
    const geo = cachedGeo(
      `arc${r.rt}_${r.h}_${a0}_${a1}_${offset}`,
      () =>
        new THREE.CylinderGeometry(
          r.rt + offset,
          r.rb + offset,
          r.h,
          Math.max(3, Math.round(arc * 9)),
          1,
          true,
          a0,
          arc
        )
    );
    const m = new THREE.Mesh(geo, material);
    m.position.y = r.y;
    m.scale.set(xScale, 1, 0.62);
    parent.add(m);
    out.push(m);
  }
  return out;
}

function torsoSurfaceZ(x: number, y: number, offset = 0, sx = 1): number {
  const R =
    (y >= 0
      ? 0.225 + 0.045 * clamp((y + 0.04) / 0.34, 0, 1)
      : 0.2 + 0.025 * clamp((y + 0.3) / 0.32, 0, 1)) + offset;
  const nx = clamp(x / (R * sx), -0.98, 0.98);
  return 0.62 * R * Math.sqrt(1 - nx * nx);
}

function makeHand(side: number, skinMat: THREE.Material, details: THREE.Object3D[]) {
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(
    cachedGeo('handPalm', () => new THREE.CapsuleGeometry(0.032, 0.04, 6, 10)),
    skinMat
  );
  palm.scale.set(1.05, 1, 0.56);
  palm.position.set(0, -0.04, 0);
  hand.add(palm);

  const fingers = new THREE.Group();
  fingers.position.set(0, -0.08, 0);
  hand.add(fingers);

  const lengths = [0.056, 0.064, 0.06, 0.048];
  for (let i = 0; i < 4; i++) {
    details.push(
      bodyTube(fingers, 0.008, 0.0065, lengths[i], skinMat, -0.024 + i * 0.016, -lengths[i] / 2, 0, false, 8)
    );
  }

  const thumb = new THREE.Group();
  thumb.position.set(-side * 0.036, -0.025, 0.008);
  hand.add(thumb);
  details.push(bodyTube(thumb, 0.009, 0.0075, 0.048, skinMat, 0, -0.022, 0, false, 8));

  return { hand, fingers, thumb };
}

export function setHandCurl(model: THREE.Group, amount: number) {
  const data = model.userData as CharacterData;
  const hands = data.hands;
  if (!hands) return;

  for (const h of hands) {
    h.fingers.scale.set(1, 1 - 0.42 * amount, 1 + 0.55 * amount);
    h.fingers.position.z = 0.012 * amount;
    h.fingers.rotation.z = -h.side * 0.2 * (1 - amount);
    h.thumb.rotation.z = -h.side * 0.35 * (1 - amount);
    h.thumb.position.z = 0.008 + 0.02 * amount;
  }
}

function addFedora(
  head: THREE.Group,
  hatMat: THREE.Material,
  bandMat: THREE.Material,
  details: THREE.Object3D[]
) {
  const fedoraGeo = cachedGeo('fedoraLathe', () => {
    const g = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.205, 0.018),
        new THREE.Vector2(0.17, 0.004),
        new THREE.Vector2(0.122, 0.008),
        new THREE.Vector2(0.114, 0.075),
        new THREE.Vector2(0.095, 0.112),
        new THREE.Vector2(0.0, 0.104),
      ],
      22
    );
    g.scale(0.95, 1, 1.08);
    return g;
  });
  const hat = new THREE.Mesh(fedoraGeo, hatMat);
  hat.position.set(0, 0.092, 0.005);
  hat.rotation.x = -0.05;
  hat.castShadow = true;
  head.add(hat);

  const band = bodyTube(head, 0.121, 0.124, 0.026, bandMat, 0, 0.112, 0.005, false, 20);
  band.scale.set(0.95, 1, 1.08);
  band.rotation.x = -0.05;
  details.push(band);
}

export function makeFighter(
  libs: MaterialLibrary,
  color = 0x253c56,
  skinColor = 0xc58e68,
  style: 'greaser' | 'mobster' | 'police' | 'civilian' | 'coach' | 'chef' | 'diner_staff' | 'clerk' = 'greaser'
): THREE.Group {
  const { mat, contactShadowTex } = libs;
  const group = new THREE.Group();
  const rig = new THREE.Group();
  rig.position.y = 0.95;
  group.add(rig);

  // Soft contact shadow grounded beneath feet
  const shadowGeo = cachedGeo('contactShadowPlane', () => {
    const g = new THREE.PlaneGeometry(1.1, 1.1);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.02;
  group.add(contactShadow);

  const civilian = style === 'civilian';
  const female = civilian && Math.random() < 0.45;
  const details: THREE.Object3D[] = [];
  const detail = <T extends THREE.Object3D>(m: T): T => {
    details.push(m);
    return m;
  };

  const heightScale =
    style === 'greaser'
      ? 1.02
      : style === 'police'
        ? rand(1.02, 1.07)
        : style === 'coach'
          ? 1.04
          : female
            ? rand(0.93, 0.99)
            : rand(0.97, 1.05);
  const bulk =
    style === 'greaser'
      ? 1.02
      : style === 'police'
        ? rand(1.03, 1.1)
        : style === 'coach'
          ? 1.14
          : female
            ? rand(0.9, 0.98)
            : rand(0.95, 1.08);

  group.scale.setScalar(heightScale);
  const sx = (female ? 0.84 : 1) * bulk;

  const jacketMat: THREE.MeshStandardMaterial =
    style === 'greaser'
      ? new THREE.MeshPhysicalMaterial({
          color,
          bumpMap: libs.leatherBumpTex,
          bumpScale: 0.016,
          roughness: 0.44,
          metalness: 0.08,
          clearcoat: 0.36,
          clearcoatRoughness: 0.42,
          envMapIntensity: 1.05,
        })
      : new THREE.MeshPhysicalMaterial({
          color,
          bumpMap: libs.clothBumpTex,
          bumpScale: 0.012,
          roughness: style === 'police' ? 0.68 : 0.88,
          metalness: 0.02,
          sheen: style === 'mobster' || style === 'civilian' ? 0.35 : 0.15,
          sheenRoughness: 0.75,
        });

  const pantsColor =
    style === 'greaser'
      ? 0x263c55
      : style === 'mobster' || style === 'chef' || style === 'clerk'
        ? 0x1b1b1d
        : style === 'police'
          ? 0x14284a
          : style === 'diner_staff'
            ? 0x23353d
            : style === 'coach'
              ? 0x3b4248
              : choose([0x3a3a40, 0x4a4538, 0x2b3a4a, 0x5a5145, 0x403a30]);

  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsColor,
    bumpMap: libs.clothBumpTex,
    bumpScale: 0.012,
    roughness: 0.9,
  });
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: skinColor,
    roughness: 0.62,
    sheen: 0.26,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xe6b89c),
    clearcoat: 0.08,
    clearcoatRoughness: 0.72,
  });

  const shirtColor =
    style === 'greaser'
      ? 0xc4bfb3
      : style === 'mobster' || style === 'clerk'
        ? 0xcac5b9
        : style === 'police'
          ? 0xbec3c7
          : style === 'coach' || style === 'chef' || style === 'diner_staff'
            ? 0xcec9be
            : choose([0xc9c3b6, 0xb8c1c5, 0xc3b491, 0xa8b5a0, 0xc9b8b7]);

  const shirtMat = sharedMat(shirtColor, 0.88);
  const skirtColor = choose([0x6b2a2a, 0x2f4a63, 0x4d5a3c, 0x7a5a3a, 0x3a3a46, 0x8a4a5a]);
  const legMat = female ? skinMat : pantsMat;

  const shoeMat = sharedMat(
    female
      ? choose([0x3a1f18, 0x7a2a2a, 0x15110f])
      : civilian
        ? choose([0x15110f, 0x2b1b12, 0x3a2a1c])
        : 0x15110f,
    0.42
  );
  const soleMat = sharedMat(0x0c0a09, 0.9);

  const maleGray = civilian && !female && Math.random() < 0.2;
  const hairColor =
    style === 'coach'
      ? 0x9b9890
      : civilian
        ? maleGray
          ? 0x8c8a86
          : female
            ? choose([0x171311, 0x3a2515, 0x6b4a2b, 0xa88a52, 0x7a3b1f])
            : choose([0x171311, 0x3a2515, 0x6b4a2b, 0xa88a52])
        : style === 'police' || style === 'chef'
          ? 0x2a1d14
          : 0x120e0c;

  const hairMat = sharedMat(hairColor, 0.65);
  const scleraMat = sharedMat(0xd4cfc4, 0.38);
  const irisMat = sharedMat(choose([0x3a2a1c, 0x5a3a20, 0x3f5f7a, 0x4a6a4a, 0x6a5a2a]), 0.35);
  const pupilMat = sharedMat(0x0a0807, 0.3);
  const lipMat = sharedMat(female && Math.random() < 0.75 ? 0x9c3038 : shade(skinColor, 0.74), 0.58);
  const mouthDark = sharedMat(0x3a1d18, 0.8);
  const whiteMat = sharedMat(0xcac4b8, 0.88);
  const blackMat = sharedMat(0x14100e, 0.5);
  const beltMat =
    style === 'police' || style === 'mobster' || style === 'greaser'
      ? blackMat
      : sharedMat(0x3a2415, 0.6);

  const parts: Record<string, THREE.Object3D> = {};
  const hands: { fingers: THREE.Group; thumb: THREE.Group; side: number }[] = [];
  const lids: THREE.Mesh[] = [];

  // Smooth Contoured Anatomical Torso
  const body = new THREE.Group();
  body.position.y = 0.3;
  rig.add(body);
  parts.body = body;

  const torsoGeo = cachedGeo('sculptedTorso', () => {
    const g = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, -0.3),
        new THREE.Vector2(0.198, -0.3),
        new THREE.Vector2(0.206, -0.15),
        new THREE.Vector2(0.228, -0.02),
        new THREE.Vector2(0.266, 0.16),
        new THREE.Vector2(0.274, 0.28),
        new THREE.Vector2(0.19, 0.32),
        new THREE.Vector2(0.065, 0.34),
      ],
      22
    );
    return g;
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, jacketMat);
  torsoMesh.scale.set(sx, 1, 0.62);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  body.add(torsoMesh);

  const pelvis = bodyTube(rig, 0.2, 0.19, 0.17, pantsMat, 0, -0.04, 0, false, 18);
  pelvis.scale.set(bulk * (female ? 1.08 : 1), 1, 0.6);

  if (!female) {
    bodyTube(body, 0.209, 0.209, 0.045, beltMat, 0, -0.27, 0, false, 20).scale.set(sx, 1, 0.64);
    detail(bodyBox(body, 0.042, 0.036, 0.014, mat.gold, 0, -0.27, 0.139));
  }

  // Head
  const head = new THREE.Group();
  head.position.y = 0.84;
  rig.add(head);
  parts.head = head;

  bodyTube(head, 0.052, 0.064, 0.15, skinMat, 0, -0.18, 0, false, 18);
  bodyBall(head, 0.115, skinMat, 0, 0.02, 0, 0.9, 1.12, 1, true);
  bodyBall(head, 0.08, skinMat, 0, -0.065, 0.03, 1, 0.85, 0.95);
  bodyBall(head, 0.034, skinMat, 0, -0.1, 0.08, 1, 0.8, 0.9);

  for (const side of [-1, 1]) {
    detail(bodyBall(head, 0.028, skinMat, side * 0.1, -0.005, -0.005, 0.4, 1, 0.75));
    detail(bodyBall(head, 0.03, skinMat, side * 0.062, -0.01, 0.07, 1, 0.8, 0.8));

    const ex = side * 0.04;
    detail(bodyBall(head, 0.021, scleraMat, ex, 0.03, 0.1, 1, 0.72, 0.55));
    detail(bodyBall(head, 0.0115, irisMat, ex, 0.03, 0.107, 1, 1, 0.5));
    detail(bodyBall(head, 0.006, pupilMat, ex, 0.03, 0.1115, 1, 1, 0.4));

    const lid = detail(bodyBall(head, 0.0235, skinMat, ex, 0.032, 0.1035, 1.02, 0.001, 0.62));
    lids.push(lid);

    const brow = new THREE.Mesh(
      cachedGeo('browCap', () => new THREE.CapsuleGeometry(0.0058, 0.038, 4, 8)),
      hairMat
    );
    brow.position.set(ex, 0.064, 0.099);
    brow.rotation.z = Math.PI / 2 - side * 0.12;
    brow.rotation.y = side * 0.15;
    head.add(brow);
    details.push(brow);
  }

  const noseBridge = detail(bodyTube(head, 0.007, 0.011, 0.048, skinMat, 0, -0.002, 0.108, false, 10));
  noseBridge.rotation.x = -0.22;
  detail(bodyBall(head, 0.017, skinMat, 0, -0.024, 0.118, 1, 0.88, 1.05));
  for (const side of [-1, 1])
    detail(bodyBall(head, 0.01, skinMat, side * 0.013, -0.026, 0.112, 1, 0.9, 0.9));

  detail(bodyBall(head, 0.024, lipMat, 0, -0.047, 0.103, 1.05, 0.25, 0.45));
  detail(bodyBall(head, 0.022, lipMat, 0, -0.058, 0.102, 0.95, 0.28, 0.45));
  detail(bodyBox(head, 0.04, 0.0025, 0.008, mouthDark, 0, -0.0525, 0.108));

  // Hair
  const hairKind = female
    ? choose(['bob', 'long', 'bun', 'curls'])
    : (civilian || style === 'coach') && Math.random() < 0.08
      ? 'bald'
      : 'short';

  if (female) {
    bodyBall(head, 0.13, hairMat, 0, 0.01, -0.03, 1, 1.02, 0.98, true);
    bodyBall(head, 0.118, hairMat, 0, 0.09, 0.012, 0.95, 0.62, 1, true);
    bodyBall(head, 0.1, hairMat, 0, 0.075, 0.06, 1.1, 0.5, 0.9);

    if (hairKind === 'long') {
      bodyBall(head, 0.12, hairMat, 0, -0.09, -0.07, 1, 1.9, 0.75, true);
    } else if (hairKind === 'bun') {
      bodyBall(head, 0.05, hairMat, 0, 0.12, -0.1);
    } else if (hairKind === 'curls') {
      for (const side of [-1, 1])
        for (const y of [0, -0.06]) detail(bodyBall(head, 0.045, hairMat, side * 0.115, y, 0));
    } else {
      for (const side of [-1, 1])
        detail(bodyBall(head, 0.05, hairMat, side * 0.11, -0.05, -0.01, 1, 1.1, 1));
    }
  } else if (hairKind !== 'bald') {
    bodyBall(head, 0.122, hairMat, 0, 0.075, -0.025, 0.95, 0.7, 1.05, true);
    bodyBall(head, 0.1, hairMat, 0, 0, -0.035, 1, 1, 0.9);
  } else {
    for (const side of [-1, 1])
      detail(bodyBall(head, 0.04, hairMat, side * 0.09, 0, -0.04, 0.6, 1, 1));
  }

  if (style === 'greaser') {
    const pompGeo = cachedGeo('pompadourCrest', () => {
      const s = new THREE.Shape();
      s.moveTo(-0.08, 0.04);
      s.quadraticCurveTo(-0.11, 0.11, -0.02, 0.14);
      s.quadraticCurveTo(0.08, 0.17, 0.155, 0.145);
      s.quadraticCurveTo(0.175, 0.115, 0.125, 0.085);
      s.quadraticCurveTo(0.03, 0.075, -0.08, 0.04);
      const g = new THREE.ExtrudeGeometry(s, {
        depth: 0.135,
        bevelEnabled: true,
        bevelThickness: 0.026,
        bevelSize: 0.02,
        bevelSegments: 4,
        curveSegments: 14,
      });
      g.translate(0, 0, -0.0675);
      g.rotateY(-Math.PI / 2);
      return g;
    });
    const pomp = new THREE.Mesh(pompGeo, hairMat);
    pomp.position.set(0, 0.035, 0.0);
    pomp.castShadow = true;
    head.add(pomp);
    detail(bodyBall(head, 0.07, hairMat, 0, 0, -0.1, 1, 1.3, 0.72));
    for (const side of [-1, 1]) {
      const burn = new THREE.Mesh(
        cachedGeo('sideburnCap', () => new THREE.CapsuleGeometry(0.01, 0.055, 4, 8)),
        hairMat
      );
      burn.position.set(side * 0.098, 0.005, 0.03);
      burn.scale.set(0.7, 1, 1.35);
      head.add(burn);
      details.push(burn);
    }
  }

  if (style === 'mobster') {
    addFedora(head, sharedMat(0x2a2826, 0.8), sharedMat(0x7a1f1f), details);
  }

  if (style === 'police') {
    bodyTube(head, 0.124, 0.124, 0.05, jacketMat, 0, 0.095, 0, true, 20);
    bodyTube(head, 0.15, 0.126, 0.065, jacketMat, 0, 0.14, 0, true, 20);
    detail(bodyTube(head, 0.127, 0.127, 0.018, blackMat, 0, 0.108, 0, false, 20));
    const visor = new THREE.Mesh(
      cachedGeo('policeVisor', () => new THREE.CylinderGeometry(0.14, 0.14, 0.014, 16, 1, false, -0.85, 1.7)),
      blackMat
    );
    visor.position.set(0, 0.085, 0.045);
    visor.rotation.x = 0.22;
    head.add(visor);
    detail(bodyBox(head, 0.03, 0.035, 0.008, mat.gold, 0, 0.14, 0.14));
  }

  if (style === 'coach') {
    // Classic flat cap + bushy grey moustache + towel + brass whistle
    const capMat = sharedMat(0x3a4a3f, 0.88);
    bodyBall(head, 0.13, capMat, 0, 0.095, 0, 1, 0.42, 1.15, true);
    bodyBox(head, 0.14, 0.012, 0.07, capMat, 0, 0.075, 0.12).rotation.x = 0.15;
    detail(bodyBox(head, 0.055, 0.015, 0.016, hairMat, 0, -0.038, 0.109));
    // Towel around neck
    detail(bodyBox(body, 0.1, 0.34, 0.04, whiteMat, -0.15, 0.16, 0.12));
    detail(bodyBox(body, 0.1, 0.3, 0.04, whiteMat, 0.15, 0.18, 0.12));
    // Brass whistle
    detail(bodyTube(body, 0.014, 0.014, 0.035, mat.gold, 0, 0.21, 0.16));
  }

  if (style === 'chef') {
    // Tall white pleated chef toque + neat moustache
    const chefWhite = sharedMat(0xcac4b8, 0.85);
    bodyTube(head, 0.125, 0.125, 0.06, chefWhite, 0, 0.115, 0, true, 16);
    bodyBall(head, 0.145, chefWhite, 0, 0.195, 0, 1.0, 0.85, 1.0, true);
    detail(bodyBox(head, 0.052, 0.013, 0.015, hairMat, 0, -0.039, 0.109));
  }

  if (style === 'diner_staff') {
    // Classic 1950s soda-jerk paper cap
    const capWhite = sharedMat(0xcac4b8, 0.85);
    const capTrim = sharedMat(0xb8362c, 0.8);
    bodyBox(head, 0.14, 0.075, 0.21, capWhite, 0, 0.12, 0.01, true);
    detail(bodyBox(head, 0.145, 0.02, 0.215, capTrim, 0, 0.095, 0.01));
  }

  if (civilian) {
    if (!female && Math.random() < 0.12)
      detail(bodyBox(head, 0.05, 0.012, 0.015, hairMat, 0, -0.039, 0.108));

    if (Math.random() < 0.14) {
      const frameMat = sharedMat(0x1a1512, 0.4);
      for (const side of [-1, 1]) {
        const rim = new THREE.Mesh(
          cachedGeo('glassRim', () => new THREE.TorusGeometry(0.027, 0.0035, 6, 16)),
          frameMat
        );
        rim.position.set(side * 0.04, 0.03, 0.11);
        head.add(rim);
        details.push(rim);
        detail(bodyBox(head, 0.004, 0.004, 0.1, frameMat, side * 0.099, 0.034, 0.058));
      }
      detail(bodyBox(head, 0.02, 0.004, 0.004, frameMat, 0, 0.034, 0.112));
    }

    const hatRoll = Math.random();
    if (!female && hatRoll < 0.16) {
      addFedora(
        head,
        sharedMat(choose([0x4a3f35, 0x555048, 0x2f3340]), 0.85),
        sharedMat(0x2a2220),
        details
      );
    } else if (!female && hatRoll < 0.3) {
      const capMat = sharedMat(choose([0x4a4a44, 0x5a4a3a, 0x333a40]), 0.9);
      bodyBall(head, 0.13, capMat, 0, 0.09, 0, 1, 0.4, 1.1, true);
      bodyBox(head, 0.14, 0.012, 0.07, capMat, 0, 0.075, 0.12).rotation.x = 0.15;
    } else if (female && hatRoll < 0.15) {
      const hatMat = sharedMat(choose([0x6b2a2a, 0x2f4a63, 0xd8d0c0]), 0.8);
      bodyTube(head, 0.085, 0.095, 0.055, hatMat, 0, 0.15, 0.015, true, 14);
    }
  }

  // Clothing detail
  const addCollar = (material: THREE.Material, w: number, h: number, y: number, rot: number, gap = 0.003) => {
    for (const side of [-1, 1]) {
      const x = side * 0.05;
      const c = detail(
        bodyBox(body, w, h, 0.025, material, x, y, torsoSurfaceZ(x, y, 0, sx) + gap + 0.012)
      );
      c.rotation.z = -side * rot;
    }
  };

  if (style === 'greaser') {
    torsoLayer(body, shirtMat, -0.3, 0.3, 0.008, sx);
    torsoLayer(body, jacketMat, 0.3, 0.46, 0.014, sx);
    torsoLayer(body, jacketMat, -0.46, -0.3, 0.014, sx);

    for (const side of [-1, 1]) {
      const cx = side * 0.075;
      const collar = detail(
        bodyBox(body, 0.09, 0.11, 0.03, jacketMat, cx, 0.27, torsoSurfaceZ(cx, 0.27, 0, sx) + 0.012)
      );
      collar.rotation.z = -side * 0.45;

      const px = side * 0.11;
      detail(bodyBox(body, 0.075, 0.02, 0.016, jacketMat, px, -0.1, torsoSurfaceZ(px, -0.1, 0, sx) + 0.008));
    }
  }

  if (style === 'mobster') {
    torsoLayer(body, shirtMat, -0.2, 0.2, 0.008, sx);
    torsoLayer(body, sharedMat(0x8b2220, 0.7), -0.075, 0.075, 0.016, sx);
    torsoLayer(body, jacketMat, 0.2, 0.38, 0.014, sx);
    torsoLayer(body, jacketMat, -0.38, -0.2, 0.014, sx);
    addCollar(shirtMat, 0.07, 0.05, 0.285, 0.5);

    const sq = detail(
      bodyBox(body, 0.04, 0.025, 0.012, whiteMat, -0.11, 0.17, torsoSurfaceZ(-0.11, 0.17, 0, sx) + 0.012)
    );
    sq.rotation.z = 0.3;
  }

  if (style === 'police') {
    torsoLayer(body, shirtMat, -0.14, 0.14, 0.008, sx);
    torsoLayer(body, blackMat, -0.05, 0.05, 0.016, sx);
    torsoLayer(body, jacketMat, 0.14, 0.5, 0.014, sx);
    torsoLayer(body, jacketMat, -0.5, -0.14, 0.014, sx);
    addCollar(shirtMat, 0.06, 0.045, 0.288, 0.5);

    detail(
      bodyBox(body, 0.045, 0.055, 0.012, mat.gold, -0.12, 0.17, torsoSurfaceZ(-0.12, 0.17, 0.014, sx) + 0.008)
    );

    for (const side of [-1, 1])
      for (const y of [0.18, 0.04, -0.1])
        detail(
          bodyBall(
            body,
            0.013,
            mat.gold,
            side * 0.1,
            y,
            torsoSurfaceZ(side * 0.1, y, 0.014, sx) + 0.004,
            1,
            1,
            0.6
          )
        );
  }

  if (style === 'coach') {
    torsoLayer(body, shirtMat, -0.18, 0.18, 0.008, sx);
    torsoLayer(body, jacketMat, 0.18, 0.44, 0.014, sx);
    torsoLayer(body, jacketMat, -0.44, -0.18, 0.014, sx);
    addCollar(shirtMat, 0.07, 0.05, 0.285, 0.45);
  }

  if (style === 'chef') {
    // Double-breasted white chef coat + crimson neckerchief + apron front
    torsoLayer(body, whiteMat, -0.5, 0.5, 0.014, sx);
    const neckTie = sharedMat(0x9a2c24, 0.78);
    addCollar(neckTie, 0.07, 0.05, 0.28, 0.52);
    for (const y of [0.17, 0.04, -0.09]) {
      for (const bx of [-0.045, 0.045]) {
        detail(bodyBall(body, 0.011, blackMat, bx, y, torsoSurfaceZ(bx, y, 0.014, sx) + 0.006, 1, 1, 0.6));
      }
    }
    const apronMat = sharedMat(0xdcd6c8, 0.9);
    const apron = detail(
      new THREE.Mesh(
        cachedGeo('wrapApron', () => new THREE.CylinderGeometry(0.215, 0.23, 0.48, 16, 1, false, -0.95, 1.9)),
        apronMat
      )
    );
    apron.position.set(0, -0.16, 0.01);
    apron.scale.set(sx, 1, 0.65);
    rig.add(apron);
  }

  if (style === 'diner_staff') {
    // Teal diner shirt + crisp white apron & red bowtie
    torsoLayer(body, shirtMat, -0.14, 0.14, 0.008, sx);
    torsoLayer(body, jacketMat, 0.14, 0.5, 0.014, sx);
    torsoLayer(body, jacketMat, -0.5, -0.14, 0.014, sx);
    addCollar(shirtMat, 0.065, 0.045, 0.285, 0.45);
    detail(bodyBox(body, 0.075, 0.03, 0.02, sharedMat(0xc4392f, 0.7), 0, 0.24, 0.145));
    const apronMat = sharedMat(0xc9c3b6, 0.9);
    const apron = detail(
      new THREE.Mesh(
        cachedGeo('wrapApron', () => new THREE.CylinderGeometry(0.215, 0.23, 0.48, 16, 1, false, -0.95, 1.9)),
        apronMat
      )
    );
    apron.position.set(0, -0.16, 0.01);
    apron.scale.set(sx, 1, 0.65);
    rig.add(apron);
  }

  if (style === 'clerk') {
    // Smart tailored vest + dress shirt + tie + tape measure around neck
    torsoLayer(body, shirtMat, -0.18, 0.18, 0.008, sx);
    torsoLayer(body, sharedMat(0x28364a, 0.75), -0.05, 0.05, 0.016, sx);
    torsoLayer(body, jacketMat, 0.18, 0.46, 0.014, sx);
    torsoLayer(body, jacketMat, -0.46, -0.18, 0.014, sx);
    addCollar(shirtMat, 0.07, 0.05, 0.285, 0.5);
    const tapeMat = sharedMat(0xd4a840, 0.62);
    detail(bodyBox(body, 0.04, 0.32, 0.025, tapeMat, -0.11, 0.17, 0.13));
    detail(bodyBox(body, 0.04, 0.28, 0.025, tapeMat, 0.11, 0.19, 0.13));
  }

  if (civilian && !female) {
    const kind = choose(['jacket', 'jacket', 'sweater', 'shirt']);

    if (kind === 'jacket') {
      torsoLayer(body, shirtMat, -0.28, 0.28, 0.008, sx);
      torsoLayer(body, jacketMat, 0.28, 0.42, 0.014, sx);
      torsoLayer(body, jacketMat, -0.42, -0.28, 0.014, sx);
      if (Math.random() < 0.5)
        torsoLayer(
          body,
          sharedMat(choose([0x7a1f1f, 0x244a6a, 0x4a5a2a]), 0.7),
          -0.07,
          0.07,
          0.016,
          sx
        );
      addCollar(shirtMat, 0.07, 0.05, 0.285, 0.5);
    } else if (kind === 'sweater') {
      addCollar(shirtMat, 0.06, 0.04, 0.29, 0.35);
    } else {
      addCollar(jacketMat, 0.07, 0.05, 0.285, 0.5);
    }
  }

  if (civilian && female) {
    bodyBall(body, 0.05, jacketMat, -0.07, 0.14, 0.14, 1, 1, 0.8);
    bodyBall(body, 0.05, jacketMat, 0.07, 0.14, 0.14, 1, 1, 0.8);
    addCollar(Math.random() < 0.5 ? whiteMat : jacketMat, 0.055, 0.04, 0.285, 0.4);

    if (Math.random() < 0.25)
      detail(
        bodyTube(
          head,
          0.07,
          0.08,
          0.04,
          sharedMat(choose([0xa33a3a, 0xc8b892, 0x3a5a7a]), 0.8),
          0,
          -0.225,
          0,
          false,
          14
        )
      );

    const skirtMat = sharedMat(skirtColor, 0.9);
    bodyTube(rig, 0.17, 0.31, 0.52, skirtMat, 0, -0.27, 0, true, 18).scale.z = 0.85;
    detail(
      bodyTube(rig, 0.31, 0.33, 0.05, sharedMat(shade(skirtColor, 1.12), 0.9), 0, -0.5, 0, false, 18)
    ).scale.z = 0.85;
  }

  // Arms
  const sleeveMat = female || style === 'coach' || style === 'diner_staff' || style === 'clerk' ? skinMat : jacketMat;
  const armX = (female ? 0.27 : 0.31) + (bulk - 1) * 0.15;

  function makeArm(side: number) {
    const arm = new THREE.Group();
    arm.position.set(side * armX, 0.54, 0);
    rig.add(arm);

    bodyBall(arm, female ? 0.064 : 0.073, jacketMat, 0, -0.005, 0);
    bodyTube(arm, female ? 0.052 : 0.06, 0.05, 0.29, jacketMat, 0, -0.145, 0, true, 20);

    const fore = new THREE.Group();
    fore.position.y = -0.29;
    arm.add(fore);

    bodyBall(fore, 0.051, sleeveMat, 0, 0, 0);
    bodyTube(fore, 0.051, 0.04, 0.27, sleeveMat, 0, -0.135, 0, true, 20);

    if (!female && style !== 'greaser' && style !== 'coach')
      detail(bodyTube(fore, 0.043, 0.043, 0.03, shirtMat, 0, -0.26, 0, false, 16));

    const h = makeHand(side, skinMat, details);
    h.hand.position.y = -0.285;
    fore.add(h.hand);
    hands.push({ fingers: h.fingers, thumb: h.thumb, side });

    return { arm, fore, hand: h.hand };
  }

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  parts.leftArm = leftArm.arm;
  parts.leftFore = leftArm.fore;
  parts.rightArm = rightArm.arm;
  parts.rightFore = rightArm.fore;

  if (female && Math.random() < 0.3) {
    const bagMat = sharedMat(choose([0x5a3a22, 0x1c1614, 0x7a2a2a]), 0.6);
    detail(bodyBox(rightArm.hand, 0.15, 0.1, 0.05, bagMat, 0, -0.2, 0.02));
    detail(bodyBox(rightArm.hand, 0.012, 0.12, 0.012, bagMat, 0, -0.1, 0.02));
  }

  // Sculpted shoe geometry (contoured instep & toe)
  const shoeGeo = cachedGeo('sculptedShoe', () => {
    const s = new THREE.Shape();
    s.moveTo(-0.075, 0);
    s.lineTo(0.115, 0);
    s.quadraticCurveTo(0.165, 0.015, 0.165, 0.038);
    s.quadraticCurveTo(0.115, 0.068, 0.04, 0.075);
    s.lineTo(-0.05, 0.082);
    s.quadraticCurveTo(-0.082, 0.05, -0.075, 0);
    const g = new THREE.ExtrudeGeometry(s, {
      depth: 0.072,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.013,
      bevelSegments: 4,
      curveSegments: 14,
    });
    g.translate(0, 0, -0.036);
    g.rotateY(-Math.PI / 2);
    return g;
  });

  // Legs
  function makeLeg(side: number) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, 0, 0);
    rig.add(leg);

    bodyTube(leg, 0.102, 0.074, 0.46, legMat, 0, -0.23, 0, true, 20);

    const shin = new THREE.Group();
    shin.position.y = -0.46;
    leg.add(shin);

    bodyBall(shin, 0.07, legMat, 0, 0, 0);
    bodyTube(shin, 0.071, 0.05, 0.42, legMat, 0, -0.21, 0, true, 20);

    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(0, -0.475, 0);
    shoe.castShadow = true;
    shin.add(shoe);
    bodyBox(shin, 0.096, 0.016, 0.25, soleMat, 0, -0.482, 0.048);

    if (style === 'greaser')
      detail(bodyTube(shin, 0.063, 0.063, 0.045, sharedMat(0x56789c), 0, -0.38, 0, false, 14));

    return { leg, shin };
  }

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  parts.leftLeg = leftLeg.leg;
  parts.leftShin = leftLeg.shin;
  parts.rightLeg = rightLeg.leg;
  parts.rightShin = rightLeg.shin;

  if (style === 'police') {
    const baton = new THREE.Group();
    baton.position.set(0, -0.29, 0.01);
    baton.rotation.x = -0.9;
    rightArm.fore.add(baton);

    bodyTube(baton, 0.022, 0.02, 0.55, sharedMat(0x694328), 0, -0.14, 0, true, 8);
    bodyTube(baton, 0.027, 0.027, 0.1, blackMat, 0, 0.04, 0, false, 8);
    (group.userData as CharacterData).baton = baton;
  }

  const idleLists: Record<string, string[]> = {
    civilian: ['weight', 'watch', 'talk', 'hips', 'stretch', 'laugh'],
    greaser: ['hips', 'weight', 'stretch'],
    mobster: ['weight', 'hips', 'watch'],
    police: ['hips', 'weight', 'watch'],
    coach: ['hips', 'weight', 'stretch'],
    chef: ['cook', 'wipe', 'hips'],
    diner_staff: ['wipe', 'hips', 'talk'],
    clerk: ['wipe', 'watch', 'hips'],
  };

  const data = group.userData as CharacterData;
  data.parts = parts;
  data.rig = rig;
  data.bodyY = 0.3;
  data.headY = 0.84;
  data.mats = { jacket: jacketMat, pants: pantsMat };
  data.details = details;
  data.hands = hands;
  data.lids = lids;
  data.contactShadow = contactShadow;
  data.farLOD = false;
  data.animTime = rand(0, 6);
  data.lifeTime = rand(0, 20);
  data.animState = 'idle';
  data.attackTimer = 0;
  data.attackType = '';
  data.attackSide = 1;
  data.fallDirection = Math.random() < 0.5 ? -1 : 1;
  data.style = style;
  data.female = female;

  data.seed = Math.random() * 100;
  data.gait = rand(0.9, 1.1);
  data.stride = rand(0.85, 1.1);
  data.armScale = female ? rand(0.55, 0.8) : rand(0.8, 1.1);
  data.blinkTimer = rand(0.5, 4);
  data.blink = 0;
  data.glanceTimer = rand(0.5, 3);
  data.glanceYaw = 0;
  data.glancePitch = 0;
  data.headYaw = 0;
  data.headPitch = 0;
  data.idleList = idleLists[style] || idleLists.civilian;
  data.idleAction = 'none';
  data.currentAction = 'none';
  data.idleTimer = rand(1, 6);
  data.actionBlend = 0;
  data.lookTarget = null;
  data.forceAction = null;
  data.isPlayer = false;
  data.workoutMode = null;
  data.workoutPulse = 0;
  data.sitMode = null;

  setHandCurl(group, 0.12);

  return group;
}

export function resetCharacterPose(model: THREE.Group) {
  const data = model?.userData as CharacterData | undefined;
  if (!data?.parts) return;
  const p = data.parts;

  for (const key of [
    'leftArm',
    'rightArm',
    'leftFore',
    'rightFore',
    'leftLeg',
    'rightLeg',
    'leftShin',
    'rightShin',
    'body',
    'head',
  ]) {
    p[key].rotation.set(0, 0, 0);
  }

  p.body.scale.set(1, 1, 1);
  p.body.position.y = data.bodyY;
  p.head.position.y = data.headY;
  data.rig.position.set(0, 0.95, 0);
  data.rig.rotation.set(0, 0, 0);
  data.headYaw = 0;
  data.headPitch = 0;
  data.actionBlend = 0;
  data.sitMode = null;
  setHandCurl(model, 0.12);
}

function setFarLOD(model: THREE.Group, camera: THREE.Camera) {
  const data = model.userData as CharacterData;
  if (!data.details) return;

  const camDist = model.position.distanceTo(camera.position);
  model.visible = camDist < 85;

  const far = camDist > 26;
  if (far === data.farLOD) return;

  data.farLOD = far;
  for (const m of data.details) m.visible = !far;
}

function updateBlink(data: CharacterData, dt: number) {
  if (data.farLOD) return;

  data.blinkTimer -= dt;
  if (data.blinkTimer <= 0 && data.blink <= 0) {
    data.blink = 0.18;
    data.blinkTimer = Math.random() < 0.15 ? 0.3 : rand(2.2, 6);
  }

  let amount = 0.001;
  if (data.blink > 0) {
    data.blink -= dt;
    amount = Math.max(0.001, Math.sin(clamp(1 - data.blink / 0.18, 0, 1) * Math.PI));
  }

  for (const lid of data.lids) lid.scale.y = amount;
}

function applyIdleAction(p: Record<string, THREE.Object3D>, action: string, w: number, t: number) {
  const mix = (obj: THREE.Object3D, axis: 'x' | 'y' | 'z', value: number) => {
    obj.rotation[axis] = obj.rotation[axis] * (1 - w) + value * w;
  };

  if (action === 'weight') {
    mix(p.body, 'z', 0.05);
    mix(p.leftLeg, 'x', 0.12);
    mix(p.leftShin, 'x', 0.2);
    mix(p.rightLeg, 'x', -0.05);
    mix(p.rightArm, 'z', 0.05);
  } else if (action === 'watch') {
    mix(p.leftArm, 'x', -0.5);
    mix(p.leftFore, 'x', -1.95);
    mix(p.leftFore, 'z', 0.45);
    mix(p.head, 'x', 0.35);
  } else if (action === 'talk') {
    mix(p.rightArm, 'x', -0.55 + Math.sin(t * 3.1) * 0.18);
    mix(p.rightFore, 'x', -1.15 + Math.sin(t * 4.3) * 0.35);
    mix(p.rightArm, 'z', 0.25);
    mix(p.leftArm, 'x', -0.25 + Math.sin(t * 2.3 + 1) * 0.1);
    mix(p.leftFore, 'x', -0.9);
    mix(p.head, 'x', Math.sin(t * 2.6) * 0.06);
  } else if (action === 'hips') {
    mix(p.leftArm, 'z', -0.5);
    mix(p.rightArm, 'z', 0.5);
    mix(p.leftFore, 'x', -0.3);
    mix(p.rightFore, 'x', -0.3);
    mix(p.leftFore, 'z', 0.95);
    mix(p.rightFore, 'z', -0.95);
  } else if (action === 'cook') {
    mix(p.rightArm, 'x', -0.68 + Math.sin(t * 4.4) * 0.14);
    mix(p.rightFore, 'x', -0.95 + Math.sin(t * 5.2) * 0.25);
    mix(p.leftArm, 'x', -0.45);
    mix(p.leftFore, 'x', -1.1);
    mix(p.body, 'x', 0.08);
    mix(p.head, 'x', 0.16);
  } else if (action === 'wipe') {
    mix(p.rightArm, 'x', -0.62);
    mix(p.rightArm, 'z', 0.15 + Math.sin(t * 4.6) * 0.22);
    mix(p.rightFore, 'x', -1.05 + Math.cos(t * 4.6) * 0.16);
    mix(p.leftArm, 'x', -0.32);
    mix(p.leftFore, 'x', -0.8);
    mix(p.body, 'y', Math.sin(t * 4.6) * 0.06);
  } else if (action === 'stretch') {
    const wave = Math.sin(t * 2.2) * 0.5 + 0.5;
    mix(p.leftArm, 'x', -0.45 - wave * 0.5);
    mix(p.rightArm, 'x', -0.45 - wave * 0.5);
    mix(p.leftArm, 'z', -0.35);
    mix(p.rightArm, 'z', 0.35);
    mix(p.leftFore, 'x', -0.65);
    mix(p.rightFore, 'x', -0.65);
    mix(p.head, 'x', -0.08 * wave);
  } else if (action === 'laugh') {
    const chuckle = Math.sin(t * 6.5);
    mix(p.body, 'x', -0.06 + chuckle * 0.03);
    mix(p.head, 'x', -0.14 + chuckle * 0.07);
    mix(p.rightArm, 'x', -0.42);
    mix(p.rightFore, 'x', -1.1 + chuckle * 0.18);
    mix(p.leftArm, 'z', -0.35);
  }
}

export function turnToward(model: THREE.Group, yaw: number, dt: number, rate = 8) {
  const diff = normalizeAngle(yaw - model.rotation.y);
  model.rotation.y += diff * Math.min(1, dt * rate);
}

export function playCharacterAttack(model: THREE.Group, type = 'punch') {
  const data = model?.userData as CharacterData | undefined;
  if (!data?.parts || data.animState === 'down') return;

  data.attackType = type;
  data.attackTimer =
    type.includes('hook') || type.includes('uppercut') ? 0.44 : 0.38;

  if (type.endsWith('_left')) {
    data.attackSide = -1;
  } else if (type.endsWith('_right')) {
    data.attackSide = 1;
  } else {
    data.attackSide = data.style === 'police' ? 1 : data.attackSide === 1 ? -1 : 1;
  }
}

export function animateCharacter(
  model: THREE.Group,
  camera: THREE.Camera,
  dt: number,
  movement = 0,
  state = 'idle'
) {
  const data = model?.userData as CharacterData | undefined;
  if (!data?.parts) return;

  const p = data.parts;
  setFarLOD(model, camera);

  if (data.animState === 'down') return;

  data.lifeTime += dt;
  data.animTime += dt * (state === 'sprint' ? 16.5 : state === 'run' ? 12.5 : 7) * data.gait;
  updateBlink(data, dt);

  if (data.contactShadow) {
    const airScale = clamp(1 - model.position.y * 0.22, 0.45, 1);
    data.contactShadow.scale.setScalar(airScale);
  }

  // ---------- gym workout animations ----------
  if (data.workoutMode) {
    data.workoutPulse = Math.max(0, data.workoutPulse - dt * 2.8);
    const pulse = Math.sin(data.workoutPulse * Math.PI);
    const t = data.lifeTime;

    if (data.workoutMode === 'bench_press') {
      // Lying face-up with shoulders under the rack, pressing the iron bar straight up
      data.rig.position.set(0, 0.54, 0.1);
      data.rig.rotation.set(-Math.PI / 2 + 0.04, 0, 0);
      p.leftLeg.rotation.set(1.2, 0, 0);
      p.rightLeg.rotation.set(1.2, 0, 0);
      p.leftShin.rotation.set(1.15, 0, 0);
      p.rightShin.rotation.set(1.15, 0, 0);
      const press = -Math.PI / 2 + pulse * 0.14;
      p.leftArm.rotation.set(press, 0, -0.22);
      p.rightArm.rotation.set(press, 0, 0.22);
      p.leftFore.rotation.set(-1.12 + pulse * 0.98, 0, 0);
      p.rightFore.rotation.set(-1.12 + pulse * 0.98, 0, 0);
      p.body.rotation.set(0, 0, 0);
      p.head.rotation.set(0.18, 0, 0);
      if (!data.farLOD) setHandCurl(model, 1);
      return;
    }

    if (data.workoutMode === 'jump_rope') {
      const hop = data.workoutPulse > 0.05 ? Math.sin(data.workoutPulse * Math.PI) * 0.28 : Math.abs(Math.sin(t * 5.5)) * 0.06;
      data.rig.position.set(0, 0.95 + hop, 0);
      data.rig.rotation.set(0, 0, 0);
      p.leftArm.rotation.set(-0.25, 0, -0.45);
      p.rightArm.rotation.set(-0.25, 0, 0.45);
      p.leftFore.rotation.set(-0.9 + Math.sin(t * 11) * 0.35, 0, -0.3);
      p.rightFore.rotation.set(-0.9 + Math.sin(t * 11) * 0.35, 0, 0.3);
      p.leftLeg.rotation.set(hop * 0.9, 0, 0);
      p.rightLeg.rotation.set(hop * 0.9, 0, 0);
      p.leftShin.rotation.set(hop * 1.4, 0, 0);
      p.rightShin.rotation.set(hop * 1.4, 0, 0);
      p.body.rotation.set(0.05, 0, 0);
      if (!data.farLOD) setHandCurl(model, 0.9);
      return;
    }

    if (data.workoutMode === 'speed_bag') {
      data.rig.position.set(0, 0.95 + Math.abs(Math.sin(t * 8)) * 0.018, 0);
      data.rig.rotation.set(0, 0, 0);
      const activeSide = data.attackSide || 1;
      const leftStrike = activeSide === -1 ? pulse : 0;
      const rightStrike = activeSide === 1 ? pulse : 0;
      const bob = Math.sin(t * 10) * 0.08;

      p.leftArm.rotation.set(-1.38 - leftStrike * 0.35 + bob, 0, 0.14);
      p.rightArm.rotation.set(-1.38 - rightStrike * 0.35 - bob, 0, -0.14);
      p.leftFore.rotation.set(-1.25 + leftStrike * 0.95, 0, -0.15);
      p.rightFore.rotation.set(-1.25 + rightStrike * 0.95, 0, 0.15);
      p.leftLeg.rotation.set(0.2, 0, 0);
      p.rightLeg.rotation.set(-0.18, 0, 0);
      p.body.rotation.set(0.08, -activeSide * pulse * 0.16 + Math.sin(t * 9) * 0.04, 0);
      p.head.rotation.set(-0.14, 0, 0);
      if (!data.farLOD) setHandCurl(model, 1);
      return;
    }

    // heavy_bag: between strikes, hold an authentic moving boxer's high guard
    if (data.workoutMode === 'heavy_bag' && data.attackTimer <= 0) {
      const bob = Math.sin(t * 4.6);
      const bounce = Math.abs(Math.sin(t * 5.2));
      data.rig.position.set(0, 0.92 + bounce * 0.025, 0);
      data.rig.rotation.set(0, 0, 0);
      p.body.rotation.set(0.14, -0.22 + bob * 0.07, bob * 0.05);
      p.leftLeg.rotation.set(-0.24, 0, 0);
      p.rightLeg.rotation.set(0.24, 0, 0);
      p.leftShin.rotation.set(0.24, 0, 0);
      p.rightShin.rotation.set(0.18, 0, 0);
      p.leftArm.rotation.set(-0.88 + bob * 0.06, 0.12, 0.12);
      p.rightArm.rotation.set(-0.82 - bob * 0.06, -0.12, -0.12);
      p.leftFore.rotation.set(-1.58, 0, -0.12);
      p.rightFore.rotation.set(-1.65, 0, 0.12);
      p.head.rotation.set(0.12, 0.18, bob * 0.03);
      if (!data.farLOD) setHandCurl(model, 1);
      return;
    }
  }

  // ---------- sitting on benches & stools ----------
  if (data.sitMode) {
    const t = data.lifeTime;
    const breathe = Math.sin(t * 1.6 + data.seed);
    const isStool = data.sitMode.kind === 'stool';
    data.rig.position.set(0, data.sitMode.seatY + 0.07, isStool ? 0.02 : -0.05);
    data.rig.rotation.set(0, 0, 0);

    p.leftLeg.rotation.set(isStool ? -1.24 : -1.48, 0.06, 0);
    p.rightLeg.rotation.set(isStool ? -1.24 : -1.48, -0.06, 0);
    p.leftShin.rotation.set(isStool ? 1.28 : 1.48, 0, 0);
    p.rightShin.rotation.set(isStool ? 1.28 : 1.48, 0, 0);

    p.body.rotation.set(isStool ? 0.04 : -0.08, 0, 0);
    p.body.scale.set(1 + breathe * 0.006, 1 + breathe * 0.012, 1 + breathe * 0.008);
    p.body.position.y = data.bodyY + breathe * 0.005;

    p.leftArm.rotation.set(isStool ? -0.45 : -0.22, 0, -0.14);
    p.rightArm.rotation.set(isStool ? -0.45 : -0.22, 0, 0.14);
    p.leftFore.rotation.set(isStool ? -0.82 : -0.95, 0, 0.16);
    p.rightFore.rotation.set(isStool ? -0.82 : -0.95, 0, -0.16);

    p.head.position.y = data.headY + breathe * 0.005;
    data.glanceTimer -= dt;
    if (data.glanceTimer <= 0) {
      data.glanceTimer = rand(1.8, 4.5);
      data.glanceYaw = Math.random() < 0.35 ? 0 : rand(-0.65, 0.65);
      data.glancePitch = rand(-0.06, 0.1);
    }
    data.headYaw += (data.glanceYaw - data.headYaw) * Math.min(1, dt * 3.5);
    data.headPitch += (data.glancePitch - data.headPitch) * Math.min(1, dt * 3.5);
    p.head.rotation.set(data.headPitch, data.headYaw, 0);

    if (data.contactShadow) {
      data.contactShadow.scale.setScalar(0.8);
    }
    if (!data.farLOD) setHandCurl(model, 0.18);
    data.animState = 'sit';
    return;
  }

  // ---------- strikes ----------
  if (data.attackTimer > 0) {
    const isHeavyCombo =
      data.attackType.includes('hook') || data.attackType.includes('uppercut');
    const totalDur = isHeavyCombo ? 0.44 : 0.38;
    data.attackTimer -= dt;
    const progress = clamp(1 - data.attackTimer / totalDur, 0, 1);
    const strike = Math.sin(progress * Math.PI);
    const extension = Math.sin((Math.min(1, progress * 1.7) * Math.PI) / 2);
    const side = data.attackSide || 1;

    if (data.attackType === 'kick') {
      p.rightLeg.rotation.x = -1.65 * strike;
      p.rightShin.rotation.x = 0.65 * strike;
      p.leftLeg.rotation.x = 0.1 * strike;
      p.body.rotation.x = -0.16 * strike;
      p.leftArm.rotation.x = -0.45 * strike;
      p.rightArm.rotation.x = -0.45 * strike;
      p.leftFore.rotation.x = -1;
      p.rightFore.rotation.x = -1;
    } else if (data.attackType === 'hook_left' || data.attackType === 'hook_right') {
      const arm = side === 1 ? p.rightArm : p.leftArm;
      const fore = side === 1 ? p.rightFore : p.leftFore;
      const otherArm = side === 1 ? p.leftArm : p.rightArm;
      const otherFore = side === 1 ? p.leftFore : p.rightFore;

      // Sweeping horizontal hook: elbow flares out & whips across the side of the bag
      const swing = Math.sin(Math.min(1, progress * 1.45) * Math.PI * 0.85);
      arm.rotation.set(-1.28 * swing, -side * 0.32 * swing, side * 1.05 * (1 - progress * 0.35));
      fore.rotation.set(-1.38 * swing, 0, -side * 0.35 * swing);
      otherArm.rotation.set(-0.85, 0, -side * 0.12);
      otherFore.rotation.set(-1.62, 0, 0);

      data.rig.position.y = 0.91 + 0.03 * strike;
      p.body.rotation.set(0.14 * strike, -side * 0.52 * swing, side * 0.1 * strike);
      p.leftLeg.rotation.x = side === -1 ? -0.25 : 0.2;
      p.rightLeg.rotation.x = side === 1 ? -0.25 : 0.2;
      p.leftShin.rotation.x = 0.22;
      p.rightShin.rotation.x = 0.22;
    } else if (data.attackType === 'uppercut_left' || data.attackType === 'uppercut_right') {
      const arm = side === 1 ? p.rightArm : p.leftArm;
      const fore = side === 1 ? p.rightFore : p.leftFore;
      const otherArm = side === 1 ? p.leftArm : p.rightArm;
      const otherFore = side === 1 ? p.leftFore : p.rightFore;

      // Dip low on windup (progress < 0.32), then explode upward under the bag
      const crouch = progress < 0.35 ? Math.sin((progress / 0.35) * Math.PI) : 0;
      const drive = progress >= 0.25 ? Math.sin(clamp((progress - 0.25) / 0.75, 0, 1) * Math.PI) : 0;

      data.rig.position.y = 0.94 - crouch * 0.1 + drive * 0.06;
      arm.rotation.set(0.28 * crouch - 1.42 * drive, 0, side * 0.18 * drive);
      fore.rotation.set(-1.1 - 0.55 * drive, 0, 0);
      otherArm.rotation.set(-0.88, 0, -side * 0.14);
      otherFore.rotation.set(-1.62, 0, 0);

      p.body.rotation.set(0.22 * crouch - 0.14 * drive, -side * 0.42 * drive, -side * 0.08 * drive);
      p.leftLeg.rotation.x = -0.26 * crouch + 0.18 * drive;
      p.rightLeg.rotation.x = -0.26 * crouch - 0.14 * drive;
      p.leftShin.rotation.x = 0.35 * crouch + 0.15;
      p.rightShin.rotation.x = 0.35 * crouch + 0.15;
    } else {
      // Snappy straight jab / heavy cross
      const isCross = data.attackType === 'cross_right';
      const arm = side === 1 ? p.rightArm : p.leftArm;
      const fore = side === 1 ? p.rightFore : p.leftFore;
      const otherArm = side === 1 ? p.leftArm : p.rightArm;
      const otherFore = side === 1 ? p.leftFore : p.rightFore;

      arm.rotation.set((isCross ? -1.52 : -1.35) * extension, 0, side * 0.08 * strike);
      fore.rotation.set(-0.08 * extension, 0, 0);
      otherArm.rotation.set(-0.84, 0, -side * 0.12);
      otherFore.rotation.set(-1.62, 0, 0);
      p.body.rotation.y = -side * (isCross ? 0.46 : 0.26) * strike;
      p.body.rotation.x = (isCross ? 0.16 : 0.08) * strike;
      p.leftLeg.rotation.x = -0.22 * strike;
      p.rightLeg.rotation.x = 0.22 * strike;
    }

    p.head.rotation.set(0.06, 0, 0);
    if (!data.farLOD) setHandCurl(model, 1);

    if (data.attackTimer <= 0) {
      data.attackTimer = 0;
      data.attackType = '';
      if (!data.workoutMode) resetCharacterPose(model);
    }
    return;
  }

  // ---------- locomotion ----------
  const intensity = clamp(movement, 0, 1);
  const idle = state === 'idle' && intensity < 0.05;
  const sprinting = state === 'sprint';
  const running = state === 'run' || sprinting;
  const jumping = state === 'jump';
  const phase = data.animTime;
  const t = data.lifeTime;

  if (jumping) {
    p.leftArm.rotation.set(-0.65, 0, -0.35);
    p.rightArm.rotation.set(-0.35, 0, 0.35);
    p.leftFore.rotation.set(-0.85, 0, 0);
    p.rightFore.rotation.set(-1.05, 0, 0);
    p.leftLeg.rotation.set(-0.55, 0, 0);
    p.rightLeg.rotation.set(-0.22, 0, 0);
    p.leftShin.rotation.set(0.92, 0, 0);
    p.rightShin.rotation.set(0.65, 0, 0);
    p.body.rotation.set(0.14, 0, 0);
    p.head.rotation.set(-0.06, 0, 0);
    data.rig.position.set(0, 0.95, 0);
    data.rig.rotation.set(0, 0, 0);
    if (!data.farLOD) setHandCurl(model, 0.65);
    data.animState = state;
    return;
  }

  const strideAmp = sprinting ? 0.85 : 0.65;
  const swing = Math.sin(phase) * strideAmp * intensity;
  const armSwing = swing * data.armScale * (sprinting ? 1.2 : 1);

  p.leftArm.rotation.set(armSwing, 0, -0.05);
  p.rightArm.rotation.set(-armSwing, 0, 0.05);
  p.leftLeg.rotation.set(-swing * data.stride, 0, 0);
  p.rightLeg.rotation.set(swing * data.stride, 0, 0);

  p.leftShin.rotation.set(Math.max(0, Math.cos(phase)) * (sprinting ? 1.15 : 0.9) * intensity, 0, 0);
  p.rightShin.rotation.set(Math.max(0, -Math.cos(phase)) * (sprinting ? 1.15 : 0.9) * intensity, 0, 0);

  const elbow = -(0.1 + intensity * (sprinting ? 1.25 : running ? 0.9 : 0.35));
  p.leftFore.rotation.set(elbow, 0, 0);
  p.rightFore.rotation.set(elbow, 0, 0);

  const breathe = Math.sin(t * 1.7 + data.seed) * (1 - intensity * 0.7);
  p.body.rotation.set(
    sprinting ? 0.22 * intensity : running ? 0.1 * intensity : 0,
    -Math.sin(phase) * (sprinting ? 0.14 : 0.1) * intensity,
    Math.cos(phase) * 0.025 * intensity
  );
  p.body.scale.set(1 + breathe * 0.006, 1 + breathe * 0.014, 1 + breathe * 0.01);

  const bob = Math.abs(Math.cos(phase)) * intensity;
  p.body.position.y = data.bodyY + breathe * 0.006;
  p.head.position.y = data.headY + breathe * 0.006 + bob * 0.012;
  data.rig.position.set(0, 0.95 + bob * (sprinting ? 0.045 : 0.025), 0);
  data.rig.rotation.set(0, 0, 0);

  let curl = 0.12 + intensity * (sprinting ? 0.75 : running ? 0.5 : 0.2);

  let yawT = 0,
    pitchT = 0;

  if (data.lookTarget) {
    const dx = data.lookTarget.position.x - model.position.x;
    const dz = data.lookTarget.position.z - model.position.z;
    const rel = normalizeAngle(Math.atan2(dx, dz) - model.rotation.y);
    if (Math.abs(rel) < 1.5) {
      yawT = clamp(rel, -1.1, 1.1);
      pitchT = -0.02;
    }
  } else if (idle && !data.isPlayer) {
    data.glanceTimer -= dt;
    if (data.glanceTimer <= 0) {
      data.glanceTimer = rand(1.5, 4.5);
      data.glanceYaw = Math.random() < 0.35 ? 0 : rand(-0.8, 0.8);
      data.glancePitch = rand(-0.08, 0.12);
    }
    yawT = data.glanceYaw;
    pitchT = data.glancePitch;
  }

  data.headYaw += (yawT - data.headYaw) * Math.min(1, dt * 5);
  data.headPitch += (pitchT - data.headPitch) * Math.min(1, dt * 4);
  p.head.rotation.set(data.headPitch, data.headYaw, Math.sin(phase) * 0.02 * intensity);

  if (state === 'block') {
    p.leftArm.rotation.set(-1.1, 0, 0.1);
    p.rightArm.rotation.set(-1.1, 0, -0.1);
    p.leftFore.rotation.set(-1.4, 0, 0);
    p.rightFore.rotation.set(-1.4, 0, 0);
    p.body.rotation.x = 0.12;
    p.head.rotation.x += 0.12;
    curl = 1;
  }

  if (state === 'fight') {
    const bounce = Math.sin(t * 7 + data.seed);

    p.leftArm.rotation.set(-0.45, 0, 0.12);
    p.rightArm.rotation.set(-0.45, 0, -0.12);
    p.leftFore.rotation.set(-1.25, 0, 0);
    p.rightFore.rotation.set(-1.25, 0, 0);
    p.body.rotation.set(0.1, bounce * 0.04, 0);
    p.head.rotation.x += 0.12;

    if (intensity < 0.3) {
      p.leftLeg.rotation.x = 0.22;
      p.rightLeg.rotation.x = -0.18;
      p.leftShin.rotation.x = 0.25;
      p.rightShin.rotation.x = 0.12;
      data.rig.position.y = 0.95 + Math.abs(bounce) * 0.02;
    }
    curl = 1;
  }

  if (idle) {
    data.idleTimer -= dt;
    if (data.idleTimer <= 0) {
      if (data.idleAction === 'none') {
        data.idleAction = choose(data.isPlayer ? ['weight'] : data.idleList);
        data.idleTimer = rand(2, 4.5);
      } else {
        data.idleAction = 'none';
        data.idleTimer = rand(2.5, 7);
      }
    }
  }

  const wanted = idle ? data.forceAction || data.idleAction : 'none';
  if (wanted !== 'none') data.currentAction = wanted;

  data.actionBlend += ((wanted !== 'none' ? 1 : 0) - data.actionBlend) * Math.min(1, dt * 3.5);
  if (data.actionBlend > 0.01) applyIdleAction(p, data.currentAction, data.actionBlend, t);

  if (!data.farLOD) setHandCurl(model, curl);
  data.animState = state;
}
