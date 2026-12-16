import * as THREE from 'three';

const rand = (a: number, b: number) => Math.random() * (b - a) + a;

export function makeCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  maxAnisotropy = 4,
  isColor = true
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, 512, 512);

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = Math.min(maxAnisotropy, 8);
  t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

export function createSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(235, 36, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3a5472) },
      midColor: { value: new THREE.Color(0x88939d) },
      horizonColor: { value: new THREE.Color(0xd7b387) },
      sunDir: { value: new THREE.Vector3(-35, 48, 25).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.22, h));
        col = mix(col, topColor, smoothstep(0.18, 0.85, h));

        // Atmospheric Mie sun scatter + crisp solar disc glow
        float mu = max(dot(dir, sunDir), 0.0);
        float sunGlow = pow(mu, 14.0) * 0.42 + pow(mu, 160.0) * 0.75;
        col += vec3(1.0, 0.82, 0.54) * sunGlow;

        // Soft 2010s-style layered afternoon clouds above horizon
        if (dir.y > 0.025) {
          vec2 uv = dir.xz / (dir.y + 0.18) * 1.45;
          float n = fbm(uv + vec2(1.7, -0.8));
          float detail = fbm(uv * 2.4 - vec2(0.4, 2.1));
          float cloudMask = smoothstep(0.49, 0.74, n * 0.72 + detail * 0.34);
          float horizonFade = smoothstep(0.03, 0.22, h);
          vec3 cloudLit = mix(vec3(0.84, 0.83, 0.85), vec3(1.0, 0.94, 0.84), pow(mu, 2.0) * 0.7 + 0.3);
          vec3 cloudShadow = vec3(0.56, 0.58, 0.64);
          vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.35, 0.78, n));
          col = mix(col, cloudCol, cloudMask * horizonFade * 0.62);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(10, 8, 6, 0.62)');
  grad.addColorStop(0.55, 'rgba(10, 8, 6, 0.26)');
  grad.addColorStop(1, 'rgba(10, 8, 6, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createLampGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 232, 175, 0.95)');
  grad.addColorStop(0.35, 'rgba(255, 185, 85, 0.4)');
  grad.addColorStop(1, 'rgba(255, 160, 50, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createMaterialLibrary(maxAniso: number) {
  const roadTexture = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#242527';
      ctx.fillRect(0, 0, w, h);

      // Subtle tire wear lanes
      ctx.fillStyle = 'rgba(12,13,15,0.32)';
      ctx.fillRect(w * 0.17, 0, w * 0.15, h);
      ctx.fillRect(w * 0.68, 0, w * 0.15, h);

      // Asphalt aggregate grain
      for (let i = 0; i < 14000; i++) {
        const v = Math.floor(rand(26, 92));
        ctx.fillStyle = `rgba(${v},${v},${v},${rand(0.08, 0.26)})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(1, 3), rand(1, 3));
      }

      // Fine tar seams & repaired patches
      ctx.strokeStyle = 'rgba(10,10,11,0.48)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 10; i++) {
        ctx.beginPath();
        let x = rand(20, w - 20);
        let y = rand(0, h);
        ctx.moveTo(x, y);
        for (let s = 0; s < 5; s++) {
          x += rand(-24, 24);
          y += rand(15, 55);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
    2,
    18,
    maxAniso
  );

  const roadBumpTexture = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 15000; i++) {
        const g = Math.floor(rand(92, 168));
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(1, 3), rand(1, 3));
      }
      ctx.strokeStyle = '#383838';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        let x = rand(20, w - 20);
        let y = rand(0, h);
        ctx.moveTo(x, y);
        for (let s = 0; s < 4; s++) {
          x += rand(-20, 20);
          y += rand(18, 50);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
    2,
    18,
    maxAniso,
    false
  );

  const roadRoughTexture = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#d4d4d4';
      ctx.fillRect(0, 0, w, h);
      // Glossy tire track wear & subtle damp specular patches (2010s GTA IV / Mafia II asphalt look)
      ctx.fillStyle = '#868686';
      ctx.fillRect(w * 0.18, 0, w * 0.13, h);
      ctx.fillRect(w * 0.69, 0, w * 0.13, h);
      for (let i = 0; i < 18; i++) {
        const px = rand(24, w - 24);
        const py = rand(24, h - 24);
        const r = rand(18, 52);
        const gr = ctx.createRadialGradient(px, py, 2, px, py, r);
        gr.addColorStop(0, 'rgba(65,65,65,0.55)');
        gr.addColorStop(1, 'rgba(180,180,180,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
      for (let i = 0; i < 4500; i++) {
        const g = Math.floor(rand(140, 238));
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(2, 6), rand(2, 6));
      }
    },
    2,
    18,
    maxAniso,
    false
  );

  const sidewalkTexture = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#8b857b';
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 6500; i++) {
        const v = Math.floor(rand(92, 172));
        ctx.fillStyle = `rgba(${v},${v},${v - 4},${rand(0.08, 0.24)})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(1, 4), rand(1, 4));
      }

      // Subtle weathered grime near flagstone seams
      ctx.strokeStyle = 'rgba(26,23,20,0.34)';
      ctx.lineWidth = 3;
      for (let y = 0; y < h; y += 128) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let x = 0; x < w; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    },
    2,
    20,
    maxAniso
  );

  const sidewalkBumpTexture = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#929292';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 7000; i++) {
        const g = Math.floor(rand(115, 178));
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(1, 3), rand(1, 3));
      }
      ctx.strokeStyle = '#303030';
      ctx.lineWidth = 4;
      for (let y = 0; y < h; y += 128) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let x = 0; x < w; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    },
    2,
    20,
    maxAniso,
    false
  );

  const brickBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#525252';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) {
        const off = (y / 16) % 2 ? 16 : 0;
        for (let x = -16 + off; x < w; x += 32) {
          const g = Math.floor(rand(155, 225));
          ctx.fillStyle = `rgb(${g},${g},${g})`;
          ctx.fillRect(x + 2, y + 2, 28, 12);
        }
      }
      // Recessed window & cornice reliefs
      for (let y = 0; y < h; y += 64) {
        ctx.fillStyle = '#e0e0e0';
        ctx.fillRect(0, y, w, 6);
      }
      for (let y = 14; y < h - 12; y += 64) {
        for (let x = 14; x < w - 12; x += 54) {
          ctx.fillStyle = '#d4d4d4';
          ctx.fillRect(x - 3, y - 3, 38, 44);
          ctx.fillStyle = '#282828';
          ctx.fillRect(x, y, 32, 38);
        }
      }
    },
    1,
    1,
    maxAniso,
    false
  );

  const brickFacade = (base: string, mortar: string, winColor: string, litRatio: number, style = 0) =>
    makeCanvasTexture(
      (ctx, w, h) => {
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, w, h);

        // Varied brick courses
        for (let y = 0; y < h; y += 16) {
          const off = (y / 16) % 2 ? 16 : 0;
          for (let x = -16 + off; x < w; x += 32) {
            ctx.fillStyle = `rgba(0,0,0,${rand(0, 0.11)})`;
            ctx.fillRect(x + 2, y + 2, 28, 12);
          }
        }
        ctx.fillStyle = mortar;
        for (let y = 0; y < h; y += 16) {
          ctx.fillRect(0, y, w, 2);
          const off = (y / 16) % 2 ? 16 : 0;
          for (let x = off; x < w; x += 32) {
            ctx.fillRect(x, y, 2, 16);
          }
        }

        // Weathering streaks & grime
        for (let i = 0; i < 1600; i++) {
          ctx.fillStyle = `rgba(0,0,0,${rand(0.03, 0.14)})`;
          ctx.fillRect(rand(0, w), rand(0, h), rand(4, 24), rand(3, 14));
        }

        // Cornice bands
        for (let y = 0; y < h; y += 64) {
          ctx.fillStyle = 'rgba(20,18,16,0.34)';
          ctx.fillRect(0, y, w, 6);
        }

        // Windows with warm interior glow, blinds & reflections
        for (let y = 14; y < h - 12; y += 64) {
          for (let x = 14; x < w - 12; x += 54) {
            const ww = style === 1 ? 28 : 32;
            const wh = style === 2 ? 36 : 38;
            ctx.fillStyle = '#202326';
            ctx.fillRect(x - 3, y - 3, ww + 6, wh + 6);
            // Stone lintel & sill
            ctx.fillStyle = 'rgba(220,210,192,0.42)';
            ctx.fillRect(x - 4, y - 6, ww + 8, 4);
            ctx.fillRect(x - 4, y + wh + 2, ww + 8, 4);

            const isLit = Math.random() < litRatio;
            ctx.fillStyle = isLit ? '#cfac70' : winColor;
            ctx.fillRect(x, y, ww, wh);
            // Top blind / curtain shade
            ctx.fillStyle = isLit ? 'rgba(255,245,215,0.22)' : 'rgba(12,16,22,0.36)';
            ctx.fillRect(x, y, ww, wh * rand(0.22, 0.45));
            // Mullion bar
            ctx.fillStyle = '#222528';
            ctx.fillRect(x, y + wh * 0.48, ww, 3);
            // Glass specular streak
            ctx.fillStyle = isLit ? 'rgba(255,248,220,0.38)' : 'rgba(255,255,255,0.22)';
            ctx.fillRect(x + 3, y + 3, 5, wh - 6);
          }
        }
      },
      1,
      1,
      maxAniso
    );

  const facadeRoughTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#e5e5e5';
      ctx.fillRect(0, 0, w, h);
      for (let y = 14; y < h - 12; y += 64) {
        for (let x = 14; x < w - 12; x += 54) {
          ctx.fillStyle = '#282828';
          ctx.fillRect(x, y, 32, 38);
        }
      }
    },
    1,
    1,
    maxAniso,
    false
  );

  const facadeTextures = [
    brickFacade('#796e64', 'rgba(38,32,28,0.28)', '#2d4452', 0.28, 0),
    brickFacade('#7a594d', 'rgba(42,32,29,0.3)', '#354f5e', 0.35, 1),
    brickFacade('#656b70', 'rgba(28,32,36,0.25)', '#2c4250', 0.24, 2),
    brickFacade('#867b6d', 'rgba(42,37,32,0.25)', '#3e5461', 0.32, 0),
    brickFacade('#5b6166', 'rgba(26,28,30,0.26)', '#2a414f', 0.3, 1),
  ];

  const gymFloorMatTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#232629';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6000; i++) {
        const v = Math.floor(rand(28, 65));
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
        ctx.fillRect(rand(0, w), rand(0, h), 2, 2);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 128) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let x = 0; x < w; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    },
    4,
    4,
    maxAniso
  );

  const woodFloorTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#8b5c34';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        const shade = Math.floor(rand(-12, 12));
        ctx.fillStyle = `rgb(${139 + shade},${92 + shade},${52 + Math.floor(shade * 0.6)})`;
        ctx.fillRect(0, y, w, 30);
        ctx.fillStyle = 'rgba(40,22,10,0.35)';
        ctx.fillRect(0, y + 30, w, 2);
      }
    },
    3,
    3,
    maxAniso
  );

  const woodBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#b4b4b4';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        ctx.fillStyle = '#3c3c3c';
        ctx.fillRect(0, y + 30, w, 2);
      }
    },
    3,
    3,
    maxAniso,
    false
  );

  const gymWallTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#2e4e3c';
      ctx.fillRect(0, 0, w, h);
      // Lower wainscot brick
      ctx.fillStyle = '#5c382e';
      ctx.fillRect(0, h * 0.55, w, h * 0.45);
      ctx.fillStyle = 'rgba(25,18,16,0.28)';
      for (let y = h * 0.55; y < h; y += 20) {
        ctx.fillRect(0, y, w, 2);
      }
      // Trim stripe
      ctx.fillStyle = '#d4b56a';
      ctx.fillRect(0, h * 0.53, w, 10);
    },
    2,
    1,
    maxAniso
  );

  const grassTexture = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#475a34';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 10000; i++) {
        const g = Math.floor(rand(72, 128));
        ctx.fillStyle = `rgba(${g - 26},${g},${g - 48},${rand(0.08, 0.24)})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(1, 3), rand(2, 5));
      }
    },
    10,
    32,
    maxAniso
  );

  const leatherBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 12000; i++) {
        const g = Math.floor(rand(105, 165));
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(rand(0, w), rand(0, h), 2, 2);
      }
      ctx.strokeStyle = 'rgba(48,48,48,0.28)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 45; i++) {
        ctx.beginPath();
        const x = rand(0, w);
        const y = rand(0, h);
        ctx.moveTo(x, y);
        ctx.lineTo(x + rand(-24, 24), y + rand(-18, 18));
        ctx.stroke();
      }
    },
    2,
    2,
    maxAniso,
    false
  );

  const clothBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#828282';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(220,220,220,0.14)';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 2);
      ctx.fillStyle = 'rgba(40,40,40,0.14)';
      for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 2, h);
    },
    4,
    4,
    maxAniso,
    false
  );

  const barkBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#787878';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 180; i++) {
        const g = Math.floor(rand(40, 185));
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(2, 6), rand(22, 90));
      }
    },
    2,
    2,
    maxAniso,
    false
  );

  const foliageBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#787878';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 5000; i++) {
        const g = Math.floor(rand(65, 200));
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(rand(0, w), rand(0, h), rand(3, 8), rand(3, 8));
      }
    },
    3,
    3,
    maxAniso,
    false
  );

  const sidingBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#8a8a8a';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 24) {
        const gr = ctx.createLinearGradient(0, y, 0, y + 24);
        gr.addColorStop(0, '#4a4a4a');
        gr.addColorStop(0.15, '#c8c8c8');
        gr.addColorStop(1, '#787878');
        ctx.fillStyle = gr;
        ctx.fillRect(0, y, w, 24);
      }
    },
    2,
    2,
    maxAniso,
    false
  );

  const shingleBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#646464';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 22) {
        const off = (y / 22) % 2 ? 20 : 0;
        for (let x = -20 + off; x < w; x += 40) {
          const g = Math.floor(rand(110, 178));
          ctx.fillStyle = `rgb(${g},${g},${g})`;
          ctx.fillRect(x + 1, y + 2, 38, 19);
        }
        ctx.fillStyle = '#303030';
        ctx.fillRect(0, y, w, 2);
      }
    },
    2,
    2,
    maxAniso,
    false
  );

  const steelBumpTex = makeCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) {
        const gr = ctx.createLinearGradient(0, y, 0, y + 16);
        gr.addColorStop(0, '#5a5a5a');
        gr.addColorStop(0.5, '#b8b8b8');
        gr.addColorStop(1, '#5a5a5a');
        ctx.fillStyle = gr;
        ctx.fillRect(0, y, w, 16);
      }
    },
    4,
    2,
    maxAniso,
    false
  );

  const mat = {
    road: new THREE.MeshStandardMaterial({
      map: roadTexture,
      bumpMap: roadBumpTexture,
      bumpScale: 0.045,
      roughnessMap: roadRoughTexture,
      roughness: 0.85,
      metalness: 0.08,
      envMapIntensity: 0.9,
    }),
    sidewalk: new THREE.MeshStandardMaterial({
      map: sidewalkTexture,
      bumpMap: sidewalkBumpTexture,
      bumpScale: 0.025,
      roughness: 0.92,
    }),
    grass: new THREE.MeshStandardMaterial({ map: grassTexture, roughness: 0.98 }),
    concrete: new THREE.MeshStandardMaterial({
      color: 0x7c7b78,
      bumpMap: sidewalkBumpTexture,
      bumpScale: 0.015,
      roughness: 0.9,
    }),
    black: new THREE.MeshStandardMaterial({ color: 0x161719, roughness: 0.68, metalness: 0.18 }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xd0d6db,
      metalness: 0.92,
      roughness: 0.15,
      envMapIntensity: 1.35,
    }),
    stainless: new THREE.MeshPhysicalMaterial({
      color: 0xb6bec4,
      bumpMap: steelBumpTex,
      bumpScale: 0.014,
      metalness: 0.88,
      roughness: 0.24,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
      envMapIntensity: 1.25,
    }),
    castIron: new THREE.MeshStandardMaterial({ color: 0x222528, metalness: 0.78, roughness: 0.42 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8d2927, roughness: 0.66 }),
    green: new THREE.MeshStandardMaterial({ color: 0x277c40, roughness: 0.62 }),
    health: new THREE.MeshStandardMaterial({ color: 0xd32626, roughness: 0.48 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x628799,
      metalness: 0.18,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.3,
      transparent: true,
      opacity: 0.68,
    }),
    darkGlass: new THREE.MeshPhysicalMaterial({
      color: 0x20323e,
      metalness: 0.25,
      roughness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.25,
    }),
    gold: new THREE.MeshStandardMaterial({ color: 0xc29e44, metalness: 0.62, roughness: 0.32 }),
    white: new THREE.MeshStandardMaterial({ color: 0xc7c0b3, roughness: 0.85 }),
    arenaFloor: new THREE.MeshStandardMaterial({ color: 0x35363a, roughness: 0.88 }),
    ropes: new THREE.MeshStandardMaterial({ color: 0xa12828, roughness: 0.65 }),
    lamp: new THREE.MeshStandardMaterial({
      color: 0xffe4b3,
      emissive: 0xffaa44,
      emissiveIntensity: 1.85,
      roughness: 0.22,
    }),
    trim: new THREE.MeshStandardMaterial({ color: 0x34383b, roughness: 0.68 }),
    leather: new THREE.MeshPhysicalMaterial({
      color: 0x241c18,
      bumpMap: leatherBumpTex,
      bumpScale: 0.018,
      roughness: 0.46,
      clearcoat: 0.34,
      clearcoatRoughness: 0.46,
    }),
    redLeather: new THREE.MeshPhysicalMaterial({
      color: 0x7a211f,
      bumpMap: leatherBumpTex,
      bumpScale: 0.018,
      roughness: 0.44,
      clearcoat: 0.36,
      clearcoatRoughness: 0.42,
    }),
    denim: new THREE.MeshStandardMaterial({
      color: 0x273b52,
      bumpMap: clothBumpTex,
      bumpScale: 0.012,
      roughness: 0.88,
    }),
    skin: new THREE.MeshStandardMaterial({ color: 0xc58e68, roughness: 0.66 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x171311, roughness: 0.68 }),
    wood: new THREE.MeshStandardMaterial({
      color: 0x6f4628,
      bumpMap: woodBumpTex,
      bumpScale: 0.02,
      roughness: 0.78,
    }),
    gymFloorMat: new THREE.MeshStandardMaterial({ map: gymFloorMatTex, roughness: 0.8 }),
    woodFloor: new THREE.MeshStandardMaterial({
      map: woodFloorTex,
      bumpMap: woodBumpTex,
      bumpScale: 0.02,
      roughness: 0.4,
    }),
    gymWall: new THREE.MeshStandardMaterial({ map: gymWallTex, roughness: 0.82 }),
  };

  return {
    mat,
    roadTexture,
    roadBumpTexture,
    roadRoughTexture,
    brickBumpTex,
    facadeRoughTex,
    facadeTextures,
    leatherBumpTex,
    clothBumpTex,
    barkBumpTex,
    foliageBumpTex,
    sidingBumpTex,
    shingleBumpTex,
    steelBumpTex,
    contactShadowTex: createContactShadowTexture(),
    lampGlowTex: createLampGlowTexture(),
  };
}

export type MaterialLibrary = ReturnType<typeof createMaterialLibrary>;
