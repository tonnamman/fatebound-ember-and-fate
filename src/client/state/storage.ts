import { createDefaultMeta } from '../../shared/index.js';
import type { MetaProgressionState, SubRoleId } from '../../shared/types.js';

export const META_STORAGE_KEY = 'fatebound_meta_v1';
export const APPLIED_RUNS_STORAGE_KEY = 'fatebound_applied_runs_v1';
export const PLAYER_NAME_STORAGE_KEY = 'fatebound_player_name_v1';

const SUB_ROLE_IDS: SubRoleId[] = ['merchant', 'blacksmith', 'scout', 'alchemist'];

function clampTier(val: unknown): 0 | 1 | 2 | 3 {
  if (val === 1 || val === 2 || val === 3) return val;
  return 0;
}

export function normalizeMetaState(raw: unknown): MetaProgressionState {
  const base = createDefaultMeta();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const rawTiers = (obj.subRoleTiers && typeof obj.subRoleTiers === 'object'
    ? obj.subRoleTiers
    : {}) as Record<string, unknown>;

  const subRoleTiers: Record<SubRoleId, 0 | 1 | 2 | 3> = {
    merchant: clampTier(rawTiers.merchant),
    blacksmith: clampTier(rawTiers.blacksmith),
    scout: clampTier(rawTiers.scout),
    alchemist: clampTier(rawTiers.alchemist),
  };

  for (const sr of SUB_ROLE_IDS) {
    subRoleTiers[sr] = clampTier(rawTiers[sr]);
  }

  return {
    soulShards:
      typeof obj.soulShards === 'number' && Number.isFinite(obj.soulShards) && obj.soulShards >= 0
        ? Math.floor(obj.soulShards)
        : base.soulShards,
    survivalPoints:
      typeof obj.survivalPoints === 'number' &&
      Number.isFinite(obj.survivalPoints) &&
      obj.survivalPoints >= 0
        ? Math.floor(obj.survivalPoints)
        : base.survivalPoints,
    combatTreeNodes: Array.isArray(obj.combatTreeNodes)
      ? obj.combatTreeNodes.filter((n): n is string => typeof n === 'string')
      : [],
    subRoleTiers,
    totalRuns:
      typeof obj.totalRuns === 'number' && Number.isFinite(obj.totalRuns) && obj.totalRuns >= 0
        ? Math.floor(obj.totalRuns)
        : base.totalRuns,
    victories:
      typeof obj.victories === 'number' && Number.isFinite(obj.victories) && obj.victories >= 0
        ? Math.floor(obj.victories)
        : base.victories,
  };
}

export function loadMeta(): MetaProgressionState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultMeta();
  }
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return createDefaultMeta();
    return normalizeMetaState(JSON.parse(raw));
  } catch {
    return createDefaultMeta();
  }
}

export function saveMeta(meta: MetaProgressionState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function loadAppliedRunIds(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(APPLIED_RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveAppliedRunIds(ids: string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(APPLIED_RUNS_STORAGE_KEY, JSON.stringify(ids.slice(-100)));
  } catch {
    // Ignore
  }
}

export function recordRunRewardsIdempotent(params: {
  runId: string;
  earnedSoulShards: number;
  earnedSurvivalPoints: number;
  victory: boolean;
}): { meta: MetaProgressionState; newlyRecorded: boolean } {
  const current = loadMeta();
  const applied = loadAppliedRunIds();
  if (applied.includes(params.runId)) {
    return { meta: current, newlyRecorded: false };
  }

  const next: MetaProgressionState = {
    ...current,
    soulShards: current.soulShards + Math.max(0, params.earnedSoulShards),
    survivalPoints: current.survivalPoints + Math.max(0, params.earnedSurvivalPoints),
    totalRuns: current.totalRuns + 1,
    victories: current.victories + (params.victory ? 1 : 0),
  };

  saveMeta(next);
  saveAppliedRunIds([...applied, params.runId]);
  return { meta: next, newlyRecorded: true };
}

export function loadPlayerName(): string {
  if (typeof window === 'undefined' || !window.localStorage) return 'Aria';
  try {
    const raw = window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY);
    return raw && raw.trim().length > 0 ? raw.trim().slice(0, 24) : 'Aria';
  } catch {
    return 'Aria';
  }
}

export function savePlayerName(name: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PLAYER_NAME_STORAGE_KEY, name.trim().slice(0, 24));
  } catch {
    // Ignore
  }
}
