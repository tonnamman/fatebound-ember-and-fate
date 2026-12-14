import { describe, expect, it } from 'vitest';
import {
  calculateRunRewards,
  createDefaultMeta,
  createRunState,
  unlockCombatTreeNode,
  unlockSubRoleTier,
} from '../../src/shared/index.js';

describe('Dual Skill Trees & Meta-Progression Rewards', () => {
  it('enforces Combat Mastery Tree costs & prerequisites and Sub-Role sequential tiers', () => {
    let meta = {
      ...createDefaultMeta(),
      soulShards: 100,
      survivalPoints: 150,
    };

    // Cannot unlock cm_str_1 without prerequisite cm_hp_1
    const blocked = unlockCombatTreeNode(meta, 'cm_str_1');
    expect(blocked.combatTreeNodes).toHaveLength(0);

    // Unlock cm_hp_1 (15) then cm_str_1 (20)
    meta = unlockCombatTreeNode(meta, 'cm_hp_1');
    expect(meta.soulShards).toBe(85);
    meta = unlockCombatTreeNode(meta, 'cm_str_1');
    expect(meta.soulShards).toBe(65);
    expect(meta.combatTreeNodes).toEqual(['cm_hp_1', 'cm_str_1']);

    // Unlock Survival Fate Token node (25 Survival Points)
    meta = unlockCombatTreeNode(meta, 'sr_starting_fate_token');
    expect(meta.survivalPoints).toBe(125);

    // Unlock Scout Tiers 1 (15), 2 (30), 3 (50) sequentially
    meta = unlockSubRoleTier(meta, 'scout');
    expect(meta.subRoleTiers.scout).toBe(1);
    expect(meta.survivalPoints).toBe(110);

    meta = unlockSubRoleTier(meta, 'scout');
    expect(meta.subRoleTiers.scout).toBe(2);
    expect(meta.survivalPoints).toBe(80);

    meta = unlockSubRoleTier(meta, 'scout');
    expect(meta.subRoleTiers.scout).toBe(3);
    expect(meta.survivalPoints).toBe(30);

    // Cannot unlock Tier 4
    const capped = unlockSubRoleTier(meta, 'scout');
    expect(capped.subRoleTiers.scout).toBe(3);
  });

  it('computes minimum 10 Soul Shards and 10 Survival Points on Step 1 defeat and scales on victory', () => {
    const step1Run = createRunState({
      mode: 'solo_1',
      loadouts: [{ playerId: 'p1', playerName: 'A', classId: 'vanguard', subRoleId: 'scout' }],
      metaList: [createDefaultMeta()],
      seed: 1,
    });

    const minRewards = calculateRunRewards(step1Run);
    expect(minRewards.soulShards).toBe(10);
    expect(minRewards.survivalPoints).toBe(10);

    step1Run.step = 12;
    step1Run.enemiesDefeated = 10;
    step1Run.eventsResolved = 4;
    step1Run.biomesCleared = 3;
    step1Run.summary = {
      victory: true,
      biomesCleared: 3,
      stepsCompleted: 12,
      enemiesDefeated: 10,
      eventsResolved: 4,
      earnedSoulShards: 0,
      earnedSurvivalPoints: 0,
    };

    const winRewards = calculateRunRewards(step1Run);
    expect(winRewards.soulShards).toBe(10 + 10 * 6 + 3 * 20 + 40);
    expect(winRewards.survivalPoints).toBe(10 + 11 * 5 + 4 * 6 + 30);
  });
});
