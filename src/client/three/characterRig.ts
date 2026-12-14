import * as THREE from 'three';
import type {
  CombatUnit,
  EquipmentItem,
  EquipmentSlot,
  MainClassId,
} from '../../shared/types.js';
import {
  createOutlineShell,
  createStylizedStandardMaterial,
  createToonMaterial,
  disposeObject3D,
} from './materials.js';

export interface HeroEquipmentSnapshot {
  heroId: string;
  weaponKey: string;
  helmetKey: string;
  cloakKey: string;
}

export function computeEquipmentSignature(equipment: Record<EquipmentSlot, EquipmentItem>): string {
  const parts: string[] = [];
  for (const slot of ['weapon', 'helmet', 'cloak'] as const) {
    const item = equipment[slot];
    if (!item) {
      parts.push(`${slot}:none`);
    } else {
      parts.push(`${slot}:${item.id}:${item.visualKey}:${item.upgradeLevel}:${item.runeId ?? ''}`);
    }
  }
  return parts.join('|');
}

function getRuneColor(runeId?: string): number {
  switch (runeId) {
    case 'rune_ember_might':
      return 0xff5a2a;
    case 'rune_quickstep':
      return 0x2de09d;
    case 'rune_arcane_well':
      return 0x8f6bff;
    case 'rune_iron_ward':
      return 0xffd15c;
    default:
      return 0x6ce5ff;
  }
}

function getUpgradeAccentColor(upgradeLevel: number): number {
  if (upgradeLevel >= 3) return 0xff6b2b;
  if (upgradeLevel === 2) return 0xffd24c;
  return 0xffaa44;
}

