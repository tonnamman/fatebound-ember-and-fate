import { computeEffectiveUnitStats, createCombatState, resolveCombatCommand } from './combat.js';
import {
  BIOMES,
  ENEMY_ARCHETYPES,
  ENEMY_WAVES,
  getBiomeForStep,
  getNormalWavesForBiome,
} from './data/biomes.js';
import { EVENTS, getEventsForBiome } from './data/cardsEvents.js';
import { CLASSES } from './data/classes.js';
import {
  BOONS,
  CONSUMABLE_TEMPLATES,
  EQUIPMENT_CATALOG,
  RUNES,
  SYNERGY_CARDS,
  getEquipmentForClass,
} from './data/itemsBoons.js';
import { calculateRunRewards, createDefaultMeta, getMetaStatBonuses } from './meta.js';
import { normalizeSeed, pickOne, randomChance, shuffleDeterministic } from './rng.js';
import type {
  BiomeId,
  BoonDef,
  CombatUnit,
  ConsumableItem,
  EncounterCard,
  EquipmentItem,
  EquipmentSlot,
  EventChoice,
  EventResolution,
  GameMode,
  LootOption,
  LootState,
  MainClassId,
  MetaProgressionState,
  PlayerLoadout,
  Rarity,
  RunAction,
  RunState,
  ShopItem,
  ShopState,
  Stats,
  SubRoleId,
} from './types.js';

export function getEffectiveHeroStats(
  hero: CombatUnit,
  boons: BoonDef[]
): Stats & { atk: number; def: number; critChance: number } {
  return computeEffectiveUnitStats(hero, boons);
}

function makeCard(
  index: 0 | 1 | 2,
  biomeId: BiomeId,
  type: EncounterCard['type'],
  extras: Partial<EncounterCard> = {}
): EncounterCard {
  const defaults: Record<
    EncounterCard['type'],
    { titleTh: string; titleEn: string; subtitleTh: string; subtitleEn: string; artKey: string; dangerRating: 1 | 2 | 3 }
  > = {
    monster: {
      titleTh: 'การปะทะมอนสเตอร์',
      titleEn: 'Monster Skirmish',
      subtitleTh: 'ต่อสู้เพื่อชิง Boon และทรัพยากร',
      subtitleEn: 'Fight foes for Boons, Gold, and Materials',
      artKey: '/assets/cards/monster.png',
      dangerRating: 2,
    },
    elite: {
      titleTh: 'ศัตรูระดับอีลิท',
      titleEn: 'Elite Encounter',
      subtitleTh: 'อันตรายสูง แต่รางวัลล้ำค่ายิ่งกว่า',
      subtitleEn: 'High danger with elevated Rare rewards',
      artKey: '/assets/cards/monster.png',
      dangerRating: 3,
    },
    mini_boss: {
      titleTh: 'ผู้พิทักษ์ประจำด่าน (Mini-Boss)',
      titleEn: 'Biome Guardian (Mini-Boss)',
      subtitleTh: 'เอาชนะเพื่อผ่านเข้าสู่ไบโอมถัดไป',
      subtitleEn: 'Defeat the guardian to advance deeper',
      artKey: '/assets/cards/boss.png',
      dangerRating: 3,
    },
    final_boss: {
      titleTh: 'บอสใหญ่: อสูรแกนอัคคี',
      titleEn: 'Final Boss: Embercore Colossus',
      subtitleTh: 'ศึกตัดสินชะตากรรมขั้นสุดท้าย',
      subtitleEn: 'The final trial of Ember & Fate',
      artKey: '/assets/cards/boss.png',
      dangerRating: 3,
    },
    event: {
      titleTh: 'เหตุการณ์ปริศนา',
      titleEn: 'Mystery Event',
      subtitleTh: 'ทดสอบค่าสถานะ STR/DEX/INT หรือเลือกแลกเปลี่ยน',
      subtitleEn: 'Resolve a Stat-Check or resource trade-off',
      artKey: '/assets/cards/event.png',
      dangerRating: 2,
    },
    shop: {
      titleTh: 'ร้านค้าพเนจร',
      titleEn: 'Wandering Shop',
      subtitleTh: 'ซื้ออุปกรณ์ โพชั่น และ Boon ด้วย Gold',
      subtitleEn: 'Trade Gold for Gear, Boons, and Potions',
      artKey: '/assets/cards/shop.png',
      dangerRating: 1,
    },
    campfire: {
      titleTh: 'แคมป์ไฟพักแรม',
      titleEn: 'Ember Campfire',
      subtitleTh: 'พักฟื้น HP/Mana อัปเกรด ตีเหล็ก หรือปรุงยา',
      subtitleEn: 'Rest, Upgrade, Reforge, or Brew Potions',
      artKey: '/assets/cards/campfire.png',
      dangerRating: 1,
    },
    treasure: {
      titleTh: 'หีบสมบัติโบราณ',
      titleEn: 'Ancient Treasure',
      subtitleTh: 'เปิดหีบรับ Materials, Gold และอุปกรณ์ฟรี',
      subtitleEn: 'Claim free Gold, Materials, and Loot',
      artKey: '/assets/cards/treasure.png',
      dangerRating: 1,
    },
    secret: {
      titleTh: 'เส้นทางลับแห่งเงา (Secret Node)',
      titleEn: 'Secret Sanctuary Node',
      subtitleTh: 'ค้นพบโดย Scout T3: รางวัลใหญ่โดยไม่ต้องสู้บอส!',
      subtitleEn: 'Scout T3 discovery: Rich rewards & bypass Mini-Boss!',
      artKey: '/assets/cards/secret.png',
      dangerRating: 1,
    },
  };

  const base = defaults[type];
  return {
    index,
    type,
    biomeId,
    titleTh: extras.titleTh ?? base.titleTh,
    titleEn: extras.titleEn ?? base.titleEn,
    subtitleTh: extras.subtitleTh ?? base.subtitleTh,
    subtitleEn: extras.subtitleEn ?? base.subtitleEn,
    artKey: extras.artKey ?? base.artKey,
    dangerRating: extras.dangerRating ?? base.dangerRating,
    eventId: extras.eventId,
    enemyWaveId: extras.enemyWaveId,
    isSecretNode: extras.isSecretNode,
  };
}

