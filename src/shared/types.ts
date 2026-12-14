export type Language = 'th' | 'en';
export type ViewMode = 'camp' | 'map' | 'combat' | 'summary';
export type GameMode = 'solo_1' | 'solo_2' | 'coop';
export type MainClassId = 'vanguard' | 'arcanist' | 'shadowblade' | 'warden';
export type SubRoleId = 'merchant' | 'blacksmith' | 'scout' | 'alchemist';
export type BiomeId = 'cursed_forest' | 'ancient_ruins' | 'underground_mine';
export type StatKey = 'STR' | 'DEX' | 'INT';
export type EquipmentSlot = 'weapon' | 'helmet' | 'cloak';
export type Rarity = 'common' | 'rare' | 'epic';
export type EncounterType =
  | 'monster'
  | 'elite'
  | 'mini_boss'
  | 'final_boss'
  | 'event'
  | 'shop'
  | 'campfire'
  | 'treasure'
  | 'secret';
export type EnemyIntentCategory = 'HEAVY_ATTACK' | 'CAST_BUFF' | 'SPECIAL_MYSTERY';

export interface Stats {
  STR: number;
  DEX: number;
  INT: number;
  SPD: number;
  maxHp: number;
  maxMana: number;
}

export interface EquipmentItem {
  id: string;
  nameTh: string;
  nameEn: string;
  slot: EquipmentSlot;
  rarity: Rarity;
  classAffinity?: MainClassId;
  upgradeLevel: number;
  visualKey: string;
  statBonuses: Partial<Stats> & { atk?: number; def?: number; critChance?: number };
  runeId?: string;
  runeNameTh?: string;
  runeNameEn?: string;
  sellValue: number;
}

export type StatusEffectId =
  | 'burn'
  | 'freeze'
  | 'bleed'
  | 'poison'
  | 'stun'
  | 'guarding'
  | 'taunt'
  | 'atk_up'
  | 'spd_up'
  | 'slow'
  | 'vulnerable'
  | 'empowered';

export interface StatusEffect {
  id: StatusEffectId;
  stacks: number;
  duration: number;
  sourceUnitId: string;
}

export type SkillTag =
  | 'physical'
  | 'magic'
  | 'fire'
  | 'ice'
  | 'holy'
  | 'stun'
  | 'taunt'
  | 'interrupt'
  | 'heal'
  | 'cleanse'
  | 'buff'
  | 'bleed'
  | 'poison'
  | 'burn'
  | 'freeze';

export interface SkillDef {
  id: string;
  classId: MainClassId;
  slotIndex: 0 | 1 | 2;
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  manaCost: number;
  targetType: 'single_enemy' | 'all_enemies' | 'self' | 'single_ally' | 'all_allies';
  tags: SkillTag[];
  basePower: number;
  evolved?: {
    id: string;
    nameTh: string;
    nameEn: string;
    descTh: string;
    descEn: string;
    manaCost: number;
    basePower: number;
    bonusEffect: string;
  };
}

export interface ClassDef {
  id: MainClassId;
  nameTh: string;
  nameEn: string;
  roleTh: string;
  roleEn: string;
  descTh: string;
  descEn: string;
  primaryStat: StatKey;
  baseStats: Stats;
  artKey: string;
  skills: [SkillDef, SkillDef, SkillDef];
  startingEquipment: Record<EquipmentSlot, EquipmentItem>;
}

export interface SubRoleDef {
  id: SubRoleId;
  nameTh: string;
  nameEn: string;
  passiveTh: string;
  passiveEn: string;
  nodeActionNameTh: string;
  nodeActionNameEn: string;
  nodeActionDescTh: string;
  nodeActionDescEn: string;
  tiers: {
    1: { titleTh: string; titleEn: string; descTh: string; descEn: string; cost: number };
    2: { titleTh: string; titleEn: string; descTh: string; descEn: string; cost: number };
    3: { titleTh: string; titleEn: string; descTh: string; descEn: string; cost: number };
  };
}

export interface CombatUnit {
  id: string;
  name: string;
  isPlayer: boolean;
  isBot: boolean;
  ownerPlayerId?: string;
  slotIndex: number;
  classId?: MainClassId;
  subRoleId?: SubRoleId;
  enemyArchetypeId?: string;
  isBoss?: boolean;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  shield: number;
  stats: Stats;
  baseAtk?: number;
  statuses: StatusEffect[];
  evolvedSkillIds: string[];
  equipment: Record<EquipmentSlot, EquipmentItem>;
  intent?: {
    category: EnemyIntentCategory;
    resolvedSkillId: string;
    resolvedTargetId?: string;
  };
  alive: boolean;
}