function addUpgradeAndRuneAccents(
  container: THREE.Group,
  item: EquipmentItem,
  anchor: [number, number, number],
  scale = 1
): void {
  if (item.upgradeLevel > 0) {
    const accentColor = getUpgradeAccentColor(item.upgradeLevel);
    const ringGeo = new THREE.TorusGeometry(0.11 * scale, 0.018 * scale, 6, 12);
    const ringMat = createStylizedStandardMaterial(accentColor, {
      emissive: accentColor,
      emissiveIntensity: 0.75 + Math.min(item.upgradeLevel, 3) * 0.35,
      roughness: 0.25,
      metalness: 0.8,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(anchor[0], anchor[1], anchor[2]);
    ring.rotation.x = Math.PI / 2;
    container.add(ring);
  }

  if (item.runeId) {
    const runeColor = getRuneColor(item.runeId);
    const gemGeo = new THREE.OctahedronGeometry(0.075 * scale, 0);
    const gemMat = createStylizedStandardMaterial(runeColor, {
      emissive: runeColor,
      emissiveIntensity: 1.4,
      roughness: 0.15,
      metalness: 0.4,
    });
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.set(anchor[0], anchor[1] + 0.06 * scale, anchor[2] + 0.07 * scale);
    gem.userData.isRuneCrystal = true;
    container.add(gem);
  }
}

function buildWeaponMesh(item: EquipmentItem): THREE.Group {
  const group = new THREE.Group();
  const key = item.visualKey;
  const upgradeGlow = item.upgradeLevel > 0 ? 0.22 * Math.min(item.upgradeLevel, 3) : 0;

  if (key === 'sword_iron' || key === 'sword_runic' || key === 'greatsword_ember') {
    const isGreat = key === 'greatsword_ember';
    const isRunic = key === 'sword_runic';
    const bladeLen = isGreat ? 1.35 : isRunic ? 1.05 : 0.92;
    const bladeWidth = isGreat ? 0.17 : isRunic ? 0.12 : 0.095;

    const bladeColor = isGreat ? 0x3b2c35 : isRunic ? 0x99c2ff : 0xb9c3d4;
    const emissiveColor = isGreat ? 0xff5a1f : isRunic ? 0x39b8ff : 0xff9e44;

    // Hilt
    const hilt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.036, 0.26, 6),
      createStylizedStandardMaterial(0x4b2f24, { roughness: 0.8 })
    );
    hilt.position.y = 0.06;
    group.add(hilt);

    // Crossguard
    const guardMat = createStylizedStandardMaterial(isGreat ? 0x2c2228 : 0xd6a64f, {
      metalness: 0.7,
      roughness: 0.3,
      emissive: isGreat ? 0xff4511 : 0x000000,
      emissiveIntensity: isGreat ? 0.5 : 0,
    });
    const guard = new THREE.Mesh(
      new THREE.BoxGeometry(isGreat ? 0.42 : 0.3, 0.065, 0.09),
      guardMat
    );
    guard.position.y = 0.2;
    group.add(guard);

    // Blade
    const bladeMat = createStylizedStandardMaterial(bladeColor, {
      metalness: 0.78,
      roughness: 0.25,
      emissive: emissiveColor,
      emissiveIntensity: isGreat ? 0.8 + upgradeGlow : isRunic ? 0.55 + upgradeGlow : upgradeGlow,
    });
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(bladeWidth, bladeLen, 0.035),
      bladeMat
    );
    blade.position.y = 0.2 + bladeLen / 2;
    group.add(blade);

    // Tip
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(bladeWidth * 0.68, 0.18, 4),
      bladeMat
    );
    tip.position.y = 0.2 + bladeLen + 0.09;
    tip.rotation.y = Math.PI / 4;
    group.add(tip);

    if (isGreat || isRunic) {
      const coreColor = isGreat ? 0xff8c2b : 0x56e0ff;
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(bladeWidth * 0.32, bladeLen * 0.78, 0.048),
        createStylizedStandardMaterial(coreColor, {
          emissive: coreColor,
          emissiveIntensity: 1.4,
        })
      );
      core.position.y = 0.2 + bladeLen * 0.46;
      group.add(core);
    }

    addUpgradeAndRuneAccents(group, item, [0, 0.22, 0], isGreat ? 1.15 : 0.9);
  } else if (key === 'staff_oak' || key === 'staff_crystal') {
    const isCrystal = key === 'staff_crystal';
    const shaftMat = createToonMaterial(isCrystal ? 0x3b2c5e : 0x5c3a21);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.55, 7), shaftMat);
    shaft.position.y = 0.58;
    group.add(shaft);

    const orbColor = isCrystal ? 0x9b6dff : 0xff9f40;
    const headMat = createStylizedStandardMaterial(orbColor, {
      emissive: orbColor,
      emissiveIntensity: isCrystal ? 1.4 : 0.95 + upgradeGlow,
      roughness: 0.2,
      metalness: 0.3,
    });

    if (isCrystal) {
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), headMat);
      crystal.position.y = 1.46;
      group.add(crystal);

      const prongMat = createStylizedStandardMaterial(0xcab6ff, { metalness: 0.65, roughness: 0.3 });
      for (const side of [-1, 1]) {
        const prong = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.26, 4), prongMat);
        prong.position.set(side * 0.13, 1.38, 0);
        prong.rotation.z = side * -0.35;
        group.add(prong);
      }
    } else {
      const orb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), headMat);
      orb.position.y = 1.42;
      group.add(orb);

      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.11, 0.024, 5, 10),
        createStylizedStandardMaterial(0x7c532e, { roughness: 0.85 })
      );
      collar.position.y = 1.32;
      collar.rotation.x = Math.PI / 2;
      group.add(collar);
    }

    addUpgradeAndRuneAccents(group, item, [0, 1.24, 0], 1.0);
  } else if (key === 'daggers_steel' || key === 'daggers_venom') {
    const isVenom = key === 'daggers_venom';
    const bladeColor = isVenom ? 0x45d66b : 0xc4cedc;
    const emissiveColor = isVenom ? 0x2aff6a : 0xffaa44;

    const buildSingleDirk = (offsetX: number, rotZ: number): THREE.Group => {
      const d = new THREE.Group();
      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.028, 0.18, 6),
        createStylizedStandardMaterial(0x2a2433, { roughness: 0.85 })
      );
      d.add(grip);

      const guard = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.04, 0.06),
        createStylizedStandardMaterial(isVenom ? 0x264b32 : 0x8f9aa8, { metalness: 0.7 })
      );
      guard.position.y = 0.1;
      d.add(guard);

      const blade = new THREE.Mesh(
        new THREE.ConeGeometry(0.058, 0.48, 4),
        createStylizedStandardMaterial(bladeColor, {
          metalness: isVenom ? 0.45 : 0.82,
          roughness: 0.22,
          emissive: emissiveColor,
          emissiveIntensity: isVenom ? 0.95 + upgradeGlow : upgradeGlow,
        })
      );
      blade.position.y = 0.35;
      d.add(blade);

      d.position.set(offsetX, 0.05, 0);
      d.rotation.z = rotZ;
      return d;
    };

    group.add(buildSingleDirk(0, 0));
    group.add(buildSingleDirk(-0.08, 0.48));
    addUpgradeAndRuneAccents(group, item, [0, 0.12, 0], 0.8);
  } else if (key === 'mace_brass' || key === 'mace_radiant') {
    const isRadiant = key === 'mace_radiant';
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.04, 0.98, 7),
      createStylizedStandardMaterial(isRadiant ? 0xded4b4 : 0x61442a, { roughness: 0.55 })
    );
    shaft.position.y = 0.45;
    group.add(shaft);

    const headColor = isRadiant ? 0xffdf6b : 0xc7953c;
    const headMat = createStylizedStandardMaterial(headColor, {
      metalness: 0.78,
      roughness: 0.24,
      emissive: isRadiant ? 0xffc640 : 0xff9e44,
      emissiveIntensity: isRadiant ? 0.85 + upgradeGlow : upgradeGlow,
    });
    const headCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), headMat);
    headCore.position.y = 0.98;
    group.add(headCore);

    if (isRadiant) {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.022, 6, 14),
        createStylizedStandardMaterial(0xfff099, {
          emissive: 0xffd04a,
          emissiveIntensity: 1.3,
        })
      );
      halo.position.y = 0.98;
      group.add(halo);
    } else {
      for (let i = 0; i < 4; i++) {
        const flange = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.04), headMat);
        flange.position.y = 0.98;
        flange.rotation.y = (i * Math.PI) / 4;
        group.add(flange);
      }
    }

    addUpgradeAndRuneAccents(group, item, [0, 0.8, 0], 0.95);
  } else {
    // Fallback generic weapon
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.85, 0.04),
      createStylizedStandardMaterial(0xb0bccb, { metalness: 0.7, emissive: 0xff9e44, emissiveIntensity: upgradeGlow })
    );
    blade.position.y = 0.45;
    group.add(blade);
    addUpgradeAndRuneAccents(group, item, [0, 0.15, 0], 0.85);
  }

  // Tilt weapon forward naturally in hand
  group.rotation.x = Math.PI * 0.34;
  return group;
}

