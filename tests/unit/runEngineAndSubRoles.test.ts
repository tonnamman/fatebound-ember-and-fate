import { describe, expect, it } from 'vitest';
import {
  applyRunAction,
  createDefaultMeta,
  createRunState,
  getEffectiveHeroStats,
} from '../../src/shared/index.js';
import type { MetaProgressionState } from '../../src/shared/index.js';

describe('Run Engine: Biomes, Lookahead, Non-Dice Events, Sub-Roles & Scaling', () => {
  it('pre-generates nextStepCards for Scout +1 lookahead and guarantees Step 1 safe card with Scout T1', () => {
    const metaScoutT1: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 0, blacksmith: 0, scout: 1, alchemist: 0 },
    };

    const run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'ScoutHero', classId: 'shadowblade', subRoleId: 'scout' }],
      metaList: [metaScoutT1],
      seed: 101,
    });

    expect(run.step).toBe(1);
    expect(run.biomeId).toBe('cursed_forest');
    expect(run.currentStepCards).toHaveLength(3);
    expect(run.nextStepCards).toHaveLength(3);
    expect(run.fateTokens).toBe(3); // 2 base + 1 solo bonus
    expect(run.freeRouteRerolls).toBe(1);

    const hasSafeStep1 = run.currentStepCards.some(
      (c) => c.type === 'campfire' || c.type === 'shop' || c.type === 'treasure'
    );
    expect(hasSafeStep1).toBe(true);
  });

  it('resolves non-dice Event stat-checks with Scout +2 exploration bonus, Scout T2 prevention, and Fate Token +5 mitigation', () => {
    const metaBase = createDefaultMeta();
    const run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Tank', classId: 'vanguard', subRoleId: 'scout' }],
      metaList: [metaBase],
      seed: 555,
    });

    // Inject evt_blighted_shrine on card 1 to test deterministic stat-check
    run.currentStepCards[1] = {
      index: 1,
      type: 'event',
      titleTh: 'Test Event',
      titleEn: 'Test Event',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '/assets/cards/event.png',
      dangerRating: 2,
      eventId: 'evt_blighted_shrine',
    };

    const entered = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 1 }).state;
    expect(entered.mapPhase).toBe('event');

    // Vanguard DEX = 8, Scout exploration_trap bonus = +2 -> effectiveScore = 10 < threshold 12 -> failure
    const failed = applyRunAction(entered, {
      type: 'RESOLVE_EVENT_CHOICE',
      choiceId: 'disarm_snare',
      heroId: entered.heroes[0].id,
    }).state;
    const res = failed.activeEvent!.resolution!;
    expect(res.subRoleBonus).toBe(2);
    expect(res.effectiveScore).toBe(10);
    expect(res.threshold).toBe(12);
    expect(res.outcome).toBe('failure');
    expect(res.canMitigateWithFate).toBe(true);

    // Spend 1 Fate Token -> +5 bonus -> 15 >= 12 -> upgrades to success!
    const mitigated = applyRunAction(failed, {
      type: 'MITIGATE_EVENT',
      acceptFailure: false,
    }).state;
    expect(mitigated.fateTokens).toBe(2);
    expect(mitigated.activeEvent!.resolution!.fateBonus).toBe(5);
    expect(mitigated.activeEvent!.resolution!.outcome).toBe('success');

    // Test Scout Tier 2 automatic prevention once per run
    const metaT2: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 0, blacksmith: 0, scout: 2, alchemist: 0 },
    };
    const runT2 = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Tank', classId: 'vanguard', subRoleId: 'scout' }],
      metaList: [metaT2],
      seed: 555,
    });
    runT2.currentStepCards[1] = run.currentStepCards[1];
    const enteredT2 = applyRunAction(runT2, { type: 'SELECT_CARD', cardIndex: 1 }).state;
    const prevented = applyRunAction(enteredT2, {
      type: 'RESOLVE_EVENT_CHOICE',
      choiceId: 'disarm_snare',
      heroId: enteredT2.heroes[0].id,
    }).state;
    expect(prevented.activeEvent!.resolution!.outcome).toBe('prevented_by_scout_t2');
    expect(prevented.scoutTier2Used).toBe(true);
  });

  it('supports Merchant T1/T2/T3, Blacksmith T1/T2/T3 & Reforge, and Alchemist Field Brewing', () => {
    const fullMeta: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 3, blacksmith: 3, scout: 0, alchemist: 3 },
    };

    const run = createRunState({
      mode: 'solo_2',
      loadouts: [
        { playerId: 'p1', playerName: 'Smith', classId: 'vanguard', subRoleId: 'blacksmith' },
        { playerId: 'p2', playerName: 'Alch', classId: 'arcanist', subRoleId: 'alchemist' },
      ],
      metaList: [fullMeta, fullMeta],
      seed: 333,
    });

    // Blacksmith T1: weapon & helmet start at +1
    expect(run.heroes[0].equipment.weapon.upgradeLevel).toBe(1);
    expect(run.heroes[0].equipment.helmet.upgradeLevel).toBe(1);
    // Alchemist T1: starts with 3 Heal Potions & 2 Herbs
    expect(run.consumables[0].quantity).toBe(3);
    expect(run.herbs).toBe(2);

    // Out-of-combat Field Brewing (max 4 slots because Alchemist in party)
    const brewed = applyRunAction(run, { type: 'BREW_POTION', kind: 'mana_potion' }).state;
    expect(brewed.herbs).toBe(1);
    expect(brewed.consumables.reduce((s, c) => s + c.quantity, 0)).toBe(4);

    // Campfire: Blacksmith T2 free upgrade (0 actions consumed) + T3 socket_rune + Reforge
    brewed.currentStepCards[2] = {
      index: 2,
      type: 'campfire',
      titleTh: 'Camp',
      titleEn: 'Camp',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '/assets/cards/campfire.png',
      dangerRating: 1,
    };
    const camp = applyRunAction(brewed, { type: 'SELECT_CARD', cardIndex: 2 }).state;
    camp.gold = 300;
    camp.materials = 200;
    camp.equipmentInventory.push(
      { ...camp.heroes[0].equipment.cloak, id: 'spare_1' },
      { ...camp.heroes[1].equipment.cloak, id: 'spare_2' }
    );

    const upgraded = applyRunAction(camp, {
      type: 'CAMPFIRE_ACTION',
      action: 'upgrade',
      heroId: camp.heroes[0].id,
      slot: 'weapon',
    }).state;
    expect(upgraded.heroes[0].equipment.weapon.upgradeLevel).toBe(2);
    expect(upgraded.activeCampfire!.campActionsRemaining).toBe(1); // Free with Blacksmith T2!

    const socketed = applyRunAction(upgraded, {
      type: 'CAMPFIRE_ACTION',
      action: 'socket_rune',
      heroId: upgraded.heroes[0].id,
      slot: 'cloak',
      runeId: 'rune_ember_might',
    }).state;
    expect(socketed.heroes[0].equipment.cloak.runeId).toBe('rune_ember_might');
    expect(getEffectiveHeroStats(socketed.heroes[0], socketed.boons).STR).toBeGreaterThan(14);

    const reforged = applyRunAction(socketed, {
      type: 'CAMPFIRE_ACTION',
      action: 'reforge',
      heroId: socketed.heroes[0].id,
      sacrificeItemIds: ['spare_1', 'spare_2'],
    }).state;
    expect(reforged.activeCampfire!.reforgeUsed).toBe(true);
    expect(reforged.activeCampfire!.campActionsRemaining).toBe(0);
  });

  it('guarantees Synergy Card at Step 2 Loot and Skill Evolution at Step 3 Loot', () => {
    const run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Hero', classId: 'arcanist', subRoleId: 'scout' }],
      metaList: [createDefaultMeta()],
      seed: 4242,
    });

    // Advance manually to Step 2 and win combat
    run.step = 2;
    const combatState = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 0 }).state;
    // Force quick victory by reducing enemy HP to 1 and hitting with Ember Volley
    for (const u of combatState.combat!.units) {
      if (!u.isPlayer) u.hp = 1;
    }
    const afterWin2 = applyRunAction(combatState, {
      type: 'COMBAT_COMMAND',
      command: {
        unitId: combatState.combat!.activeUnitId,
        turnId: combatState.combat!.turnId,
        type: 'SKILL',
        skillId: 'arcanist_ember_volley',
      },
    }).state;
    expect(afterWin2.mapPhase).toBe('loot');
    expect(afterWin2.activeLoot!.options.some((o) => o.kind === 'synergy')).toBe(true);

    // Pick Synergy -> advances to Step 3
    const step3 = applyRunAction(afterWin2, {
      type: 'LOOT_ACTION',
      action: 'pick',
      rewardIndex: 0,
    }).state;
    expect(step3.step).toBe(3);
    expect(step3.synergies).toHaveLength(1);

    // Step 3 combat win -> guarantees Skill Evolution option
    const combat3 = applyRunAction(step3, { type: 'SELECT_CARD', cardIndex: 0 }).state;
    for (const u of combat3.combat!.units) {
      if (!u.isPlayer) u.hp = 1;
    }
    const afterWin3 = applyRunAction(combat3, {
      type: 'COMBAT_COMMAND',
      command: {
        unitId: combat3.combat!.activeUnitId,
        turnId: combat3.combat!.turnId,
        type: 'SKILL',
        skillId: 'arcanist_ember_volley',
      },
    }).state;
    expect(afterWin3.activeLoot!.options.some((o) => o.kind === 'skill_evolution')).toBe(true);
  });

  it('scales Solo 1, Solo 2, and Co-op enemy counts, HP, and Fate Tokens properly', () => {
    const meta = createDefaultMeta();
    const s1 = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'P1', classId: 'vanguard', subRoleId: 'merchant' }],
      metaList: [meta],
      seed: 12,
    });
    const s2 = createRunState({
      mode: 'solo_2',
      loadouts: [
        { playerId: 'p1', playerName: 'P1', classId: 'vanguard', subRoleId: 'merchant' },
        { playerId: 'p2', playerName: 'P2', classId: 'warden', subRoleId: 'alchemist' },
      ],
      metaList: [meta, meta],
      seed: 12,
    });
    const coop = createRunState({
      mode: 'coop',
      loadouts: [
        { playerId: 'p1', playerName: 'P1', classId: 'vanguard', subRoleId: 'merchant' },
        { playerId: 'p2', playerName: 'P2', classId: 'arcanist', subRoleId: 'scout' },
        { playerId: 'p3', playerName: 'P3', classId: 'shadowblade', subRoleId: 'blacksmith' },
      ],
      metaList: [meta, meta, meta],
      seed: 12,
    });

    expect(s1.fateTokens).toBe(3);
    expect(s2.fateTokens).toBe(3);
    expect(coop.fateTokens).toBe(2);

    const c1 = applyRunAction(s1, { type: 'SELECT_CARD', cardIndex: 0 }).state.combat!;
    const c3 = applyRunAction(coop, { type: 'SELECT_CARD', cardIndex: 0 }).state.combat!;
    const enemies1 = c1.units.filter((u) => !u.isPlayer);
    const enemies3 = c3.units.filter((u) => !u.isPlayer);
    expect(enemies1.length).toBeLessThanOrEqual(2);
    expect(enemies3.length).toBe(3);
    expect(enemies1[0].maxHp).toBeLessThan(enemies3[0].maxHp);
  });

  it('supports Merchant T2 Special Slot, Haggle, T3 Barter, Scout T3 Secret Node, and Step 12 Victory Summary', () => {
    const meta: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 3, blacksmith: 0, scout: 3, alchemist: 0 },
    };

    const run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'Trader', classId: 'vanguard', subRoleId: 'merchant' }],
      metaList: [meta],
      seed: 808,
    });
    expect(run.gold).toBe(120); // 60 base + 60 Merchant T1

    // Open Shop -> T2 special Rare+ slot present
    run.currentStepCards[2] = {
      index: 2,
      type: 'shop',
      titleTh: 'Shop',
      titleEn: 'Shop',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '/assets/cards/shop.png',
      dangerRating: 1,
    };
    const inShop = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 2 }).state;
    expect(inShop.activeShop!.items.some((i) => i.isSpecialSlot)).toBe(true);

    // Haggle rerolls shop once for free
    const haggled = applyRunAction(inShop, { type: 'SHOP_ACTION', action: 'haggle' }).state;
    expect(haggled.activeShop!.haggleUsed).toBe(true);

    // Merchant T3 HP Barter buys item for 0 Gold
    const goldBefore = haggled.gold;
    const bartered = applyRunAction(haggled, {
      type: 'SHOP_ACTION',
      action: 'barter_buy',
      itemId: haggled.activeShop!.items[0].id,
      heroId: haggled.heroes[0].id,
      barterType: 'hp',
    }).state;
    expect(bartered.gold).toBe(goldBefore);
    expect(bartered.merchantBarterUsed).toBe(true);
    expect(bartered.heroes[0].hp).toBeLessThan(bartered.heroes[0].maxHp);

    // Leave shop -> Step 2
    const leftShop = applyRunAction(bartered, { type: 'SHOP_ACTION', action: 'leave' }).state;
    expect(leftShop.step).toBe(2);

    // Step 12 Final Boss victory -> Summary
    leftShop.step = 12;
    leftShop.biomeId = 'underground_mine';
    leftShop.currentStepCards[0] = {
      index: 0,
      type: 'final_boss',
      titleTh: 'Embercore Colossus',
      titleEn: 'Embercore Colossus',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'underground_mine',
      artKey: '/assets/cards/boss.png',
      dangerRating: 3,
      enemyWaveId: 'wave_mine_finalboss',
    };
    const bossCombat = applyRunAction(leftShop, { type: 'SELECT_CARD', cardIndex: 0 }).state;
    for (const u of bossCombat.combat!.units) {
      if (!u.isPlayer) {
        u.hp = 1;
        u.shield = 0;
      }
    }
    const wonRun = applyRunAction(bossCombat, {
      type: 'COMBAT_COMMAND',
      command: {
        unitId: bossCombat.combat!.activeUnitId,
        turnId: bossCombat.combat!.turnId,
        type: 'SKILL',
        skillId: 'vanguard_seismic_cleave',
      },
    }).state;
    expect(wonRun.view).toBe('summary');
    expect(wonRun.summary?.victory).toBe(true);
    expect(wonRun.summary?.biomesCleared).toBe(3);
    expect(wonRun.summary?.earnedSoulShards).toBeGreaterThanOrEqual(50);
  });

  it('REGRESSION: Blacksmith Campfire grants +15 starting Shield in the next combat after leaving Campfire', () => {
    const run = createRunState({
      mode: 'solo_2',
      loadouts: [
        { playerId: 'p1', playerName: 'Smith', classId: 'vanguard', subRoleId: 'blacksmith' },
        { playerId: 'p2', playerName: 'Mage', classId: 'arcanist', subRoleId: 'scout' },
      ],
      metaList: [createDefaultMeta(), createDefaultMeta()],
      seed: 1024,
    });

    run.currentStepCards[2] = {
      index: 2,
      type: 'campfire',
      titleTh: 'Campfire',
      titleEn: 'Campfire',
      subtitleTh: '',
      subtitleEn: '',
      biomeId: 'cursed_forest',
      artKey: '/assets/cards/campfire.png',
      dangerRating: 1,
    };

    const inCamp = applyRunAction(run, { type: 'SELECT_CARD', cardIndex: 2 }).state;
    expect(inCamp.pendingCampfireShield).toBe(true);

    const step2 = applyRunAction(inCamp, { type: 'CAMPFIRE_ACTION', action: 'leave' }).state;
    expect(step2.step).toBe(2);
    expect(step2.pendingCampfireShield).toBe(true);

    // Next step combat consumes pendingCampfireShield and grants +15 Shield to all heroes
    const nextCombat = applyRunAction(step2, { type: 'SELECT_CARD', cardIndex: 0 }).state;
    expect(nextCombat.view).toBe('combat');
    expect(nextCombat.pendingCampfireShield).toBe(false);
    const heroesInCombat = nextCombat.combat!.units.filter((u) => u.isPlayer);
    for (const h of heroesInCombat) {
      expect(h.shield).toBeGreaterThanOrEqual(15);
    }
  });

  it('REGRESSION: skill_evolution in solo_2 assigns evolutionSkillId to the matching class hero even if targetHeroId points to another class', () => {
    const run = createRunState({
      mode: 'solo_2',
      loadouts: [
        { playerId: 'p1', playerName: 'Tank', classId: 'vanguard', subRoleId: 'blacksmith' },
        { playerId: 'p2', playerName: 'Mage', classId: 'arcanist', subRoleId: 'scout' },
      ],
      metaList: [createDefaultMeta(), createDefaultMeta()],
      seed: 2048,
    });

    run.mapPhase = 'loot';
    run.activeLoot = {
      source: 'combat',
      rerolledOnce: false,
      options: [
        {
          index: 0,
          kind: 'skill_evolution',
          titleTh: 'Inferno Barrage',
          titleEn: 'Inferno Barrage',
          descTh: 'Evolved Arcanist skill',
          descEn: 'Evolved Arcanist skill',
          rarity: 'epic',
          artKey: '/assets/boons/synergy.png',
          evolutionSkillId: 'arcanist_ember_volley',
          evolutionClassId: 'arcanist',
        },
      ],
    };

    // Pass heroes[0].id (vanguard) as targetHeroId — must still assign to heroes[1] (arcanist)
    const picked = applyRunAction(run, {
      type: 'LOOT_ACTION',
      action: 'pick',
      rewardIndex: 0,
      targetHeroId: run.heroes[0].id,
    }).state;

    expect(picked.heroes[0].evolvedSkillIds).toEqual([]);
    expect(picked.heroes[1].evolvedSkillIds).toEqual(['arcanist_ember_volley']);
  });
});
