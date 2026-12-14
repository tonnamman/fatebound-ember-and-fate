import * as THREE from 'three';
import type { CombatUnit } from '../../shared/types.js';
import {
  computeEquipmentSignature,
  createHeroRig,
  equipModularGear,
  type HeroEquipmentSnapshot,
  updateUnitRigVisualState,
} from './characterRig.js';
import {
  applySceneLightingAndFog,
  createStylizedStandardMaterial,
  createToonMaterial,
  disposeObject3D,
  type SceneLightingHandle,
} from './materials.js';
import { AmbientParticleSystem } from './particles.js';

export type CampHotspotId = 'expedition' | 'loadout' | 'blacksmith' | 'skill_trees';

export const CAMP_HOTSPOT_IDS: CampHotspotId[] = [
  'expedition',
  'loadout',
  'blacksmith',
  'skill_trees',
];

export interface ProjectedHotspot {
  id: CampHotspotId;
  x: number;
  y: number;
  visible: boolean;
}

export class CampfireSceneController {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;

  private lighting: SceneLightingHandle;
  private particles: AmbientParticleSystem;
  private environmentGroup = new THREE.Group();
  private heroesGroup = new THREE.Group();
  private hotspotGroups = new Map<CampHotspotId, THREE.Group>();
  private hotspotAnchors = new Map<CampHotspotId, THREE.Vector3>();
  private heroRigs = new Map<string, THREE.Group>();

  private flameOuter!: THREE.Mesh;
  private flameInner!: THREE.Mesh;
  private forgeEmberMesh: THREE.Mesh | null = null;
  private tomeCrystalMesh: THREE.Mesh | null = null;

  private raycaster = new THREE.Raycaster();
  private pointerVec = new THREE.Vector2();

  // Orbit camera parameters (SPEC §7.2)
  public azimuth = 0.52;
  public polar = 0.78;
  public zoom = 8.4;

  private targetAzimuth = 0.52;
  private targetPolar = 0.78;
  private targetZoom = 8.4;
  private lookAtTarget = new THREE.Vector3(0, 0.9, 0);

  public equipmentSwapCount = 0;
  private hoveredHotspot: CampHotspotId | null = null;

  constructor(aspect = 16 / 9) {
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.1, 80);
    this.lighting = applySceneLightingAndFog(this.scene, 'camp');
    this.lighting.warmKeyLight.position.set(0, 1.35, 0);
    this.lighting.warmKeyLight.intensity = 6.2;

    this.particles = new AmbientParticleSystem('camp');
    this.scene.add(this.particles.group);

    this.buildEnvironment();
    this.buildHotspots();
    this.scene.add(this.heroesGroup);