function buildHelmetMesh(item: EquipmentItem): THREE.Group {
  const group = new THREE.Group();
  const key = item.visualKey;
  const upgradeGlow = item.upgradeLevel > 0 ? 0.2 * Math.min(item.upgradeLevel, 3) : 0;

  if (key === 'helm_iron' || key === 'helm_ember') {
    const isEmber = key === 'helm_ember';
    const armorMat = createStylizedStandardMaterial(isEmber ? 0x3b2a33 : 0x8f9ab0, {
      metalness: 0.72,
      roughness: 0.32,
      emissive: isEmber ? 0xff541f : 0xffa64d,
      emissiveIntensity: isEmber ? 0.35 + upgradeGlow : upgradeGlow,
    });

    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.36, 8), armorMat);
    dome.position.y = 0.04;
    group.add(dome);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.07, 0.14),
      createStylizedStandardMaterial(isEmber ? 0xff7c2e : 0x1e2536, {
        emissive: isEmber ? 0xff621a : 0x000000,
        emissiveIntensity: isEmber ? 1.2 : 0,
      })
    );
    visor.position.set(0, 0.02, 0.21);
    group.add(visor);

    const crest = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.18, 0.34),
      createStylizedStandardMaterial(isEmber ? 0xff7029 : 0xc9423a, {
        emissive: isEmber ? 0xff5a1a : 0x000000,
        emissiveIntensity: isEmber ? 0.9 : 0,
      })
    );
    crest.position.set(0, 0.26, -0.02);
    group.add(crest);

    if (isEmber) {
      for (const side of [-1, 1]) {
        const horn = new THREE.Mesh(
          new THREE.ConeGeometry(0.055, 0.26, 5),
          createStylizedStandardMaterial(0xff9a44, { emissive: 0xff5a1a, emissiveIntensity: 0.65 })
        );
        horn.position.set(side * 0.24, 0.22, 0.02);
        horn.rotation.z = side * -0.55;
        group.add(horn);
      }
    }

    addUpgradeAndRuneAccents(group, item, [0, 0.23, 0.12], 0.78);
  } else if (key === 'hat_arcane') {
    const hatMat = createToonMaterial(0x3a2a6b, {
      emissive: 0x452894,
      emissiveIntensity: 0.2 + upgradeGlow,
    });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 10), hatMat);
    brim.position.y = 0.06;
    group.add(brim);

    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.25, 0.07, 9),
      createStylizedStandardMaterial(0xf5b947, { metalness: 0.6, roughness: 0.3, emissive: 0xffa833, emissiveIntensity: 0.35 })
    );
    band.position.y = 0.11;
    group.add(band);

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.56, 8), hatMat);
    cone.position.set(0, 0.38, -0.03);
    cone.rotation.x = -0.18;
    group.add(cone);

    addUpgradeAndRuneAccents(group, item, [0, 0.16, 0.2], 0.75);
  } else if (key === 'hood_shadow') {
    const hoodMat = createToonMaterial(0x1f1c2e, {
      emissive: 0x38245c,
      emissiveIntensity: 0.18 + upgradeGlow,
    });
    const cowl = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.42, 7), hoodMat);
    cowl.position.set(0, 0.1, -0.04);
    cowl.rotation.x = -0.25;
    group.add(cowl);

    const mask = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.2, 0.16, 7),
      createToonMaterial(0x110f1a)
    );
    mask.position.set(0, -0.06, 0.04);
    group.add(mask);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.025, 0.04),
        createStylizedStandardMaterial(0x52ffb8, { emissive: 0x39ff9c, emissiveIntensity: 1.5 })
      );
      eye.position.set(side * 0.08, 0.04, 0.21);
      group.add(eye);
    }

    addUpgradeAndRuneAccents(group, item, [0, 0.22, 0.14], 0.72);
  } else if (key === 'crown_radiant') {
    const goldMat = createStylizedStandardMaterial(0xf7cc52, {
      metalness: 0.8,
      roughness: 0.22,
      emissive: 0xffb840,
      emissiveIntensity: 0.5 + upgradeGlow,
    });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.22, 0.1, 10, 1, true), goldMat);
    ring.material.side = THREE.DoubleSide;
    ring.position.y = 0.12;
    group.add(ring);

    for (let i = 0; i < 5; i++) {
      const angle = ((i - 2) / 5) * Math.PI * 1.1;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 4), goldMat);
      spike.position.set(Math.sin(angle) * 0.22, 0.22, Math.cos(angle) * 0.22);
      group.add(spike);
    }

    addUpgradeAndRuneAccents(group, item, [0, 0.16, 0.21], 0.75);
  } else {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
      createToonMaterial(0x7c869c)
    );
    cap.position.y = 0.04;
    group.add(cap);
    addUpgradeAndRuneAccents(group, item, [0, 0.2, 0.16], 0.75);
  }

  return group;
}

