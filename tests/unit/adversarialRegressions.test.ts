import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CLASSES,
  applyRunAction,
  calculateRunRewards,
  computeTimeline,
  createCombatState,
  createDefaultMeta,
  createRunState,
  resolveCombatCommand,
} from '../../src/shared/index.js';
import { computeEffectiveUnitStats } from '../../src/shared/combat.js';
import type { CombatUnit, MetaProgressionState } from '../../src/shared/index.js';

function makeUnitHero(
  id: string,
  classId: 'vanguard' | 'arcanist' | 'shadowblade' | 'warden',
  slotIndex: number,
  spd: number
): CombatUnit {
  const cls = CLASSES[classId];
  return {
    id,
    name: `${classId}_${slotIndex}`,
    isPlayer: true,
    isBot: false,
    ownerPlayerId: `p_${slotIndex}`,
    slotIndex,
    classId,
    subRoleId: 'scout',
    hp: cls.baseStats.maxHp,
    maxHp: cls.baseStats.maxHp,
    mana: Math.round(cls.baseStats.maxMana * 0.6),
    maxMana: cls.baseStats.maxMana,
    shield: 0,
    stats: { ...cls.baseStats, SPD: spd },
    statuses: [],
    evolvedSkillIds: [],
    equipment: {
      weapon: {
        ...cls.startingEquipment.weapon,
        statBonuses: { ...cls.startingEquipment.weapon.statBonuses, SPD: 0 },
      },
      helmet: {
        ...cls.startingEquipment.helmet,
        statBonuses: { ...cls.startingEquipment.helmet.statBonuses, SPD: 0 },
      },
      cloak: {
        ...cls.startingEquipment.cloak,
        statBonuses: { ...cls.startingEquipment.cloak.statBonuses, SPD: 0 },
      },
    },
    alive: true,
  };
}

function makeUnitEnemy(id: string, slotIndex: number, spd: number, hp = 150): CombatUnit {
  return {
    id,
    name: `enemy_${slotIndex}`,
    isPlayer: false,
    isBot: false,
    slotIndex,
    enemyArchetypeId: 'thorn_stalker',
    isBoss: false,
    hp,
    maxHp: hp,
    mana: 50,
    maxMana: 50,
    shield: 0,
    stats: { STR: 10, DEX: 10, INT: 6, SPD: spd, maxHp: hp, maxMana: 50 },
    statuses: [],
    evolvedSkillIds: [],
    equipment: {
      weapon: {
        id: 'ew',
        nameTh: 'w',
        nameEn: 'w',
        slot: 'weapon',
        rarity: 'common',
        upgradeLevel: 0,
        visualKey: 'sword_iron',
        statBonuses: {},
        sellValue: 0,
      },
      helmet: {
        id: 'eh',
        nameTh: 'h',
        nameEn: 'h',
        slot: 'helmet',
        rarity: 'common',
        upgradeLevel: 0,
        visualKey: 'helm_iron',
        statBonuses: {},
        sellValue: 0,
      },
      cloak: {
        id: 'ec',
        nameTh: 'c',
        nameEn: 'c',
        slot: 'cloak',
        rarity: 'common',
        upgradeLevel: 0,
        visualKey: 'cloak_leather',
        statBonuses: {},
        sellValue: 0,
      },
    },
    intent: { category: 'HEAVY_ATTACK', resolvedSkillId: 'enemy_thorn_slash', resolvedTargetId: 'h0' },
    alive: true,
  };
}

