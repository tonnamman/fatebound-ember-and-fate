import type { SubRoleDef, SubRoleId } from '../types.js';

export const SUB_ROLES: Record<SubRoleId, SubRoleDef> = {
  merchant: {
    id: 'merchant',
    nameTh: 'พ่อค้า (Merchant)',
    nameEn: 'Merchant',
    passiveTh: 'ขายไอเทมได้ราคา +25% และซื้อของในร้านลดราคา -15%',
    passiveEn: 'Sell items for +25% Gold and buy Shop items at -15% cost.',
    nodeActionNameTh: 'ต่อรอง & รีสต็อก (Haggle & Restock)',
    nodeActionNameEn: 'Haggle & Restock',
    nodeActionDescTh: 'รีเฟรชสินค้าและ Boon ในร้านค้าฟรี 1 ครั้งต่อร้าน',
    nodeActionDescEn: 'Free 1x Shop inventory & boon reroll per Shop visit.',
    tiers: {
      1: {
        titleTh: 'ทุนสำรองการค้า (T1)',
        titleEn: 'Trade Capital (T1)',
        descTh: 'เริ่มรันพร้อม +60 Gold ทันที',
        descEn: 'Start every Run with +60 Gold.',
        cost: 15,
      },
      2: {
        titleTh: 'สินค้าล้ำค่าลับ (T2)',
        titleEn: 'Rare Stockpile (T2)',
        descTh: 'ร้านค้าเพิ่มช่องพิเศษ 1 ช่อง การันตีระดับ Rare ขึ้นไป',
        descEn: 'Shop adds +1 Special Slot guaranteed to be Rare or Epic.',
        cost: 30,
      },
      3: {
        titleTh: 'สัญญาแลกเปลี่ยนมืด (T3)',
        titleEn: 'Dark Barter (T3)',
        descTh: 'ใช้ 25% Max HP หรือสละ 1 Boon แทน Gold เพื่อซื้อสินค้าได้ 1 ครั้งต่อรัน',
        descEn: 'Pay 25% Max HP or sacrifice 1 Boon instead of Gold once per run.',
        cost: 50,
      },
    },
  },

  blacksmith: {
    id: 'blacksmith',
    nameTh: 'ช่างตีเหล็ก (Blacksmith)',
    nameEn: 'Blacksmith',
    passiveTh: 'ลดค่าอัปเกรด/คราฟต์ -25%; แคมป์ไฟมอบ +15 Shield เริ่มต้นให้ปาร์ตี้ในการสู้ถัดไป',
    passiveEn: '-25% upgrade/craft cost; Campfire grants party +15 starting Shield next combat.',
    nodeActionNameTh: 'หลอมรวมใหม่ (Reforge)',
    nodeActionNameEn: 'Reforge',
    nodeActionDescTh: 'หลอมอุปกรณ์ไม่ใช้ 2 ชิ้นที่แคมป์ไฟ เป็นไอเทมตรงสายระดับ Rare/Epic และอัปเดตโมเดล 3D ทันที',
    nodeActionDescEn: 'Fuse 2 spare gear pieces at Campfire into 1 class-matched Rare/Epic gear.',
    tiers: {
      1: {
        titleTh: 'ตีเหล็กพร้อมรบ (T1)',
        titleEn: 'Tempered Start (T1)',
        descTh: 'เริ่มรันโดย Weapon และ Helmet/Cloak อยู่ที่ระดับ +1',
        descEn: 'Start Run with Weapon & Helmet at +1 upgrade level.',
        cost: 15,
      },
      2: {
        titleTh: 'ช่างตีไฟนิรันดร์ (T2)',
        titleEn: 'Tireless Forge (T2)',
        descTh: 'การอัปเกรดอุปกรณ์ที่แคมป์ไฟไม่เสีย Camp Action',
        descEn: 'Campfire gear Upgrade is FREE (does not consume Camp Action).',
        cost: 30,
      },
      3: {
        titleTh: 'ฝังรูนโบราณ (T3)',
        titleEn: 'Runesmithing (T3)',
        descTh: 'สามารถฝัง Stat Rune ลงบนอุปกรณ์ระดับ Common ที่แคมป์ไฟได้',
        descEn: 'Socket a stat Rune onto any Common gear at Campfire.',
        cost: 50,
      },
    },
  },

  scout: {
    id: 'scout',
    nameTh: 'สเกาต์ (Scout)',
    nameEn: 'Scout',
    passiveTh: 'มองล่วงหน้าแผนที่การ์ด +1 Step และได้รับโบนัส +2 ใน Event สำรวจ/กับดัก',
    passiveEn: '+1 Step card map lookahead and +2 bonus on Exploration/Trap Event stat-checks.',
    nodeActionNameTh: 'นำทาง (Pathfinder)',
    nodeActionNameEn: 'Pathfinder',
    nodeActionDescTh: 'รีโรลการ์ดเส้นทางฟรี +1 ครั้งต่อ Biome; น้ำหนักโหวตใน Co-op เท่ากับ 1.5x',
    nodeActionDescEn: '+1 Free Route Card reroll per Biome; Co-op route vote weight = 1.5x.',
    tiers: {
      1: {
        titleTh: 'ก้าวแรกปลอดภัย (T1)',
        titleEn: 'Safe Trailblazer (T1)',
        descTh: 'Step 1 การันตีการ์ดปลอดภัย/ทรัพยากร (Campfire, Shop หรือ Treasure)',
        descEn: 'Step 1 guarantees at least one Safe/Resource card (Campfire, Shop, or Treasure).',
        cost: 15,
      },
      2: {
        titleTh: 'สัญชาตญาณเอาตัวรอด (T2)',
        titleEn: 'Sixth Sense (T2)',
        descTh: 'ป้องกันความล้มเหลวของ Event โดยอัตโนมัติ 1 ครั้งต่อรัน (ไร้กับดัก/ซุ่มโจมตี)',
        descEn: 'Automatically prevents 1 Event failure per Run with zero penalty.',
        cost: 30,
      },
      3: {
        titleTh: 'เส้นทางลับแห่งเงา (T3)',
        titleEn: 'Secret Path (T3)',
        descTh: 'มีโอกาสเปิดการ์ด Secret Node แทน Mini-Boss เพื่อรับรางวัลใหญ่โดยไม่ต้องสู้บอส',
        descEn: 'Spawns Secret Node card replacing a Mini-Boss slot for high rewards without fighting.',
        cost: 50,
      },
    },
  },

  alchemist: {
    id: 'alchemist',
    nameTh: 'นักเล่นแร่ (Alchemist)',
    nameEn: 'Alchemist',
    passiveTh: 'โพชั่นแรงขึ้น +20% และเพิ่มช่องพกพาไอเทม +1 ช่อง (3 -> 4)',
    passiveEn: 'Potions gain +20% potency and party gains +1 item slot (3 -> 4).',
    nodeActionNameTh: 'ปรุงยานอกสนาม (Field Brewing)',
    nodeActionNameEn: 'Field Brewing',
    nodeActionDescTh: 'เก็บสมุนไพรหลังจบการต่อสู้/แคมป์ไฟ และปรุงยาได้ทุกเวลาเมื่ออยู่นอกการต่อสู้',
    nodeActionDescEn: 'Gain Herbs after combat/campfire and brew potions anytime out of combat.',
    tiers: {
      1: {
        titleTh: 'กระเป๋าปรุงยา (T1)',
        titleEn: 'Alchemist Satchel (T1)',
        descTh: 'เริ่มรันพร้อมโพชั่นฟื้นฟู 2 ขวดทันที',
        descEn: 'Start Run with 2 Restorative Potions.',
        cost: 15,
      },
      2: {
        titleTh: 'สกัดคู่ (T2)',
        titleEn: 'Double Distillation (T2)',
        descTh: 'มีโอกาส 30% (จาก PRNG) ที่การปรุงยา 1 ครั้งจะได้โพชั่น 2 ขวด',
        descEn: '30% seeded chance to brew 2x potions at once.',
        cost: 30,
      },
      3: {
        titleTh: 'ยาถอนพิษบริสุทธิ์ (T3)',
        titleEn: 'Panacea Elixir (T3)',
        descTh: 'โพชั่นฟื้นฟูทุกชนิดช่วยล้าง Debuff 1 อย่างโดยอัตโนมัติ',
        descEn: 'Restorative potions automatically cleanse 1 Debuff on use.',
        cost: 50,
      },
    },
  },
};

export const SUB_ROLE_LIST: SubRoleDef[] = Object.values(SUB_ROLES);
