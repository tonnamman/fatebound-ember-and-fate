import { ENEMY_ARCHETYPES } from './data/biomes.js';
import { CLASSES, getSkillDef } from './data/classes.js';
import { randomChance, pickOne } from './rng.js';
import type {
  BiomeId,
  BoonDef,
  CombatCommand,
  CombatLogEntry,
  CombatState,
  CombatUnit,
  ConsumableItem,
  EnemyIntentCategory,
  EnemySkillDef,
  MainClassId,
  Stats,
  StatusEffect,
  StatusEffectId,
  SubRoleId,
  SynergyCardDef,
  TimelineEntry,
} from './types.js';

export function computeEffectiveUnitStats(
  unit: CombatUnit,
  boons: BoonDef[] = []
): Stats & { atk: number; def: number; critChance: number } {
  const result: Stats & { atk: number; def: number; critChance: number } = {
    STR: unit.stats.STR,
    DEX: unit.stats.DEX,
    INT: unit.stats.INT,
    SPD: unit.stats.SPD,
    maxHp: unit.maxHp,
    maxMana: unit.maxMana,
    atk: unit.baseAtk ?? 0,
    def: 0,
    critChance: 0.05,
  };

  if (unit.isPlayer) {
    const slots: Array<'weapon' | 'helmet' | 'cloak'> = ['weapon', 'helmet', 'cloak'];
    for (const slot of slots) {
      const eq = unit.equipment[slot];
      if (!eq) continue;
      const lvl = eq.upgradeLevel ?? 0;
      result.STR += eq.statBonuses.STR ?? 0;
      result.DEX += eq.statBonuses.DEX ?? 0;
      result.INT += eq.statBonuses.INT ?? 0;
      result.SPD += eq.statBonuses.SPD ?? 0;
      result.maxHp += (eq.statBonuses.maxHp ?? 0) + (slot !== 'weapon' ? lvl * 6 : 0);
      result.maxMana += eq.statBonuses.maxMana ?? 0;
      result.atk += (eq.statBonuses.atk ?? 0) + (slot === 'weapon' ? lvl * 3 : 0);
      result.def += (eq.statBonuses.def ?? 0) + (slot !== 'weapon' ? lvl * 2 : 0);
      result.critChance += eq.statBonuses.critChance ?? 0;
    }

    for (const boon of boons) {
      if (!boon.statModifiers) continue;
      result.STR += boon.statModifiers.STR ?? 0;
      result.DEX += boon.statModifiers.DEX ?? 0;
      result.INT += boon.statModifiers.INT ?? 0;
      result.SPD += boon.statModifiers.SPD ?? 0;
      result.maxHp += boon.statModifiers.maxHp ?? 0;
      result.maxMana += boon.statModifiers.maxMana ?? 0;
      result.atk += boon.statModifiers.atk ?? 0;
      result.def += boon.statModifiers.def ?? 0;
      result.critChance += boon.statModifiers.critChance ?? 0;
    }
  } else if (!unit.isPlayer) {
    const arch = unit.enemyArchetypeId ? ENEMY_ARCHETYPES[unit.enemyArchetypeId] : undefined;
    if (unit.baseAtk !== undefined) {
      result.atk = unit.baseAtk;
    } else if (arch) {
      result.atk = arch.baseAtk;
    } else {
      result.atk = Math.max(8, unit.stats.STR);
    }
  }

  return result;
}

export function getUnitEffectiveSpd(unit: CombatUnit, boons: BoonDef[] = []): number {
  const eff = computeEffectiveUnitStats(unit, boons);
  let spd = eff.SPD;
  if (hasStatus(unit, 'spd_up')) spd += 4;
  if (hasStatus(unit, 'slow')) spd -= 3;
  if (hasStatus(unit, 'freeze')) spd -= 3;
  return Math.max(1, spd);
}

export function hasStatus(unit: CombatUnit, id: StatusEffectId): boolean {
  return unit.statuses.some((s) => s.id === id && s.duration > 0 && s.stacks > 0);
}

export function getStatusStacks(unit: CombatUnit, id: StatusEffectId): number {
  const found = unit.statuses.find((s) => s.id === id && s.duration > 0);
  return found ? found.stacks : 0;
}

function addStatus(
  unit: CombatUnit,
  id: StatusEffectId,
  stacks: number,
  duration: number,
  sourceUnitId: string
): void {
  const existing = unit.statuses.find((s) => s.id === id);
  const maxStacks = id === 'burn' ? 5 : 9;
  if (existing) {
    existing.stacks = Math.min(maxStacks, existing.stacks + stacks);
    existing.duration = Math.max(existing.duration, duration);
    existing.sourceUnitId = sourceUnitId;
  } else {
    unit.statuses.push({
      id,
      stacks: Math.min(maxStacks, stacks),
      duration,
      sourceUnitId,
    });
  }
}

function removeStatus(unit: CombatUnit, id: StatusEffectId): void {
  unit.statuses = unit.statuses.filter((s) => s.id !== id);
}

const DEBUFF_IDS: ReadonlySet<StatusEffectId> = new Set([
  'burn',
  'freeze',
  'bleed',
  'poison',
  'stun',
  'slow',
  'vulnerable',
]);

function cleanseDebuffs(unit: CombatUnit, count: number): number {
  let removed = 0;
  const remaining: StatusEffect[] = [];
  for (const st of unit.statuses) {
    if (removed < count && DEBUFF_IDS.has(st.id)) {
      removed += 1;
    } else {
      remaining.push(st);
    }
  }
  unit.statuses = remaining;
  return removed;
}

function compareTurnOrder(
  a: { unit: CombatUnit; effectiveSpd: number },
  b: { unit: CombatUnit; effectiveSpd: number }
): number {
  if (b.effectiveSpd !== a.effectiveSpd) {
    return b.effectiveSpd - a.effectiveSpd;
  }
  if (a.unit.isPlayer !== b.unit.isPlayer) {
    return a.unit.isPlayer ? -1 : 1;
  }
  if (a.unit.slotIndex !== b.unit.slotIndex) {
    return a.unit.slotIndex - b.unit.slotIndex;
  }
  return a.unit.id.localeCompare(b.unit.id);
}