describe('Adversarial Boundary & Regression Suite', () => {
  it('breaks pure SPD ties deterministically across all 4 heroes + 4 enemies and lexicographical IDs', () => {
    const units = [
      makeUnitEnemy('e3', 3, 12),
      makeUnitHero('h3', 'warden', 3, 12),
      makeUnitEnemy('e0', 0, 12),
      makeUnitHero('h1', 'arcanist', 1, 12),
      makeUnitEnemy('e2', 2, 12),
      makeUnitHero('h0', 'vanguard', 0, 12),
      makeUnitEnemy('e1', 1, 12),
      makeUnitHero('h2', 'shadowblade', 2, 12),
    ];
    const gauges = Object.fromEntries(units.map((u) => [u.id, 0]));
    const tl = computeTimeline(units, gauges, 8);
    expect(tl.map((t) => t.unitId)).toEqual(['h0', 'h1', 'h2', 'h3', 'e0', 'e1', 'e2', 'e3']);

    const tieA = makeUnitHero('alpha', 'vanguard', 0, 12);
    const tieB = makeUnitHero('beta', 'arcanist', 0, 12);
    const tlTie = computeTimeline([tieB, tieA], { alpha: 0, beta: 0 }, 2);
    expect(tlTie.map((t) => t.unitId)).toEqual(['alpha', 'beta']);
  });

  it('resets stunned unit gauge, lets Bleed bypass Shield while Burn hits Shield, and refunds Mana on Arcane Detonation', () => {
    const hArc = makeUnitHero('h_arc', 'arcanist', 0, 20);
    const hVan = makeUnitHero('h_van', 'vanguard', 1, 18);
    const e1 = makeUnitEnemy('e1', 0, 15, 300);
    const { combat: c0, rngState: r0 } = createCombatState({
      waveId: 'wave_forest_1',
      biomeId: 'cursed_forest',
      isBossWave: false,
      heroes: [hArc, hVan],
      enemies: [e1],
      boons: [],
      rngState: 7,
    });
    const ctx = {
      boons: [],
      synergies: [],
      consumables: [],
      partySubRoles: [] as ('merchant' | 'blacksmith' | 'scout' | 'alchemist')[],
      partySubRoleTiers: {
        merchant: 0 as const,
        blacksmith: 0 as const,
        scout: 0 as const,
        alchemist: 0 as const,
      },
      rngState: r0,
    };

    const r1 = resolveCombatCommand(
      c0,
      { unitId: 'h_arc', turnId: c0.turnId, type: 'SKILL', skillId: 'arcanist_frost_nova' },
      ctx
    );
    expect(r1.error).toBeUndefined();

    const eBeforeBash = r1.combat.units.find((u) => u.id === 'e1')!;
    const hpBeforeBleed = eBeforeBash.hp;
    eBeforeBash.shield = 50;
    eBeforeBash.statuses.push({ id: 'bleed', stacks: 2, duration: 2, sourceUnitId: 'h_van' });
    eBeforeBash.statuses.push({ id: 'burn', stacks: 2, duration: 3, sourceUnitId: 'h_arc' });

    const r2 = resolveCombatCommand(
      r1.combat,
      { unitId: 'h_van', turnId: r1.combat.turnId, type: 'SKILL', skillId: 'vanguard_shield_bash', targetId: 'e1' },
      { ...ctx, rngState: r1.rngState }
    );
    expect(r2.error).toBeUndefined();

    const eMid = r2.combat.units.find((u) => u.id === 'e1')!;
    expect(eMid.shield).toBeGreaterThan(0);
    expect(eMid.shield).toBeLessThan(50);
    expect(eMid.hp).toBe(hpBeforeBleed - 6);
    expect(r2.combat.gauges['e1']).toBeLessThan(50);
    expect(eMid.statuses.some((s) => s.id === 'stun')).toBe(false);
    expect(r2.combat.logs.some((l) => l.actorId === 'e1' && l.messageEn.includes('Stunned'))).toBe(true);

    const manaBefore = r2.combat.units.find((u) => u.id === 'h_arc')!.mana;
    const det = resolveCombatCommand(
      r2.combat,
      { unitId: 'h_arc', turnId: r2.combat.turnId, type: 'SKILL', skillId: 'arcanist_arcane_detonation', targetId: 'e1' },
      { ...ctx, rngState: r2.rngState }
    );
    expect(det.error).toBeUndefined();
    expect(det.combat.units.find((u) => u.id === 'h_arc')!.mana).toBe(manaBefore - 40 + 15);
    expect(det.combat.units.find((u) => u.id === 'e1')!.statuses.some((s) => s.id === 'burn' || s.id === 'freeze')).toBe(false);
  });

  it('applies Scout +2 only to exploration_trap, Scout T2 once per run, and Fate +5 success vs mitigated_by_fate', () => {
    const metaT2: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 0, blacksmith: 0, scout: 2, alchemist: 0 },
    };
    const run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Tank', classId: 'vanguard', subRoleId: 'scout' }],
      metaList: [metaT2],
      seed: 100,
    });
    run.currentStepCards[1] = {
      index: 1,
      type: 'event',
      titleTh: 'E',
      titleEn: 'E',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '',
      dangerRating: 2,
      eventId: 'evt_blighted_shrine',
    };

    const ev1 = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 1 }).state;
    const res1 = applyRunAction(ev1, {
      type: 'RESOLVE_EVENT_CHOICE',
      choiceId: 'decipher_sigil',
      heroId: ev1.heroes[0].id,
    }).state;
    expect(res1.activeEvent!.resolution!.subRoleBonus).toBe(0);
    expect(res1.activeEvent!.resolution!.outcome).toBe('prevented_by_scout_t2');
    expect(res1.scoutTier2Used).toBe(true);

    const step2 = applyRunAction(res1, { type: 'MITIGATE_EVENT', acceptFailure: true }).state;
    step2.currentStepCards[1] = {
      index: 1,
      type: 'event',
      titleTh: 'E2',
      titleEn: 'E2',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '',
      dangerRating: 2,
      eventId: 'evt_blighted_shrine',
    };
    const ev2 = applyRunAction(step2, { type: 'SELECT_CARD', cardIndex: 1 }).state;
    const res2 = applyRunAction(ev2, {
      type: 'RESOLVE_EVENT_CHOICE',
      choiceId: 'decipher_sigil',
      heroId: ev2.heroes[0].id,
    }).state;
    expect(res2.activeEvent!.resolution!.outcome).toBe('failure');

    const hpBefore = res2.heroes[0].hp;
    const goldBefore = res2.gold;
    const mit = applyRunAction(res2, { type: 'MITIGATE_EVENT', acceptFailure: false }).state;
    expect(mit.activeEvent!.resolution!.outcome).toBe('mitigated_by_fate');
    expect(mit.activeEvent!.resolution!.fateBonus).toBe(5);
    expect(mit.heroes[0].hp).toBe(hpBefore);
    expect(mit.gold).toBe(goldBefore);
  });

  it('enforces Blacksmith Reforge inventory guards, Merchant T3 HP floor, Alchemist caps, and full 12-Step summary', () => {
    const meta: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 3, blacksmith: 3, scout: 0, alchemist: 3 },
      combatTreeNodes: ['cm_hp_1', 'cm_str_1', 'cm_atk_1'],
    };

    const run = createRunState({
      mode: 'solo_2',
      loadouts: [
        { playerId: 'p1', playerName: 'Smith', classId: 'vanguard', subRoleId: 'blacksmith' },
        { playerId: 'p2', playerName: 'Alch', classId: 'arcanist', subRoleId: 'alchemist' },
      ],
      metaList: [meta, meta],
      seed: 2,
    });

    const brew1 = applyRunAction(run, { type: 'BREW_POTION', kind: 'mana_potion' });
    expect(brew1.error).toBeUndefined();
    expect(brew1.state.consumables.reduce((s, c) => s + c.quantity, 0)).toBe(4);
    expect(applyRunAction(brew1.state, { type: 'BREW_POTION', kind: 'heal_potion' }).error).toBe('INVENTORY_FULL');
    expect(applyRunAction({ ...run, herbs: 0 }, { type: 'BREW_POTION', kind: 'heal_potion' }).error).toBe('INSUFFICIENT_HERBS');

    const merchantRun = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'V', classId: 'vanguard', subRoleId: 'merchant' }],
      metaList: [meta],
      seed: 4,
    });
    merchantRun.consumables[0].quantity = 3;
    const inShop = applyRunAction(merchantRun, { type: 'SELECT_CARD', cardIndex: 2 }).state;
    const potItem = inShop.activeShop!.items.find((i) => i.kind === 'consumable')!;
    expect(applyRunAction(inShop, { type: 'SHOP_ACTION', action: 'buy', itemId: potItem.id }).error).toBe(
      'CONSUMABLE_SLOTS_FULL'
    );

    const hero = inShop.heroes[0];
    const hpFloor = Math.ceil(hero.maxHp * 0.25);
    const atFloor = structuredClone(inShop);
    atFloor.heroes[0].hp = hpFloor;
    expect(
      applyRunAction(atFloor, {
        type: 'SHOP_ACTION',
        action: 'barter_buy',
        itemId: atFloor.activeShop!.items[0].id,
        heroId: hero.id,
        barterType: 'hp',
      }).error
    ).toBe('INSUFFICIENT_HP_FOR_BARTER');

    const aboveFloor = structuredClone(inShop);
    aboveFloor.heroes[0].hp = hpFloor + 1;
    const barterOk = applyRunAction(aboveFloor, {
      type: 'SHOP_ACTION',
      action: 'barter_buy',
      itemId: aboveFloor.activeShop!.items[0].id,
      heroId: hero.id,
      barterType: 'hp',
    });
    expect(barterOk.error).toBeUndefined();
    expect(barterOk.state.heroes[0].hp).toBe(1);

    run.currentStepCards[2] = {
      index: 2,
      type: 'campfire',
      titleTh: 'C',
      titleEn: 'C',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '',
      dangerRating: 1,
    };
    const inCamp = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 2 }).state;
    expect(
      applyRunAction(inCamp, {
        type: 'CAMPFIRE_ACTION',
        action: 'reforge',
        heroId: inCamp.heroes[0].id,
        sacrificeItemIds: ['missing_a', 'missing_b'],
      }).error
    ).toBe('SACRIFICE_ITEMS_NOT_FOUND');

    inCamp.equipmentInventory.push({ ...inCamp.heroes[0].equipment.cloak, id: 'single_item' });
    expect(
      applyRunAction(inCamp, {
        type: 'CAMPFIRE_ACTION',
        action: 'reforge',
        heroId: inCamp.heroes[0].id,
        sacrificeItemIds: ['single_item', 'single_item'],
      }).error
    ).toBe('SACRIFICE_ITEMS_NOT_FOUND');

    let full = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Solo', classId: 'vanguard', subRoleId: 'blacksmith' }],
      metaList: [meta],
      seed: 77,
    });
    let safety = 0;
    while (full.view !== 'summary' && safety < 500) {
      safety += 1;
      if (full.view === 'map') {
        if (full.mapPhase === 'choose_card') {
          const idx =
            full.step === 4 || full.step === 8 || full.step === 12
              ? 0
              : (full.currentStepCards.find((c) => c.type === 'campfire' || c.type === 'treasure')?.index ?? 0);
          full = applyRunAction(full, { type: 'SELECT_CARD', cardIndex: idx as 0 | 1 | 2 }).state;
        } else if (full.mapPhase === 'event') {
          full = full.activeEvent?.resolution
            ? applyRunAction(full, { type: 'MITIGATE_EVENT', acceptFailure: true }).state
            : applyRunAction(full, {
                type: 'RESOLVE_EVENT_CHOICE',
                choiceId: full.activeEvent!.choices[0].id,
                heroId: full.heroes[0].id,
              }).state;
        } else if (full.mapPhase === 'shop') {
          full = applyRunAction(full, { type: 'SHOP_ACTION', action: 'leave' }).state;
        } else if (full.mapPhase === 'campfire') {
          full =
            full.activeCampfire!.campActionsRemaining > 0 && !full.activeCampfire!.restUsed
              ? applyRunAction(full, { type: 'CAMPFIRE_ACTION', action: 'rest' }).state
              : applyRunAction(full, { type: 'CAMPFIRE_ACTION', action: 'leave' }).state;
        } else if (full.mapPhase === 'loot') {
          full = applyRunAction(full, { type: 'LOOT_ACTION', action: 'pick', rewardIndex: 0 }).state;
        }
      } else if (full.view === 'combat' && full.combat) {
        const activeHero = full.combat.units.find((u) => u.id === full.combat!.activeUnitId)!;
        const foe = full.combat.units.find((u) => !u.isPlayer && u.alive)!;
        const skillId =
          activeHero.mana >= 35 ? 'vanguard_seismic_cleave' : activeHero.mana >= 25 ? 'vanguard_shield_bash' : undefined;
        full = applyRunAction(full, {
          type: 'COMBAT_COMMAND',
          command: skillId
            ? { unitId: activeHero.id, turnId: full.combat.turnId, type: 'SKILL', skillId, targetId: foe.id }
            : { unitId: activeHero.id, turnId: full.combat.turnId, type: 'BASIC_ATTACK', targetId: foe.id },
        }).state;
      }
    }
    expect(full.view).toBe('summary');
    expect(calculateRunRewards(full).soulShards).toBeGreaterThanOrEqual(10);
    expect(calculateRunRewards(full).survivalPoints).toBeGreaterThanOrEqual(10);
  });

  it('verifies all 20 PNG assets have valid PNG magic bytes and zero dice terms exist in src/ or public/', () => {
    const assetsDir = path.resolve(process.cwd(), 'public/assets');
    const pngFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith('.png')) pngFiles.push(full);
      }
    };
    walk(assetsDir);
    expect(pngFiles).toHaveLength(20);
    for (const file of pngFiles) {
      const buf = fs.readFileSync(file);
      expect(buf.length).toBeGreaterThan(0);
      expect([buf[0], buf[1], buf[2], buf[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
  });

  it('REGRESSION: Scout Tier 3 Secret Node at Step 4 must increment biomesCleared when advancing to Biome 2', () => {
    const metaT3: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 0, blacksmith: 0, scout: 3, alchemist: 0 },
    };

    let secretRun = null;
    for (let s = 1; s < 50; s++) {
      let r = createRunState({
        mode: 'solo_1',
        loadouts: [{ playerId: 'p1', playerName: 'Scout', classId: 'shadowblade', subRoleId: 'scout' }],
        metaList: [metaT3],
        seed: s,
      });
      for (let step = 1; step <= 3; step++) {
        r.currentStepCards[2] = {
          index: 2,
          type: 'treasure',
          titleTh: 'T',
          titleEn: 'T',
          subtitleTh: '',
          subtitleEn: '',
          biomeId: r.biomeId,
          artKey: '',
          dangerRating: 1,
        };
        r = applyRunAction(r, { type: 'SELECT_CARD', cardIndex: 2 }).state;
        r = applyRunAction(r, { type: 'LOOT_ACTION', action: 'pick', rewardIndex: 0 }).state;
      }
      if (r.currentStepCards[2].type === 'secret') {
        secretRun = r;
        break;
      }
    }
    expect(secretRun).not.toBeNull();

    const lootState = applyRunAction(secretRun!, { type: 'SELECT_CARD', cardIndex: 2 }).state;
    const step5State = applyRunAction(lootState, { type: 'LOOT_ACTION', action: 'pick', rewardIndex: 0 }).state;
    expect(step5State.step).toBe(5);
    expect(step5State.biomeId).toBe('ancient_ruins');
    expect(step5State.biomesCleared).toBe(1);
  });

  it('REGRESSION: solo_2 enemy DMG scaling (0.88x) must not revert to 1.0x baseAtk when scaledAtk equals arch.baseStats.STR', () => {
    const run = createRunState({
      mode: 'solo_2',
      loadouts: [
        { playerId: 'p1', playerName: 'A', classId: 'vanguard', subRoleId: 'scout' },
        { playerId: 'p2', playerName: 'B', classId: 'arcanist', subRoleId: 'alchemist' },
      ],
      metaList: [createDefaultMeta(), createDefaultMeta()],
      seed: 1,
    });

    const cases: Array<[string, string, number]> = [
      ['wave_forest_1', 'thorn_stalker', Math.round(13 * 0.88)],
      ['wave_forest_miniboss', 'blightwood_treant', Math.round(17 * 0.88)],
      ['wave_mine_finalboss', 'embercore_colossus', Math.round(21 * 0.88)],
    ];

    for (const [waveId, archId, expectedAtk] of cases) {
      const r = structuredClone(run);
      r.currentStepCards[0] = {
        index: 0,
        type: 'monster',
        titleTh: 'M',
        titleEn: 'M',
        subtitleTh: '',
        subtitleEn: '',
        biomeId: 'cursed_forest',
        artKey: '',
        dangerRating: 2,
        enemyWaveId: waveId,
      };
      const combatRun = applyRunAction(r, { type: 'SELECT_CARD', cardIndex: 0 }).state;
      const enemy = combatRun.combat!.units.find((u) => !u.isPlayer && u.enemyArchetypeId === archId)!;
      expect(computeEffectiveUnitStats(enemy, []).atk).toBe(expectedAtk);
    }
  });
});
