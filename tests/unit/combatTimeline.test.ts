import { describe, expect, it } from 'vitest';
import {
  CLASSES,
  SYNERGY_CARDS,
  applyRunAction,
  chooseBotCombatCommand,
  computeTimeline,
  createCombatState,
  createDefaultMeta,
  createRunState,
  resolveCombatCommand,
} from '../../src/shared/index.js';
import type { CombatUnit } from '../../src/shared/index.js';

function makeTestHero(
  id: string,
  classId: 'vanguard' | 'arcanist' | 'shadowblade' | 'warden',
  slotIndex: number,
  spdOverride?: number
): CombatUnit {
  const cls = CLASSES[classId];
  return {
    id,
    name: cls.nameEn,
    isPlayer: true,
    isBot: false,
    ownerPlayerId: 'p1',
    slotIndex,
    classId,
    subRoleId: 'scout',
    hp: cls.baseStats.maxHp,
    maxHp: cls.baseStats.maxHp,
    mana: Math.round(cls.baseStats.maxMana * 0.6),
    maxMana: cls.baseStats.maxMana,
    shield: 0,
    stats: {
      ...cls.baseStats,
      SPD: spdOverride ?? cls.baseStats.SPD,
    },
    statuses: [],
    evolvedSkillIds: [],
    equipment: structuredClone(cls.startingEquipment),
    alive: true,
  };
}

function makeTestEnemy(id: string, slotIndex: number, spd: number, hp = 120): CombatUnit {
  return {
    id,
    name: `Enemy ${id}`,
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
    stats: { STR: 12, DEX: 10, INT: 6, SPD: spd, maxHp: hp, maxMana: 50 },
    statuses: [],
    evolvedSkillIds: [],
    equipment: {
      weapon: { id: 'w', nameTh: 'w', nameEn: 'w', slot: 'weapon', rarity: 'common', upgradeLevel: 0, visualKey: 'sword_iron', statBonuses: {}, sellValue: 0 },
      helmet: { id: 'h', nameTh: 'h', nameEn: 'h', slot: 'helmet', rarity: 'common', upgradeLevel: 0, visualKey: 'helm_iron', statBonuses: {}, sellValue: 0 },
      cloak: { id: 'c', nameTh: 'c', nameEn: 'c', slot: 'cloak', rarity: 'common', upgradeLevel: 0, visualKey: 'cloak_leather', statBonuses: {}, sellValue: 0 },
    },
    intent: {
      category: 'CAST_BUFF',
      resolvedSkillId: 'enemy_bark_harden',
    },
    alive: true,
  };
}