function popNextUnitFromGauges(
  units: CombatUnit[],
  gauges: Record<string, number>,
  boons: BoonDef[] = []
): { winner: CombatUnit; effectiveSpd: number } | null {
  const alive = units.filter((u) => u.alive && u.hp > 0);
  if (alive.length === 0) return null;

  const entries = alive.map((unit) => {
    const effectiveSpd = getUnitEffectiveSpd(unit, boons);
    const gauge = gauges[unit.id] ?? 0;
    const ticks = Math.max(0, (100 - gauge) / Math.max(1, effectiveSpd));
    return { unit, effectiveSpd, ticks };
  });

  let minTicks = Infinity;
  for (const e of entries) {
    if (e.ticks < minTicks) minTicks = e.ticks;
  }

  for (const e of entries) {
    const nextVal = (gauges[e.unit.id] ?? 0) + minTicks * e.effectiveSpd;
    gauges[e.unit.id] = nextVal >= 100 - 1e-7 ? 100 : nextVal;
  }

  const ready = entries.filter((e) => (gauges[e.unit.id] ?? 0) >= 100 - 1e-7);
  ready.sort(compareTurnOrder);
  const chosen = ready[0];
  return chosen ? { winner: chosen.unit, effectiveSpd: chosen.effectiveSpd } : null;
}

export function computeTimeline(
  units: CombatUnit[],
  gauges: Record<string, number>,
  count = 6,
  boons: BoonDef[] = []
): TimelineEntry[] {
  const simUnits: CombatUnit[] = units
    .filter((u) => u.alive && u.hp > 0)
    .map((u) => ({
      ...u,
      statuses: u.statuses.map((s) => ({ ...s })),
    }));

  if (simUnits.length === 0 || count <= 0) return [];

  const simGauges: Record<string, number> = {};
  for (const u of simUnits) {
    simGauges[u.id] = gauges[u.id] ?? 0;
  }

  const timeline: TimelineEntry[] = [];
  let safety = 0;
  const maxIterations = count * 8 + 16;

  while (timeline.length < count && safety < maxIterations) {
    safety += 1;
    const popped = popNextUnitFromGauges(simUnits, simGauges, boons);
    if (!popped) break;

    const { winner, effectiveSpd } = popped;
    simGauges[winner.id] = 0;

    if (hasStatus(winner, 'stun')) {
      const stunSt = winner.statuses.find((s) => s.id === 'stun');
      if (stunSt) {
        stunSt.duration -= 1;
        if (stunSt.duration <= 0) {
          removeStatus(winner, 'stun');
        }
      }
      continue;
    }

    timeline.push({
      unitId: winner.id,
      name: winner.name,
      isPlayer: winner.isPlayer,
      classId: winner.classId,
      effectiveSpd,
      turnOffset: timeline.length,
    });
  }

  return timeline;
}

function getPrimaryStatValue(unit: CombatUnit, boons: BoonDef[]): number {
  const eff = computeEffectiveUnitStats(unit, boons);
  if (!unit.classId) return eff.STR;
  const primary = CLASSES[unit.classId].primaryStat;
  return eff[primary];
}

function chooseEnemyIntent(
  enemy: CombatUnit,
  heroes: CombatUnit[],
  rngState: number
): {
  intent: {
    category: EnemyIntentCategory;
    resolvedSkillId: string;
    resolvedTargetId?: string;
  };
  rngState: number;
} {
  const arch = enemy.enemyArchetypeId ? ENEMY_ARCHETYPES[enemy.enemyArchetypeId] : undefined;
  const skills: EnemySkillDef[] = arch?.skills ?? [
    {
      id: 'enemy_fallback_strike',
      nameTh: 'โจมตี',
      nameEn: 'Strike',
      category: 'HEAVY_ATTACK',
      targetType: 'single_hero',
      powerMultiplier: 1.0,
    },
  ];

  const { item: chosenSkill, nextState: s1 } = pickOne(rngState, skills);
  const aliveHeroes = heroes.filter((h) => h.alive && h.hp > 0);
  let targetId: string | undefined;

  if (chosenSkill.targetType === 'single_hero' && aliveHeroes.length > 0) {
    const taunting = aliveHeroes.find((h) => hasStatus(h, 'taunt'));
    if (taunting) {
      targetId = taunting.id;
    } else {
      const { item: targetHero, nextState: s2 } = pickOne(s1, aliveHeroes);
      targetId = targetHero.id;
      return {
        intent: {
          category: chosenSkill.category,
          resolvedSkillId: chosenSkill.id,
          resolvedTargetId: targetId,
        },
        rngState: s2,
      };
    }
  }

  return {
    intent: {
      category: chosenSkill.category,
      resolvedSkillId: chosenSkill.id,
      resolvedTargetId: targetId,
    },
    rngState: s1,
  };
}

function applyDamage(
  target: CombatUnit,
  rawDamage: number,
  options: { bypassShield?: boolean; isCrit?: boolean; targetDef?: number } = {}
): { hpDamage: number; shieldAbsorbed: number; totalDamage: number } {
  if (!target.alive || target.hp <= 0) {
    return { hpDamage: 0, shieldAbsorbed: 0, totalDamage: 0 };
  }

  let dmg = Math.max(1, Math.round(rawDamage));
  if (options.isCrit) {
    dmg = Math.round(dmg * 1.5);
  }
  if (hasStatus(target, 'vulnerable')) {
    dmg = Math.round(dmg * 1.25);
  }
  if (hasStatus(target, 'guarding')) {
    dmg = Math.max(1, Math.round(dmg * 0.5));
  }
  const def = options.targetDef ?? 0;
  if (!options.bypassShield && def > 0) {
    dmg = Math.max(1, dmg - Math.floor(def * 0.5));
  }

  let shieldAbsorbed = 0;
  let hpDamage = dmg;
  if (!options.bypassShield && target.shield > 0) {
    shieldAbsorbed = Math.min(target.shield, dmg);
    target.shield -= shieldAbsorbed;
    hpDamage = dmg - shieldAbsorbed;
  }

  target.hp = Math.max(0, target.hp - hpDamage);
  if (target.hp <= 0) {
    target.alive = false;
    target.shield = 0;
  }

  return { hpDamage, shieldAbsorbed, totalDamage: shieldAbsorbed + hpDamage };
}

function applyHealing(target: CombatUnit, rawHeal: number): number {
  if (!target.alive || target.hp <= 0) return 0;
  let heal = Math.max(1, Math.round(rawHeal));
  if (hasStatus(target, 'poison')) {
    heal = Math.max(1, Math.round(heal * 0.75));
  }
  const before = target.hp;
  target.hp = Math.min(target.maxHp, target.hp + heal);
  return target.hp - before;
}

function checkCombatResult(units: CombatUnit[]): 'ongoing' | 'victory' | 'defeat' {
  const heroesAlive = units.some((u) => u.isPlayer && u.alive && u.hp > 0);
  const enemiesAlive = units.some((u) => !u.isPlayer && u.alive && u.hp > 0);
  if (!heroesAlive) return 'defeat';
  if (!enemiesAlive) return 'victory';
  return 'ongoing';
}