function buildCloakMesh(item: EquipmentItem): THREE.Group {
  const group = new THREE.Group();
  const key = item.visualKey;
  const upgradeGlow = item.upgradeLevel > 0 ? 0.2 * Math.min(item.upgradeLevel, 3) : 0;

  let mainColor = 0x6b4428;
  let trimColor = 0xc2935b;
  let emissiveColor = 0x000000;
  let emissiveStrength = upgradeGlow;

  if (key === 'cloak_ember') {
    mainColor = 0x7c2020;
    trimColor = 0xff8a30;
    emissiveColor = 0xff4c14;
    emissiveStrength = 0.45 + upgradeGlow;
  } else if (key === 'cloak_astral') {
    mainColor = 0x2c2869;
    trimColor = 0x8d7dff;
    emissiveColor = 0x5c42ff;
    emissiveStrength = 0.35 + upgradeGlow;
  } else if (key === 'cloak_void') {
    mainColor = 0x191426;
    trimColor = 0x54d9a6;
    emissiveColor = 0x3b1f6e;
    emissiveStrength = 0.3 + upgradeGlow;
  } else if (key === 'cloak_banner') {
    mainColor = 0xd8d3c8;
    trimColor = 0xf2c14e;
    emissiveColor = 0xffd066;
    emissiveStrength = 0.25 + upgradeGlow;
  }

  const capeMat = createToonMaterial(mainColor, {
    emissive: emissiveColor,
    emissiveIntensity: emissiveStrength,
    side: THREE.DoubleSide,
  });

  // Main cape body flared backward
  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.92, 0.06), capeMat);
  cape.position.set(0, -0.44, -0.1);
  cape.rotation.x = 0.24;
  group.add(cape);

  // Shoulder mantle collar
  const mantle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.42, 0.16, 8),
    createStylizedStandardMaterial(trimColor, {
      metalness: 0.4,
      roughness: 0.45,
      emissive: emissiveColor,
      emissiveIntensity: emissiveStrength * 0.8,
    })
  );
  mantle.position.set(0, 0.02, 0.02);
  group.add(mantle);

  // Optional hem or twin tails for void/astral
  if (key === 'cloak_void' || key === 'cloak_astral') {
    for (const side of [-1, 1]) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.45, 4), capeMat);
      tail.position.set(side * 0.2, -0.96, -0.2);
      tail.rotation.x = Math.PI + 0.24;
      group.add(tail);
    }
  } else if (key === 'cloak_banner') {
    const emblem = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.44, 0.08),
      createStylizedStandardMaterial(trimColor, { emissive: 0xffc640, emissiveIntensity: 0.45 })
    );
    emblem.position.set(0, -0.42, -0.12);
    emblem.rotation.x = 0.24;
    group.add(emblem);
  }

  addUpgradeAndRuneAccents(group, item, [0, 0.06, -0.18], 0.85);
  return group;
}

export function equipModularGear(
  rig: THREE.Group,
  equipment: Record<EquipmentSlot, EquipmentItem>
): void {
  const weaponSocket = rig.getObjectByName('weaponSocket') as THREE.Group | undefined;
  const helmetSocket = rig.getObjectByName('helmetSocket') as THREE.Group | undefined;
  const cloakSocket = rig.getObjectByName('cloakSocket') as THREE.Group | undefined;

  const clearSocket = (socket?: THREE.Group) => {
    if (!socket) return;
    while (socket.children.length > 0) {
      const child = socket.children[0];
      socket.remove(child);
      disposeObject3D(child);
    }
  };

  clearSocket(weaponSocket);
  clearSocket(helmetSocket);
  clearSocket(cloakSocket);

  if (weaponSocket && equipment.weapon) {
    weaponSocket.add(buildWeaponMesh(equipment.weapon));
  }
  if (helmetSocket && equipment.helmet) {
    helmetSocket.add(buildHelmetMesh(equipment.helmet));
  }
  if (cloakSocket && equipment.cloak) {
    cloakSocket.add(buildCloakMesh(equipment.cloak));
  }

  rig.userData.weaponKey = equipment.weapon?.visualKey ?? 'none';
  rig.userData.helmetKey = equipment.helmet?.visualKey ?? 'none';
  rig.userData.cloakKey = equipment.cloak?.visualKey ?? 'none';
  rig.userData.gearSignature = computeEquipmentSignature(equipment);
}