    this.updateCameraTransform();
  }

  private buildEnvironment(): void {
    this.environmentGroup.name = 'campfire_environment';

    // Dark stone & mossy forest clearing disc
    const ground = new THREE.Mesh(
      new THREE.CylinderGeometry(8.5, 9.2, 0.5, 24),
      createToonMaterial(0x1e2536)
    );
    ground.position.y = -0.25;
    this.environmentGroup.add(ground);

    // Central hearth cobblestone pad
    const hearthPad = new THREE.Mesh(
      new THREE.CylinderGeometry(2.9, 3.2, 0.08, 16),
      createToonMaterial(0x2d3347)
    );
    hearthPad.position.y = 0.02;
    this.environmentGroup.add(hearthPad);

    // Stone campfire ring
    const stoneMat = createStylizedStandardMaterial(0x525a70, { roughness: 0.85 });
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stoneMat);
      stone.position.set(Math.cos(ang) * 0.88, 0.14, Math.sin(ang) * 0.88);
      stone.scale.set(1.1, 0.72, 0.95);
      stone.rotation.y = ang;
      this.environmentGroup.add(stone);
    }

    // Ash pit
    const ash = new THREE.Mesh(
      new THREE.CylinderGeometry(0.74, 0.78, 0.06, 12),
      createStylizedStandardMaterial(0x211412, { emissive: 0xff4e14, emissiveIntensity: 0.55 })
    );
    ash.position.y = 0.05;
    this.environmentGroup.add(ash);

    // Charred firewood logs
    const woodMat = createToonMaterial(0x472d1c);
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.15, 6), woodMat);
      log.position.y = 0.16;
      log.rotation.z = Math.PI / 2 - 0.18;
      log.rotation.y = (i * Math.PI) / 4;
      this.environmentGroup.add(log);
    }

    // Animated flame cones
    this.flameOuter = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 1.12, 6),
      new THREE.MeshBasicMaterial({
        color: 0xff6e24,
        transparent: true,
        opacity: 0.9,
      })
    );
    this.flameOuter.position.y = 0.62;
    this.environmentGroup.add(this.flameOuter);

    this.flameInner = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.76, 5),
      new THREE.MeshBasicMaterial({
        color: 0xffdf6b,
        transparent: true,
        opacity: 0.95,
      })
    );
    this.flameInner.position.y = 0.52;
    this.environmentGroup.add(this.flameInner);

    // Seating logs & ruined monoliths around perimeter
    const benchPositions: Array<[number, number, number]> = [
      [-1.7, 0.18, 1.75],
      [1.75, 0.18, 1.7],
    ];
    for (const [bx, by, bz] of benchPositions) {
      const bench = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.4, 7), woodMat);
      bench.position.set(bx, by, bz);
      bench.rotation.z = Math.PI / 2;
      bench.rotation.y = Math.atan2(-bz, -bx) + Math.PI / 2;
      this.environmentGroup.add(bench);
    }

    // Atmospheric perimeter dark trees & ruined pillars
    const treeWood = createToonMaterial(0x231f2e);
    const leafMat = createToonMaterial(0x1d3540);
    for (let i = 0; i < 9; i++) {
      const ang = (i / 9) * Math.PI * 2 + 0.35;
      const dist = 6.5 + (i % 2) * 1.1;
      const tx = Math.cos(ang) * dist;
      const tz = Math.sin(ang) * dist;

      if (i % 3 === 0) {
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.38, 2.2 + (i % 2) * 0.6, 6),
          stoneMat
        );
        pillar.position.set(tx, 1.1, tz);
        this.environmentGroup.add(pillar);
      } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.8, 6), treeWood);
        trunk.position.set(tx, 0.9, tz);
        this.environmentGroup.add(trunk);

        const crown = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 6), leafMat);
        crown.position.set(tx, 2.4, tz);
        this.environmentGroup.add(crown);
      }
    }

    this.scene.add(this.environmentGroup);
  }

  private registerHotspotGroup(
    id: CampHotspotId,
    group: THREE.Group,
    anchorWorld: THREE.Vector3
  ): void {
    group.name = `hotspot_${id}`;
    group.userData.hotspotId = id;
    group.traverse((child) => {
      child.userData.hotspotId = id;
    });
    this.hotspotGroups.set(id, group);
    this.hotspotAnchors.set(id, anchorWorld);
    this.scene.add(group);
  }

  private buildHotspots(): void {
    // 1. Expedition Board / Banner
    const expGroup = new THREE.Group();
    expGroup.position.set(-3.3, 0, -2.1);
    expGroup.rotation.y = 0.65;
    const poleMat = createToonMaterial(0x5b3c26);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.9, 0.1), createToonMaterial(0x6b472b));
    board.position.y = 1.15;
    expGroup.add(board);
    for (const sx of [-0.48, 0.48]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.75, 6), poleMat);
      post.position.set(sx, 0.88, 0);
      expGroup.add(post);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.85, 0.05),
      createStylizedStandardMaterial(0xd14234, { emissive: 0xff5a2a, emissiveIntensity: 0.4 })
    );
    banner.position.set(0, 1.1, 0.08);
    expGroup.add(banner);
    const expRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.8, 18),
      new THREE.MeshBasicMaterial({ color: 0xff9e44, side: THREE.DoubleSide, transparent: true, opacity: 0.6 })
    );
    expRing.rotation.x = -Math.PI / 2;
    expRing.position.y = 0.03;
    expGroup.add(expRing);
    this.registerHotspotGroup('expedition', expGroup, new THREE.Vector3(-3.3, 2.05, -2.1));

    // 2. Loadout Weapon/Armor Rack
    const loadGroup = new THREE.Group();
    loadGroup.position.set(3.2, 0, -2.0);
    loadGroup.rotation.y = -0.65;
    const rackBase = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.14, 0.42), poleMat);
    rackBase.position.y = 0.07;
    loadGroup.add(rackBase);
    for (const sx of [-0.5, 0.5]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.45, 0.1), poleMat);
      pillar.position.set(sx, 0.75, 0);
      loadGroup.add(pillar);
    }
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.1), poleMat);
    crossBar.position.y = 1.42;
    loadGroup.add(crossBar);
    const displaySword = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.95, 0.04),
      createStylizedStandardMaterial(0xbac6d9, { metalness: 0.8, roughness: 0.25, emissive: 0x62a8ff, emissiveIntensity: 0.35 })
    );
    displaySword.position.set(-0.22, 0.92, 0.08);
    displaySword.rotation.z = 0.15;
    loadGroup.add(displaySword);
    const displayShield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.24, 0.08, 6),
      createStylizedStandardMaterial(0x526991, { metalness: 0.65, emissive: 0xffb86c, emissiveIntensity: 0.25 })
    );
    displayShield.rotation.x = Math.PI / 2;
    displayShield.position.set(0.24, 0.95, 0.08);
    loadGroup.add(displayShield);
    const loadRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.8, 18),
      new THREE.MeshBasicMaterial({ color: 0x67b8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.6 })
    );
    loadRing.rotation.x = -Math.PI / 2;
    loadRing.position.y = 0.03;
    loadGroup.add(loadRing);
    this.registerHotspotGroup('loadout', loadGroup, new THREE.Vector3(3.2, 1.95, -2.0));

    // 3. Blacksmith Anvil & Forge
    const smithGroup = new THREE.Group();
    smithGroup.position.set(3.2, 0, 2.0);
    smithGroup.rotation.y = -2.25;
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.56, 8), poleMat);
    stump.position.y = 0.28;
    smithGroup.add(stump);
    const anvil = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.34, 0.34),
      createStylizedStandardMaterial(0x4e5566, { metalness: 0.8, roughness: 0.35 })
    );
    anvil.position.y = 0.72;
    smithGroup.add(anvil);
    const forgeBowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.25, 0.45, 7),
      createStylizedStandardMaterial(0x3a323b, { metalness: 0.5 })
    );
    forgeBowl.position.set(-0.62, 0.42, 0.15);
    smithGroup.add(forgeBowl);
    this.forgeEmberMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.24, 0),
      createStylizedStandardMaterial(0xff6b21, { emissive: 0xff4500, emissiveIntensity: 1.6 })
    );
    this.forgeEmberMesh.position.set(-0.62, 0.68, 0.15);
    smithGroup.add(this.forgeEmberMesh);
    const smithRing = new THREE.Mesh(
      new THREE.RingGeometry(0.74, 0.86, 18),
      new THREE.MeshBasicMaterial({ color: 0xff7b36, side: THREE.DoubleSide, transparent: true, opacity: 0.6 })
    );
    smithRing.rotation.x = -Math.PI / 2;
    smithRing.position.y = 0.03;
    smithGroup.add(smithRing);
    this.registerHotspotGroup('blacksmith', smithGroup, new THREE.Vector3(3.2, 1.55, 2.0));

    // 4. Skill Trees Ancient Tome Pedestal
    const tomeGroup = new THREE.Group();
    tomeGroup.position.set(-3.2, 0, 2.0);
    tomeGroup.rotation.y = 2.25;
    const ped = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.44, 1.05, 6),
      createStylizedStandardMaterial(0x4e4a69, { roughness: 0.65 })
    );
    ped.position.y = 0.52;
    tomeGroup.add(ped);
    const tome = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.12, 0.4),
      createStylizedStandardMaterial(0x5e2c82, { emissive: 0x8b4dff, emissiveIntensity: 0.45 })
    );
    tome.position.set(0, 1.1, 0);
    tome.rotation.x = 0.25;
    tomeGroup.add(tome);
    this.tomeCrystalMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      createStylizedStandardMaterial(0xb37aff, { emissive: 0x994dff, emissiveIntensity: 1.5 })
    );
    this.tomeCrystalMesh.position.set(0, 1.48, 0);
    tomeGroup.add(this.tomeCrystalMesh);
    const tomeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.8, 18),
      new THREE.MeshBasicMaterial({ color: 0xa770ff, side: THREE.DoubleSide, transparent: true, opacity: 0.6 })
    );
    tomeRing.rotation.x = -Math.PI / 2;
    tomeRing.position.y = 0.03;
    tomeGroup.add(tomeRing);
    this.registerHotspotGroup('skill_trees', tomeGroup, new THREE.Vector3(-3.2, 1.85, 2.0));
  }

  public syncHeroes(heroes: CombatUnit[]): void {
    const activeIds = new Set(heroes.map((h) => h.id));

    // Remove departed heroes
    for (const [id, rig] of this.heroRigs.entries()) {
      if (!activeIds.has(id)) {
        this.heroesGroup.remove(rig);
        disposeObject3D(rig);
        this.heroRigs.delete(id);
      }
    }

    const total = Math.max(1, heroes.length);
    const arcRadius = 2.15;

    heroes.forEach((hero, idx) => {
      const existing = this.heroRigs.get(hero.id);
      const nextClass = hero.classId ?? 'vanguard';
      const nextSig = computeEquipmentSignature(hero.equipment);

      let rig: THREE.Group;
      if (!existing || existing.userData.classId !== nextClass) {
        if (existing) {
          this.heroesGroup.remove(existing);
          disposeObject3D(existing);
          this.equipmentSwapCount += 1;
        }
        rig = createHeroRig(hero);
        this.heroRigs.set(hero.id, rig);
        this.heroesGroup.add(rig);
      } else {
        rig = existing;
        if (rig.userData.gearSignature !== nextSig) {
          equipModularGear(rig, hero.equipment);
          this.equipmentSwapCount += 1;
        }
      }

      // Position around the campfire in a semi-circle facing the fire
      const spread = total === 1 ? 0 : (idx / (total - 1) - 0.5) * Math.min(Math.PI * 1.15, total * 0.72);
      const angle = Math.PI * 0.5 + spread; // Front-ish arc facing fire
      const x = Math.cos(angle) * arcRadius;
      const z = Math.sin(angle) * arcRadius;
      rig.position.set(x, 0, z);
      rig.lookAt(0, 0, 0);
    });
  }

  public orbitBy(deltaX: number, deltaY: number): void {
    const twoPi = Math.PI * 2;
    this.targetAzimuth = ((this.targetAzimuth - deltaX * 0.0085) % twoPi + twoPi) % twoPi;
    this.targetPolar = THREE.MathUtils.clamp(this.targetPolar - deltaY * 0.0065, 0.35, 1.15);

    // Apply immediately with smooth follow so rapid drag/test reads are accurate
    this.azimuth = this.targetAzimuth;
    this.polar = this.targetPolar;
    this.updateCameraTransform();
  }

  public zoomBy(deltaY: number): void {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + deltaY * 0.0045, 5, 12);
    this.zoom = this.targetZoom;
    this.updateCameraTransform();
  }

  private updateCameraTransform(): void {
    const sinPolar = Math.sin(this.polar);
    const x = this.lookAtTarget.x + this.zoom * sinPolar * Math.sin(this.azimuth);
    const y = this.lookAtTarget.y + this.zoom * Math.cos(this.polar);
    const z = this.lookAtTarget.z + this.zoom * sinPolar * Math.cos(this.azimuth);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.lookAtTarget);
    this.camera.updateMatrixWorld();
  }

  public handlePointerMove(ndcX: number, ndcY: number): CampHotspotId | null {
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, this.camera);
    const hits = this.raycaster.intersectObjects(Array.from(this.hotspotGroups.values()), true);
    const hitId = (hits[0]?.object?.userData?.hotspotId as CampHotspotId | undefined) ?? null;
    this.hoveredHotspot = hitId;
    return hitId;
  }

  public handleClick(ndcX: number, ndcY: number): CampHotspotId | null {
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, this.camera);
    const hits = this.raycaster.intersectObjects(Array.from(this.hotspotGroups.values()), true);
    return (hits[0]?.object?.userData?.hotspotId as CampHotspotId | undefined) ?? null;
  }

  public projectHotspots(width: number, height: number): ProjectedHotspot[] {
    const results: ProjectedHotspot[] = [];
    const proj = new THREE.Vector3();

    for (const id of CAMP_HOTSPOT_IDS) {
      const anchor = this.hotspotAnchors.get(id);
      if (!anchor) continue;
      proj.copy(anchor).project(this.camera);
      const visible = proj.z >= -1 && proj.z <= 1;
      const x = (proj.x * 0.5 + 0.5) * width;
      const y = (-proj.y * 0.5 + 0.5) * height;
      results.push({ id, x, y, visible });
    }
    return results;
  }

  public getHeroEquipmentSnapshots(heroes: CombatUnit[]): HeroEquipmentSnapshot[] {
    return heroes.map((h) => {
      const rig = this.heroRigs.get(h.id);
      return {
        heroId: h.id,
        weaponKey: (rig?.userData?.weaponKey as string) ?? h.equipment.weapon?.visualKey ?? 'none',
        helmetKey: (rig?.userData?.helmetKey as string) ?? h.equipment.helmet?.visualKey ?? 'none',
        cloakKey: (rig?.userData?.cloakKey as string) ?? h.equipment.cloak?.visualKey ?? 'none',
      };
    });
  }

  public update(dt: number, elapsed: number, heroes: CombatUnit[]): void {
    // Smoothly damp camera toward target
    this.azimuth = THREE.MathUtils.lerp(this.azimuth, this.targetAzimuth, 0.25);
    this.polar = THREE.MathUtils.lerp(this.polar, this.targetPolar, 0.25);
    this.zoom = THREE.MathUtils.lerp(this.zoom, this.targetZoom, 0.25);
    this.updateCameraTransform();

    // Animate campfire flames & flickering warm key light
    const flicker =
      Math.sin(elapsed * 13.5) * 0.35 +
      Math.sin(elapsed * 21.3) * 0.2 +
      Math.cos(elapsed * 7.4) * 0.25;
    this.lighting.warmKeyLight.intensity = 5.8 + flicker;

    const flameScale = 1 + Math.sin(elapsed * 11) * 0.08;
    this.flameOuter.scale.set(1, flameScale, 1);
    this.flameOuter.rotation.y = elapsed * 1.4;
    this.flameInner.scale.set(1, 1 + Math.cos(elapsed * 14) * 0.1, 1);
    this.flameInner.rotation.y = -elapsed * 1.8;

    if (this.forgeEmberMesh) {
      this.forgeEmberMesh.rotation.y = elapsed * 0.8;
    }
    if (this.tomeCrystalMesh) {
      this.tomeCrystalMesh.rotation.y = elapsed * 1.25;
      this.tomeCrystalMesh.position.y = 1.48 + Math.sin(elapsed * 2.4) * 0.07;
    }

    // Pulse hovered hotspot
    for (const [id, group] of this.hotspotGroups.entries()) {
      const targetScale = this.hoveredHotspot === id ? 1.08 : 1.0;
      group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.18);
    }

    // Animate hero rigs
    heroes.forEach((hero, idx) => {
      const rig = this.heroRigs.get(hero.id);
      if (rig) {
        updateUnitRigVisualState(rig, hero, false, elapsed, idx * 1.3);
      }
    });

    this.particles.update(dt, elapsed);
  }

  public resize(width: number, height: number): void {
    if (height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    this.lighting.dispose();
    this.particles.dispose();
    disposeObject3D(this.environmentGroup);
    disposeObject3D(this.heroesGroup);
    for (const g of this.hotspotGroups.values()) {
      disposeObject3D(g);
    }
    this.hotspotGroups.clear();
    this.heroRigs.clear();
  }
}