function tickStartOfTurnStatuses(
  unit: CombatUnit,
  turnId: number,
  logs: CombatLogEntry[]
): void {
  removeStatus(unit, 'guarding');

  const burn = unit.statuses.find((s) => s.id === 'burn' && s.duration > 0);
  if (burn) {
    const dmg = 4 * burn.stacks;
    const dealt = applyDamage(unit, dmg);
    logs.push({
      turnId,
      actorId: unit.id,
      messageTh: `${unit.name} ได้รับความเสียหายจาก Burn ${dealt.totalDamage} หน่วย`,
      messageEn: `${unit.name} takes ${dealt.totalDamage} Burn damage.`,
    });
    burn.duration -= 1;
    if (burn.duration <= 0) removeStatus(unit, 'burn');
  }

  if (unit.alive) {
    const bleed = unit.statuses.find((s) => s.id === 'bleed' && s.duration > 0);
    if (bleed) {
      const dmg = 3 * bleed.stacks;
      const dealt = applyDamage(unit, dmg, { bypassShield: true });
      logs.push({
        turnId,
        actorId: unit.id,
        messageTh: `${unit.name} เสียเลือด (Bleed) ทะลุ Shield ${dealt.hpDamage} หน่วย`,
        messageEn: `${unit.name} suffers ${dealt.hpDamage} Bleed damage (bypasses Shield).`,
      });
      bleed.duration -= 1;
      if (bleed.duration <= 0) removeStatus(unit, 'bleed');
    }
  }
}

function tickEndOfTurnStatuses(
  unit: CombatUnit,
  turnId: number,
  logs: CombatLogEntry[],
  skipIds: Set<StatusEffectId>
): void {
  if (!unit.alive) return;

  const poison = unit.statuses.find((s) => s.id === 'poison' && s.duration > 0);
  if (poison) {
    const dmg = 3 * poison.stacks;
    const dealt = applyDamage(unit, dmg);
    logs.push({
      turnId,
      actorId: unit.id,
      messageTh: `${unit.name} ได้รับพิษ (Poison) ${dealt.totalDamage} หน่วย`,
      messageEn: `${unit.name} takes ${dealt.totalDamage} Poison damage.`,
    });
    poison.duration -= 1;
    if (poison.duration <= 0) removeStatus(unit, 'poison');
  }

  const keep: StatusEffect[] = [];
  for (const st of unit.statuses) {
    if (
      st.id === 'burn' ||
      st.id === 'bleed' ||
      st.id === 'poison' ||
      st.id === 'guarding' ||
      st.id === 'empowered' ||
      st.id === 'stun'
    ) {
      keep.push(st);
      continue;
    }
    if (skipIds.has(st.id)) {
      keep.push(st);
      continue;
    }
    st.duration -= 1;
    if (st.duration > 0) {
      keep.push(st);
    }
  }
  unit.statuses = keep;
}

function executeEnemyTurn(
  enemy: CombatUnit,
  units: CombatUnit[],
  turnId: number,
  logs: CombatLogEntry[],
  boons: BoonDef[],
  modeScaleDmg: number,
  rngState: number
): number {
  const heroes = units.filter((u) => u.isPlayer && u.alive && u.hp > 0);
  const allies = units.filter((u) => !u.isPlayer && u.alive && u.hp > 0);
  if (heroes.length === 0) return rngState;

  const arch = enemy.enemyArchetypeId ? ENEMY_ARCHETYPES[enemy.enemyArchetypeId] : undefined;
  let skill = arch?.skills.find((s) => s.id === enemy.intent?.resolvedSkillId);
  if (!skill) {
    skill = arch?.skills[0] ?? {
      id: 'enemy_fallback_strike',
      nameTh: 'โจมตี',
      nameEn: 'Strike',
      category: 'HEAVY_ATTACK',
      targetType: 'single_hero',
      powerMultiplier: 1.0,
    };
  }

  const effEnemy = computeEffectiveUnitStats(enemy, boons);
  let atkMult = hasStatus(enemy, 'atk_up') ? 1.25 : 1.0;
  atkMult *= modeScaleDmg;

  const selfSkip = new Set<StatusEffectId>();

  if (skill.targetType === 'self' || skill.targetType === 'all_allies') {
    const targets = skill.targetType === 'self' ? [enemy] : allies;
    if (skill.grantsShield) {
      enemy.shield += skill.grantsShield;
    }
    if (skill.healsSelfPercent) {
      applyHealing(enemy, Math.round(enemy.maxHp * skill.healsSelfPercent));
    }
    if (skill.appliesStatus) {
      for (const ally of targets) {
        addStatus(
          ally,
          skill.appliesStatus.id,
          skill.appliesStatus.stacks,
          skill.appliesStatus.duration,
          enemy.id
        );
        if (ally.id === enemy.id) selfSkip.add(skill.appliesStatus.id);
      }
    }
    logs.push({
      turnId,
      actorId: enemy.id,
      messageTh: `${enemy.name} ใช้ ${skill.nameTh}!`,
      messageEn: `${enemy.name} casts ${skill.nameEn}!`,
    });
  } else {
    const tauntingHero = heroes.find((h) => hasStatus(h, 'taunt'));
    const singleTarget =
      tauntingHero ??
      heroes.find((h) => h.id === enemy.intent?.resolvedTargetId) ??
      heroes[0];
    const targets = skill.targetType === 'all_heroes' ? heroes : [singleTarget];

    let totalDealt = 0;
    for (const target of targets) {
      const effTarget = computeEffectiveUnitStats(target, boons);
      const raw = effEnemy.atk * skill.powerMultiplier * atkMult;
      const res = applyDamage(target, raw, { targetDef: effTarget.def });
      totalDealt += res.totalDamage;
      if (target.alive && skill.appliesStatus) {
        addStatus(
          target,
          skill.appliesStatus.id,
          skill.appliesStatus.stacks,
          skill.appliesStatus.duration,
          enemy.id
        );
      }
    }

    logs.push({
      turnId,
      actorId: enemy.id,
      messageTh: `${enemy.name} ใช้ ${skill.nameTh} สร้างความเสียหาย ${totalDealt} หน่วย!`,
      messageEn: `${enemy.name} uses ${skill.nameEn} for ${totalDealt} damage!`,
    });
  }

  tickEndOfTurnStatuses(enemy, turnId, logs, selfSkip);

  // Roll next intent
  const nextIntentRes = chooseEnemyIntent(enemy, heroes, rngState);
  enemy.intent = nextIntentRes.intent;
  return nextIntentRes.rngState;
}