function createTurnAndShieldRings(radius = 0.58): { turnRing: THREE.Mesh; shieldRing: THREE.Mesh } {
  const turnRing = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.1, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffc857,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
    })
  );
  turnRing.rotation.x = -Math.PI / 2;
  turnRing.position.y = 0.03;
  turnRing.name = 'turnRing';

  const shieldRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.9, 0.035, 6, 20),
    new THREE.MeshBasicMaterial({
      color: 0x5bd4ff,
      transparent: true,
      opacity: 0.0,
    })
  );
  shieldRing.rotation.x = Math.PI / 2;
  shieldRing.position.y = 0.82;
  shieldRing.name = 'shieldRing';

  return { turnRing, shieldRing };
}

function getHeroPalette(classId: MainClassId): { primary: number; secondary: number; accent: number; skin: number } {
  switch (classId) {
    case 'vanguard':
      return { primary: 0x455878, secondary: 0x9aa9c4, accent: 0xe69c3a, skin: 0xe2b89b };
    case 'arcanist':
      return { primary: 0x3b2c6b, secondary: 0x6749b8, accent: 0x5be3ff, skin: 0xe8c4b0 };
    case 'shadowblade':
      return { primary: 0x222033, secondary: 0x39344f, accent: 0x3cf0a5, skin: 0xd9b098 };
    case 'warden':
      return { primary: 0xd6cfc2, secondary: 0x586b99, accent: 0xf7c548, skin: 0xe8c1a7 };
  }
}

