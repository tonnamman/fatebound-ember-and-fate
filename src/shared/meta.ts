import { ALL_TREE_NODES } from './data/skillTrees.js';
import { SUB_ROLES } from './data/subRoles.js';
import type { MetaProgressionState, RunState, SubRoleId } from './types.js';

export function createDefaultMeta(): MetaProgressionState {
  return {
    soulShards: 0,
    survivalPoints: 0,
    combatTreeNodes: [],
    subRoleTiers: {
      merchant: 0,
      blacksmith: 0,
      scout: 0,
      alchemist: 0,
    },
    totalRuns: 0,
    victories: 0,
  };
}

export function calculateRunRewards(run: RunState): {
  soulShards: number;
  survivalPoints: number;
} {
  const victory = Boolean(run.summary?.victory);
  const rawShards =
    10 +
    Math.max(0, run.enemiesDefeated) * 6 +
    Math.max(0, run.biomesCleared) * 20 +
    (victory ? 40 : 0);
  const rawSurvival =
    10 +
    Math.max(0, run.step - 1) * 5 +
    Math.max(0, run.eventsResolved) * 6 +
    (victory ? 30 : 0);

  return {
    soulShards: Math.max(10, rawShards),
    survivalPoints: Math.max(10, rawSurvival),
  };
}

export function unlockCombatTreeNode(
  meta: MetaProgressionState,
  nodeId: string
): MetaProgressionState {
  const node = ALL_TREE_NODES.find((n) => n.id === nodeId);
  if (!node) return meta;
  if (meta.combatTreeNodes.includes(nodeId)) return meta;
  if (node.prerequisiteId && !meta.combatTreeNodes.includes(node.prerequisiteId)) {
    return meta;
  }

  if (node.currency === 'soulShards') {
    if (meta.soulShards < node.cost) return meta;
    return {
      ...meta,
      soulShards: meta.soulShards - node.cost,
      combatTreeNodes: [...meta.combatTreeNodes, nodeId],
    };
  }

  if (meta.survivalPoints < node.cost) return meta;
  return {
    ...meta,
    survivalPoints: meta.survivalPoints - node.cost,
    combatTreeNodes: [...meta.combatTreeNodes, nodeId],
  };
}

export function unlockSubRoleTier(
  meta: MetaProgressionState,
  subRoleId: SubRoleId
): MetaProgressionState {
  const currentTier = meta.subRoleTiers[subRoleId] ?? 0;
  if (currentTier >= 3) return meta;

  const nextTier = (currentTier + 1) as 1 | 2 | 3;
  const def = SUB_ROLES[subRoleId];
  const cost = def.tiers[nextTier].cost;
  if (meta.survivalPoints < cost) return meta;

  return {
    ...meta,
    survivalPoints: meta.survivalPoints - cost,
    subRoleTiers: {
      ...meta.subRoleTiers,
      [subRoleId]: nextTier,
    },
  };
}

export function getMetaStatBonuses(meta: MetaProgressionState): {
  STR: number;
  DEX: number;
  INT: number;
  SPD: number;
  maxHp: number;
  maxMana: number;
  atk: number;
  startingFateTokens: number;
} {
  const bonuses = {
    STR: 0,
    DEX: 0,
    INT: 0,
    SPD: 0,
    maxHp: 0,
    maxMana: 0,
    atk: 0,
    startingFateTokens: 0,
  };

  for (const nodeId of meta.combatTreeNodes) {
    const node = ALL_TREE_NODES.find((n) => n.id === nodeId);
    if (!node?.statBonuses) continue;
    bonuses.STR += node.statBonuses.STR ?? 0;
    bonuses.DEX += node.statBonuses.DEX ?? 0;
    bonuses.INT += node.statBonuses.INT ?? 0;
    bonuses.SPD += node.statBonuses.SPD ?? 0;
    bonuses.maxHp += node.statBonuses.maxHp ?? 0;
    bonuses.maxMana += node.statBonuses.maxMana ?? 0;
    bonuses.atk += node.statBonuses.atk ?? 0;
    bonuses.startingFateTokens += node.statBonuses.startingFateTokens ?? 0;
  }

  return bonuses;
}
