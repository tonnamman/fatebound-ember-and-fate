import React, { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';
import { AssetImage } from './AssetImage.js';

export const LootModal: React.FC = () => {
  const { t, bi } = useLanguage();
  const { runState, lootAction } = useGameStore();
  // Empty string means auto-match the hero by evolutionClassId / classAffinity
  const [selectedHeroId, setSelectedHeroId] = useState<string>('');

  if (!runState || runState.mapPhase !== 'loot' || !runState.activeLoot) {
    return null;
  }

  const loot = runState.activeLoot;
  const sourceLabel =
    loot.source === 'secret'
      ? t('lootSourceSecret')
      : loot.source === 'treasure'
      ? t('lootSourceTreasure')
      : t('lootSourceCombat');

  const resolveOptionTargetHero = (opt: (typeof loot.options)[number]) => {
    const manualHero = runState.heroes.find((h) => h.id === selectedHeroId);

    if (opt.kind === 'skill_evolution') {
      if (manualHero && (!opt.evolutionClassId || manualHero.classId === opt.evolutionClassId)) {
        return manualHero;
      }
      return (
        (opt.evolutionClassId
          ? runState.heroes.find((h) => h.classId === opt.evolutionClassId)
          : undefined) ??
        manualHero ??
        runState.heroes[0]
      );
    }

    if (opt.kind === 'equipment') {
      if (manualHero) {
        return manualHero;
      }
      return (
        (opt.equipment?.classAffinity
          ? runState.heroes.find((h) => h.classId === opt.equipment!.classAffinity)
          : undefined) ?? runState.heroes[0]
      );
    }

    return manualHero ?? runState.heroes[0];
  };

  return (
    <div className="fb-modal-backdrop">
      <div className="fb-modal fb-panel fb-modal-wide" data-testid="loot-modal">
        <div className="fb-modal-header">
          <div>
            <div className="fb-eyebrow">{sourceLabel}</div>
            <h2 className="fb-h2">{t('lootModalTitle')}</h2>
          </div>

          <div className="fb-resource-strip">
            <span className="fb-badge fb-badge-gold">
              ✦ {runState.fateTokens} {t('fateTokensLabel')}
            </span>
            <button
              type="button"
              data-testid="btn-loot-reroll-fate"
              className="fb-btn fb-btn-gold"
              disabled={loot.rerolledOnce || runState.fateTokens < 1}
              onClick={() => lootAction({ action: 'reroll' })}
            >
              ✦ {t('btnLootRerollFate')}
            </button>
          </div>
        </div>

        {runState.heroes.length > 1 && (
          <div className="fb-hero-selector">
            <span className="fb-label">{t('selectHeroTarget')}:</span>
            <div className="fb-chip-row">
              <button
                type="button"
                className={`fb-chip-btn ${selectedHeroId === '' ? 'is-selected' : ''}`}
                onClick={() => setSelectedHeroId('')}
              >
                {bi('อัตโนมัติ (ตามอาชีพ)', 'Auto (Class Match)')}
              </button>
              {runState.heroes.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  className={`fb-chip-btn ${h.id === selectedHeroId ? 'is-selected' : ''}`}
                  onClick={() => setSelectedHeroId(h.id)}
                >
                  {h.name} ({h.classId})
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="fb-loot-grid">
          {loot.options.map((opt, idx) => {
            const isClassArt = opt.artKey.includes('/classes/');
            const artKind = isClassArt ? 'class' : 'boon';
            const assetKey = isClassArt
              ? opt.equipment?.classAffinity ?? 'vanguard'
              : opt.artKey;
            const resolvedTarget = resolveOptionTargetHero(opt);
            const showTargetBadge =
              runState.heroes.length > 1 &&
              resolvedTarget &&
              (opt.kind === 'skill_evolution' || opt.kind === 'equipment');

            return (
              <button
                key={`${opt.kind}_${idx}_${opt.titleEn}`}
                type="button"
                data-testid={`loot-option-${idx}`}
                className={`fb-loot-card rarity-${opt.rarity}`}
                onClick={() =>
                  lootAction({
                    action: 'pick',
                    rewardIndex: idx,
                    targetHeroId: resolvedTarget?.id ?? runState.heroes[0]?.id,
                  })
                }
              >
                <div className="fb-loot-art-wrap">
                  <AssetImage kind={artKind} assetKey={assetKey} className="fb-loot-art" alt={opt.titleEn} />
                </div>
                <div className="fb-loot-body">
                  <div className="fb-loot-badges">
                    <span className={`fb-badge rarity-badge-${opt.rarity}`}>
                      {opt.rarity.toUpperCase()}
                    </span>
                    <span className="fb-badge fb-badge-muted">{opt.kind.replace('_', ' ')}</span>
                    {showTargetBadge && (
                      <span className="fb-badge fb-badge-blue">
                        → {resolvedTarget.name}
                      </span>
                    )}
                  </div>
                  <div className="fb-loot-title">{bi(opt.titleTh, opt.titleEn)}</div>
                  <div className="fb-loot-desc">{bi(opt.descTh, opt.descEn)}</div>
                  <div className="fb-loot-cta">{t('btnPickLoot')} →</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default LootModal;