export function createHeroRig(unit: CombatUnit): THREE.Group {
  const classId: MainClassId = unit.classId ?? 'vanguard';
  const palette = getHeroPalette(classId);
  const rig = new THREE.Group();
  rig.name = unit.id;
  rig.userData.unitId = unit.id;
  rig.userData.isPlayer = true;
  rig.userData.classId = classId;

  const bodyRoot = new THREE.Group();
  bodyRoot.name = 'bodyRoot';
  rig.add(bodyRoot);

  // Legs / Base
  const legMat = createToonMaterial(0x1f2230);
  if (classId === 'arcanist' || classId === 'warden') {
    const skirtGeo = new THREE.ConeGeometry(classId === 'arcanist' ? 0.42 : 0.38, 0.72, 8);
    const skirt = new THREE.Mesh(skirtGeo, createToonMaterial(palette.primary));
    skirt.position.y = 0.36;
    bodyRoot.add(skirt);
    bodyRoot.add(createOutlineShell(skirtGeo, 1.05));
    const outlineSkirt = bodyRoot.children[bodyRoot.children.length - 1];
    outlineSkirt.position.copy(skirt.position);
  } else {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.18), legMat);
      leg.position.set(side * 0.14, 0.28, 0);
      bodyRoot.add(leg);
    }
  }

  // Torso
  const torsoWidth = classId === 'vanguard' ? 0.56 : classId === 'shadowblade' ? 0.42 : 0.46;
  const torsoGeo = new THREE.BoxGeometry(torsoWidth, 0.62, 0.32);
  const torso = new THREE.Mesh(torsoGeo, createToonMaterial(palette.primary));
  torso.position.y = 0.9;
  bodyRoot.add(torso);

  const torsoOutline = createOutlineShell(torsoGeo, 1.07);
  torsoOutline.position.copy(torso.position);
  bodyRoot.add(torsoOutline);

  // Class chest emblem / armor details
  const chestTrim = new THREE.Mesh(
    new THREE.BoxGeometry(torsoWidth * 0.55, 0.22, 0.35),
    createStylizedStandardMaterial(palette.accent, {
      metalness: 0.5,
      roughness: 0.3,
      emissive: palette.accent,
      emissiveIntensity: classId === 'arcanist' ? 0.65 : 0.25,
    })
  );
  chestTrim.position.y = 0.98;
  bodyRoot.add(chestTrim);

  // Shoulder pauldrons for Vanguard / Warden
  if (classId === 'vanguard' || classId === 'warden') {
    for (const side of [-1, 1]) {
      const pauldron = new THREE.Mesh(
        new THREE.DodecahedronGeometry(classId === 'vanguard' ? 0.19 : 0.15, 0),
        createStylizedStandardMaterial(palette.secondary, { metalness: 0.65, roughness: 0.3 })
      );
      pauldron.position.set(side * (torsoWidth * 0.62), 1.16, 0);
      bodyRoot.add(pauldron);
    }
  }

  // Arcanist floating arcane halo
  if (classId === 'arcanist') {
    const arcaneHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.38, 0.025, 6, 16),
      createStylizedStandardMaterial(0x63e6ff, {
        emissive: 0x56c7ff,
        emissiveIntensity: 1.2,
      })
    );
    arcaneHalo.position.set(0, 1.1, -0.25);
    arcaneHalo.name = 'arcanistHalo';
    bodyRoot.add(arcaneHalo);
  }

  // Head
  const headGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
  const head = new THREE.Mesh(headGeo, createToonMaterial(palette.skin));
  head.position.y = 1.42;
  bodyRoot.add(head);

  // Arms
  const armMat = createToonMaterial(palette.secondary);
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.14), armMat);
  leftArm.position.set(-torsoWidth * 0.66, 0.9, 0.04);
  leftArm.rotation.z = 0.14;
  bodyRoot.add(leftArm);

  // Vanguard off-hand kite shield
  if (classId === 'vanguard') {
    const buckler = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.58, 0.42),
      createStylizedStandardMaterial(0x607399, { metalness: 0.7, roughness: 0.32 })
    );
    buckler.position.set(-torsoWidth * 0.85, 0.88, 0.16);
    bodyRoot.add(buckler);
    const boss = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.09, 0),
      createStylizedStandardMaterial(0xe69c3a, { metalness: 0.75, emissive: 0xff8c2b, emissiveIntensity: 0.3 })
    );
    boss.position.set(-torsoWidth * 0.91, 0.88, 0.16);
    bodyRoot.add(boss);
  }

  const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.14), armMat);
  rightArm.position.set(torsoWidth * 0.66, 0.9, 0.12);
  rightArm.rotation.x = -0.35;
  bodyRoot.add(rightArm);

  // Modular Equipment Sockets
  const weaponSocket = new THREE.Group();
  weaponSocket.name = 'weaponSocket';
  weaponSocket.position.set(torsoWidth * 0.7, 0.76, 0.24);
  bodyRoot.add(weaponSocket);

  const helmetSocket = new THREE.Group();
  helmetSocket.name = 'helmetSocket';
  helmetSocket.position.set(0, 1.5, 0);
  bodyRoot.add(helmetSocket);

  const cloakSocket = new THREE.Group();
  cloakSocket.name = 'cloakSocket';
  cloakSocket.position.set(0, 1.18, -0.18);
  bodyRoot.add(cloakSocket);

  const { turnRing, shieldRing } = createTurnAndShieldRings(0.58);
  rig.add(turnRing);
  rig.add(shieldRing);

  equipModularGear(rig, unit.equipment);
  return rig;
}

