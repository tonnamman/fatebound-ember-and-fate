import * as THREE from 'three';
import type { BiomeId } from '../../shared/types.js';
import { disposeObject3D } from './materials.js';

export type ParticlePreset = 'camp' | BiomeId;
export type SkillBurstKind = 'physical' | 'magic' | 'heal' | 'guard';

let cachedParticleSprite: THREE.DataTexture | null = null;

function getSoftParticleTexture(): THREE.DataTexture {
  if (cachedParticleSprite) {
    return cachedParticleSprite;
  }

  const size = 16;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const alpha = Math.max(0, Math.min(1, 1 - dist));
      const smooth = alpha * alpha;
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(smooth * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  tex.userData.sharedResource = true;
  cachedParticleSprite = tex;
  return tex;
}

interface ParticleLayer {
  points: THREE.Points;
  velocities: Float32Array;
  bounds: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };
  mode: 'rise_swirl' | 'rain' | 'float_motes';
}

export class AmbientParticleSystem {
  public readonly group = new THREE.Group();
  private layers: ParticleLayer[] = [];

  constructor(preset: ParticlePreset) {
    this.group.name = `particles_${preset}`;

    if (preset === 'camp') {
      // Rising campfire embers
      this.addLayer({
        count: 70,
        colorA: 0xff7b29,
        colorB: 0xffd166,
        size: 0.16,
        opacity: 0.9,
        bounds: { minX: -1.1, maxX: 1.1, minY: 0.35, maxY: 4.8, minZ: -1.1, maxZ: 1.1 },
        mode: 'rise_swirl',
      });
      // Distant ambient fireflies
      this.addLayer({
        count: 40,
        colorA: 0xffb86c,
        colorB: 0x7a9cff,
        size: 0.12,
        opacity: 0.55,
        bounds: { minX: -7, maxX: 7, minY: 0.4, maxY: 3.5, minZ: -7, maxZ: 7 },
        mode: 'float_motes',
      });
    } else if (preset === 'cursed_forest') {
      // Rain streaks
      this.addLayer({
        count: 140,
        colorA: 0x7cb8d4,
        colorB: 0x52829c,
        size: 0.11,
        opacity: 0.55,
        bounds: { minX: -11, maxX: 11, minY: 0.2, maxY: 8.5, minZ: -7, maxZ: 7 },
        mode: 'rain',
      });
      // Ground mist motes
      this.addLayer({
        count: 60,
        colorA: 0x4ca88b,
        colorB: 0x3b6e82,
        size: 0.55,
        opacity: 0.24,
        bounds: { minX: -9, maxX: 9, minY: 0.2, maxY: 1.4, minZ: -6, maxZ: 5 },
        mode: 'float_motes',
      });
    } else if (preset === 'ancient_ruins') {
      // Floating purple/cyan arcane motes
      this.addLayer({
        count: 90,
        colorA: 0xa66eff,
        colorB: 0x5ce1ff,
        size: 0.18,
        opacity: 0.8,
        bounds: { minX: -9.5, maxX: 9.5, minY: 0.3, maxY: 6.0, minZ: -6, maxZ: 6 },
        mode: 'rise_swirl',
      });
      // Arcane fog wisps
      this.addLayer({
        count: 45,
        colorA: 0x4b3c8c,
        colorB: 0x6f54b8,
        size: 0.65,
        opacity: 0.2,
        bounds: { minX: -9, maxX: 9, minY: 0.2, maxY: 1.2, minZ: -6, maxZ: 5 },
        mode: 'float_motes',
      });
    } else {
      // Underground mine: rising forge embers + cavern dust
      this.addLayer({
        count: 95,
        colorA: 0xff621a,
        colorB: 0xffc145,
        size: 0.16,
        opacity: 0.85,
        bounds: { minX: -9, maxX: 9, minY: 0.2, maxY: 6.2, minZ: -6, maxZ: 6 },
        mode: 'rise_swirl',
      });
      this.addLayer({
        count: 55,
        colorA: 0x7c6a82,
        colorB: 0xc28a62,
        size: 0.24,
        opacity: 0.32,
        bounds: { minX: -9, maxX: 9, minY: 0.3, maxY: 4.5, minZ: -6, maxZ: 5 },
        mode: 'float_motes',
      });
    }
  }