function generateStepCards(params: {
  step: number;
  partySubRoleTiers: Record<SubRoleId, 0 | 1 | 2 | 3>;
  rngState: number;
  secretAlreadySpawned?: boolean;
}): { cards: EncounterCard[]; rngState: number; spawnedSecret: boolean } {
  const { step, partySubRoleTiers } = params;
  let rng = params.rngState;
  const biomeId = getBiomeForStep(step);
  const scoutTier = partySubRoleTiers.scout ?? 0;

  if (step >= 12) {
    const bossWave = ENEMY_WAVES.wave_mine_finalboss;
    const cards: EncounterCard[] = [0, 1, 2].map((idx) =>
      makeCard(idx as 0 | 1 | 2, biomeId, 'final_boss', {
        titleTh: bossWave.titleTh,
        titleEn: bossWave.titleEn,
        enemyWaveId: bossWave.id,
      })
    );
    return { cards, rngState: rng, spawnedSecret: false };
  }

  if (step === 4 || step === 8) {
    const miniWaveId = BIOMES[biomeId].miniBossWaveId ?? 'wave_forest_miniboss';
    const miniWave = ENEMY_WAVES[miniWaveId];
    let spawnSecret = false;
    if (scoutTier >= 3) {
      if (step === 8 && !params.secretAlreadySpawned) {
        spawnSecret = true;
      } else {
        const roll = randomChance(rng, 0.4);
        rng = roll.nextState;
        spawnSecret = roll.hit;
      }
    }

    const cards: EncounterCard[] = [0, 1, 2].map((idx) => {
      if (idx === 2 && spawnSecret) {
        return makeCard(2, biomeId, 'secret', { isSecretNode: true });
      }
      return makeCard(idx as 0 | 1 | 2, biomeId, 'mini_boss', {
        titleTh: miniWave.titleTh,
        titleEn: miniWave.titleEn,
        enemyWaveId: miniWave.id,
      });
    });

    return { cards, rngState: rng, spawnedSecret: spawnSecret };
  }

  const waves = getNormalWavesForBiome(biomeId);
  const events = getEventsForBiome(biomeId);

  const wavePick = pickOne(rng, waves);
  rng = wavePick.nextState;
  const wave = wavePick.item;

  const evtPick = pickOne(rng, events);
  rng = evtPick.nextState;
  const evt = evtPick.item;

  const thirdPool: EncounterCard['type'][] =
    step === 3 || step === 7 || step === 11
      ? ['campfire', 'shop', 'treasure']
      : step === 1 && scoutTier >= 1
      ? ['campfire', 'shop', 'treasure']
      : ['shop', 'campfire', 'treasure', 'event'];
  const thirdPick = pickOne(rng, thirdPool);
  rng = thirdPick.nextState;
  const thirdType = thirdPick.item;

  let thirdExtras: Partial<EncounterCard> = {};
  if (thirdType === 'event') {
    const evtPick2 = pickOne(rng, events);
    rng = evtPick2.nextState;
    thirdExtras = {
      eventId: evtPick2.item.id,
      titleTh: evtPick2.item.titleTh,
      titleEn: evtPick2.item.titleEn,
    };
  }

  const cards: EncounterCard[] = [
    makeCard(0, biomeId, wave.tier === 'elite' ? 'elite' : 'monster', {
      titleTh: wave.titleTh,
      titleEn: wave.titleEn,
      enemyWaveId: wave.id,
      dangerRating: wave.tier === 'elite' ? 3 : 2,
    }),
    makeCard(1, biomeId, 'event', {
      titleTh: evt.titleTh,
      titleEn: evt.titleEn,
      eventId: evt.id,
    }),
    makeCard(2, biomeId, thirdType, thirdExtras),
  ];

  return { cards, rngState: rng, spawnedSecret: false };
}

function cloneEquip(item: EquipmentItem): EquipmentItem {
  return {
    ...item,
    statBonuses: { ...item.statBonuses },
  };
}

function buildEnemyWaveUnits(
  waveId: string,
  mode: GameMode,
  partySize: number
): CombatUnit[] {
  const wave = ENEMY_WAVES[waveId] ?? ENEMY_WAVES.wave_forest_1;
  let enemyIds = [...wave.enemyIds];

  let hpScale = 1.0;
  let dmgScale = 1.0;

  if (mode === 'solo_1') {
    if (wave.tier === 'mini_boss' || wave.tier === 'final_boss') {
      enemyIds = enemyIds.slice(0, 1);
    } else if (wave.tier === 'elite') {
      enemyIds = enemyIds.slice(0, 2);
    } else {
      enemyIds = enemyIds.slice(0, 2);
    }
    hpScale = 0.62;
    dmgScale = 0.72;
  } else if (mode === 'solo_2') {
    enemyIds = enemyIds.slice(0, wave.tier === 'mini_boss' || wave.tier === 'final_boss' ? 2 : 3);
    hpScale = 0.85;
    dmgScale = 0.88;
  } else {
    const targetCount = Math.min(4, Math.max(2, partySize));
    if (wave.tier === 'normal' || wave.tier === 'elite') {
      while (enemyIds.length < targetCount) {
        enemyIds.push(enemyIds[0]);
      }
      enemyIds = enemyIds.slice(0, targetCount);
    }
    hpScale = 0.65 + 0.35 * partySize;
    dmgScale = 1.0;
  }

  return enemyIds.map((archId, idx) => {
    const arch = ENEMY_ARCHETYPES[archId] ?? ENEMY_ARCHETYPES.thorn_stalker;
    const scaledHp = Math.max(15, Math.round(arch.baseStats.maxHp * hpScale));
    const scaledAtk = Math.max(5, Math.round(arch.baseAtk * dmgScale));
    return {
      id: `enemy_${idx}_${arch.id}`,
      name: `${arch.nameEn}${enemyIds.filter((x) => x === archId).length > 1 ? ` #${idx + 1}` : ''}`,
      isPlayer: false,
      isBot: false,
      slotIndex: idx,
      enemyArchetypeId: arch.id,
      isBoss: arch.isBoss,
      hp: scaledHp,
      maxHp: scaledHp,
      mana: arch.baseStats.maxMana,
      maxMana: arch.baseStats.maxMana,
      shield: 0,
      stats: {
        ...arch.baseStats,
        maxHp: scaledHp,
      },
      baseAtk: scaledAtk,
      statuses: [],
      evolvedSkillIds: [],
      equipment: {
        weapon: {
          id: 'enemy_w',
          nameTh: 'เขี้ยว',
          nameEn: 'Claw',
          slot: 'weapon',
          rarity: 'common',
          upgradeLevel: 0,
          visualKey: 'sword_iron',
          statBonuses: {},
          sellValue: 0,
        },
        helmet: {
          id: 'enemy_h',
          nameTh: 'เกราะ',
          nameEn: 'Shell',
          slot: 'helmet',
          rarity: 'common',
          upgradeLevel: 0,
          visualKey: 'helm_iron',
          statBonuses: {},
          sellValue: 0,
        },
        cloak: {
          id: 'enemy_c',
          nameTh: 'เงา',
          nameEn: 'Hide',
          slot: 'cloak',
          rarity: 'common',
          upgradeLevel: 0,
          visualKey: 'cloak_leather',
          statBonuses: {},
          sellValue: 0,
        },
      },
      alive: true,
    };
  });
}

function generateShopState(state: RunState): { shop: ShopState; rngState: number } {
  let rng = state.rngState;
  const hasMerchant = state.partySubRoles.includes('merchant');
  const merchantT2 = (state.partySubRoleTiers.merchant ?? 0) >= 2;
  const discount = hasMerchant ? 0.85 : 1.0;

  const items: ShopItem[] = [];
  const partyClasses = state.heroes.map((h) => h.classId).filter(Boolean) as MainClassId[];
  const gearPool = EQUIPMENT_CATALOG.filter((eq) =>
    partyClasses.length > 0 && eq.classAffinity ? partyClasses.includes(eq.classAffinity) : true
  );
  const shuffledGear = shuffleDeterministic(rng, gearPool.length > 0 ? gearPool : EQUIPMENT_CATALOG);
  rng = shuffledGear.nextState;

  const gear1 = cloneEquip(shuffledGear.items[0]);
  const gear1Price = Math.round((gear1.rarity === 'epic' ? 95 : 65) * discount);
  items.push({
    id: `shop_eq_0_${rng}`,
    kind: 'equipment',
    nameTh: gear1.nameTh,
    nameEn: gear1.nameEn,
    rarity: gear1.rarity,
    priceGold: gear1Price,
    sold: false,
    equipment: gear1,
  });

  const unownedBoons = BOONS.filter((b) => !state.boons.some((owned) => owned.id === b.id));
  const boonPick = pickOne(rng, unownedBoons.length > 0 ? unownedBoons : BOONS);
  rng = boonPick.nextState;
  const boon1 = boonPick.item;
  const boonPrice = Math.round(
    (boon1.rarity === 'epic' ? 90 : boon1.rarity === 'rare' ? 70 : 50) * discount
  );
  items.push({
    id: `shop_boon_1_${rng}`,
    kind: 'boon',
    nameTh: boon1.nameTh,
    nameEn: boon1.nameEn,
    rarity: boon1.rarity,
    priceGold: boonPrice,
    sold: false,
    boon: boon1,
  });

  const healTmpl = CONSUMABLE_TEMPLATES.heal_potion;
  items.push({
    id: `shop_pot_2_${rng}`,
    kind: 'consumable',
    nameTh: healTmpl.nameTh,
    nameEn: healTmpl.nameEn,
    rarity: 'common',
    priceGold: Math.round(28 * discount),
    sold: false,
    consumable: { ...healTmpl, quantity: 1 },
  });

  const manaTmpl = CONSUMABLE_TEMPLATES.mana_potion;
  items.push({
    id: `shop_pot_3_${rng}`,
    kind: 'consumable',
    nameTh: manaTmpl.nameTh,
    nameEn: manaTmpl.nameEn,
    rarity: 'common',
    priceGold: Math.round(28 * discount),
    sold: false,
    consumable: { ...manaTmpl, quantity: 1 },
  });

  if (merchantT2) {
    const rareOrEpicGear = (shuffledGear.items.filter((g) => g.rarity !== 'common') as EquipmentItem[]);
    const specialGear = cloneEquip(rareOrEpicGear[0] ?? shuffledGear.items[1] ?? shuffledGear.items[0]);
    items.push({
      id: `shop_special_4_${rng}`,
      kind: 'equipment',
      nameTh: specialGear.nameTh,
      nameEn: specialGear.nameEn,
      rarity: specialGear.rarity,
      priceGold: Math.round((specialGear.rarity === 'epic' ? 95 : 65) * discount),
      sold: false,
      isSpecialSlot: true,
      equipment: specialGear,
    });
  }

  return {
    shop: {
      items,
      haggleUsed: false,
    },
    rngState: rng,
  };
}