export function createEnemyRig(unit: CombatUnit): THREE.Group {
  const arch = unit.enemyArchetypeId ?? 'thorn_stalker';
  const rig = new THREE.Group();
  rig.name = unit.id;
  rig.userData.unitId = unit.id;
  rig.userData.isPlayer = false;
  rig.userData.enemyArchetypeId = arch;
  rig.userData.isBoss = Boolean(unit.isBoss);

  const bodyRoot = new THREE.Group();
  bodyRoot.name = 'bodyRoot';
  rig.add(bodyRoot);

  const scale = unit.isBoss ? (arch === 'embercore_colossus' ? 1.48 : 1.32) : 1.0;
  bodyRoot.scale.setScalar(scale);

  if (arch === 'thorn_stalker') {
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), createToonMaterial(0x2a4530));
    body.position.set(0, 0.75, 0);
    body.scale.set(1.0, 1.1, 1.3);
    bodyRoot.add(body);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.45, 5), createToonMaterial(0x1f3324));
    head.position.set(0, 1.08, 0.34);
    head.rotation.x = Math.PI / 2.2;
    bodyRoot.add(head);

    const spikeMat = createStylizedStandardMaterial(0x63d668, { emissive: 0x2cb342, emissiveIntensity: 0.4 });
    for (let i = 0; i < 4; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.36, 4), spikeMat);
      spike.position.set(0, 1.12 - i * 0.08, -0.1 - i * 0.14);
      spike.rotation.x = -0.6;
      bodyRoot.add(spike);
    }
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.04, 0.04),
        createStylizedStandardMaterial(0xffe042, { emissive: 0xffd000, emissiveIntensity: 1.5 })
      );
      eye.position.set(side * 0.11, 1.1, 0.46);
      bodyRoot.add(eye);
    }
  } else if (arch === 'mire_witch') {
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 7), createToonMaterial(0x2d243b));
    robe.position.y = 0.62;
    bodyRoot.add(robe);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), createToonMaterial(0x7a967a));
    head.position.y = 1.28;
    bodyRoot.add(head);

    const hatMat = createToonMaterial(0x1e1829);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 8), hatMat);
    brim.position.y = 1.42;
    bodyRoot.add(brim);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 6), hatMat);
    cone.position.y = 1.68;
    cone.rotation.z = 0.14;
    bodyRoot.add(cone);

    const lantern = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      createStylizedStandardMaterial(0x6dff88, { emissive: 0x39ff6a, emissiveIntensity: 1.4 })
    );
    lantern.position.set(0.45, 1.05, 0.22);
    bodyRoot.add(lantern);
  } else if (arch === 'blightwood_treant') {
    const trunkMat = createToonMaterial(0x3b2c20);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 1.45, 7), trunkMat);
    trunk.position.y = 0.78;
    bodyRoot.add(trunk);

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      createStylizedStandardMaterial(0x4eff7a, { emissive: 0x26e85c, emissiveIntensity: 1.5 })
    );
    core.position.set(0, 0.92, 0.3);
    bodyRoot.add(core);

    const canopy = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.58, 0),
      createToonMaterial(0x24472c, { emissive: 0x1b4d27, emissiveIntensity: 0.35 })
    );
    canopy.position.y = 1.62;
    bodyRoot.add(canopy);

    for (const side of [-1, 1]) {
      const bough = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.9, 0.22), trunkMat);
      bough.position.set(side * 0.58, 0.95, 0.1);
      bough.rotation.z = side * -0.35;
      bodyRoot.add(bough);
    }
  } else if (arch === 'rune_wraith') {
    const shroud = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 1.25, 6),
      createToonMaterial(0x282154, { emissive: 0x4535a8, emissiveIntensity: 0.45 })
    );
    shroud.position.y = 0.78;
    bodyRoot.add(shroud);

    const mask = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      createStylizedStandardMaterial(0x9ea8ff, { emissive: 0x6d7cff, emissiveIntensity: 1.1 })
    );
    mask.position.y = 1.45;
    bodyRoot.add(mask);

    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.025, 6, 14),
      createStylizedStandardMaterial(0x61e7ff, { emissive: 0x4ad8ff, emissiveIntensity: 1.3 })
    );
    orbitRing.position.y = 1.05;
    orbitRing.rotation.x = 0.65;
    bodyRoot.add(orbitRing);
  } else if (arch === 'temple_automaton') {
    const stoneMat = createStylizedStandardMaterial(0x5b6273, { roughness: 0.75, metalness: 0.25 });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.82, 0.48), stoneMat);
    torso.position.y = 0.92;
    bodyRoot.add(torso);

    const runeCore = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.24, 0.52),
      createStylizedStandardMaterial(0x70d8ff, { emissive: 0x40c4ff, emissiveIntensity: 1.3 })
    );
    runeCore.position.y = 0.96;
    bodyRoot.add(runeCore);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.34), stoneMat);
    head.position.y = 1.48;
    bodyRoot.add(head);

    for (const side of [-1, 1]) {
      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, 0.28), stoneMat);
      fist.position.set(side * 0.54, 0.72, 0.14);
      bodyRoot.add(fist);
    }
  } else if (arch === 'obsidian_sentinel') {
    const obsMat = createStylizedStandardMaterial(0x1f1b2e, { roughness: 0.35, metalness: 0.65 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.02, 0.52), obsMat);
    body.position.y = 1.0;
    bodyRoot.add(body);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.26, 0),
      createStylizedStandardMaterial(0xd957ff, { emissive: 0xc22bff, emissiveIntensity: 1.5 })
    );
    crystal.position.set(0, 1.05, 0.26);
    bodyRoot.add(crystal);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.45, 4), obsMat);
    head.position.y = 1.72;
    bodyRoot.add(head);

    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.25, 0.08),
      createStylizedStandardMaterial(0x9a4dff, { emissive: 0x7b2cff, emissiveIntensity: 1.1 })
    );
    blade.position.set(0.62, 0.98, 0.25);
    blade.rotation.x = 0.45;
    bodyRoot.add(blade);
  } else if (arch === 'cinder_hound') {
    const coatMat = createToonMaterial(0x3b201b);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.92), coatMat);
    body.position.set(0, 0.55, 0);
    bodyRoot.add(body);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.38), coatMat);
    head.position.set(0, 0.74, 0.52);
    bodyRoot.add(head);

    const ridgeMat = createStylizedStandardMaterial(0xff6b26, { emissive: 0xff4b14, emissiveIntensity: 1.4 });
    for (let i = 0; i < 3; i++) {
      const ridge = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 4), ridgeMat);
      ridge.position.set(0, 0.84, 0.18 - i * 0.26);
      bodyRoot.add(ridge);
    }
    for (const side of [-1, 1]) {
      for (const zOff of [-0.3, 0.3]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.12), coatMat);
        leg.position.set(side * 0.18, 0.22, zOff);
        bodyRoot.add(leg);
      }
    }
  } else if (arch === 'slag_forger') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.95, 7), createToonMaterial(0x3a2a29));
    body.position.y = 0.7;
    bodyRoot.add(body);

    const belly = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.24, 0),
      createStylizedStandardMaterial(0xff842b, { emissive: 0xff5a14, emissiveIntensity: 1.4 })
    );
    belly.position.set(0, 0.68, 0.32);
    bodyRoot.add(belly);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.32), createToonMaterial(0x523c3a));
    head.position.y = 1.3;
    bodyRoot.add(head);

    const hammerHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.28, 0.28),
      createStylizedStandardMaterial(0x706c75, { metalness: 0.75, emissive: 0xff5514, emissiveIntensity: 0.45 })
    );
    hammerHead.position.set(0.55, 0.95, 0.35);
    bodyRoot.add(hammerHead);
  } else {
    // embercore_colossus (Final Boss) or generic fallback
    const armorMat = createStylizedStandardMaterial(0x211820, { roughness: 0.45, metalness: 0.55 });
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), armorMat);
    torso.position.y = 1.05;
    bodyRoot.add(torso);

    const emberCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      createStylizedStandardMaterial(0xff7724, { emissive: 0xff4400, emissiveIntensity: 1.8 })
    );
    emberCore.position.set(0, 1.08, 0.45);
    bodyRoot.add(emberCore);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.4), armorMat);
    head.position.y = 1.72;
    bodyRoot.add(head);

    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.48, 5),
        createStylizedStandardMaterial(0xff9238, { emissive: 0xff5500, emissiveIntensity: 1.2 })
      );
      horn.position.set(side * 0.32, 1.98, 0);
      horn.rotation.z = side * -0.45;
      bodyRoot.add(horn);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.95, 0.28), armorMat);
      arm.position.set(side * 0.74, 0.96, 0.14);
      bodyRoot.add(arm);
    }
  }

  if (unit.isBoss) {
    const bossAura = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.12, 24),
      new THREE.MeshBasicMaterial({
        color: arch === 'blightwood_treant' ? 0x45e870 : arch === 'obsidian_sentinel' ? 0xb34dff : 0xff5a22,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      })
    );
    bossAura.rotation.x = -Math.PI / 2;
    bossAura.position.y = 0.02;
    rig.add(bossAura);
  }

  const { turnRing, shieldRing } = createTurnAndShieldRings(unit.isBoss ? 0.84 : 0.58);
  rig.add(turnRing);
  rig.add(shieldRing);

  return rig;
}

