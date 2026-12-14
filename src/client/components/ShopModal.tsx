import React, { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';
import { AssetImage } from './AssetImage.js';

export const ShopModal: React.FC = () => {
  const { t, bi } = useLanguage();
  const { runState, shopAction } = useGameStore();
  const [selectedHeroId, setSelectedHeroId] = useState<string>(
    () => runState?.heroes[0]?.id ?? ''
  );
  const [barterType, setBarterType] = useState<'hp' | 'boon'>('hp');
  const [selectedBoonId, setSelectedBoonId] = useState<string>(
    () => runState?.boons[0]?.id ?? ''
  );

  if (!runState || runState.mapPhase !== 'shop' || !runState.activeShop) {
    return null;
  }

  const shop = runState.activeShop;
  const hasMerchant = runState.partySubRoles.includes('merchant');
  const merchantT3 = (runState.partySubRoleTiers.merchant ?? 0) >= 3;
  const activeHero =
    runState.heroes.find((h) => h.id === selectedHeroId) ?? runState.heroes[0];

  const firstAvailableItem = shop.items.find((i) => !i.sold);
  const canBarter =
    merchantT3 &&
    !runState.merchantBarterUsed &&
    Boolean(firstAvailableItem) &&
    (barterType === 'hp'
      ? Boolean(activeHero && activeHero.hp > Math.ceil(activeHero.maxHp * 0.25))
      : runState.boons.length > 0);

  return (
    <div className="fb-modal-backdrop">
      <div className="fb-modal fb-panel fb-modal-wide" data-testid="shop-modal">
        <div className="fb-modal-header">
          <div className="fb-modal-title-row">
            <AssetImage kind="card" assetKey="shop" className="fb-modal-thumb" alt="Shop" />
            <div>
              <div className="fb-eyebrow">{t('shopModalTitle')}</div>
              <h2 className="fb-h2">{t('shopModalTitle')}</h2>
              {hasMerchant && <div className="fb-sub-note">{t('merchantDiscountNote')}</div>}
            </div>
          </div>

          <div className="fb-resource-strip">
            <span className="fb-badge fb-badge-gold">💰 {runState.gold} Gold</span>
            <button
              type="button"
              data-testid="btn-shop-haggle"
              className="fb-btn fb-btn-secondary"
              disabled={!hasMerchant || shop.haggleUsed}
              onClick={() => shopAction({ action: 'haggle' })}
            >
              {t('btnShopHaggle')}
            </button>
          </div>
        </div>

        {runState.heroes.length > 1 && (
          <div className="fb-hero-selector">
            <span className="fb-label">{t('selectHeroTarget')}:</span>
            <div className="fb-chip-row">
              {runState.heroes.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  className={`fb-chip-btn ${h.id === activeHero?.id ? 'is-selected' : ''}`}
                  onClick={() => setSelectedHeroId(h.id)}
                >
                  {h.name} (HP {h.hp}/{h.maxHp})
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="fb-shop-grid">
          {shop.items.map((item, idx) => {
            const canAfford = !item.sold && runState.gold >= item.priceGold;
            return (
              <div
                key={item.id}
                className={`fb-shop-card rarity-${item.rarity} ${item.sold ? 'is-sold' : ''}`}
              >
                <div className="fb-shop-card-top">
                  <span className={`fb-badge rarity-badge-${item.rarity}`}>
                    {item.rarity.toUpperCase()}
                  </span>
                  {item.isSpecialSlot && (
                    <span className="fb-badge fb-badge-gold">{t('specialSlotBadge')}</span>
                  )}
                </div>
                <div className="fb-shop-name">{bi(item.nameTh, item.nameEn)}</div>
                <div className="fb-shop-desc">
                  {item.boon
                    ? bi(item.boon.descTh, item.boon.descEn)
                    : item.consumable
                    ? bi(item.consumable.descTh, item.consumable.descEn)
                    : item.equipment
                    ? `${item.equipment.slot.toUpperCase()} • ${Object.entries(
                        item.equipment.statBonuses
                      )
                        .map(([k, v]) => `+${v} ${k}`)
                        .join(', ')}`
                    : ''}
                </div>
                <div className="fb-shop-actions">
                  <button
                    type="button"
                    data-testid={`shop-item-${idx}`}
                    className="fb-btn fb-btn-primary"
                    disabled={!canAfford}
                    onClick={() =>
                      shopAction({
                        action: 'buy',
                        itemId: item.id,
                        heroId: activeHero?.id,
                      })
                    }
                  >
                    {item.sold ? t('soldOut') : `${t('btnShopBuy')} (${item.priceGold}G)`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="fb-shop-barter-bar">
          <div className="fb-barter-controls">
            <span className="fb-label">{t('btnShopBarter')}:</span>
            <select
              className="fb-select"
              value={barterType}
              onChange={(e) => setBarterType(e.target.value as 'hp' | 'boon')}
              disabled={!merchantT3 || runState.merchantBarterUsed}
            >
              <option value="hp">{t('barterHpOption')}</option>
              <option value="boon" disabled={runState.boons.length === 0}>
                {t('barterBoonOption')}
              </option>
            </select>
            {barterType === 'boon' && runState.boons.length > 0 && (
              <select
                className="fb-select"
                value={selectedBoonId || runState.boons[0].id}
                onChange={(e) => setSelectedBoonId(e.target.value)}
              >
                {runState.boons.map((b) => (
                  <option key={b.id} value={b.id}>
                    {bi(b.nameTh, b.nameEn)}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              data-testid="btn-shop-barter"
              className="fb-btn fb-btn-gold"
              disabled={!canBarter}
              onClick={() => {
                if (!firstAvailableItem) return;
                shopAction({
                  action: 'barter_buy',
                  itemId: firstAvailableItem.id,
                  heroId: activeHero?.id,
                  barterType,
                  boonId: barterType === 'boon' ? selectedBoonId || runState.boons[0]?.id : undefined,
                });
              }}
            >
              {t('btnShopBarter')}
            </button>
          </div>
        </div>

        {runState.equipmentInventory.length > 0 && (
          <div className="fb-sell-section">
            <div className="fb-label">{t('spareGearTitle')}</div>
            <div className="fb-chip-row">
              {runState.equipmentInventory.map((eq) => {
                const sellVal = Math.round(eq.sellValue * (hasMerchant ? 1.25 : 1));
                return (
                  <button
                    key={eq.id}
                    type="button"
                    className="fb-btn fb-btn-ghost"
                    onClick={() => shopAction({ action: 'sell', itemId: eq.id })}
                  >
                    {t('btnShopSell')} {bi(eq.nameTh, eq.nameEn)} (+{sellVal}G)
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="fb-modal-footer">
          <button
            type="button"
            data-testid="btn-shop-leave"
            className="fb-btn fb-btn-secondary"
            onClick={() => shopAction({ action: 'leave' })}
          >
            {t('btnShopLeave')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ShopModal;