export function createCombatState(params: {
  waveId: string;
  biomeId: BiomeId;
  isBossWave: boolean;
  heroes: CombatUnit[];
  enemies: CombatUnit[];
  boons: BoonDef[];
  rngState: number;
  hasBlacksmithCampShield?: boolean;
}): { combat: CombatState; rngState: number } {
  let rng = params.rngState;

  const clonedHeroes: CombatUnit[] = params.heroes.map((h, idx) => {
    const eff = computeEffectiveUnitStats(h, params.boons);
    const startMana = Math.min(eff.maxMana, Math.round(eff.maxMana * 0.6));
    const bonusShield = params.hasBlacksmithCampShield ? 15 : 0;
    return {
      ...h,
      slotIndex: idx,
      maxHp: eff.maxHp,
      hp: Math.min(eff.maxHp, Math.max(h.hp, 1)),
      maxMana: eff.maxMana,
      mana: startMana,
      shield: bonusShield,
      statuses: [],
      alive: h.hp > 0,
    };
  });

  const clonedEnemies: CombatUnit[] = params.enemies.map((e, idx) => {
    const intentRes = chooseEnemyIntent(e, clonedHeroes, rng);
    rng = intentRes.rngState;
    return {
      ...e,
      slotIndex: idx,
      statuses: [],
      alive: e.hp > 0,
      intent: intentRes.intent,
    };
  });

  const units: CombatUnit[] = [...clonedHeroes, ...clonedEnemies];
  const gauges: Record<string, number> = {};
  for (const u of units) {
    gauges[u.id] = 0;
  }

  const logs: CombatLogEntry[] = [
    {
      turnId: 1,
      actorId: 'system',
      messageTh: 'การต่อสู้เริ่มต้นขึ้น! ฮีโร่พร้อมด้วยมานาเริ่มต้น 60%',
      messageEn: 'Combat begins! Heroes start Turn 1 at 60% Mana.',
      isHighlight: true,
    },
  ];

  let turnId = 1;
  let activeUnitId = clonedHeroes[0]?.id ?? units[0]?.id ?? '';
  let result: 'ongoing' | 'victory' | 'defeat' = 'ongoing';

  // Advance to first player hero turn (executing any faster opening enemy turns)
  let guardCount = 0;
  while (guardCount < 20) {
    guardCount += 1;
    const popped = popNextUnitFromGauges(units, gauges, params.boons);
    if (!popped) {
      result = checkCombatResult(units);
      break;
    }
    const actor = popped.winner;
    if (actor.isPlayer) {
      activeUnitId = actor.id;
      break;
    }

    // Enemy opens before first hero
    gauges[actor.id] = 0;
    rng = executeEnemyTurn(actor, units, turnId, logs, params.boons, 1.0, rng);
    result = checkCombatResult(units);
    if (result !== 'ongoing') break;
    turnId += 1;
  }

  const timeline = computeTimeline(units, gauges, 6, params.boons);

  return {
    combat: {
      waveId: params.waveId,
      biomeId: params.biomeId,
      isBossWave: params.isBossWave,
      turnId,
      activeUnitId,
      units,
      gauges,
      timeline,
      logs,
      result,
    },
    rngState: rng,
  };
}

function cloneCombat(combat: CombatState): CombatState {
  return {
    ...combat,
    units: combat.units.map((u) => ({
      ...u,
      stats: { ...u.stats },
      statuses: u.statuses.map((s) => ({ ...s })),
      evolvedSkillIds: [...u.evolvedSkillIds],
      equipment: {
        weapon: { ...u.equipment.weapon, statBonuses: { ...u.equipment.weapon.statBonuses } },
        helmet: { ...u.equipment.helmet, statBonuses: { ...u.equipment.helmet.statBonuses } },
        cloak: { ...u.equipment.cloak, statBonuses: { ...u.equipment.cloak.statBonuses } },
      },
      intent: u.intent ? { ...u.intent } : undefined,
    })),
    gauges: { ...combat.gauges },
    timeline: combat.timeline.map((t) => ({ ...t })),
    logs: [...combat.logs],
  };
}