function generateLootState(
  state: RunState,
  source: LootState['source'],
  rerolledOnce = false
): { loot: LootState; rngState: number } {
  let rng = state.rngState;
  const options: LootOption[] = [];

  const unownedSynergies = SYNERGY_CARDS.filter(
    (syn) => !state.synergies.some((owned) => owned.id === syn.id)
  );
  const unownedBoons = BOONS.filter((b) => !state.boons.some((owned) => owned.id === b.id));

  // Find eligible Skill Evolutions across party heroes
  const evoCandidates: Array<{ hero: CombatUnit; skillId: string; evoId: string; nameTh: string; nameEn: string; descTh: string; descEn: string; classId: MainClassId }> = [];
  for (const hero of state.heroes) {
    if (!hero.classId) continue;
    const cls = CLASSES[hero.classId];
    for (const sk of cls.skills) {
      if (
        sk.evolved &&
        !hero.evolvedSkillIds.includes(sk.id) &&
        !hero.evolvedSkillIds.includes(sk.evolved.id)
      ) {
        evoCandidates.push({
          hero,
          skillId: sk.id,
          evoId: sk.evolved.id,
          nameTh: `วิวัฒนาการสกิล: ${sk.evolved.nameTh}`,
          nameEn: `Skill Evolution: ${sk.evolved.nameEn}`,
          descTh: sk.evolved.descTh,
          descEn: sk.evolved.descEn,
          classId: hero.classId,
        });
      }
    }
  }

  const makeBoonOption = (idx: 0 | 1 | 2, minRarity?: Rarity): LootOption => {
    const pool = unownedBoons.filter((b) =>
      minRarity === 'rare' ? b.rarity !== 'common' : true
    );
    const pick = pickOne(rng, pool.length > 0 ? pool : BOONS);
    rng = pick.nextState;
    const b = pick.item;
    return {
      index: idx,
      kind: 'boon',
      titleTh: b.nameTh,
      titleEn: b.nameEn,
      descTh: b.descTh,
      descEn: b.descEn,
      rarity: b.rarity,
      artKey: b.artKey,
      boon: b,
    };
  };

  const makeSynergyOption = (idx: 0 | 1 | 2): LootOption => {
    const pick = pickOne(rng, unownedSynergies.length > 0 ? unownedSynergies : SYNERGY_CARDS);
    rng = pick.nextState;
    const syn = pick.item;
    return {
      index: idx,
      kind: 'synergy',
      titleTh: syn.nameTh,
      titleEn: syn.nameEn,
      descTh: syn.descTh,
      descEn: syn.descEn,
      rarity: 'rare',
      artKey: syn.artKey,
      synergy: syn,
    };
  };

  const makeEvoOption = (idx: 0 | 1 | 2): LootOption | null => {
    if (evoCandidates.length === 0) return null;
    const pick = pickOne(rng, evoCandidates);
    rng = pick.nextState;
    const evo = pick.item;
    return {
      index: idx,
      kind: 'skill_evolution',
      titleTh: evo.nameTh,
      titleEn: evo.nameEn,
      descTh: evo.descTh,
      descEn: evo.descEn,
      rarity: 'epic',
      artKey: '/assets/boons/synergy.png',
      evolutionSkillId: evo.skillId,
      evolutionClassId: evo.classId,
    };
  };

  const makeGearOption = (idx: 0 | 1 | 2, minRarity: Rarity = 'rare'): LootOption => {
    const heroPick = pickOne(rng, state.heroes);
    rng = heroPick.nextState;
    const classId = heroPick.item.classId ?? 'vanguard';
    const pool = getEquipmentForClass(classId, minRarity);
    const eqPick = pickOne(rng, pool.length > 0 ? pool : EQUIPMENT_CATALOG);
    rng = eqPick.nextState;
    const eq = cloneEquip(eqPick.item);
    return {
      index: idx,
      kind: 'equipment',
      titleTh: eq.nameTh,
      titleEn: eq.nameEn,
      descTh: `อุปกรณ์ระดับ ${eq.rarity.toUpperCase()} (${eq.slot})`,
      descEn: `${eq.rarity.toUpperCase()} ${eq.slot} equipment`,
      rarity: eq.rarity,
      artKey: CLASSES[classId].artKey,
      equipment: eq,
    };
  };

  // Build-Online Guarantees: Step 2 -> Synergy Card, Step 3 -> Skill Evolution
  if (state.step === 2 && source === 'combat') {
    options.push(makeSynergyOption(0));
    options.push(makeBoonOption(1));
    options.push(makeGearOption(2, 'rare'));
  } else if (state.step === 3 && source === 'combat') {
    const evo = makeEvoOption(0) ?? makeSynergyOption(0);
    options.push(evo);
    options.push(makeBoonOption(1, 'rare'));
    options.push(makeGearOption(2, 'rare'));
  } else if (source === 'secret') {
    options.push(makeGearOption(0, 'epic'));
    options.push(makeBoonOption(1, 'rare'));
    options.push(makeEvoOption(2) ?? makeSynergyOption(2));
  } else {
    options.push(makeBoonOption(0, source === 'treasure' ? 'rare' : undefined));
    options.push(makeGearOption(1, 'rare'));
    const roll = randomChance(rng, 0.5);
    rng = roll.nextState;
    options.push(
      roll.hit && evoCandidates.length > 0
        ? (makeEvoOption(2) ?? makeSynergyOption(2))
        : unownedSynergies.length > 0
        ? makeSynergyOption(2)
        : makeBoonOption(2)
    );
  }

  return {
    loot: {
      source,
      options,
      rerolledOnce,
    },
    rngState: rng,
  };
}

function getMaxConsumableCount(state: RunState): number {
  return state.partySubRoles.includes('alchemist') ? 4 : 3;
}

function getTotalConsumableQuantity(consumables: ConsumableItem[]): number {
  return consumables.reduce((sum, item) => sum + item.quantity, 0);
}

function addConsumableToParty(
  state: RunState,
  kind: 'heal_potion' | 'mana_potion' | 'elixir',
  amount: number
): boolean {
  const maxTotal = getMaxConsumableCount(state);
  const currentTotal = getTotalConsumableQuantity(state.consumables);
  const canAdd = Math.min(amount, Math.max(0, maxTotal - currentTotal));
  if (canAdd <= 0) return false;

  const existing = state.consumables.find((c) => c.kind === kind);
  if (existing) {
    existing.quantity += canAdd;
  } else {
    const tmpl = CONSUMABLE_TEMPLATES[kind];
    state.consumables.push({
      ...tmpl,
      quantity: canAdd,
    });
  }
  return true;
}

