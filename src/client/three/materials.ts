import * as THREE from 'three';
import type { BiomeId } from '../../shared/types.js';

export type LightingPreset = 'camp' | BiomeId;

let cachedToonGradient: THREE.DataTexture | null = null;

/**
 * 4-band crisp cel-shading gradient map for stylized low-poly MeshToonMaterial.
 * Uses RGBAFormat so WebGL2/WebGL1 alignment never errors.
 */
export function getToonGradientMap(): THREE.DataTexture {
  if (cachedToonGradient) {
    return cachedToonGradient;
  }

  // 4 stepped luminance bands: deep shadow, mid shadow, lit, bright highlight
  const bands = new Uint8Array([
    72, 72, 88, 255,
    138, 138, 152, 255,
    208, 208, 214, 255,
    255, 255, 255, 255,
  ]);

  const texture = new THREE.DataTexture(bands, 4, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  texture.userData.sharedResource = true;
  cachedToonGradient = texture;
  return texture;
}

export interface ToonMaterialOptions {
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
}

export function createToonMaterial(
  color: THREE.ColorRepresentation,
  options: ToonMaterialOptions = {}
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradientMap(),
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 1,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
  });
  return mat;
}

export interface StylizedStandardOptions {
  roughness?: number;
  metalness?: number;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  flatShading?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
}

export function createStylizedStandardMaterial(
  color: THREE.ColorRepresentation,
  options: StylizedStandardOptions = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.62,
    metalness: options.metalness ?? 0.25,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 1,
    flatShading: options.flatShading ?? true,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
  });
}

export function createOutlineShell(
  geometry: THREE.BufferGeometry,
  scale = 1.07,
  color: THREE.ColorRepresentation = 0x090b16
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.scale.setScalar(scale);
  mesh.userData.isOutline = true;
  return mesh;
}

export interface SceneLightingHandle {
  group: THREE.Group;
  warmKeyLight: THREE.PointLight;
  dispose: () => void;
}

export function applySceneLightingAndFog(
  scene: THREE.Scene,
  preset: LightingPreset
): SceneLightingHandle {
  const group = new THREE.Group();
  group.name = `lighting_${preset}`;

  let bgHex = 0x121833;
  let fogHex = 0x121833;
  let fogDensity = 0.028;
  let hemiSky = 0x45589c;
  let hemiGround = 0x181426;
  let rimColor = 0x7a96ff;
  let warmColor = 0xff9e44;
  let warmIntensity = 4.2;
  let warmPos: [number, number, number] = [0, 3.2, 1.5];

  if (preset === 'cursed_forest') {
    bgHex = 0x101c28;
    fogHex = 0x10202b;
    fogDensity = 0.032;
    hemiSky = 0x427082;
    hemiGround = 0x131e1c;
    rimColor = 0x7ac5d8;
    warmColor = 0xff9e44;
    warmIntensity = 3.8;
    warmPos = [-2.5, 4.0, 2.5];
  } else if (preset === 'ancient_ruins') {
    bgHex = 0x181433;
    fogHex = 0x1e1a3d;
    fogDensity = 0.029;
    hemiSky = 0x6a58c2;
    hemiGround = 0x17142b;
    rimColor = 0x9aa8ff;
    warmColor = 0xffb86c;
    warmIntensity = 4.1;
    warmPos = [0, 4.4, 2.0];
  } else if (preset === 'underground_mine') {
    bgHex = 0x16101e;
    fogHex = 0x1c1424;
    fogDensity = 0.031;
    hemiSky = 0x4e4278;
    hemiGround = 0x1f110c;
    rimColor = 0x7c8ae0;
    warmColor = 0xff8a36;
    warmIntensity = 4.6;
    warmPos = [1.8, 3.6, 2.2];
  }

  scene.background = new THREE.Color(bgHex);
  scene.fog = new THREE.FogExp2(fogHex, fogDensity);

  const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, 0.95);
  group.add(hemi);

  const rimDir = new THREE.DirectionalLight(rimColor, 1.15);
  rimDir.position.set(-6, 9, -7);
  rimDir.castShadow = false;
  group.add(rimDir);

  const fillDir = new THREE.DirectionalLight(0xffb86c, 0.55);
  fillDir.position.set(5, 6, 7);
  group.add(fillDir);

  const warmKeyLight = new THREE.PointLight(warmColor, warmIntensity, 24, 1.35);
  warmKeyLight.position.set(warmPos[0], warmPos[1], warmPos[2]);
  group.add(warmKeyLight);

  scene.add(group);

  return {
    group,
    warmKeyLight,
    dispose: () => {
      scene.remove(group);
      disposeObject3D(group);
    },
  };
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.sharedResource) {
      geometries.add(mesh.geometry);
    }
    const rawMat = mesh.material;
    if (Array.isArray(rawMat)) {
      for (const m of rawMat) {
        if (m && !m.userData?.sharedResource) {
          materials.add(m);
        }
      }
    } else if (rawMat && !rawMat.userData?.sharedResource) {
      materials.add(rawMat);
    }
  });

  for (const geo of geometries) {
    geo.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
}