export function resolveCombatCommand(
  combatInput: CombatState,
  command: CombatCommand,
  ctx: {
    boons: BoonDef[];
    synergies: SynergyCardDef[];
    consumables: ConsumableItem[];
    partySubRoles: SubRoleId[];
    partySubRoleTiers: Record<SubRoleId, 0 | 1 | 2 | 3>;
    rngState: number;
  }
): {
  combat: CombatState;
  consumables: ConsumableItem[];
  rngState: number;
  error?: string;
} {
  if (combatInput.result !== 'ongoing') {
    return {
      combat: combatInput,
      consumables: ctx.consumables,
      rngState: ctx.rngState,
      error: 'COMBAT_ALREADY_ENDED',
    };
  }

  if (command.turnId !== undefined && command.turnId !== combatInput.turnId) {
    return {
      combat: combatInput,
      consumables: ctx.consumables,
      rngState: ctx.rngState,
      error: 'STALE_TURN',
    };
  }

  if (command.unitId !== combatInput.activeUnitId) {
    return {
      combat: combatInput,
      consumables: ctx.consumables,
      rngState: ctx.rngState,
      error: 'NOT_ACTIVE_UNIT',
    };
  }

  const combat = cloneCombat(combatInput);
  const consumables = ctx.consumables.map((c) => ({ ...c }));
  let rng = ctx.rngState;

  const actor = combat.units.find((u) => u.id === combat.activeUnitId);
  if (!actor || !actor.alive) {
    return { combat: combatInput, consumables: ctx.consumables, rngState: ctx.rngState, error: 'INVALID_ACTOR' };
  }

  const effActor = computeEffectiveUnitStats(actor, ctx.boons);
  const hasSynergy = (tag: SynergyCardDef['triggerTag']) =>
    ctx.synergies.some((s) => s.triggerTag === tag);

  const enemies = combat.units.filter((u) => !u.isPlayer && u.alive && u.hp > 0);
  const allies = combat.units.filter((u) => u.isPlayer && u.alive && u.hp > 0);
  const selfSkipStatuses = new Set<StatusEffectId>();

  const gainHeroShield = (target: CombatUnit, amount: number) => {
    target.shield += amount;
    if (hasSynergy('aegis_echo')) {
      for (const ally of allies) {
        if (ally.id !== target.id) {
          ally.shield += 6;
        }
      }
    }
  };

  const applySynergyOnHit = (target: CombatUnit) => {
    if (!target.alive) return 0;
    let bonus = 0;
    if (hasSynergy('thermal_shock') && (hasStatus(target, 'burn') || hasStatus(target, 'freeze'))) {
      const res = applyDamage(target, 12);
      bonus += res.totalDamage;
      if (target.alive) addStatus(target, 'vulnerable', 1, 1, actor.id);
    }
    if (hasSynergy('venom_surge') && (hasStatus(target, 'poison') || hasStatus(target, 'bleed'))) {
      const res = applyDamage(target, 10);
      bonus += res.totalDamage;
      if (target.alive) addStatus(target, 'poison', 1, 2, actor.id);
    }
    return bonus;
  };

  // Validate and execute command
  if (command.type === 'BASIC_ATTACK') {
    const target = enemies.find((e) => e.id === command.targetId) ?? enemies[0];
    if (!target) {
      return { combat: combatInput, consumables: ctx.consumables, rngState: ctx.rngState, error: 'NO_TARGET' };
    }
    const primaryVal = getPrimaryStatValue(actor, ctx.boons);
    const critRes = randomChance(rng, effActor.critChance);
    rng = critRes.nextState;
    const atkMult = hasStatus(actor, 'atk_up') ? 1.25 : 1.0;
    const raw = (primaryVal * 1.0 + effActor.atk) * atkMult;
    const dealt = applyDamage(target, raw, { isCrit: critRes.hit });
    const synDmg = applySynergyOnHit(target);
    actor.mana = Math.min(actor.maxMana, actor.mana + 15);
    combat.logs.push({
      turnId: combat.turnId,
      actorId: actor.id,
      messageTh: `${actor.name} โจมตีปกติใส่ ${target.name} ${dealt.totalDamage + synDmg} หน่วย (+15 Mana)`,
      messageEn: `${actor.name} strikes ${target.name} for ${dealt.totalDamage + synDmg} damage (+15 Mana).`,
    });
  } else if (command.type === 'GUARD') {
    const shieldGain = 14 + Math.floor(actor.maxHp * 0.14) + effActor.def;
    gainHeroShield(actor, shieldGain);
    addStatus(actor, 'guarding', 1, 2, actor.id);
    selfSkipStatuses.add('guarding');
    actor.mana = Math.min(actor.maxMana, actor.mana + 15);
    combat.logs.push({
      turnId: combat.turnId,
      actorId: actor.id,
      messageTh: `${actor.name} ${command.isAutoGuard ? '(Auto-Guard) ' : ''}ตั้งการ์ดได้ +${shieldGain} Shield & ลดความเสียหาย 50% (+15 Mana)`,
      messageEn: `${actor.name} ${command.isAutoGuard ? '(Auto-Guard) ' : ''}Guards for +${shieldGain} Shield & 50% DR (+15 Mana).`,
    });
  } else if (command.type === 'FOCUS') {
    let manaGain = 35;
    if (hasSynergy('ember_focus')) {
      manaGain += 10;
      gainHeroShield(actor, 12);
    }
    actor.mana = Math.min(actor.maxMana, actor.mana + manaGain);
    addStatus(actor, 'empowered', 1, 2, actor.id);
    addStatus(actor, 'spd_up', 1, 1, actor.id);
    selfSkipStatuses.add('spd_up');
    selfSkipStatuses.add('empowered');
    combat.logs.push({
      turnId: combat.turnId,
      actorId: actor.id,
      messageTh: `${actor.name} ใช้ Focus ฟื้นฟู +${manaGain} Mana และติด Empowered & +SPD!`,
      messageEn: `${actor.name} Focuses, restoring +${manaGain} Mana and gaining Empowered & +SPD!`,
    });
  } else if (command.type === 'USE_ITEM') {
    const itemIdx = consumables.findIndex(
      (c) => (command.itemId ? c.id === command.itemId : true) && c.quantity > 0
    );
    if (itemIdx === -1) {
      return { combat: combatInput, consumables: ctx.consumables, rngState: ctx.rngState, error: 'NO_CONSUMABLE' };
    }
    const item = consumables[itemIdx];
    const hasAlchemist = ctx.partySubRoles.includes('alchemist');
    const alchT3 = (ctx.partySubRoleTiers.alchemist ?? 0) >= 3;
    const potencyMult = hasAlchemist ? 1.2 : 1.0;
    const target = allies.find((a) => a.id === command.targetId) ?? actor;

    if (item.kind === 'heal_potion') {
      const healed = applyHealing(target, Math.round(item.power * potencyMult));
      if (alchT3) cleanseDebuffs(target, 1);
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ใช้ ${item.nameTh} ฟื้นฟู ${target.name} +${healed} HP`,
        messageEn: `${actor.name} uses ${item.nameEn} on ${target.name} (+${healed} HP).`,
      });
    } else if (item.kind === 'mana_potion') {
      const manaGain = Math.round(item.power * potencyMult);
      target.mana = Math.min(target.maxMana, target.mana + manaGain);
      if (alchT3) cleanseDebuffs(target, 1);
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ใช้ ${item.nameTh} ฟื้นฟู ${target.name} +${manaGain} Mana`,
        messageEn: `${actor.name} uses ${item.nameEn} on ${target.name} (+${manaGain} Mana).`,
      });
    } else {
      const healed = applyHealing(target, Math.round(item.power * potencyMult));
      const manaGain = Math.round(item.power * potencyMult);
      target.mana = Math.min(target.maxMana, target.mana + manaGain);
      addStatus(target, 'empowered', 1, 2, actor.id);
      if (alchT3) cleanseDebuffs(target, 1);
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ใช้ ${item.nameTh} ฟื้นฟู +${healed} HP / +${manaGain} Mana`,
        messageEn: `${actor.name} uses ${item.nameEn} (+${healed} HP / +${manaGain} Mana).`,
      });
    }

    item.quantity -= 1;
    if (item.quantity <= 0) {
      consumables.splice(itemIdx, 1);
    }
  } else if (command.type === 'SKILL') {
    if (!actor.classId || !command.skillId) {
      return { combat: combatInput, consumables: ctx.consumables, rngState: ctx.rngState, error: 'INVALID_SKILL' };
    }
    const baseSkill = getSkillDef(actor.classId, command.skillId);
    if (!baseSkill) {
      return { combat: combatInput, consumables: ctx.consumables, rngState: ctx.rngState, error: 'SKILL_NOT_FOUND' };
    }

    const isEvolved =
      actor.evolvedSkillIds.includes(baseSkill.id) ||
      (baseSkill.evolved ? actor.evolvedSkillIds.includes(baseSkill.evolved.id) : false);
    const skillPower = isEvolved && baseSkill.evolved ? baseSkill.evolved.basePower : baseSkill.basePower;
    const manaCost = isEvolved && baseSkill.evolved ? baseSkill.evolved.manaCost : baseSkill.manaCost;
    const skillNameTh = isEvolved && baseSkill.evolved ? baseSkill.evolved.nameTh : baseSkill.nameTh;
    const skillNameEn = isEvolved && baseSkill.evolved ? baseSkill.evolved.nameEn : baseSkill.nameEn;

    if (actor.mana < manaCost) {
      return { combat: combatInput, consumables: ctx.consumables, rngState: ctx.rngState, error: 'INSUFFICIENT_MANA' };
    }
    actor.mana -= manaCost;

    const wasEmpowered = hasStatus(actor, 'empowered');
    if (wasEmpowered) removeStatus(actor, 'empowered');
    const empowerMult = wasEmpowered ? 1.25 : 1.0;
    const atkMult = (hasStatus(actor, 'atk_up') ? 1.25 : 1.0) * empowerMult;
    const primaryStat = getPrimaryStatValue(actor, ctx.boons);

    const singleEnemy = enemies.find((e) => e.id === command.targetId) ?? enemies[0];
    const singleAlly = allies.find((a) => a.id === command.targetId) ?? actor;

    const tryInterruptEnemy = (targetEnemy: CombatUnit) => {
      if (
        targetEnemy.alive &&
        targetEnemy.intent &&
        (targetEnemy.intent.category === 'CAST_BUFF' ||
          targetEnemy.intent.category === 'SPECIAL_MYSTERY')
      ) {
        const arch = targetEnemy.enemyArchetypeId
          ? ENEMY_ARCHETYPES[targetEnemy.enemyArchetypeId]
          : undefined;
        const basicAttack = arch?.skills.find((s) => s.category === 'HEAVY_ATTACK');
        targetEnemy.intent = {
          category: 'HEAVY_ATTACK',
          resolvedSkillId: basicAttack?.id ?? 'enemy_fallback_strike',
          resolvedTargetId: actor.id,
        };
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} ขัดจังหวะ ${targetEnemy.name} สำเร็จ!`,
          messageEn: `${actor.name} interrupted ${targetEnemy.name}'s cast!`,
          isHighlight: true,
        });
      }
    };

    // Execute class-specific skills faithfully
    if (baseSkill.id === 'vanguard_shield_bash') {
      if (singleEnemy) {
        const raw = (primaryStat * skillPower + effActor.atk) * atkMult;
        const dealt = applyDamage(singleEnemy, raw);
        applySynergyOnHit(singleEnemy);
        if (singleEnemy.alive) {
          addStatus(singleEnemy, 'stun', 1, 1, actor.id);
          if (isEvolved) addStatus(singleEnemy, 'vulnerable', 1, 2, actor.id);
          tryInterruptEnemy(singleEnemy);
        }
        gainHeroShield(actor, isEvolved ? 22 : 12);
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} ใช้ ${skillNameTh} ใส่ ${singleEnemy.name} (${dealt.totalDamage} dmg + Stun)`,
          messageEn: `${actor.name} uses ${skillNameEn} on ${singleEnemy.name} (${dealt.totalDamage} dmg + Stun).`,
          isHighlight: true,
        });
      }
    } else if (baseSkill.id === 'vanguard_iron_bulwark') {
      const selfShield = isEvolved ? 40 : 28;
      const allyShield = isEvolved ? 16 : 8;
      gainHeroShield(actor, selfShield);
      addStatus(actor, 'taunt', 1, 2, actor.id);
      selfSkipStatuses.add('taunt');
      for (const ally of allies) {
        if (ally.id !== actor.id) {
          gainHeroShield(ally, allyShield);
          if (isEvolved) addStatus(ally, 'atk_up', 1, 2, actor.id);
        }
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ใช้ ${skillNameTh} (+${selfShield} Shield, Taunt, +${allyShield} Shield เพื่อน)`,
        messageEn: `${actor.name} casts ${skillNameEn} (+${selfShield} Shield, Taunt, +${allyShield} party Shield).`,
      });
    } else if (baseSkill.id === 'vanguard_seismic_cleave') {
      const shieldBonus = Math.round(actor.shield * (isEvolved ? 0.8 : 0.5));
      let total = 0;
      for (const foe of enemies) {
        const raw = (primaryStat * skillPower + effActor.atk + shieldBonus) * atkMult;
        const res = applyDamage(foe, raw);
        total += res.totalDamage;
        applySynergyOnHit(foe);
        if (foe.alive && isEvolved) {
          addStatus(foe, 'burn', 2, 2, actor.id);
        }
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ใช้ ${skillNameTh} กวาดศัตรูทั้งหมด (${total} ความเสียหายรวม)`,
        messageEn: `${actor.name} unleashes ${skillNameEn} across all enemies (${total} total dmg).`,
      });
    } else if (baseSkill.id === 'arcanist_ember_volley') {
      let total = 0;
      const burnStacks = isEvolved ? 3 : 2;
      for (const foe of enemies) {
        const raw = (primaryStat * skillPower + effActor.atk) * atkMult;
        const res = applyDamage(foe, raw);
        total += res.totalDamage;
        if (foe.alive) {
          addStatus(foe, 'burn', burnStacks, 2, actor.id);
          if (isEvolved) addStatus(foe, 'vulnerable', 1, 1, actor.id);
          applySynergyOnHit(foe);
        }
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ร่าย ${skillNameTh} ใส่ศัตรูทั้งหมด + Burn ${burnStacks} ชั้น`,
        messageEn: `${actor.name} casts ${skillNameEn} on all foes (${total} dmg + ${burnStacks} Burn).`,
      });
    } else if (baseSkill.id === 'arcanist_frost_nova') {
      let total = 0;
      const freezeStacks = isEvolved ? 2 : 1;
      for (const foe of enemies) {
        const raw = (primaryStat * skillPower + effActor.atk) * atkMult;
        const res = applyDamage(foe, raw);
        total += res.totalDamage;
        if (foe.alive) {
          addStatus(foe, 'freeze', freezeStacks, 2, actor.id);
          applySynergyOnHit(foe);
        }
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ร่าย ${skillNameTh} ใส่ศัตรูทั้งหมด + Freeze (-3 SPD)`,
        messageEn: `${actor.name} casts ${skillNameEn} on all foes (${total} dmg + Freeze -3 SPD).`,
      });
    } else if (baseSkill.id === 'arcanist_arcane_detonation') {
      if (singleEnemy) {
        const burnCount = getStatusStacks(singleEnemy, 'burn');
        const freezeCount = getStatusStacks(singleEnemy, 'freeze');
        const consumed = burnCount + freezeCount;
        removeStatus(singleEnemy, 'burn');
        removeStatus(singleEnemy, 'freeze');
        const perStack = isEvolved ? 18 : 12;
        const raw = (primaryStat * skillPower + effActor.atk + consumed * perStack) * atkMult;
        const dealt = applyDamage(singleEnemy, raw);
        const refund = isEvolved ? 25 : 15;
        actor.mana = Math.min(actor.maxMana, actor.mana + refund);

        if (isEvolved) {
          const splash = Math.round(dealt.totalDamage * 0.35);
          for (const foe of enemies) {
            if (foe.id !== singleEnemy.id) {
              applyDamage(foe, splash);
            }
          }
        }
        applySynergyOnHit(singleEnemy);
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} จุดระเบิด ${skillNameTh} (ดูด ${consumed} ธาตุ) ใส่ ${singleEnemy.name} ${dealt.totalDamage} dmg (+${refund} Mana)`,
          messageEn: `${actor.name} detonates ${skillNameEn} (${consumed} stacks consumed) on ${singleEnemy.name} for ${dealt.totalDamage} dmg (+${refund} Mana)!`,
          isHighlight: true,
        });
      }
    } else if (baseSkill.id === 'shadowblade_twin_fang') {
      if (singleEnemy) {
        let total = 0;
        const bonusCrit = isEvolved ? 0.4 : 0.25;
        for (let hit = 0; hit < 2; hit++) {
          if (!singleEnemy.alive) break;
          const critRes = randomChance(rng, Math.min(0.95, effActor.critChance + bonusCrit));
          rng = critRes.nextState;
          const raw = (primaryStat * skillPower + effActor.atk * 0.65) * atkMult;
          const res = applyDamage(singleEnemy, raw, { isCrit: critRes.hit });
          total += res.totalDamage;
        }
        if (singleEnemy.alive) {
          addStatus(singleEnemy, 'bleed', isEvolved ? 2 : 1, 2, actor.id);
          applySynergyOnHit(singleEnemy);
        }
        if (hasSynergy('blood_conduit')) {
          applyHealing(actor, 8);
          actor.mana = Math.min(actor.maxMana, actor.mana + 8);
        }
        if (isEvolved) {
          addStatus(actor, 'empowered', 1, 2, actor.id);
          selfSkipStatuses.add('empowered');
        }
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} ใช้ ${skillNameTh} ฟัน 2 จังหวะใส่ ${singleEnemy.name} (${total} dmg + Bleed)`,
          messageEn: `${actor.name} strikes ${singleEnemy.name} twice with ${skillNameEn} (${total} dmg + Bleed).`,
        });
      }
    } else if (baseSkill.id === 'shadowblade_venomous_interrupt') {
      if (singleEnemy) {
        const raw = (primaryStat * skillPower + effActor.atk) * atkMult;
        const dealt = applyDamage(singleEnemy, raw, { bypassShield: true });
        if (singleEnemy.alive) {
          addStatus(singleEnemy, 'poison', isEvolved ? 3 : 2, 2, actor.id);
          if (isEvolved) addStatus(singleEnemy, 'slow', 1, 2, actor.id);
          tryInterruptEnemy(singleEnemy);
          applySynergyOnHit(singleEnemy);
        }
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} ใช้ ${skillNameTh} ใส่ ${singleEnemy.name} (${dealt.hpDamage} dmg + Poison + ขัดจังหวะ)`,
          messageEn: `${actor.name} uses ${skillNameEn} on ${singleEnemy.name} (${dealt.hpDamage} dmg + Poison + Interrupt).`,
          isHighlight: true,
        });
      }
    } else if (baseSkill.id === 'shadowblade_shadowstep_execution') {
      if (singleEnemy) {
        const debuffCount = singleEnemy.statuses.filter((s) => DEBUFF_IDS.has(s.id)).length;
        const perDebuff = isEvolved ? 0.45 : 0.3;
        const raw = (primaryStat * skillPower + effActor.atk) * (1 + debuffCount * perDebuff) * atkMult;
        const dealt = applyDamage(singleEnemy, raw);
        applySynergyOnHit(singleEnemy);
        if (isEvolved && !singleEnemy.alive) {
          actor.mana = Math.min(actor.maxMana, actor.mana + 20);
        }
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} ใช้ ${skillNameTh} (${debuffCount} Debuffs) สังหารใส่ ${singleEnemy.name} ${dealt.totalDamage} dmg!`,
          messageEn: `${actor.name} executes ${singleEnemy.name} with ${skillNameEn} (${debuffCount} debuffs) for ${dealt.totalDamage} dmg!`,
          isHighlight: true,
        });
      }
    } else if (baseSkill.id === 'warden_radiant_mend') {
      const targetAlly = singleAlly;
      const healBase = (skillPower + effActor.INT * (isEvolved ? 2.2 : 1.8)) * empowerMult;
      const healed = applyHealing(targetAlly, healBase);
      cleanseDebuffs(targetAlly, isEvolved ? 99 : 1);
      if (isEvolved) {
        gainHeroShield(targetAlly, 15);
      }
      if (hasSynergy('battle_hymn')) {
        targetAlly.mana = Math.min(targetAlly.maxMana, targetAlly.mana + 8);
        addStatus(targetAlly, 'empowered', 1, 2, actor.id);
        if (targetAlly.id === actor.id) selfSkipStatuses.add('empowered');
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ร่าย ${skillNameTh} ฟื้นฟู ${targetAlly.name} +${healed} HP และล้างสถานะ`,
        messageEn: `${actor.name} casts ${skillNameEn} on ${targetAlly.name} (+${healed} HP & Cleanse).`,
      });
    } else if (baseSkill.id === 'warden_banner_of_zeal') {
      const manaBonus = isEvolved ? 18 : 10;
      for (const ally of allies) {
        addStatus(ally, 'atk_up', 1, 2, actor.id);
        addStatus(ally, 'spd_up', 1, 2, actor.id);
        if (isEvolved || hasSynergy('battle_hymn')) {
          addStatus(ally, 'empowered', 1, 2, actor.id);
        }
        ally.mana = Math.min(
          ally.maxMana,
          ally.mana + manaBonus + (hasSynergy('battle_hymn') ? 8 : 0)
        );
        if (ally.id === actor.id) {
          selfSkipStatuses.add('atk_up');
          selfSkipStatuses.add('spd_up');
          selfSkipStatuses.add('empowered');
        }
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: actor.id,
        messageTh: `${actor.name} ชู ${skillNameTh} มอบ ATK Up, SPD Up และ +${manaBonus} Mana ทั้งปาร์ตี้!`,
        messageEn: `${actor.name} raises ${skillNameEn} granting ATK Up, SPD Up & +${manaBonus} Mana to all allies!`,
        isHighlight: true,
      });
    } else if (baseSkill.id === 'warden_holy_strike') {
      if (singleEnemy) {
        const raw = (primaryStat * skillPower + effActor.atk) * atkMult;
        const dealt = applyDamage(singleEnemy, raw);
        applySynergyOnHit(singleEnemy);
        if (isEvolved) {
          for (const ally of allies) {
            applyHealing(ally, Math.round(dealt.totalDamage * 0.35));
          }
        } else {
          const lowest = [...allies].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          if (lowest) {
            applyHealing(lowest, Math.round(dealt.totalDamage * 0.4));
          }
        }
        combat.logs.push({
          turnId: combat.turnId,
          actorId: actor.id,
          messageTh: `${actor.name} ฟาด ${skillNameTh} ใส่ ${singleEnemy.name} ${dealt.totalDamage} dmg พร้อมฮีลปาร์ตี้!`,
          messageEn: `${actor.name} strikes ${singleEnemy.name} with ${skillNameEn} (${dealt.totalDamage} dmg) and heals allies!`,
        });
      }
    }
  }

  // End of actor's turn
  tickEndOfTurnStatuses(actor, combat.turnId, combat.logs, selfSkipStatuses);
  combat.gauges[actor.id] = 0;

  let result = checkCombatResult(combat.units);
  if (result !== 'ongoing') {
    combat.result = result;
    combat.timeline = [];
    return { combat, consumables, rngState: rng };
  }

  // Advance turns through enemies and stunned units until next alive non-stunned hero
  let safety = 0;
  while (safety < 40) {
    safety += 1;
    combat.turnId += 1;
    const popped = popNextUnitFromGauges(combat.units, combat.gauges, ctx.boons);
    if (!popped) {
      result = checkCombatResult(combat.units);
      break;
    }

    const nextUnit = popped.winner;
    tickStartOfTurnStatuses(nextUnit, combat.turnId, combat.logs);
    result = checkCombatResult(combat.units);
    if (result !== 'ongoing') break;

    if (!nextUnit.alive) {
      combat.gauges[nextUnit.id] = 0;
      continue;
    }

    if (hasStatus(nextUnit, 'stun')) {
      const stunSt = nextUnit.statuses.find((s) => s.id === 'stun');
      if (stunSt) {
        stunSt.duration -= 1;
        if (stunSt.duration <= 0) removeStatus(nextUnit, 'stun');
      }
      combat.logs.push({
        turnId: combat.turnId,
        actorId: nextUnit.id,
        messageTh: `${nextUnit.name} ติดสถานะ Stun ข้ามเทิร์น!`,
        messageEn: `${nextUnit.name} is Stunned and skips its turn!`,
      });
      tickEndOfTurnStatuses(nextUnit, combat.turnId, combat.logs, new Set());
      combat.gauges[nextUnit.id] = 0;
      result = checkCombatResult(combat.units);
      if (result !== 'ongoing') break;
      continue;
    }

    if (nextUnit.isPlayer) {
      combat.activeUnitId = nextUnit.id;
      break;
    }

    // Enemy turn
    combat.gauges[nextUnit.id] = 0;
    rng = executeEnemyTurn(nextUnit, combat.units, combat.turnId, combat.logs, ctx.boons, 1.0, rng);
    result = checkCombatResult(combat.units);
    if (result !== 'ongoing') break;
  }

  combat.result = result;
  combat.timeline =
    result === 'ongoing' ? computeTimeline(combat.units, combat.gauges, 6, ctx.boons) : [];

  return {
    combat,
    consumables,
    rngState: rng,
  };
}