function equipItemOnHero(
  state: RunState,
  heroId: string,
  newItem: EquipmentItem
): void {
  const hero = state.heroes.find((h) => h.id === heroId) ?? state.heroes[0];
  if (!hero) return;
  const previous = hero.equipment[newItem.slot];
  if (previous) {
    state.equipmentInventory.push(previous);
  }
  hero.equipment[newItem.slot] = cloneEquip(newItem);
  const eff = getEffectiveHeroStats(hero, state.boons);
  hero.maxHp = eff.maxHp;
  hero.hp = Math.min(hero.maxHp, hero.hp);
  hero.maxMana = eff.maxMana;
  hero.mana = Math.min(hero.maxMana, hero.mana);
}

function finalizeSummary(state: RunState, victory: boolean): RunState {
  const next: RunState = {
    ...state,
    view: 'summary',
    combat: undefined,
    activeEvent: undefined,
    activeShop: undefined,
    activeCampfire: undefined,
    activeLoot: undefined,
    summary: {
      victory,
      biomesCleared: victory ? 3 : state.biomesCleared,
      stepsCompleted: victory ? state.totalSteps : Math.max(0, state.step - 1),
      enemiesDefeated: state.enemiesDefeated,
      eventsResolved: state.eventsResolved,
      earnedSoulShards: 0,
      earnedSurvivalPoints: 0,
    },
  };
  const rewards = calculateRunRewards(next);
  next.summary!.earnedSoulShards = rewards.soulShards;
  next.summary!.earnedSurvivalPoints = rewards.survivalPoints;
  return next;
}

function advanceToNextStep(state: RunState): RunState {
  if (state.step >= state.totalSteps) {
    return finalizeSummary(state, true);
  }

  let biomesCleared = state.biomesCleared;
  if (state.step === 4) biomesCleared = Math.max(biomesCleared, 1);
  if (state.step === 8) biomesCleared = Math.max(biomesCleared, 2);

  const prevBiome = state.biomeId;
  const nextStep = state.step + 1;
  const nextBiome = getBiomeForStep(nextStep);
  let rng = state.rngState;
  let secretAlreadySpawned = Boolean(state.secretAlreadySpawned);

  let freeRouteRerolls = state.freeRouteRerolls;
  if (nextBiome !== prevBiome && state.partySubRoles.includes('scout')) {
    freeRouteRerolls += 1;
  }

  let currentStepCards: EncounterCard[];
  if (state.nextStepCards.length === 3) {
    currentStepCards = state.nextStepCards;
  } else {
    const curGen = generateStepCards({
      step: nextStep,
      partySubRoleTiers: state.partySubRoleTiers,
      rngState: rng,
      secretAlreadySpawned,
    });
    currentStepCards = curGen.cards;
    rng = curGen.rngState;
    if (curGen.spawnedSecret) secretAlreadySpawned = true;
  }

  if (currentStepCards.some((c) => c.type === 'secret' || c.isSecretNode)) {
    secretAlreadySpawned = true;
  }

  let nextStepCards: EncounterCard[] = [];
  if (nextStep < state.totalSteps) {
    const gen = generateStepCards({
      step: nextStep + 1,
      partySubRoleTiers: state.partySubRoleTiers,
      rngState: rng,
      secretAlreadySpawned,
    });
    nextStepCards = gen.cards;
    rng = gen.rngState;
    if (gen.spawnedSecret) secretAlreadySpawned = true;
  }

  return {
    ...state,
    rngState: rng,
    view: 'map',
    mapPhase: 'choose_card',
    step: nextStep,
    biomeId: nextBiome,
    biomesCleared,
    freeRouteRerolls,
    secretAlreadySpawned,
    currentStepCards,
    nextStepCards,
    activeEvent: undefined,
    activeShop: undefined,
    activeCampfire: undefined,
    activeLoot: undefined,
    combat: undefined,
  };
}

function cloneRunState(state: RunState): RunState {
  return structuredClone(state);
}

export function createRunState(params: {
  mode: GameMode;
  loadouts: PlayerLoadout[];
  metaList: MetaProgressionState[];
  seed: number;
}): RunState {
  let rng = normalizeSeed(params.seed);
  const loadouts = params.loadouts.slice(0, 4);
  const partySubRoles = Array.from(new Set(loadouts.map((l) => l.subRoleId)));
  const partySubRoleTiers: Record<SubRoleId, 0 | 1 | 2 | 3> = {
    merchant: 0,
    blacksmith: 0,
    scout: 0,
    alchemist: 0,
  };

  let extraFateFromMeta = 0;
  for (const meta of params.metaList) {
    const b = getMetaStatBonuses(meta);
    extraFateFromMeta = Math.max(extraFateFromMeta, b.startingFateTokens);
    for (const sr of ['merchant', 'blacksmith', 'scout', 'alchemist'] as SubRoleId[]) {
      const t = meta.subRoleTiers?.[sr] ?? 0;
      if (t > partySubRoleTiers[sr]) {
        partySubRoleTiers[sr] = t;
      }
    }
  }

  const blacksmithT1 = partySubRoleTiers.blacksmith >= 1;

  const heroes: CombatUnit[] = loadouts.map((loadout, idx) => {
    const cls = CLASSES[loadout.classId];
    const meta = params.metaList[idx] ?? createDefaultMeta();
    const metaBonuses = getMetaStatBonuses(meta);

    const weapon = cloneEquip(cls.startingEquipment.weapon);
    const helmet = cloneEquip(cls.startingEquipment.helmet);
    const cloak = cloneEquip(cls.startingEquipment.cloak);
    if (blacksmithT1) {
      weapon.upgradeLevel = 1;
      helmet.upgradeLevel = 1;
    }

    const baseStats: Stats = {
      STR: cls.baseStats.STR + metaBonuses.STR,
      DEX: cls.baseStats.DEX + metaBonuses.DEX,
      INT: cls.baseStats.INT + metaBonuses.INT,
      SPD: cls.baseStats.SPD + metaBonuses.SPD,
      maxHp: cls.baseStats.maxHp + metaBonuses.maxHp,
      maxMana: cls.baseStats.maxMana + metaBonuses.maxMana,
    };

    const unit: CombatUnit = {
      id: `hero_${idx}_${loadout.playerId}`,
      name: loadout.playerName || cls.nameEn,
      isPlayer: true,
      isBot: Boolean(loadout.isBot),
      ownerPlayerId: loadout.playerId,
      slotIndex: idx,
      classId: loadout.classId,
      subRoleId: loadout.subRoleId,
      hp: baseStats.maxHp,
      maxHp: baseStats.maxHp,
      mana: Math.round(baseStats.maxMana * 0.6),
      maxMana: baseStats.maxMana,
      shield: 0,
      stats: baseStats,
      baseAtk: metaBonuses.atk,
      statuses: [],
      evolvedSkillIds: [],
      equipment: { weapon, helmet, cloak },
      alive: true,
    };

    const eff = computeEffectiveUnitStats(unit, []);
    unit.maxHp = eff.maxHp;
    unit.hp = eff.maxHp;
    unit.maxMana = eff.maxMana;
    unit.mana = Math.round(eff.maxMana * 0.6);

    return unit;
  });

  const isSolo = params.mode === 'solo_1' || params.mode === 'solo_2';
  const startingFateTokens = (isSolo ? 3 : 2) + extraFateFromMeta;
  const startingGold = 60 + (partySubRoleTiers.merchant >= 1 ? 60 : 0);
  const startingHerbs = partySubRoles.includes('alchemist') ? 2 : 0;

  const consumables: ConsumableItem[] = [
    {
      ...CONSUMABLE_TEMPLATES.heal_potion,
      quantity: partySubRoleTiers.alchemist >= 1 ? 3 : 1,
    },
  ];

  const step1 = generateStepCards({
    step: 1,
    partySubRoleTiers,
    rngState: rng,
  });
  rng = step1.rngState;

  const step2 = generateStepCards({
    step: 2,
    partySubRoleTiers,
    rngState: rng,
  });
  rng = step2.rngState;

  return {
    runId: `run_${normalizeSeed(params.seed)}_${loadouts.length}`,
    mode: params.mode,
    rngState: rng,
    view: 'map',
    mapPhase: 'choose_card',
    biomeId: 'cursed_forest',
    step: 1,
    totalSteps: 12,
    heroes,
    partySubRoles,
    partySubRoleTiers,
    gold: startingGold,
    materials: 20,
    herbs: startingHerbs,
    fateTokens: startingFateTokens,
    freeRouteRerolls: partySubRoles.includes('scout') ? 1 : 0,
    scoutTier2Used: false,
    secretAlreadySpawned: step1.spawnedSecret || step2.spawnedSecret,
    pendingCampfireShield: false,
    merchantBarterUsed: false,
    boons: [],
    synergies: [],
    consumables,
    equipmentInventory: [],
    currentStepCards: step1.cards,
    nextStepCards: step2.cards,
    enemiesDefeated: 0,
    eventsResolved: 0,
    biomesCleared: 0,
  };
}