export interface TimelineEntry {
  unitId: string;
  name: string;
  isPlayer: boolean;
  classId?: MainClassId;
  effectiveSpd: number;
  turnOffset: number;
}

export type CombatActionType = 'BASIC_ATTACK' | 'SKILL' | 'GUARD' | 'FOCUS' | 'USE_ITEM';

export interface CombatCommand {
  unitId: string;
  turnId?: number;
  type: CombatActionType;
  skillId?: string;
  itemId?: string;
  targetId?: string;
  isAutoGuard?: boolean;
}

export interface EncounterCard {
  index: 0 | 1 | 2;
  type: EncounterType;
  titleTh: string;
  titleEn: string;
  subtitleTh: string;
  subtitleEn: string;
  biomeId: BiomeId;
  artKey: string;
  dangerRating: 1 | 2 | 3;
  eventId?: string;
  enemyWaveId?: string;
  isSecretNode?: boolean;
}

export interface EventChoice {
  id: string;
  labelTh: string;
  labelEn: string;
  kind: 'stat_check' | 'trade_off';
  stat?: StatKey;
  threshold?: number;
  category?: 'exploration_trap' | 'arcane' | 'combat_skirmish' | 'diplomacy';
  tradeCost?: { gold?: number; hpPercent?: number; fateToken?: number };
  safeRewardDescTh: string;
  safeRewardDescEn: string;
}

export interface EventResolution {
  eventId: string;
  choiceId: string;
  kind: 'stat_check' | 'trade_off';
  stat?: StatKey;
  baseStat?: number;
  subRoleBonus?: number;
  boonBonus?: number;
  fateBonus?: number;
  effectiveScore?: number;
  threshold?: number;
  margin?: number;
  outcome: 'high_success' | 'success' | 'failure' | 'prevented_by_scout_t2' | 'mitigated_by_fate';
  canMitigateWithFate: boolean;
  rewardSummaryTh: string;
  rewardSummaryEn: string;
  triggeredAmbush?: boolean;
}

export interface MetaProgressionState {
  soulShards: number;
  survivalPoints: number;
  combatTreeNodes: string[];
  subRoleTiers: Record<SubRoleId, 0 | 1 | 2 | 3>;
  totalRuns: number;
  victories: number;
}

export interface PlayerLoadout {
  playerId: string;
  playerName: string;
  classId: MainClassId;
  subRoleId: SubRoleId;
  isBot?: boolean;
}

export interface BoonDef {
  id: string;
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  rarity: Rarity;
  artKey: string;
  statModifiers?: Partial<Stats> & { atk?: number; def?: number; critChance?: number };
  eventBonus?: number;
}

export interface SynergyCardDef {
  id: string;
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  triggerTag:
    | 'thermal_shock'
    | 'blood_conduit'
    | 'aegis_echo'
    | 'battle_hymn'
    | 'ember_focus'
    | 'venom_surge';
  artKey: string;
}

export interface ConsumableItem {
  id: string;
  kind: 'heal_potion' | 'mana_potion' | 'elixir';
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  power: number;
  quantity: number;
}

export interface ShopItem {
  id: string;
  kind: 'equipment' | 'boon' | 'consumable';
  nameTh: string;
  nameEn: string;
  rarity: Rarity;
  priceGold: number;
  sold: boolean;
  isSpecialSlot?: boolean;
  equipment?: EquipmentItem;
  boon?: BoonDef;
  consumable?: ConsumableItem;
}

export interface ShopState {
  items: ShopItem[];
  haggleUsed: boolean;
}

export interface CampfireState {
  campActionsRemaining: number;
  restUsed: boolean;
  reforgeUsed: boolean;
  partyShieldApplied: boolean;
}

export interface LootOption {
  index: 0 | 1 | 2;
  kind: 'boon' | 'synergy' | 'skill_evolution' | 'equipment';
  titleTh: string;
  titleEn: string;
  descTh: string;
  descEn: string;
  rarity: Rarity;
  artKey: string;
  boon?: BoonDef;
  synergy?: SynergyCardDef;
  equipment?: EquipmentItem;
  evolutionSkillId?: string;
  evolutionClassId?: MainClassId;
}