export function chooseBotCombatCommand(
  combat: CombatState,
  unitId: string,
  rngState: number
): { command: CombatCommand; rngState: number } {
  const actor = combat.units.find((u) => u.id === unitId);
  const enemies = combat.units.filter((u) => !u.isPlayer && u.alive && u.hp > 0);
  const allies = combat.units.filter((u) => u.isPlayer && u.alive && u.hp > 0);

  if (!actor || enemies.length === 0) {
    return {
      command: { unitId, turnId: combat.turnId, type: 'GUARD', isAutoGuard: true },
      rngState,
    };
  }

  // Prioritize lowest-HP enemy deterministically
  const sortedEnemies = [...enemies].sort((a, b) => a.hp - b.hp || a.slotIndex - b.slotIndex);
  const primaryTarget = sortedEnemies[0];
  const castingEnemy = enemies.find(
    (e) =>
      e.intent &&
      (e.intent.category === 'CAST_BUFF' || e.intent.category === 'SPECIAL_MYSTERY')
  );
  const injuredAlly = [...allies].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];

  const classId: MainClassId | undefined = actor.classId;
  if (classId) {
    const cls = CLASSES[classId];
    // Warden heals injured ally if below 65% HP
    if (
      classId === 'warden' &&
      injuredAlly &&
      injuredAlly.hp / injuredAlly.maxHp < 0.65 &&
      actor.mana >= cls.skills[0].manaCost
    ) {
      return {
        command: {
          unitId,
          turnId: combat.turnId,
          type: 'SKILL',
          skillId: cls.skills[0].id,
          targetId: injuredAlly.id,
        },
        rngState,
      };
    }

    // Interrupt casting enemy if Vanguard or Shadowblade has mana
    if (castingEnemy && (classId === 'vanguard' || classId === 'shadowblade')) {
      const interruptSkill = classId === 'vanguard' ? cls.skills[0] : cls.skills[1];
      if (actor.mana >= interruptSkill.manaCost) {
        return {
          command: {
            unitId,
            turnId: combat.turnId,
            type: 'SKILL',
            skillId: interruptSkill.id,
            targetId: castingEnemy.id,
          },
          rngState,
        };
      }
    }

    // Arcanist Arcane Detonation if target has burn or freeze
    if (
      classId === 'arcanist' &&
      (hasStatus(primaryTarget, 'burn') || hasStatus(primaryTarget, 'freeze')) &&
      actor.mana >= cls.skills[2].manaCost
    ) {
      return {
        command: {
          unitId,
          turnId: combat.turnId,
          type: 'SKILL',
          skillId: cls.skills[2].id,
          targetId: primaryTarget.id,
        },
        rngState,
      };
    }

    // Use highest affordable offensive/buff skill
    const affordable = [...cls.skills]
      .reverse()
      .find((s) => actor.mana >= s.manaCost);
    if (affordable) {
      const targetId =
        affordable.targetType === 'single_ally'
          ? injuredAlly?.id ?? actor.id
          : affordable.targetType === 'single_enemy'
          ? primaryTarget.id
          : undefined;
      return {
        command: {
          unitId,
          turnId: combat.turnId,
          type: 'SKILL',
          skillId: affordable.id,
          targetId,
        },
        rngState,
      };
    }
  }

  // Low HP guard vs Focus vs Basic Attack
  if (actor.hp / actor.maxHp < 0.35 && actor.shield < 10) {
    return {
      command: { unitId, turnId: combat.turnId, type: 'GUARD' },
      rngState,
    };
  }
  if (actor.mana < 20) {
    return {
      command: { unitId, turnId: combat.turnId, type: 'FOCUS' },
      rngState,
    };
  }

  const { item: chosenTarget, nextState } = pickOne(rngState, sortedEnemies);
  return {
    command: {
      unitId,
      turnId: combat.turnId,
      type: 'BASIC_ATTACK',
      targetId: chosenTarget.id,
    },
    rngState: nextState,
  };
}