function getSubRoleEventBonus(choice: EventChoice, partySubRoles: SubRoleId[]): number {
  if (choice.category === 'exploration_trap' && partySubRoles.includes('scout')) return 2;
  if (choice.category === 'diplomacy' && partySubRoles.includes('merchant')) return 1;
  if (choice.category === 'combat_skirmish' && partySubRoles.includes('blacksmith')) return 1;
  if (choice.category === 'arcane' && partySubRoles.includes('alchemist')) return 1;
  return 0;
}

function applyEventSuccessReward(state: RunState, highSuccess: boolean): { th: string; en: string } {
  const unownedBoons = BOONS.filter((b) => !state.boons.some((owned) => owned.id === b.id));
  const pool = highSuccess
    ? unownedBoons.filter((b) => b.rarity !== 'common')
    : unownedBoons;
  const pick = pickOne(state.rngState, pool.length > 0 ? pool : BOONS);
  state.rngState = pick.nextState;
  const boon = pick.item;

  if (highSuccess) {
    if (!state.boons.some((b) => b.id === boon.id)) {
      state.boons.push(boon);
    }
    state.gold += 40;
    state.materials += 20;
    return {
      th: `สำเร็จระดับสูง! ได้รับ ${boon.nameTh}, +40 Gold และ +20 Materials`,
      en: `High Success! Gained ${boon.nameEn}, +40 Gold, and +20 Materials.`,
    };
  }

  state.gold += 25;
  state.materials += 10;
  for (const h of state.heroes) {
    h.mana = Math.min(h.maxMana, h.mana + 20);
  }
  if (!state.boons.some((b) => b.id === boon.id)) {
    state.boons.push(boon);
    return {
      th: `สำเร็จ! ได้รับ ${boon.nameTh}, +25 Gold และ +20 Mana`,
      en: `Success! Gained ${boon.nameEn}, +25 Gold, and +20 Mana.`,
    };
  }
  return {
    th: `สำเร็จ! ได้รับ +25 Gold, +10 Materials และ +20 Mana`,
    en: `Success! Gained +25 Gold, +10 Materials, and +20 Mana.`,
  };
}