  private addLayer(cfg: {
    count: number;
    colorA: number;
    colorB: number;
    size: number;
    opacity: number;
    bounds: ParticleLayer['bounds'];
    mode: ParticleLayer['mode'];
  }): void {
    const positions = new Float32Array(cfg.count * 3);
    const colors = new Float32Array(cfg.count * 3);
    const velocities = new Float32Array(cfg.count * 3);

    const colA = new THREE.Color(cfg.colorA);
    const colB = new THREE.Color(cfg.colorB);
    const tempCol = new THREE.Color();

    const { minX, maxX, minY, maxY, minZ, maxZ } = cfg.bounds;

    for (let i = 0; i < cfg.count; i++) {
      // Deterministic pseudo-random distribution using golden ratio / sine hash
      const s1 = ((Math.sin(i * 12.9898 + 1.23) * 43758.5453) % 1 + 1) % 1;
      const s2 = ((Math.sin(i * 78.233 + 4.56) * 43758.5453) % 1 + 1) % 1;
      const s3 = ((Math.sin(i * 39.425 + 7.89) * 43758.5453) % 1 + 1) % 1;

      positions[i * 3] = minX + s1 * (maxX - minX);
      positions[i * 3 + 1] = minY + s2 * (maxY - minY);
      positions[i * 3 + 2] = minZ + s3 * (maxZ - minZ);

      tempCol.copy(colA).lerp(colB, s2);
      colors[i * 3] = tempCol.r;
      colors[i * 3 + 1] = tempCol.g;
      colors[i * 3 + 2] = tempCol.b;

      if (cfg.mode === 'rise_swirl') {
        velocities[i * 3] = (s1 - 0.5) * 0.35;
        velocities[i * 3 + 1] = 0.65 + s2 * 0.95;
        velocities[i * 3 + 2] = (s3 - 0.5) * 0.35;
      } else if (cfg.mode === 'rain') {
        velocities[i * 3] = -0.9;
        velocities[i * 3 + 1] = -(5.5 + s2 * 2.5);
        velocities[i * 3 + 2] = 0.25;
      } else {
        velocities[i * 3] = (s1 - 0.5) * 0.28;
        velocities[i * 3 + 1] = (s2 - 0.5) * 0.14;
        velocities[i * 3 + 2] = (s3 - 0.5) * 0.28;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: cfg.size,
      map: getSoftParticleTexture(),
      vertexColors: true,
      transparent: true,
      opacity: cfg.opacity,
      depthWrite: false,
      blending: cfg.mode === 'rain' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    this.group.add(points);
    this.layers.push({ points, velocities, bounds: cfg.bounds, mode: cfg.mode });
  }

  public update(dt: number, elapsed: number): void {
    const clampedDt = Math.min(dt, 0.08);
    for (const layer of this.layers) {
      const posAttr = layer.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const { minX, maxX, minY, maxY, minZ, maxZ } = layer.bounds;

      for (let i = 0; i < posAttr.count; i++) {
        const idx = i * 3;
        let x = arr[idx] + layer.velocities[idx] * clampedDt;
        let y = arr[idx + 1] + layer.velocities[idx + 1] * clampedDt;
        let z = arr[idx + 2] + layer.velocities[idx + 2] * clampedDt;

        if (layer.mode === 'rise_swirl') {
          x += Math.sin(elapsed * 1.9 + i) * 0.22 * clampedDt;
          z += Math.cos(elapsed * 1.6 + i) * 0.22 * clampedDt;
          if (y > maxY) {
            y = minY;
            x = minX + ((i * 0.6180339) % 1) * (maxX - minX);
            z = minZ + ((i * 0.381966) % 1) * (maxZ - minZ);
          }
        } else if (layer.mode === 'rain') {
          if (y < minY) y = maxY;
          if (x < minX) x = maxX;
          if (z > maxZ) z = minZ;
        } else {
          if (x < minX) x = maxX;
          if (x > maxX) x = minX;
          if (y < minY) y = maxY;
          if (y > maxY) y = minY;
          if (z < minZ) z = maxZ;
          if (z > maxZ) z = minZ;
        }

        arr[idx] = x;
        arr[idx + 1] = y;
        arr[idx + 2] = z;
      }

      posAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    disposeObject3D(this.group);
    this.layers = [];
  }
}

interface ActiveBurst {
  root: THREE.Group;
  points: THREE.Points;
  velocities: Float32Array;
  ring: THREE.Mesh;
  age: number;
  duration: number;
}

export class SkillBurstSystem {
  public readonly group = new THREE.Group();
  private bursts: ActiveBurst[] = [];

  constructor() {
    this.group.name = 'skill_burst_vfx';
  }

  public triggerBurst(position: THREE.Vector3, kind: SkillBurstKind): void {
    const colorMap: Record<SkillBurstKind, number> = {
      physical: 0xffaa44,
      magic: 0xa45eff,
      heal: 0x45f59c,
      guard: 0x5bd4ff,
    };
    const color = colorMap[kind];
    const root = new THREE.Group();
    root.position.copy(position);
    root.position.y += 1.0;

    // Expanding shockwave / slash ring
    const ringGeo =
      kind === 'physical'
        ? new THREE.TorusGeometry(0.7, 0.06, 6, 16, Math.PI * 1.35)
        : new THREE.RingGeometry(0.35, 0.56, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    if (kind === 'physical') {
      ring.rotation.z = -0.45;
      ring.rotation.y = 0.4;
    } else if (kind === 'heal' || kind === 'guard') {
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.6;
    }
    root.add(ring);

    // Burst sparks
    const count = 28;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = (i / count) * Math.PI * 2;
      const phi = ((i * 7) % 11) / 11 * Math.PI - Math.PI / 2;
      const speed = 2.2 + (i % 5) * 0.55;
      velocities[i * 3] = Math.cos(theta) * Math.cos(phi) * speed;
      velocities[i * 3 + 1] = (kind === 'heal' ? Math.abs(Math.sin(phi)) + 0.5 : Math.sin(phi)) * speed;
      velocities[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * speed;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color,
      size: 0.24,
      map: getSoftParticleTexture(),
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(pGeo, pMat);
    root.add(points);

    this.group.add(root);
    this.bursts.push({
      root,
      points,
      velocities,
      ring,
      age: 0,
      duration: 0.5,
    });
  }

  public update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.duration);

      const posAttr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let p = 0; p < posAttr.count; p++) {
        arr[p * 3] += b.velocities[p * 3] * dt;
        arr[p * 3 + 1] += b.velocities[p * 3 + 1] * dt;
        arr[p * 3 + 2] += b.velocities[p * 3 + 2] * dt;
      }
      posAttr.needsUpdate = true;

      const pMat = b.points.material as THREE.PointsMaterial;
      pMat.opacity = 1 - t;

      const rMat = b.ring.material as THREE.MeshBasicMaterial;
      rMat.opacity = (1 - t) * 0.95;
      const scale = 0.7 + t * 1.45;
      b.ring.scale.setScalar(scale);

      if (b.age >= b.duration) {
        this.group.remove(b.root);
        disposeObject3D(b.root);
        this.bursts.splice(i, 1);
      }
    }
  }

  public dispose(): void {
    for (const b of this.bursts) {
      this.group.remove(b.root);
      disposeObject3D(b.root);
    }
    this.bursts = [];
  }
}