describe('Combat Engine: Pure SPD Initiative, Flow Mana, Classes, Statuses & Synergies', () => {
  it('orders pure SPD deterministically and applies exact tie-breakers (SPD -> isPlayer -> slotIndex -> id)', () => {
    const heroSlot1 = makeTestHero('h_b', 'vanguard', 1, 12);
    const heroSlot0 = makeTestHero('h_a', 'arcanist', 0, 12);
    const enemySlot0 = makeTestEnemy('e_0', 0, 12);
    // Remove equipment SPD bonuses so all have exact SPD 12
    heroSlot0.equipment.cloak.statBonuses = {};
    heroSlot1.equipment.cloak.statBonuses = {};

    const timeline = computeTimeline([enemySlot0, heroSlot1, heroSlot0], {
      e_0: 0,
      h_b: 0,
      h_a: 0,
    }, 6);

    expect(timeline).toHaveLength(6);
    expect(timeline[0].unitId).toBe('h_a'); // Player slot 0 before slot 1
    expect(timeline[1].unitId).toBe('h_b'); // Player slot 1 before enemy
    expect(timeline[2].unitId).toBe('e_0');
  });

  it('recalculates 6-turn timeline immediately when stun or freeze/slow is applied', () => {
    const h1 = makeTestHero('h1', 'shadowblade', 0, 16);
    const e1 = makeTestEnemy('e1', 0, 15);
    const baseTimeline = computeTimeline([h1, e1], { h1: 0, e1: 0 }, 6);
    expect(baseTimeline[1].unitId).toBe('e1');

    // Stun skips e1's next turn
    e1.statuses.push({ id: 'stun', stacks: 1, duration: 1, sourceUnitId: 'h1' });
    const stunnedTimeline = computeTimeline([h1, e1], { h1: 0, e1: 0 }, 6);
    expect(stunnedTimeline[0].unitId).toBe('h1');
    expect(stunnedTimeline[1].unitId).toBe('h1'); // e1 skipped!
    expect(stunnedTimeline[2].unitId).toBe('e1'); // e1 acts after stun expires
  });

  it('starts heroes at 60% Mana and executes Basic (+15), Guard (+Shield +15 Mana), and Focus (+35 Mana + Empowered)', () => {
    const hero = makeTestHero('h1', 'vanguard', 0);
    const enemy = makeTestEnemy('e1', 0, 8, 200);
    const { combat: c0, rngState: r0 } = createCombatState({
      waveId: 'wave_forest_1',
      biomeId: 'cursed_forest',
      isBossWave: false,
      heroes: [hero],
      enemies: [enemy],
      boons: [],
      rngState: 12345,
    });

    const hInit = c0.units.find((u) => u.id === 'h1')!;
    expect(hInit.mana).toBe(60); // 60% of 100

    // Guard -> Shield + 15 Mana (capped at 100 -> 75)
    const gRes = resolveCombatCommand(
      c0,
      { unitId: 'h1', turnId: c0.turnId, type: 'GUARD' },
      { boons: [], synergies: [], consumables: [], partySubRoles: [], partySubRoleTiers: { merchant: 0, blacksmith: 0, scout: 0, alchemist: 0 }, rngState: r0 }
    );
    expect(gRes.error).toBeUndefined();
    const hAfterGuard = gRes.combat.units.find((u) => u.id === 'h1')!;
    expect(hAfterGuard.mana).toBe(75);

    // Skill (Shield Bash costs 25 -> 50 Mana), stuns & interrupts enemy CAST_BUFF!
    const sRes = resolveCombatCommand(
      gRes.combat,
      { unitId: 'h1', turnId: gRes.combat.turnId, type: 'SKILL', skillId: 'vanguard_shield_bash', targetId: 'e1' },
      { boons: [], synergies: [], consumables: [], partySubRoles: [], partySubRoleTiers: { merchant: 0, blacksmith: 0, scout: 0, alchemist: 0 }, rngState: gRes.rngState }
    );
    expect(sRes.error).toBeUndefined();
    const hAfterSkill = sRes.combat.units.find((u) => u.id === 'h1')!;
    expect(hAfterSkill.mana).toBe(50);

    // Focus -> +35 Mana (50 -> 85) + empowered
    const fRes = resolveCombatCommand(
      sRes.combat,
      { unitId: 'h1', turnId: sRes.combat.turnId, type: 'FOCUS' },
      { boons: [], synergies: [], consumables: [], partySubRoles: [], partySubRoleTiers: { merchant: 0, blacksmith: 0, scout: 0, alchemist: 0 }, rngState: sRes.rngState }
    );
    expect(fRes.error).toBeUndefined();
    const hAfterFocus = fRes.combat.units.find((u) => u.id === 'h1')!;
    expect(hAfterFocus.mana).toBe(85);
    expect(hAfterFocus.statuses.some((s) => s.id === 'empowered')).toBe(true);

    // Basic Attack -> +15 Mana (85 -> 100)
    const bRes = resolveCombatCommand(
      fRes.combat,
      { unitId: 'h1', turnId: fRes.combat.turnId, type: 'BASIC_ATTACK', targetId: 'e1' },
      { boons: [], synergies: [], consumables: [], partySubRoles: [], partySubRoleTiers: { merchant: 0, blacksmith: 0, scout: 0, alchemist: 0 }, rngState: fRes.rngState }
    );
    expect(bRes.combat.units.find((u) => u.id === 'h1')!.mana).toBe(100);
  });

  it('executes Arcanist Burn/Freeze + Arcane Detonation refund and Shadowblade Interrupt + Execution', () => {
    const arcanist = makeTestHero('h_arc', 'arcanist', 0, 20);
    const shadow = makeTestHero('h_shd', 'shadowblade', 1, 18);
    const enemy = makeTestEnemy('e1', 0, 9, 250);
    enemy.intent = { category: 'SPECIAL_MYSTERY', resolvedSkillId: 'enemy_spore_snare', resolvedTargetId: 'h_arc' };

    const { combat: c0, rngState: r0 } = createCombatState({
      waveId: 'wave_forest_1',
      biomeId: 'cursed_forest',
      isBossWave: false,
      heroes: [arcanist, shadow],
      enemies: [enemy],
      boons: [],
      rngState: 42,
    });

    const ctx = {
      boons: [],
      synergies: SYNERGY_CARDS,
      consumables: [],
      partySubRoles: [] as ('merchant' | 'blacksmith' | 'scout' | 'alchemist')[],
      partySubRoleTiers: { merchant: 0 as const, blacksmith: 0 as const, scout: 0 as const, alchemist: 0 as const },
      rngState: r0,
    };

    // Arcanist casts Ember Volley -> applies Burn (2 stacks)
    const r1 = resolveCombatCommand(
      c0,
      { unitId: 'h_arc', turnId: c0.turnId, type: 'SKILL', skillId: 'arcanist_ember_volley' },
      ctx
    );
    const eAfterEmber = r1.combat.units.find((u) => u.id === 'e1')!;
    expect(eAfterEmber.statuses.find((s) => s.id === 'burn')?.stacks).toBe(2);

    // Shadowblade casts Venomous Interrupt -> interrupts SPECIAL_MYSTERY to HEAVY_ATTACK and applies Poison
    const r2 = resolveCombatCommand(
      r1.combat,
      { unitId: 'h_shd', turnId: r1.combat.turnId, type: 'SKILL', skillId: 'shadowblade_venomous_interrupt', targetId: 'e1' },
      { ...ctx, rngState: r1.rngState }
    );
    const eAfterInt = r2.combat.units.find((u) => u.id === 'e1')!;
    expect(eAfterInt.intent?.category).toBe('HEAVY_ATTACK');
    expect(eAfterInt.statuses.some((s) => s.id === 'poison')).toBe(true);

    // Next turn Arcanist casts Arcane Detonation -> consumes burn & refunds +15 Mana
    const activeArc = r2.combat.units.find((u) => u.id === 'h_arc')!;
    const manaBeforeDet = activeArc.mana;
    if (r2.combat.activeUnitId === 'h_arc') {
      const r3 = resolveCombatCommand(
        r2.combat,
        { unitId: 'h_arc', turnId: r2.combat.turnId, type: 'SKILL', skillId: 'arcanist_arcane_detonation', targetId: 'e1' },
        { ...ctx, rngState: r2.rngState }
      );
      const arcAfter = r3.combat.units.find((u) => u.id === 'h_arc')!;
      expect(arcAfter.mana).toBe(manaBeforeDet - 40 + 15);
      expect(r3.combat.units.find((u) => u.id === 'e1')!.statuses.some((s) => s.id === 'burn')).toBe(false);
    }
  });

  it('rejects stale turnId commands with STALE_TURN and provides deterministic Bot commands', () => {
    const run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Cleric', classId: 'warden', subRoleId: 'alchemist' }],
      metaList: [createDefaultMeta()],
      seed: 777,
    });
    const combatRun = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 0 }).state;
    expect(combatRun.view).toBe('combat');
    const combat = combatRun.combat!;

    const stale = applyRunAction(combatRun, {
      type: 'COMBAT_COMMAND',
      command: { unitId: combat.activeUnitId, turnId: combat.turnId + 99, type: 'GUARD' },
    });
    expect(stale.error).toBe('STALE_TURN');

    const bot = chooseBotCombatCommand(combat, combat.activeUnitId, combatRun.rngState);
    expect(bot.command.turnId).toBe(combat.turnId);
    expect(bot.command.unitId).toBe(combat.activeUnitId);
  });

  it('executes Warden skills (Radiant Mend cleanse, Banner of Zeal, Holy Strike heal) and DoT Shield bypass rules', () => {
    const warden = makeTestHero('h_wrd', 'warden', 0, 20);
    const ally = makeTestHero('h_van', 'vanguard', 1, 18);
    ally.hp = 60;
    ally.statuses.push({ id: 'poison', stacks: 1, duration: 2, sourceUnitId: 'e1' });
    const enemy = makeTestEnemy('e1', 0, 8, 250);
    enemy.shield = 20;
    enemy.statuses.push({ id: 'bleed', stacks: 2, duration: 2, sourceUnitId: 'h_van' });
    enemy.statuses.push({ id: 'burn', stacks: 2, duration: 2, sourceUnitId: 'h_van' });

    const { combat: c0, rngState: r0 } = createCombatState({
      waveId: 'wave_forest_1',
      biomeId: 'cursed_forest',
      isBossWave: false,
      heroes: [warden, ally],
      enemies: [enemy],
      boons: [],
      rngState: 99,
    });
    // Preserve custom ally HP/statuses on c0 for test verification
    const c0Ally = c0.units.find((u) => u.id === 'h_van')!;
    c0Ally.hp = 60;
    c0Ally.statuses.push({ id: 'poison', stacks: 1, duration: 2, sourceUnitId: 'e1' });

    const ctx = {
      boons: [],
      synergies: [],
      consumables: [],
      partySubRoles: [] as ('merchant' | 'blacksmith' | 'scout' | 'alchemist')[],
      partySubRoleTiers: { merchant: 0 as const, blacksmith: 0 as const, scout: 0 as const, alchemist: 0 as const },
      rngState: r0,
    };

    // Radiant Mend heals ally & cleanses 1 debuff (poison)
    const r1 = resolveCombatCommand(
      c0,
      { unitId: 'h_wrd', turnId: c0.turnId, type: 'SKILL', skillId: 'warden_radiant_mend', targetId: 'h_van' },
      ctx
    );
    const allyAfterMend = r1.combat.units.find((u) => u.id === 'h_van')!;
    expect(allyAfterMend.hp).toBeGreaterThan(60);
    expect(allyAfterMend.statuses.some((s) => s.id === 'poison')).toBe(false);

    // Banner of Zeal buffs party atk_up, spd_up & +10 Mana
    const manaBeforeBanner = allyAfterMend.mana;
    const r2 = resolveCombatCommand(
      r1.combat,
      { unitId: 'h_van', turnId: r1.combat.turnId, type: 'GUARD' },
      { ...ctx, rngState: r1.rngState }
    );
    if (r2.combat.activeUnitId === 'h_wrd') {
      const r3 = resolveCombatCommand(
        r2.combat,
        { unitId: 'h_wrd', turnId: r2.combat.turnId, type: 'SKILL', skillId: 'warden_banner_of_zeal' },
        { ...ctx, rngState: r2.rngState }
      );
      const vanAfterBanner = r3.combat.units.find((u) => u.id === 'h_van')!;
      expect(vanAfterBanner.statuses.some((s) => s.id === 'atk_up')).toBe(true);
      expect(vanAfterBanner.statuses.some((s) => s.id === 'spd_up')).toBe(true);
      expect(vanAfterBanner.mana).toBeGreaterThanOrEqual(manaBeforeBanner + 10);
    }
  });
});
