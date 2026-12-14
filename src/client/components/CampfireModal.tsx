import React, { useState } from 'react';
import { RUNES } from '../../shared/index.js';
import type { EquipmentSlot } from '../../shared/types.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';
import { ThreeViewport } from '../three/ThreeViewport.js';
import { AssetImage } from './AssetImage.js';

export const CampfireModal: React.FC = () => {
  const { t, bi } = useLanguage();
  const { runState, campfireAction } = useGameStore();
  const [selectedHeroId, setSelectedHeroId] = useState<string>(
    () => runState?.heroes[0]?.id ?? ''
  );
  const [selectedRuneId, setSelectedRuneId] = useState<string>(RUNES[0]?.id ?? 'rune_ember_might');

  if (!runState || runState.mapPhase !== 'campfire' || !runState.activeCampfire) {
    return null;
  }

  const camp = runState.activeCampfire;
  const activeHero =
    runState.heroes.find((h) => h.id === selectedHeroId) ?? runState.heroes[0];
  const hasBlacksmith = runState.partySubRoles.includes('blacksmith');
  const blacksmithT2 = (runState.partySubRoleTiers.blacksmith ?? 0) >= 2;
  const blacksmithT3 = (runState.partySubRoleTiers.blacksmith ?? 0) >= 3;
  const hasAlchemist = runState.partySubRoles.includes('alchemist');
  const discount = hasBlacksmith ? 0.75 : 1.0;

  const getUpgradeCost = (slot: EquipmentSlot) => {
    const eq = activeHero?.equipment[slot];
    const lvl = eq?.upgradeLevel ?? 0;
    return {
      gold: Math.round(30 * (lvl + 1) * discount),
      materials: Math.round(15 * (lvl + 1) * discount),
    };
  };

  const canReforge =
    hasBlacksmith &&
    camp.campActionsRemaining >= 1 &&
    runState.equipmentInventory.length >= 2 &&
    Boolean(activeHero);

  const slots: EquipmentSlot[] = ['weapon', 'helmet', 'cloak'];

  return (
    <div className="fb-modal-backdrop">
      <div className="fb-modal fb-panel fb-modal-wide" data-testid="campfire-modal">
        <div className="fb-modal-header">
          <div className="fb-modal-title-row">
            <AssetImage kind="card" assetKey="campfire" className="fb-modal-thumb" alt="Campfire" />
            <div>
              <div className="fb-eyebrow">{t('campfireModalTitle')}</div>
              <h2 className="fb-h2">{t('campfireModalTitle')}</h2>
              {blacksmithT2 && <div className="fb-sub-note">{t('blacksmithFreeNote')}</div>}
              {camp.partyShieldApplied && (
                <div className="fb-sub-note">{t('blacksmithShieldNote')}</div>
              )}
            </div>
          </div>

          <div className="fb-resource-strip">
            <span className="fb-badge fb-badge-ember">
              {t('campActionsLeft')}: {camp.campActionsRemaining}
            </span>
            <span className="fb-badge fb-badge-gold">💰 {runState.gold}G</span>
            <span className="fb-badge fb-badge-blue">⚒ {runState.materials} Mat</span>
            <span className="fb-badge fb-badge-green">🌿 {runState.herbs} Herbs</span>
          </div>
        </div>

        <div className="fb-campfire-3d-preview">
          <ThreeViewport
            scene="camp"
            heroes={runState.heroes}
            testId="campfire-preview-canvas"
          />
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

        <div className="fb-campfire-actions-grid">
          <button
            type="button"
            data-testid="btn-camp-rest"
            className="fb-btn fb-btn-green"
            disabled={camp.campActionsRemaining < 1 || camp.restUsed}
            onClick={() => campfireAction({ action: 'rest' })}
          >
            🔥 {t('btnCampRest')}
          </button>

          {slots.map((slot) => {
            const cost = getUpgradeCost(slot);
            const eq = activeHero?.equipment[slot];
            const canAfford =
              (blacksmithT2 || camp.campActionsRemaining >= 1) &&
              runState.gold >= cost.gold &&
              runState.materials >= cost.materials;

            const label =
              slot === 'weapon'
                ? t('btnCampUpgradeWeapon')
                : slot === 'helmet'
                ? t('btnCampUpgradeHelmet')
                : t('btnCampUpgradeCloak');

            return (
              <button
                key={slot}
                type="button"
                data-testid={`btn-camp-upgrade-${slot}`}
                className="fb-btn fb-btn-primary"
                disabled={!canAfford}
                onClick={() =>
                  campfireAction({
                    action: 'upgrade',
                    heroId: activeHero?.id,
                    slot,
                  })
                }
              >
                ⚒ {label} (+{eq?.upgradeLevel ?? 0} → +{(eq?.upgradeLevel ?? 0) + 1}) [{cost.gold}G /{' '}
                {cost.materials}M]
              </button>
            );
          })}

          <button
            type="button"
            data-testid="btn-camp-reforge"
            className="fb-btn fb-btn-gold"
            disabled={!canReforge}
            onClick={() => {
              if (runState.equipmentInventory.length < 2 || !activeHero) return;
              campfireAction({
                action: 'reforge',
                heroId: activeHero.id,
                sacrificeItemIds: [
                  runState.equipmentInventory[0].id,
                  runState.equipmentInventory[1].id,
                ],
              });
            }}
          >
            ✦ {t('btnCampReforge')} ({runState.equipmentInventory.length}/2)
          </button>

          <button
            type="button"
            data-testid="btn-camp-brew"
            className="fb-btn fb-btn-secondary"
            disabled={!hasAlchemist || runState.herbs < 1}
            onClick={() => campfireAction({ action: 'brew' })}
          >
            🧪 {t('btnCampBrew')}
          </button>
        </div>

        {blacksmithT3 && activeHero && (
          <div className="fb-rune-row">
            <span className="fb-label">{t('btnCampSocketRune')}:</span>
            <select
              className="fb-select"
              value={selectedRuneId}
              onChange={(e) => setSelectedRuneId(e.target.value)}
            >
              {RUNES.map((r) => (
                <option key={r.id} value={r.id}>
                  {bi(r.nameTh, r.nameEn)} ({bi(r.descTh, r.descEn)})
                </option>
              ))}
            </select>
            {slots.map((slot) => {
              const eq = activeHero.equipment[slot];
              const eligible = eq.rarity === 'common' && !eq.runeId;
              return (
                <button
                  key={`rune_${slot}`}
                  type="button"
                  className="fb-btn fb-btn-ghost"
                  disabled={!eligible}
                  onClick={() =>
                    campfireAction({
                      action: 'socket_rune',
                      heroId: activeHero.id,
                      slot,
                      runeId: selectedRuneId,
                    })
                  }
                >
                  {slot.toUpperCase()} {eq.runeId ? `(${eq.runeId})` : ''}
                </button>
              );
            })}
          </div>
        )}

        <div className="fb-modal-footer">
          <button
            type="button"
            data-testid="btn-camp-leave"
            className="fb-btn fb-btn-secondary"
            onClick={() => campfireAction({ action: 'leave' })}
          >
            {t('btnCampLeave')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CampfireModal;