export function updateUnitRigVisualState(
  rig: THREE.Group,
  unit: CombatUnit,
  isActiveTurn: boolean,
  elapsedSec: number,
  phaseOffset: number
): void {
  const bodyRoot = rig.getObjectByName('bodyRoot');
  const turnRing = rig.getObjectByName('turnRing') as THREE.Mesh | undefined;
  const shieldRing = rig.getObjectByName('shieldRing') as THREE.Mesh | undefined;

  if (!unit.alive) {
    if (bodyRoot) {
      bodyRoot.rotation.x = THREE.MathUtils.lerp(bodyRoot.rotation.x, -Math.PI / 2.2, 0.15);
      bodyRoot.position.y = THREE.MathUtils.lerp(bodyRoot.position.y, -0.2, 0.15);
    }
    if (turnRing) {
      (turnRing.material as THREE.MeshBasicMaterial).opacity = 0;
    }
    if (shieldRing) {
      (shieldRing.material as THREE.MeshBasicMaterial).opacity = 0;
    }
    return;
  }

  if (bodyRoot) {
    bodyRoot.rotation.x = THREE.MathUtils.lerp(bodyRoot.rotation.x, 0, 0.18);
    // Subtle idle breathing bob
    bodyRoot.position.y = Math.sin(elapsedSec * 2.4 + phaseOffset) * 0.045;
  }

  const halo = rig.getObjectByName('arcanistHalo');
  if (halo) {
    halo.rotation.z = elapsedSec * 1.1;
  }

  if (turnRing) {
    const mat = turnRing.material as THREE.MeshBasicMaterial;
    if (isActiveTurn) {
      mat.opacity = 0.68 + Math.sin(elapsedSec * 5.2) * 0.25;
      const pulse = 1 + Math.sin(elapsedSec * 5.2) * 0.07;
      turnRing.scale.set(pulse, pulse, 1);
    } else {
      mat.opacity = 0;
    }
  }

  if (shieldRing) {
    const mat = shieldRing.material as THREE.MeshBasicMaterial;
    mat.opacity = unit.shield > 0 ? 0.55 + Math.sin(elapsedSec * 3.0) * 0.18 : 0;
  }
}
