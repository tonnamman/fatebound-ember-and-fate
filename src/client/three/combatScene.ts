import * as THREE from 'three';
import type { BiomeId, CombatUnit } from '../../shared/types.js';
import {
  computeEquipmentSignature,
  createEnemyRig,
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
import { AmbientParticleSystem, type SkillBurstKind, SkillBurstSystem } from './particles.js';

const BASE_CAM_POS = new THREE.Vector3(0, 7.5, 11.5);
const BASE_CAM_LOOK = new THREE.Vector3(0, 1.0, 0);

interface SkillZoomAnim {
  elapsed: number;
  actorId: string;
  targetId?: string;
  kind: SkillBurstKind;
  burstFired: boolean;
  zoomCamPos: THREE.Vector3;
  zoomLookAt: THREE.Vector3;
}

export class CombatSceneController {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;

  public biomeId: BiomeId;
  public equipmentSwapCount = 0;

  private lighting: SceneLightingHandle;
  private particles: AmbientParticleSystem;
  private bursts = new SkillBurstSystem();
  private arenaGroup = new THREE.Group();
  private unitsGroup = new THREE.Group();

  private heroRigs = new Map<string, THREE.Group>();
  private enemyRigs = new Map<string, THREE.Group>();
  private rigBasePositions = new Map<string, THREE.Vector3>();

  private raycaster = new THREE.Raycaster();
  private pointerVec = new THREE.Vector2();

  private activeZoom: SkillZoomAnim | null = null;
  private lastHandledSeq = -1;
  private currentLookAt = BASE_CAM_LOOK.clone();

  constructor(biomeId: BiomeId = 'cursed_forest', aspect = 16 / 9) {
    this.biomeId = biomeId;
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 90);
    this.camera.position.copy(BASE_CAM_POS);
    this.camera.lookAt(BASE_CAM_LOOK);

    this.lighting = applySceneLightingAndFog(this.scene, biomeId);
    this.particles = new AmbientParticleSystem(biomeId);

    this.scene.add(this.particles.group);
    this.scene.add(this.bursts.group);
    this.scene.add(this.arenaGroup);
    this.scene.add(this.unitsGroup);

    this.buildBiomeArena(biomeId);
  }

  public get isSkillZoomActive(): boolean {
    return this.activeZoom !== null;
  }

  public setBiome(biomeId: BiomeId): void {
    if (this.biomeId === biomeId) return;
    this.biomeId = biomeId;

    this.lighting.dispose();
    this.lighting = applySceneLightingAndFog(this.scene, biomeId);

    this.scene.remove(this.particles.group);
    this.particles.dispose();
    this.particles = new AmbientParticleSystem(biomeId);
    this.scene.add(this.particles.group);

    this.buildBiomeArena(biomeId);
  }

  private buildBiomeArena(biomeId: BiomeId): void {
    while (this.arenaGroup.children.length > 0) {
      const child = this.arenaGroup.children[0];
      this.arenaGroup.remove(child);
      disposeObject3D(child);
    }

    if (biomeId === 'cursed_forest') {
      // Misty green-blue forest floor
      const ground = new THREE.Mesh(
        new THREE.CylinderGeometry(11.5, 12.2, 0.6, 28),
        createToonMaterial(0x182b2d)
      );
      ground.position.y = -0.3;
      this.arenaGroup.add(ground);

      const clearing = new THREE.Mesh(
        new THREE.CylinderGeometry(6.8, 7.2, 0.08, 20),
        createToonMaterial(0x213837)
      );
      clearing.position.y = 0.01;
      this.arenaGroup.add(clearing);

      // Gnarled dark-bark trees around perimeter
      const barkMat = createToonMaterial(0x261d1c);
      const mossMat = createToonMaterial(0x214a3b);
      const treeCoords: Array<[number, number, number]> = [
        [-6.5, -4.5, 1.15],
        [-3.2, -5.6, 1.3],
        [0.4, -5.8, 1.05],
        [4.1, -5.3, 1.25],
        [6.8, -4.0, 1.1],
        [-7.2, 1.2, 0.95],
        [7.4, 1.5, 1.0],
      ];
      for (const [tx, tz, scale] of treeCoords) {
        const tree = new THREE.Group();
        tree.position.set(tx, 0, tz);
        tree.scale.setScalar(scale);

        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 2.8, 6), barkMat);
        trunk.position.y = 1.4;
        trunk.rotation.z = (tx < 0 ? 1 : -1) * 0.08;
        tree.add(trunk);

        const bough = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.4, 5), barkMat);
        bough.position.set(tx < 0 ? 0.55 : -0.55, 2.1, 0.1);
        bough.rotation.z = (tx < 0 ? -1 : 1) * 0.7;
        tree.add(bough);

        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), mossMat);
        canopy.position.y = 3.1;
        tree.add(canopy);

        this.arenaGroup.add(tree);
      }

      // Mossy boulders & glowing spore mushrooms
      const rockMat = createStylizedStandardMaterial(0x314045, { roughness: 0.9 });
      const sporeMat = createStylizedStandardMaterial(0x4effa1, {
        emissive: 0x2de07d,
        emissiveIntensity: 1.3,
      });
      const boulders: Array<[number, number, number]> = [
        [-5.2, -2.5, 0.7],
        [5.4, -2.4, 0.85],
        [-1.2, -4.2, 0.55],
        [2.3, -4.1, 0.65],
      ];
      for (const [bx, bz, s] of boulders) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat);
        rock.position.set(bx, s * 0.45, bz);
        rock.scale.set(1.25, 0.75, 1.0);
        this.arenaGroup.add(rock);

        const mushroom = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 5), sporeMat);
        mushroom.position.set(bx + 0.35, 0.16, bz + 0.35);
        this.arenaGroup.add(mushroom);
      }
    } else if (biomeId === 'ancient_ruins') {
      // Carved slate stone arena
      const ground = new THREE.Mesh(
        new THREE.CylinderGeometry(11.5, 12.2, 0.6, 28),
        createToonMaterial(0x1c1933)
      );
      ground.position.y = -0.3;
      this.arenaGroup.add(ground);

      const stoneSlab = new THREE.Mesh(
        new THREE.CylinderGeometry(6.8, 7.0, 0.12, 8),
        createStylizedStandardMaterial(0x2d294d, { roughness: 0.82 })
      );
      stoneSlab.position.y = 0.02;
      this.arenaGroup.add(stoneSlab);

      // Glowing arcane rune circle on floor
      const runeMat = new THREE.MeshBasicMaterial({
        color: 0x9b6eff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
      });
      const outerRing = new THREE.Mesh(new THREE.RingGeometry(3.1, 3.3, 32), runeMat);
      outerRing.rotation.x = -Math.PI / 2;
      outerRing.position.y = 0.09;
      this.arenaGroup.add(outerRing);

      const innerRing = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.85, 6), runeMat);
      innerRing.rotation.x = -Math.PI / 2;
      innerRing.position.y = 0.09;
      this.arenaGroup.add(innerRing);

      // Broken fluted stone pillars
      const pillarMat = createStylizedStandardMaterial(0x47436e, { roughness: 0.75 });
      const glowCrystalMat = createStylizedStandardMaterial(0x70d8ff, {
        emissive: 0x4cc4ff,
        emissiveIntensity: 1.4,
      });
      const pillars: Array<[number, number, number]> = [
        [-5.8, -3.5, 3.2],
        [-2.8, -5.2, 2.2],
        [2.6, -5.2, 3.6],
        [5.9, -3.4, 2.5],
        [-6.4, 1.4, 1.7],
        [6.4, 1.6, 1.9],
      ];
      for (const [px, pz, h] of pillars) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, h, 8), pillarMat);
        col.position.set(px, h / 2, pz);
        this.arenaGroup.add(col);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.24, 1.05), pillarMat);
        cap.position.set(px, 0.12, pz);
        this.arenaGroup.add(cap);

        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), glowCrystalMat);
        crystal.position.set(px, h + 0.42, pz);
        this.arenaGroup.add(crystal);
      }
    } else {
      // Underground Mine: obsidian floor, timber beams, glowing amber crystal veins, mine cart rails
      const ground = new THREE.Mesh(
        new THREE.CylinderGeometry(11.5, 12.2, 0.6, 28),
        createToonMaterial(0x1f1721)
      );
      ground.position.y = -0.3;
      this.arenaGroup.add(ground);

      const floorPad = new THREE.Mesh(
        new THREE.BoxGeometry(13.5, 0.12, 8.8),
        createStylizedStandardMaterial(0x2b222b, { roughness: 0.88 })
      );
      floorPad.position.y = 0.02;
      this.arenaGroup.add(floorPad);

      // Mine cart rails across rear
      const railMat = createStylizedStandardMaterial(0x7d8494, { metalness: 0.78, roughness: 0.35 });
      const tieMat = createToonMaterial(0x472d1b);
      for (const rz of [-4.0, -3.35]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(14, 0.08, 0.08), railMat);
        rail.position.set(0, 0.1, rz);
        this.arenaGroup.add(rail);
      }
      for (let rx = -6; rx <= 6; rx += 1.0) {
        const tie = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 0.95), tieMat);
        tie.position.set(rx, 0.08, -3.68);
        this.arenaGroup.add(tie);
      }

      // Timber support arches
      const timberMat = createToonMaterial(0x523420);
      for (const bx of [-5.8, 0, 5.8]) {
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.8, 0.32), timberMat);
          post.position.set(bx + side * 0.9, 1.9, -4.8);
          this.arenaGroup.add(post);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.32, 0.36), timberMat);
        beam.position.set(bx, 3.7, -4.8);
        this.arenaGroup.add(beam);
      }

      // Glowing amber / ember crystal veins
      const rockWallMat = createStylizedStandardMaterial(0x2d2433, { roughness: 0.9 });
      const crystalMat = createStylizedStandardMaterial(0xff8c2b, {
        emissive: 0xff5500,
        emissiveIntensity: 1.45,
      });
      const veinCoords: Array<[number, number, number]> = [
        [-6.6, -2.2, 0.9],
        [-3.4, -5.2, 1.15],
        [3.5, -5.1, 1.05],
        [6.7, -2.0, 0.95],
      ];
      for (const [vx, vz, s] of veinCoords) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockWallMat);
        rock.position.set(vx, s * 0.55, vz);
        this.arenaGroup.add(rock);

        for (let c = 0; c < 3; c++) {
          const shard = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.72, 5), crystalMat);
          shard.position.set(vx + (c - 1) * 0.25, s * 0.75 + 0.2, vz + 0.25);
          shard.rotation.z = (c - 1) * 0.35;
          shard.rotation.x = 0.25;
          this.arenaGroup.add(shard);
        }
      }
    }
  }

  private getSlotPosition(isPlayer: boolean, slotIndex: number, totalCount: number): THREE.Vector3 {
    const zSpread = totalCount <= 1 ? 0 : (slotIndex - (totalCount - 1) / 2) * 1.95;
    const xBase = isPlayer ? -3.15 : 3.15;
    const xStagger = (slotIndex % 2 === 0 ? -0.45 : 0.45) * (isPlayer ? 1 : -1);
    return new THREE.Vector3(xBase + xStagger, 0, zSpread);
  }

  public syncUnits(heroes: CombatUnit[], enemies: CombatUnit[]): void {
    const heroIds = new Set(heroes.map((h) => h.id));
    const enemyIds = new Set(enemies.map((e) => e.id));

    for (const [id, rig] of this.heroRigs.entries()) {
      if (!heroIds.has(id)) {
        this.unitsGroup.remove(rig);
        disposeObject3D(rig);
        this.heroRigs.delete(id);
        this.rigBasePositions.delete(id);
      }
    }
    for (const [id, rig] of this.enemyRigs.entries()) {
      if (!enemyIds.has(id)) {
        this.unitsGroup.remove(rig);
        disposeObject3D(rig);
        this.enemyRigs.delete(id);
        this.rigBasePositions.delete(id);
      }
    }

    heroes.forEach((hero, idx) => {
      const existing = this.heroRigs.get(hero.id);
      const nextClass = hero.classId ?? 'vanguard';
      const nextSig = computeEquipmentSignature(hero.equipment);

      let rig: THREE.Group;
      if (!existing || existing.userData.classId !== nextClass) {
        if (existing) {
          this.unitsGroup.remove(existing);
          disposeObject3D(existing);
          this.equipmentSwapCount += 1;
        }
        rig = createHeroRig(hero);
        this.heroRigs.set(hero.id, rig);
        this.unitsGroup.add(rig);
      } else {
        rig = existing;
        if (rig.userData.gearSignature !== nextSig) {
          equipModularGear(rig, hero.equipment);
          this.equipmentSwapCount += 1;
        }
      }

      const pos = this.getSlotPosition(true, idx, heroes.length);
      this.rigBasePositions.set(hero.id, pos);
      if (!this.activeZoom || this.activeZoom.actorId !== hero.id) {
        rig.position.copy(pos);
      }
      rig.rotation.y = Math.PI * 0.44;
    });

    enemies.forEach((enemy, idx) => {
      const existing = this.enemyRigs.get(enemy.id);
      const nextArch = enemy.enemyArchetypeId ?? 'thorn_stalker';

      let rig: THREE.Group;
      if (!existing || existing.userData.enemyArchetypeId !== nextArch) {
        if (existing) {
          this.unitsGroup.remove(existing);
          disposeObject3D(existing);
        }
        rig = createEnemyRig(enemy);
        this.enemyRigs.set(enemy.id, rig);
        this.unitsGroup.add(rig);
      } else {
        rig = existing;
      }

      const pos = this.getSlotPosition(false, idx, enemies.length);
      this.rigBasePositions.set(enemy.id, pos);
      if (!this.activeZoom || this.activeZoom.actorId !== enemy.id) {
        rig.position.copy(pos);
      }
      rig.rotation.y = -Math.PI * 0.44;
    });
  }

  public triggerSkill(trigger: {
    seq: number;
    actorId: string;
    targetId?: string;
    kind: SkillBurstKind;
  }): void {
    if (trigger.seq === this.lastHandledSeq) return;
    this.lastHandledSeq = trigger.seq;

    const actorPos =
      this.rigBasePositions.get(trigger.actorId) ?? new THREE.Vector3(-2.5, 0, 0);
    const targetPos = trigger.targetId
      ? this.rigBasePositions.get(trigger.targetId) ?? new THREE.Vector3(2.5, 0, 0)
      : actorPos.clone();

    const focus = actorPos.clone().lerp(targetPos, trigger.targetId ? 0.55 : 0);
    focus.y += 1.05;

    const zoomCamPos = new THREE.Vector3(
      focus.x * 0.72,
      4.2,
      focus.z + 6.4
    );

    this.activeZoom = {
      elapsed: 0,
      actorId: trigger.actorId,
      targetId: trigger.targetId,
      kind: trigger.kind,
      burstFired: false,
      zoomCamPos,
      zoomLookAt: focus,
    };
  }

  public handleClick(ndcX: number, ndcY: number): string | null {
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, this.camera);
    const allRigs = [
      ...Array.from(this.enemyRigs.values()),
      ...Array.from(this.heroRigs.values()),
    ];
    const hits = this.raycaster.intersectObjects(allRigs, true);
    for (const hit of hits) {
      let cur: THREE.Object3D | null = hit.object;
      while (cur) {
        if (typeof cur.userData?.unitId === 'string') {
          return cur.userData.unitId;
        }
        cur = cur.parent;
      }
    }
    return null;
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

  public getEnemyRigCount(): number {
    return this.enemyRigs.size;
  }

  public update(
    dt: number,
    elapsed: number,
    heroes: CombatUnit[],
    enemies: CombatUnit[],
    activeUnitId?: string
  ): void {
    // Update idle/turn/shield visuals on all units
    heroes.forEach((hero, idx) => {
      const rig = this.heroRigs.get(hero.id);
      if (rig) {
        updateUnitRigVisualState(rig, hero, hero.id === activeUnitId, elapsed, idx * 1.1);
      }
    });
    enemies.forEach((enemy, idx) => {
      const rig = this.enemyRigs.get(enemy.id);
      if (rig) {
        updateUnitRigVisualState(rig, enemy, enemy.id === activeUnitId, elapsed, idx * 1.7 + 0.5);
      }
    });

    // Dynamic Skill Zoom (~350ms in, 250ms hold, ~350ms out)
    if (this.activeZoom) {
      const z = this.activeZoom;
      z.elapsed += dt;
      const tMs = z.elapsed * 1000;

      const actorRig = this.heroRigs.get(z.actorId) ?? this.enemyRigs.get(z.actorId);
      const baseActorPos = this.rigBasePositions.get(z.actorId);

      if (tMs < 350) {
        const p = THREE.MathUtils.smoothstep(tMs / 350, 0, 1);
        this.camera.position.lerpVectors(BASE_CAM_POS, z.zoomCamPos, p);
        this.currentLookAt.lerpVectors(BASE_CAM_LOOK, z.zoomLookAt, p);
        if (actorRig && baseActorPos) {
          const dir = actorRig.userData.isPlayer ? 0.65 : -0.65;
          actorRig.position.x = baseActorPos.x + dir * p;
        }
      } else if (tMs < 600) {
        this.camera.position.copy(z.zoomCamPos);
        this.currentLookAt.copy(z.zoomLookAt);
        if (!z.burstFired) {
          z.burstFired = true;
          const burstTarget =
            (z.targetId ? this.rigBasePositions.get(z.targetId) : undefined) ??
            baseActorPos ??
            new THREE.Vector3(0, 0, 0);
          this.bursts.triggerBurst(burstTarget, z.kind);
        }
      } else if (tMs < 950) {
        const p = THREE.MathUtils.smoothstep((tMs - 600) / 350, 0, 1);
        this.camera.position.lerpVectors(z.zoomCamPos, BASE_CAM_POS, p);
        this.currentLookAt.lerpVectors(z.zoomLookAt, BASE_CAM_LOOK, p);
        if (actorRig && baseActorPos) {
          const dir = actorRig.userData.isPlayer ? 0.65 : -0.65;
          actorRig.position.x = baseActorPos.x + dir * (1 - p);
        }
      } else {
        this.camera.position.copy(BASE_CAM_POS);
        this.currentLookAt.copy(BASE_CAM_LOOK);
        if (actorRig && baseActorPos) {
          actorRig.position.copy(baseActorPos);
        }
        this.activeZoom = null;
      }

      this.camera.lookAt(this.currentLookAt);
    } else {
      this.camera.position.copy(BASE_CAM_POS);
      this.camera.lookAt(BASE_CAM_LOOK);
    }

    this.particles.update(dt, elapsed);
    this.bursts.update(dt);
  }

  public resize(width: number, height: number): void {
    if (height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    this.lighting.dispose();
    this.particles.dispose();
    this.bursts.dispose();
    disposeObject3D(this.arenaGroup);
    disposeObject3D(this.unitsGroup);
    this.heroRigs.clear();
    this.enemyRigs.clear();
  }
}