export interface LootState {
  source: 'combat' | 'treasure' | 'secret';
  options: LootOption[];
  rerolledOnce: boolean;
}

export interface CombatLogEntry {
  turnId: number;
  actorId: string;
  messageTh: string;
  messageEn: string;
  isHighlight?: boolean;
}

export interface CombatState {
  waveId: string;
  biomeId: BiomeId;
  isBossWave: boolean;
  turnId: number;
  activeUnitId: string;
  units: CombatUnit[];
  gauges: Record<string, number>;
  timeline: TimelineEntry[];
  logs: CombatLogEntry[];
  result: 'ongoing' | 'victory' | 'defeat';
}

export interface RunSummary {
  victory: boolean;
  biomesCleared: number;
  stepsCompleted: number;
  enemiesDefeated: number;
  eventsResolved: number;
  earnedSoulShards: number;
  earnedSurvivalPoints: number;
}

export interface RunState {
  runId: string;
  mode: GameMode;
  rngState: number;
  view: Exclude<ViewMode, 'camp'>;
  mapPhase: 'choose_card' | 'event' | 'shop' | 'campfire' | 'loot';
  biomeId: BiomeId;
  step: number;
  totalSteps: number;
  heroes: CombatUnit[];
  partySubRoles: SubRoleId[];
  partySubRoleTiers: Record<SubRoleId, 0 | 1 | 2 | 3>;
  gold: number;
  materials: number;
  herbs: number;
  fateTokens: number;
  freeRouteRerolls: number;
  scoutTier2Used: boolean;
  secretAlreadySpawned?: boolean;
  pendingCampfireShield?: boolean;
  merchantBarterUsed: boolean;
  boons: BoonDef[];
  synergies: SynergyCardDef[];
  consumables: ConsumableItem[];
  equipmentInventory: EquipmentItem[];
  currentStepCards: EncounterCard[];
  nextStepCards: EncounterCard[];
  activeEvent?: {
    eventId: string;
    titleTh: string;
    titleEn: string;
    descTh: string;
    descEn: string;
    choices: EventChoice[];
    resolution?: EventResolution;
  };
  activeShop?: ShopState;
  activeCampfire?: CampfireState;
  activeLoot?: LootState;
  combat?: CombatState;
  enemiesDefeated: number;
  eventsResolved: number;
  biomesCleared: number;
  summary?: RunSummary;
}

export type RunAction =
  | { type: 'SELECT_CARD'; cardIndex: 0 | 1 | 2 }
  | { type: 'REROLL_CARDS'; useScoutPathfinder?: boolean }
  | { type: 'RESOLVE_EVENT_CHOICE'; choiceId: string; heroId: string }
  | { type: 'MITIGATE_EVENT'; acceptFailure: boolean }
  | { type: 'BREW_POTION'; kind: 'heal_potion' | 'mana_potion' }
  | {
      type: 'SHOP_ACTION';
      action: 'buy' | 'sell' | 'haggle' | 'barter_buy' | 'leave';
      itemId?: string;
      heroId?: string;
      barterType?: 'hp' | 'boon';
      boonId?: string;
    }
  | {
      type: 'CAMPFIRE_ACTION';
      action: 'rest' | 'upgrade' | 'reforge' | 'socket_rune' | 'brew' | 'leave';
      heroId?: string;
      slot?: EquipmentSlot;
      sacrificeItemIds?: [string, string];
      runeId?: string;
    }
  | { type: 'LOOT_ACTION'; action: 'pick' | 'reroll'; rewardIndex?: number; targetHeroId?: string }
  | { type: 'COMBAT_COMMAND'; command: CombatCommand };

export interface RoomPlayer {
  playerId: string;
  playerName: string;
  loadout: PlayerLoadout;
  meta: MetaProgressionState;
  isHost: boolean;
  isBot: boolean;
  connected: boolean;
}

export interface RoomSnapshot {
  roomCode: string;
  hostId: string;
  status: 'lobby' | 'in_run';
  isPublic: boolean;
  players: RoomPlayer[];
}

export interface VoteState {
  votes: Record<string, 0 | 1 | 2>;
  weightedTotals: [number, number, number];
  resolvedCardIndex?: 0 | 1 | 2;
}

