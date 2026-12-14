import type { BiomeId, EncounterType, MainClassId } from '../../shared/types.js';

export type CardArtKey = 'monster' | 'event' | 'shop' | 'campfire' | 'treasure' | 'secret' | 'boss';
export type BoonArtKey =
  | 'boon_fire'
  | 'boon_frost'
  | 'boon_shadow'
  | 'boon_aegis'
  | 'boon_holy'
  | 'synergy';

export const ASSET_MANIFEST = {
  classes: {
    vanguard: '/assets/classes/vanguard.png',
    arcanist: '/assets/classes/arcanist.png',
    shadowblade: '/assets/classes/shadowblade.png',
    warden: '/assets/classes/warden.png',
  } satisfies Record<MainClassId, string>,

  biomes: {
    cursed_forest: '/assets/biomes/cursed_forest.png',
    ancient_ruins: '/assets/biomes/ancient_ruins.png',
    underground_mine: '/assets/biomes/underground_mine.png',
  } satisfies Record<BiomeId, string>,

  cards: {
    monster: '/assets/cards/monster.png',
    event: '/assets/cards/event.png',
    shop: '/assets/cards/shop.png',
    campfire: '/assets/cards/campfire.png',
    treasure: '/assets/cards/treasure.png',
    secret: '/assets/cards/secret.png',
    boss: '/assets/cards/boss.png',
  } satisfies Record<CardArtKey, string>,

  boons: {
    boon_fire: '/assets/boons/boon_fire.png',
    boon_frost: '/assets/boons/boon_frost.png',
    boon_shadow: '/assets/boons/boon_shadow.png',
    boon_aegis: '/assets/boons/boon_aegis.png',
    boon_holy: '/assets/boons/boon_holy.png',
    synergy: '/assets/boons/synergy.png',
  } satisfies Record<BoonArtKey, string>,
} as const;

export const ALL_ASSET_PATHS: string[] = [
  ...Object.values(ASSET_MANIFEST.classes),
  ...Object.values(ASSET_MANIFEST.biomes),
  ...Object.values(ASSET_MANIFEST.cards),
  ...Object.values(ASSET_MANIFEST.boons),
];

const ALL_ASSET_PATH_SET = new Set<string>(ALL_ASSET_PATHS);

export function getClassArt(classId: MainClassId): string {
  return ASSET_MANIFEST.classes[classId] ?? ASSET_MANIFEST.classes.vanguard;
}

export function getBiomeArt(biomeId: BiomeId): string {
  return ASSET_MANIFEST.biomes[biomeId] ?? ASSET_MANIFEST.biomes.cursed_forest;
}

export function getCardArt(artKey: EncounterType | CardArtKey | string): string {
  if (ALL_ASSET_PATH_SET.has(artKey)) {
    return artKey;
  }

  switch (artKey) {
    case 'monster':
    case 'elite':
      return ASSET_MANIFEST.cards.monster;
    case 'mini_boss':
    case 'final_boss':
    case 'boss':
      return ASSET_MANIFEST.cards.boss;
    case 'event':
      return ASSET_MANIFEST.cards.event;
    case 'shop':
      return ASSET_MANIFEST.cards.shop;
    case 'campfire':
      return ASSET_MANIFEST.cards.campfire;
    case 'treasure':
      return ASSET_MANIFEST.cards.treasure;
    case 'secret':
      return ASSET_MANIFEST.cards.secret;
    default:
      return ASSET_MANIFEST.cards.monster;
  }
}

export function getBoonArt(artKey: BoonArtKey | string): string {
  if (ALL_ASSET_PATH_SET.has(artKey)) {
    return artKey;
  }

  switch (artKey) {
    case 'boon_fire':
    case 'fire':
      return ASSET_MANIFEST.boons.boon_fire;
    case 'boon_frost':
    case 'frost':
      return ASSET_MANIFEST.boons.boon_frost;
    case 'boon_shadow':
    case 'shadow':
      return ASSET_MANIFEST.boons.boon_shadow;
    case 'boon_aegis':
    case 'aegis':
      return ASSET_MANIFEST.boons.boon_aegis;
    case 'boon_holy':
    case 'holy':
      return ASSET_MANIFEST.boons.boon_holy;
    case 'synergy':
      return ASSET_MANIFEST.boons.synergy;
    default:
      return ASSET_MANIFEST.boons.boon_fire;
  }
}