export function applyRunAction(
  runInput: RunState,
  action: RunAction
): { state: RunState; error?: string } {
  if (runInput.view === 'summary') {
    return { state: runInput, error: 'RUN_ALREADY_ENDED' };
  }

  const state = cloneRunState(runInput);

  if (action.type === 'BREW_POTION') {
    if (state.view !== 'map') {
      return { state: runInput, error: 'CAN_ONLY_BREW_OUT_OF_COMBAT' };
    }
    if (!state.partySubRoles.includes('alchemist')) {
      return { state: runInput, error: 'REQUIRES_ALCHEMIST' };
    }
    if (state.herbs < 1) {
      return { state: runInput, error: 'INSUFFICIENT_HERBS' };
    }
    if (getTotalConsumableQuantity(state.consumables) >= getMaxConsumableCount(state)) {
      return { state: runInput, error: 'INVENTORY_FULL' };
    }

    state.herbs -= 1;
    let brewedCount = 1;
    if ((state.partySubRoleTiers.alchemist ?? 0) >= 2) {
      const doubleRoll = randomChance(state.rngState, 0.3);
      state.rngState = doubleRoll.nextState;
      if (doubleRoll.hit) brewedCount = 2;
    }
    addConsumableToParty(state, action.kind, brewedCount);
    return { state };
  }

  if (action.type === 'SELECT_CARD') {
    if (state.view !== 'map' || state.mapPhase !== 'choose_card') {
      return { state: runInput, error: 'NOT_IN_CHOOSE_CARD_PHASE' };
    }
    const card = state.currentStepCards[action.cardIndex];
    if (!card) {
      return { state: runInput, error: 'INVALID_CARD_INDEX' };
    }

    if (
      card.type === 'monster' ||
      card.type === 'elite' ||
      card.type === 'mini_boss' ||
      card.type === 'final_boss'
    ) {
      const waveId = card.enemyWaveId ?? 'wave_forest_1';
      const enemies = buildEnemyWaveUnits(waveId, state.mode, state.heroes.length);
      const hasBlacksmithShield = Boolean(
        state.pendingCampfireShield || state.activeCampfire?.partyShieldApplied
      );
      const { combat, rngState } = createCombatState({
        waveId,
        biomeId: state.biomeId,
        isBossWave: card.type === 'mini_boss' || card.type === 'final_boss',
        heroes: state.heroes,
        enemies,
        boons: state.boons,
        rngState: state.rngState,
        hasBlacksmithCampShield: hasBlacksmithShield,
      });
      state.pendingCampfireShield = false;
      state.rngState = rngState;
      state.combat = combat;
      state.view = 'combat';
      return { state };
    }

    if (card.type === 'event') {
      const evt = EVENTS[card.eventId ?? 'evt_blighted_shrine'] ?? Object.values(EVENTS)[0];
      state.activeEvent = {
        eventId: evt.id,
        titleTh: evt.titleTh,
        titleEn: evt.titleEn,
        descTh: evt.descTh,
        descEn: evt.descEn,
        choices: evt.choices,
      };
      state.mapPhase = 'event';
      return { state };
    }

    if (card.type === 'shop') {
      const { shop, rngState } = generateShopState(state);
      state.rngState = rngState;
      state.activeShop = shop;
      state.mapPhase = 'shop';
      return { state };
    }

    if (card.type === 'campfire') {
      if (state.partySubRoles.includes('alchemist')) {
        state.herbs += 1;
      }
      const applyShield = state.partySubRoles.includes('blacksmith');
      if (applyShield) {
        state.pendingCampfireShield = true;
      }
      state.activeCampfire = {
        campActionsRemaining: 1,
        restUsed: false,
        reforgeUsed: false,
        partyShieldApplied: applyShield,
      };
      state.mapPhase = 'campfire';
      return { state };
    }

    if (card.type === 'treasure' || card.type === 'secret') {
      const isSecret = card.type === 'secret';
      state.gold += isSecret ? 80 : 35;
      state.materials += isSecret ? 40 : 20;
      if (isSecret) {
        state.fateTokens += 1;
      }
      const { loot, rngState } = generateLootState(state, isSecret ? 'secret' : 'treasure');
      state.rngState = rngState;
      state.activeLoot = loot;
      state.mapPhase = 'loot';
      return { state };
    }

    return { state };
  }

  if (action.type === 'REROLL_CARDS') {
    if (state.view !== 'map' || state.mapPhase !== 'choose_card') {
      return { state: runInput, error: 'NOT_IN_CHOOSE_CARD_PHASE' };
    }
    if (state.step >= 12) {
      return { state: runInput, error: 'CANNOT_REROLL_FINAL_BOSS' };
    }

    if (action.useScoutPathfinder) {
      if (state.freeRouteRerolls <= 0) {
        return { state: runInput, error: 'NO_SCOUT_REROLLS' };
      }
      state.freeRouteRerolls -= 1;
    } else {
      if (state.fateTokens <= 0) {
        return { state: runInput, error: 'INSUFFICIENT_FATE_TOKENS' };
      }
      state.fateTokens -= 1;
    }

    const gen = generateStepCards({
      step: state.step,
      partySubRoleTiers: state.partySubRoleTiers,
      rngState: state.rngState,
      secretAlreadySpawned: state.secretAlreadySpawned,
    });
    if (gen.spawnedSecret) {
      state.secretAlreadySpawned = true;
    }
    state.currentStepCards = gen.cards;
    state.rngState = gen.rngState;
    return { state };
  }

  if (action.type === 'RESOLVE_EVENT_CHOICE') {
    if (state.view !== 'map' || state.mapPhase !== 'event' || !state.activeEvent) {
      return { state: runInput, error: 'NO_ACTIVE_EVENT' };
    }
    if (state.activeEvent.resolution) {
      return { state: runInput, error: 'EVENT_ALREADY_RESOLVED' };
    }

    const evt = EVENTS[state.activeEvent.eventId];
    const choice = state.activeEvent.choices.find((c) => c.id === action.choiceId);
    if (!evt || !choice) {
      return { state: runInput, error: 'INVALID_EVENT_CHOICE' };
    }

    const hero = state.heroes.find((h) => h.id === action.heroId) ?? state.heroes[0];

    if (choice.kind === 'trade_off') {
      const cost = choice.tradeCost ?? {};
      if (cost.gold && state.gold < cost.gold) {
        return { state: runInput, error: 'INSUFFICIENT_GOLD' };
      }
      if (cost.fateToken && state.fateTokens < cost.fateToken) {
        return { state: runInput, error: 'INSUFFICIENT_FATE_TOKENS' };
      }
      if (cost.hpPercent) {
        for (const h of state.heroes) {
          const loss = Math.ceil(h.maxHp * cost.hpPercent);
          if (h.hp <= loss) {
            return { state: runInput, error: 'INSUFFICIENT_HP' };
          }
        }
      }

      if (cost.gold) state.gold -= cost.gold;
      if (cost.fateToken) state.fateTokens -= cost.fateToken;
      if (cost.hpPercent) {
        for (const h of state.heroes) {
          h.hp = Math.max(1, h.hp - Math.ceil(h.maxHp * cost.hpPercent));
        }
      }

      const rew = applyEventSuccessReward(state, false);
      state.eventsResolved += 1;
      state.activeEvent.resolution = {
        eventId: evt.id,
        choiceId: choice.id,
        kind: 'trade_off',
        outcome: 'success',
        canMitigateWithFate: false,
        rewardSummaryTh: `${choice.safeRewardDescTh} — ${rew.th}`,
        rewardSummaryEn: `${choice.safeRewardDescEn} — ${rew.en}`,
      };
      return { state };
    }

    // Deterministic Stat-check
    const statKey = choice.stat ?? 'STR';
    const eff = getEffectiveHeroStats(hero, state.boons);
    const baseStat = eff[statKey];
    const subRoleBonus = getSubRoleEventBonus(choice, state.partySubRoles);
    const boonBonus = state.boons.reduce((sum, b) => sum + (b.eventBonus ?? 0), 0);
    const threshold = choice.threshold ?? 12;
    const effectiveScore = baseStat + subRoleBonus + boonBonus;
    const margin = effectiveScore - threshold;

    let resolution: EventResolution;
    if (margin >= 3) {
      const rew = applyEventSuccessReward(state, true);
      state.eventsResolved += 1;
      resolution = {
        eventId: evt.id,
        choiceId: choice.id,
        kind: 'stat_check',
        stat: statKey,
        baseStat,
        subRoleBonus,
        boonBonus,
        fateBonus: 0,
        effectiveScore,
        threshold,
        margin,
        outcome: 'high_success',
        canMitigateWithFate: false,
        rewardSummaryTh: rew.th,
        rewardSummaryEn: rew.en,
      };
    } else if (margin >= 0) {
      const rew = applyEventSuccessReward(state, false);
      state.eventsResolved += 1;
      resolution = {
        eventId: evt.id,
        choiceId: choice.id,
        kind: 'stat_check',
        stat: statKey,
        baseStat,
        subRoleBonus,
        boonBonus,
        fateBonus: 0,
        effectiveScore,
        threshold,
        margin,
        outcome: 'success',
        canMitigateWithFate: false,
        rewardSummaryTh: rew.th,
        rewardSummaryEn: rew.en,
      };
    } else if ((state.partySubRoleTiers.scout ?? 0) >= 2 && !state.scoutTier2Used) {
      state.scoutTier2Used = true;
      state.gold += 15;
      state.eventsResolved += 1;
      resolution = {
        eventId: evt.id,
        choiceId: choice.id,
        kind: 'stat_check',
        stat: statKey,
        baseStat,
        subRoleBonus,
        boonBonus,
        fateBonus: 0,
        effectiveScore,
        threshold,
        margin,
        outcome: 'prevented_by_scout_t2',
        canMitigateWithFate: false,
        rewardSummaryTh: 'Scout Tier 2 ป้องกันความล้มเหลวอัตโนมัติ! ผ่านอย่างปลอดภัย +15 Gold',
        rewardSummaryEn: 'Scout Tier 2 prevented failure! Safe passage +15 Gold.',
      };
    } else {
      resolution = {
        eventId: evt.id,
        choiceId: choice.id,
        kind: 'stat_check',
        stat: statKey,
        baseStat,
        subRoleBonus,
        boonBonus,
        fateBonus: 0,
        effectiveScore,
        threshold,
        margin,
        outcome: 'failure',
        canMitigateWithFate: state.fateTokens >= 1,
        rewardSummaryTh: evt.failurePenalty.descTh,
        rewardSummaryEn: evt.failurePenalty.descEn,
      };
    }

    state.activeEvent.resolution = resolution;
    return { state };
  }

  if (action.type === 'MITIGATE_EVENT') {
    if (state.view !== 'map' || state.mapPhase !== 'event' || !state.activeEvent?.resolution) {
      return { state: runInput, error: 'NO_EVENT_RESOLUTION' };
    }
    const res = state.activeEvent.resolution;
    const evt = EVENTS[state.activeEvent.eventId];

    if (!action.acceptFailure) {
      if (res.outcome !== 'failure' || state.fateTokens < 1) {
        return { state: runInput, error: 'CANNOT_MITIGATE_WITH_FATE' };
      }
      state.fateTokens -= 1;
      const newScore = (res.effectiveScore ?? 0) + 5;
      const threshold = res.threshold ?? 12;
      const newMargin = newScore - threshold;
      state.eventsResolved += 1;

      if (newMargin >= 0) {
        const rew = applyEventSuccessReward(state, false);
        state.activeEvent.resolution = {
          ...res,
          fateBonus: 5,
          effectiveScore: newScore,
          margin: newMargin,
          outcome: 'success',
          canMitigateWithFate: false,
          rewardSummaryTh: `ใช้ 1 Fate Token (+5): ${rew.th}`,
          rewardSummaryEn: `Spent 1 Fate Token (+5): ${rew.en}`,
        };
      } else {
        state.activeEvent.resolution = {
          ...res,
          fateBonus: 5,
          effectiveScore: newScore,
          margin: newMargin,
          outcome: 'mitigated_by_fate',
          canMitigateWithFate: false,
          rewardSummaryTh: 'ใช้ 1 Fate Token หลบเลี่ยงอันตรายได้สำเร็จ ไร้ความเสียหาย!',
          rewardSummaryEn: 'Spent 1 Fate Token to safely bypass the hazard with zero penalty!',
        };
      }
      return { state };
    }

    // Accept Failure or Continue after resolved event
    if (res.outcome === 'failure' && evt) {
      state.eventsResolved += 1;
      const pen = evt.failurePenalty;
      if (pen.goldLoss) {
        state.gold = Math.max(0, state.gold - pen.goldLoss);
      }
      if (pen.hpPercent) {
        for (const h of state.heroes) {
          const dmg = Math.max(1, Math.round(h.maxHp * pen.hpPercent));
          h.hp = Math.max(1, h.hp - dmg);
        }
      }
      if (pen.ambushWaveId) {
        const enemies = buildEnemyWaveUnits(pen.ambushWaveId, state.mode, state.heroes.length);
        const { combat, rngState } = createCombatState({
          waveId: pen.ambushWaveId,
          biomeId: state.biomeId,
          isBossWave: false,
          heroes: state.heroes,
          enemies,
          boons: state.boons,
          rngState: state.rngState,
          hasBlacksmithCampShield: Boolean(state.pendingCampfireShield),
        });
        state.pendingCampfireShield = false;
        state.rngState = rngState;
        state.combat = combat;
        state.activeEvent = undefined;
        state.view = 'combat';
        return { state };
      }
    }

    return { state: advanceToNextStep(state) };
  }

  if (action.type === 'SHOP_ACTION') {
    if (state.view !== 'map' || state.mapPhase !== 'shop' || !state.activeShop) {
      return { state: runInput, error: 'NO_ACTIVE_SHOP' };
    }
    const shop = state.activeShop;

    if (action.action === 'leave') {
      return { state: advanceToNextStep(state) };
    }

    if (action.action === 'haggle') {
      if (!state.partySubRoles.includes('merchant')) {
        return { state: runInput, error: 'REQUIRES_MERCHANT' };
      }
      if (shop.haggleUsed) {
        return { state: runInput, error: 'HAGGLE_ALREADY_USED' };
      }
      const regen = generateShopState(state);
      state.rngState = regen.rngState;
      regen.shop.haggleUsed = true;
      state.activeShop = regen.shop;
      return { state };
    }

    if (action.action === 'sell') {
      const idx = state.equipmentInventory.findIndex((eq) => eq.id === action.itemId);
      if (idx === -1) {
        return { state: runInput, error: 'ITEM_NOT_IN_INVENTORY' };
      }
      const item = state.equipmentInventory[idx];
      const mult = state.partySubRoles.includes('merchant') ? 1.25 : 1.0;
      const value = Math.round(item.sellValue * mult);
      state.equipmentInventory.splice(idx, 1);
      state.gold += value;
      return { state };
    }

    const shopItem = shop.items.find((i) => i.id === action.itemId && !i.sold);
    if (!shopItem) {
      return { state: runInput, error: 'SHOP_ITEM_NOT_AVAILABLE' };
    }

    if (action.action === 'barter_buy') {
      if ((state.partySubRoleTiers.merchant ?? 0) < 3) {
        return { state: runInput, error: 'REQUIRES_MERCHANT_T3' };
      }
      if (state.merchantBarterUsed) {
        return { state: runInput, error: 'BARTER_ALREADY_USED' };
      }
      if (action.barterType === 'boon') {
        const boonIdx = state.boons.findIndex((b) => b.id === action.boonId);
        if (boonIdx === -1) {
          return { state: runInput, error: 'BOON_NOT_FOUND' };
        }
        state.boons.splice(boonIdx, 1);
      } else {
        const hero = state.heroes.find((h) => h.id === action.heroId) ?? state.heroes[0];
        const hpCost = Math.ceil(hero.maxHp * 0.25);
        if (hero.hp <= hpCost) {
          return { state: runInput, error: 'INSUFFICIENT_HP_FOR_BARTER' };
        }
        hero.hp -= hpCost;
      }
      state.merchantBarterUsed = true;
    } else if (action.action === 'buy') {
      if (state.gold < shopItem.priceGold) {
        return { state: runInput, error: 'INSUFFICIENT_GOLD' };
      }
      state.gold -= shopItem.priceGold;
    }

    if (shopItem.kind === 'equipment' && shopItem.equipment) {
      const targetHeroId = action.heroId ?? state.heroes[0].id;
      equipItemOnHero(state, targetHeroId, shopItem.equipment);
    } else if (shopItem.kind === 'boon' && shopItem.boon) {
      if (!state.boons.some((b) => b.id === shopItem.boon!.id)) {
        state.boons.push(shopItem.boon);
      }
    } else if (shopItem.kind === 'consumable' && shopItem.consumable) {
      const added = addConsumableToParty(state, shopItem.consumable.kind, 1);
      if (!added) {
        return { state: runInput, error: 'CONSUMABLE_SLOTS_FULL' };
      }
    }

    shopItem.sold = true;
    return { state };
  }

  if (action.type === 'CAMPFIRE_ACTION') {
    if (state.view !== 'map' || state.mapPhase !== 'campfire' || !state.activeCampfire) {
      return { state: runInput, error: 'NO_ACTIVE_CAMPFIRE' };
    }
    const camp = state.activeCampfire;

    if (action.action === 'leave') {
      return { state: advanceToNextStep(state) };
    }

    if (action.action === 'brew') {
      if (!state.partySubRoles.includes('alchemist')) {
        return { state: runInput, error: 'REQUIRES_ALCHEMIST' };
      }
      if (state.herbs < 1) {
        return { state: runInput, error: 'INSUFFICIENT_HERBS' };
      }
      if (getTotalConsumableQuantity(state.consumables) >= getMaxConsumableCount(state)) {
        return { state: runInput, error: 'INVENTORY_FULL' };
      }
      state.herbs -= 1;
      let count = 1;
      if ((state.partySubRoleTiers.alchemist ?? 0) >= 2) {
        const roll = randomChance(state.rngState, 0.3);
        state.rngState = roll.nextState;
        if (roll.hit) count = 2;
      }
      addConsumableToParty(state, 'heal_potion', count);
      return { state };
    }

    if (action.action === 'rest') {
      if (camp.campActionsRemaining < 1 || camp.restUsed) {
        return { state: runInput, error: 'NO_CAMP_ACTIONS_REMAINING' };
      }
      for (const h of state.heroes) {
        h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * 0.35));
        h.mana = Math.min(h.maxMana, h.mana + Math.round(h.maxMana * 0.4));
      }
      camp.restUsed = true;
      camp.campActionsRemaining -= 1;
      return { state };
    }

    if (action.action === 'upgrade') {
      const blacksmithT2 = (state.partySubRoleTiers.blacksmith ?? 0) >= 2;
      if (!blacksmithT2 && camp.campActionsRemaining < 1) {
        return { state: runInput, error: 'NO_CAMP_ACTIONS_REMAINING' };
      }
      const hero = state.heroes.find((h) => h.id === action.heroId) ?? state.heroes[0];
      const slot: EquipmentSlot = action.slot ?? 'weapon';
      const eq = hero.equipment[slot];
      const hasBlacksmith = state.partySubRoles.includes('blacksmith');
      const discount = hasBlacksmith ? 0.75 : 1.0;
      const goldCost = Math.round(30 * (eq.upgradeLevel + 1) * discount);
      const matCost = Math.round(15 * (eq.upgradeLevel + 1) * discount);
      if (state.gold < goldCost || state.materials < matCost) {
        return { state: runInput, error: 'INSUFFICIENT_RESOURCES_FOR_UPGRADE' };
      }
      state.gold -= goldCost;
      state.materials -= matCost;
      eq.upgradeLevel += 1;
      const eff = getEffectiveHeroStats(hero, state.boons);
      hero.maxHp = eff.maxHp;
      hero.maxMana = eff.maxMana;
      if (!blacksmithT2) {
        camp.campActionsRemaining -= 1;
      }
      return { state };
    }

    if (action.action === 'reforge') {
      if (!state.partySubRoles.includes('blacksmith')) {
        return { state: runInput, error: 'REQUIRES_BLACKSMITH' };
      }
      if (camp.campActionsRemaining < 1) {
        return { state: runInput, error: 'NO_CAMP_ACTIONS_REMAINING' };
      }
      if (!action.sacrificeItemIds || action.sacrificeItemIds.length !== 2) {
        return { state: runInput, error: 'REQUIRES_TWO_SACRIFICE_ITEMS' };
      }
      const [idA, idB] = action.sacrificeItemIds;
      const idxA = state.equipmentInventory.findIndex((i) => i.id === idA);
      const idxB = state.equipmentInventory.findIndex((i, idx) => i.id === idB && idx !== idxA);
      if (idxA === -1 || idxB === -1) {
        return { state: runInput, error: 'SACRIFICE_ITEMS_NOT_FOUND' };
      }
      // Remove both items from inventory (remove higher index first)
      const [first, second] = idxA > idxB ? [idxA, idxB] : [idxB, idxA];
      state.equipmentInventory.splice(first, 1);
      state.equipmentInventory.splice(second, 1);

      const hero = state.heroes.find((h) => h.id === action.heroId) ?? state.heroes[0];
      const pool = getEquipmentForClass(hero.classId ?? 'vanguard', 'rare');
      const pick = pickOne(state.rngState, pool.length > 0 ? pool : EQUIPMENT_CATALOG);
      state.rngState = pick.nextState;
      const forged = cloneEquip(pick.item);
      forged.id = `${forged.id}_reforged_${state.rngState}`;
      equipItemOnHero(state, hero.id, forged);

      camp.reforgeUsed = true;
      camp.campActionsRemaining -= 1;
      return { state };
    }

    if (action.action === 'socket_rune') {
      if ((state.partySubRoleTiers.blacksmith ?? 0) < 3) {
        return { state: runInput, error: 'REQUIRES_BLACKSMITH_T3' };
      }
      const hero = state.heroes.find((h) => h.id === action.heroId) ?? state.heroes[0];
      const slot: EquipmentSlot = action.slot ?? 'weapon';
      const eq = hero.equipment[slot];
      if (eq.rarity !== 'common') {
        return { state: runInput, error: 'RUNE_ONLY_ON_COMMON_GEAR' };
      }
      if (eq.runeId) {
        return { state: runInput, error: 'RUNE_ALREADY_SOCKETED' };
      }
      const rune = RUNES.find((r) => r.id === action.runeId) ?? RUNES[0];
      eq.runeId = rune.id;
      eq.runeNameTh = rune.nameTh;
      eq.runeNameEn = rune.nameEn;
      for (const [k, v] of Object.entries(rune.statBonuses)) {
        const key = k as keyof EquipmentItem['statBonuses'];
        eq.statBonuses[key] = (eq.statBonuses[key] ?? 0) + (v ?? 0);
      }
      const eff = getEffectiveHeroStats(hero, state.boons);
      hero.maxHp = eff.maxHp;
      hero.maxMana = eff.maxMana;
      return { state };
    }

    return { state: runInput, error: 'UNKNOWN_CAMPFIRE_ACTION' };
  }

  if (action.type === 'LOOT_ACTION') {
    if (state.view !== 'map' || state.mapPhase !== 'loot' || !state.activeLoot) {
      return { state: runInput, error: 'NO_ACTIVE_LOOT' };
    }

    if (action.action === 'reroll') {
      if (state.activeLoot.rerolledOnce) {
        return { state: runInput, error: 'LOOT_ALREADY_REROLLED' };
      }
      if (state.fateTokens < 1) {
        return { state: runInput, error: 'INSUFFICIENT_FATE_TOKENS' };
      }
      state.fateTokens -= 1;
      const regen = generateLootState(state, state.activeLoot.source, true);
      state.rngState = regen.rngState;
      state.activeLoot = regen.loot;
      return { state };
    }

    const opt = state.activeLoot.options[action.rewardIndex ?? 0];
    if (!opt) {
      return { state: runInput, error: 'INVALID_LOOT_OPTION' };
    }

    if (opt.kind === 'boon' && opt.boon) {
      if (!state.boons.some((b) => b.id === opt.boon!.id)) {
        state.boons.push(opt.boon);
      }
      for (const h of state.heroes) {
        const eff = getEffectiveHeroStats(h, state.boons);
        h.maxHp = eff.maxHp;
        h.maxMana = eff.maxMana;
      }
    } else if (opt.kind === 'synergy' && opt.synergy) {
      if (!state.synergies.some((s) => s.id === opt.synergy!.id)) {
        state.synergies.push(opt.synergy);
      }
    } else if (opt.kind === 'skill_evolution' && opt.evolutionSkillId) {
      const requestedHero = action.targetHeroId
        ? state.heroes.find((h) => h.id === action.targetHeroId)
        : undefined;
      const targetHero =
        (requestedHero && requestedHero.classId === opt.evolutionClassId
          ? requestedHero
          : undefined) ??
        state.heroes.find((h) => h.classId === opt.evolutionClassId) ??
        requestedHero ??
        state.heroes[0];
      if (targetHero && !targetHero.evolvedSkillIds.includes(opt.evolutionSkillId)) {
        targetHero.evolvedSkillIds.push(opt.evolutionSkillId);
      }
    } else if (opt.kind === 'equipment' && opt.equipment) {
      const targetHero =
        state.heroes.find((h) => h.id === action.targetHeroId) ??
        state.heroes.find((h) => h.classId === opt.equipment!.classAffinity) ??
        state.heroes[0];
      if (targetHero) {
        equipItemOnHero(state, targetHero.id, opt.equipment);
      }
    }

    return { state: advanceToNextStep(state) };
  }

  if (action.type === 'COMBAT_COMMAND') {
    if (state.view !== 'combat' || !state.combat) {
      return { state: runInput, error: 'NOT_IN_COMBAT' };
    }
    const res = resolveCombatCommand(state.combat, action.command, {
      boons: state.boons,
      synergies: state.synergies,
      consumables: state.consumables,
      partySubRoles: state.partySubRoles,
      partySubRoleTiers: state.partySubRoleTiers,
      rngState: state.rngState,
    });
    if (res.error) {
      return { state: runInput, error: res.error };
    }

    state.combat = res.combat;
    state.consumables = res.consumables;
    state.rngState = res.rngState;

    if (res.combat.result === 'defeat') {
      for (const h of state.heroes) {
        h.hp = 0;
        h.alive = false;
      }
      return { state: finalizeSummary(state, false) };
    }

    if (res.combat.result === 'victory') {
      for (const h of state.heroes) {
        const combatHero = res.combat.units.find((u) => u.id === h.id);
        if (combatHero) {
          h.hp = combatHero.alive ? combatHero.hp : Math.max(1, Math.round(h.maxHp * 0.15));
          h.mana = combatHero.mana;
          h.alive = true;
          h.shield = 0;
          h.statuses = [];
        }
      }

      const defeatedEnemies = res.combat.units.filter((u) => !u.isPlayer).length;
      state.enemiesDefeated += defeatedEnemies;
      state.gold += res.combat.isBossWave ? 65 : 30;
      state.materials += 15;
      if (state.partySubRoles.includes('alchemist')) {
        state.herbs += 1;
      }
      if (state.activeCampfire) {
        state.activeCampfire.partyShieldApplied = false;
      }
      state.pendingCampfireShield = false;

      if (state.step >= state.totalSteps) {
        return { state: finalizeSummary(state, true) };
      }
      if (state.step === 4) state.biomesCleared = Math.max(state.biomesCleared, 1);
      if (state.step === 8) state.biomesCleared = Math.max(state.biomesCleared, 2);

      const { loot, rngState } = generateLootState(state, 'combat');
      state.rngState = rngState;
      state.activeLoot = loot;
      state.combat = undefined;
      state.view = 'map';
      state.mapPhase = 'loot';
      return { state };
    }

    return { state };
  }

  return { state: runInput, error: 'UNKNOWN_ACTION' };
}