export type WsClientMessage =
  | {
      type: 'CREATE_ROOM';
      playerName: string;
      loadout: PlayerLoadout;
      meta: MetaProgressionState;
      isPublic: boolean;
    }
  | {
      type: 'JOIN_ROOM';
      roomCode: string;
      playerName: string;
      loadout: PlayerLoadout;
      meta: MetaProgressionState;
    }
  | {
      type: 'QUICK_JOIN';
      playerName: string;
      loadout: PlayerLoadout;
      meta: MetaProgressionState;
    }
  | { type: 'UPDATE_LOADOUT'; loadout: PlayerLoadout; meta?: MetaProgressionState }
  | { type: 'ADD_BOT'; classId?: MainClassId; subRoleId?: SubRoleId }
  | { type: 'REMOVE_BOT'; botId: string }
  | { type: 'START_RUN'; seed?: number }
  | { type: 'VOTE_CARD'; cardIndex: 0 | 1 | 2 }
  | { type: 'REROLL_CARDS'; useScoutPathfinder?: boolean }
  | { type: 'RESOLVE_EVENT_CHOICE'; choiceId: string; heroId: string }
  | { type: 'MITIGATE_EVENT'; acceptFailure: boolean }
  | { type: 'BREW_POTION'; kind: 'heal_potion' | 'mana_potion' }
  | {
      type: 'SHOP_ACTION';
      action: 'buy' | 'sell' | 'haggle' | 'barter_buy' | 'leave';
      itemId?: string;
      heroId?: string;
      barterType?: 'hp' | 'boon';
      boonId?: string;
    }
  | {
      type: 'CAMPFIRE_ACTION';
      action: 'rest' | 'upgrade' | 'reforge' | 'socket_rune' | 'brew' | 'leave';
      heroId?: string;
      slot?: EquipmentSlot;
      sacrificeItemIds?: [string, string];
      runeId?: string;
    }
  | { type: 'LOOT_ACTION'; action: 'pick' | 'reroll'; rewardIndex?: number; targetHeroId?: string }
  | { type: 'COMBAT_COMMAND'; command: CombatCommand };

export type WsServerMessage =
  | { type: 'ROOM_STATE'; room: RoomSnapshot; selfPlayerId: string }
  | {
      type: 'RUN_STATE';
      run: RunState;
      voteState?: VoteState;
      turnTimer?: { activeUnitId: string; turnId: number; endsAtMs: number; durationMs: number };
    }
  | { type: 'VOTE_UPDATE'; voteState: VoteState }
  | { type: 'ERROR'; code: string; messageEn: string; messageTh: string };

export interface EnemySkillDef {
  id: string;
  nameTh: string;
  nameEn: string;
  category: EnemyIntentCategory;
  targetType: 'single_hero' | 'all_heroes' | 'self' | 'all_allies';
  powerMultiplier: number;
  appliesStatus?: {
    id: StatusEffectId;
    stacks: number;
    duration: number;
  };
  grantsShield?: number;
  healsSelfPercent?: number;
}

export interface EnemyArchetypeDef {
  id: string;
  nameTh: string;
  nameEn: string;
  biomeId: BiomeId;
  isBoss: boolean;
  isMiniBoss?: boolean;
  baseStats: Stats;
  baseAtk: number;
  skills: EnemySkillDef[];
}

export interface EnemyWaveDef {
  id: string;
  biomeId: BiomeId;
  tier: 'normal' | 'elite' | 'mini_boss' | 'final_boss';
  titleTh: string;
  titleEn: string;
  enemyIds: string[];
}

export interface BiomeDef {
  id: BiomeId;
  order: 1 | 2 | 3;
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  artKey: string;
  miniBossWaveId?: string;
  finalBossWaveId?: string;
}

export interface EventDef {
  id: string;
  biomeIds: BiomeId[];
  titleTh: string;
  titleEn: string;
  descTh: string;
  descEn: string;
  choices: EventChoice[];
  failurePenalty: {
    hpPercent?: number;
    goldLoss?: number;
    ambushWaveId?: string;
    descTh: string;
    descEn: string;
  };
}

export interface CombatTreeNodeDef {
  id: string;
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  cost: number;
  currency: 'soulShards' | 'survivalPoints';
  prerequisiteId?: string;
  statBonuses?: Partial<Stats> & { atk?: number; startingFateTokens?: number };
}

export interface RuneDef {
  id: string;
  nameTh: string;
  nameEn: string;
  descTh: string;
  descEn: string;
  statBonuses: Partial<Stats> & { atk?: number; def?: number; critChance?: number };
}
