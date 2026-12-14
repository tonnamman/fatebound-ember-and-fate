import React, { useState } from 'react';
import { getEffectiveHeroStats } from '../../shared/index.js';
import type { EventChoice } from '../../shared/types.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';
import { AssetImage } from './AssetImage.js';

export const EventModal: React.FC = () => {
  const { t, bi } = useLanguage();
  const { runState, resolveEventChoice, mitigateEvent } = useGameStore();
  const [selectedHeroId, setSelectedHeroId] = useState<string>(
    () => runState?.heroes[0]?.id ?? ''
  );

  if (!runState || runState.mapPhase !== 'event' || !runState.activeEvent) {
    return null;
  }

  const evt = runState.activeEvent;
  const activeHero =
    runState.heroes.find((h) => h.id === selectedHeroId) ?? runState.heroes[0];
  const effStats = activeHero ? getEffectiveHeroStats(activeHero, runState.boons) : null;
  const resolution = evt.resolution;

  const getSubRoleBonusPreview = (choice: EventChoice): number => {
    if (choice.category === 'exploration_trap' && runState.partySubRoles.includes('scout')) return 2;
    if (choice.category === 'diplomacy' && runState.partySubRoles.includes('merchant')) return 1;
    if (choice.category === 'combat_skirmish' && runState.partySubRoles.includes('blacksmith')) return 1;
    if (choice.category === 'arcane' && runState.partySubRoles.includes('alchemist')) return 1;
    return 0;
  };

  const boonBonusTotal = runState.boons.reduce((s, b) => s + (b.eventBonus ?? 0), 0);

  const getOutcomeTitle = (outcome: NonNullable<typeof resolution>['outcome']) => {
    switch (outcome) {
      case 'high_success':
        return t('outcomeHighSuccess');
      case 'success':
        return t('outcomeSuccess');
      case 'prevented_by_scout_t2':
        return t('outcomePreventedScout');
      case 'mitigated_by_fate':
        return t('outcomeMitigatedFate');
      case 'failure':
      default:
        return t('outcomeFailure');
    }
  };

  const isTradeAffordable = (choice: EventChoice): boolean => {
    const cost = choice.tradeCost;
    if (!cost) return true;
    if (cost.gold && runState.gold < cost.gold) return false;
    if (cost.fateToken && runState.fateTokens < cost.fateToken) return false;
    if (cost.hpPercent) {
      for (const h of runState.heroes) {
        if (h.hp <= Math.ceil(h.maxHp * cost.hpPercent)) return false;
      }
    }
    return true;
  };

  return (
    <div className="fb-modal-backdrop">
      <div className="fb-modal fb-panel" data-testid="event-modal">
        <div className="fb-modal-header">
          <div className="fb-modal-title-row">
            <AssetImage kind="card" assetKey="event" className="fb-modal-thumb" alt="Event" />
            <div>
              <div className="fb-eyebrow">{t('eventModalTitle')}</div>
              <h2 className="fb-h2">{bi(evt.titleTh, evt.titleEn)}</h2>
            </div>
          </div>
          <span className="fb-badge fb-badge-gold">
            ✦ {runState.fateTokens} {t('fateTokensLabel')}
          </span>
        </div>

        <p className="fb-modal-desc">{bi(evt.descTh, evt.descEn)}</p>

        {!resolution && runState.heroes.length > 1 && (
          <div className="fb-hero-selector">
            <span className="fb-label">{t('chooseHeroForCheck')}:</span>
            <div className="fb-chip-row">
              {runState.heroes.map((h) => {
                const eff = getEffectiveHeroStats(h, runState.boons);
                const selected = h.id === activeHero?.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    className={`fb-chip-btn ${selected ? 'is-selected' : ''}`}
                    onClick={() => setSelectedHeroId(h.id)}
                  >
                    <strong>{h.name}</strong> (STR {eff.STR} / DEX {eff.DEX} / INT {eff.INT})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!resolution ? (
          <div className="fb-choice-list">
            {evt.choices.map((choice, idx) => {
              const isStatCheck = choice.kind === 'stat_check';
              const statVal = effStats && choice.stat ? effStats[choice.stat] : 0;
              const srBonus = isStatCheck ? getSubRoleBonusPreview(choice) : 0;
              const projected = statVal + srBonus + boonBonusTotal;
              const affordable = isStatCheck || isTradeAffordable(choice);

              return (
                <button
                  key={choice.id}
                  type="button"
                  data-testid={`event-choice-${idx}`}
                  className="fb-choice-card"
                  disabled={!affordable}
                  onClick={() => activeHero && resolveEventChoice(choice.id, activeHero.id)}
                >
                  <div className="fb-choice-top">
                    <span className="fb-choice-title">{bi(choice.labelTh, choice.labelEn)}</span>
                    {isStatCheck && choice.stat ? (
                      <span
                        className={`fb-badge ${
                          projected >= (choice.threshold ?? 12) ? 'fb-badge-green' : 'fb-badge-amber'
                        }`}
                      >
                        {choice.stat} {projected} vs {t('thresholdLabel')} {choice.threshold}
                      </span>
                    ) : (
                      <span className="fb-badge fb-badge-blue">{t('tradeOffLabel')}</span>
                    )}
                  </div>
                  <div className="fb-choice-sub">
                    {isStatCheck
                      ? `${choice.stat}: ${statVal} + Sub-Role ${srBonus} + Boon ${boonBonusTotal} = ${projected}`
                      : bi(choice.safeRewardDescTh, choice.safeRewardDescEn)}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="fb-resolution-box">
            <div
              data-testid="event-resolution-outcome"
              className={`fb-outcome-banner outcome-${resolution.outcome}`}
            >
              <div className="fb-outcome-title">{getOutcomeTitle(resolution.outcome)}</div>
              {resolution.kind === 'stat_check' && resolution.effectiveScore !== undefined && (
                <div className="fb-outcome-math">
                  {t('scoreBreakdown')}: {resolution.stat} ({resolution.baseStat ?? 0}) + Sub-Role (
                  {resolution.subRoleBonus ?? 0}) + Boon ({resolution.boonBonus ?? 0})
                  {resolution.fateBonus ? ` + Fate (${resolution.fateBonus})` : ''} ={' '}
                  <strong>{resolution.effectiveScore}</strong> vs {t('thresholdLabel')}{' '}
                  <strong>{resolution.threshold}</strong>
                </div>
              )}
              <div className="fb-outcome-reward">
                {bi(resolution.rewardSummaryTh, resolution.rewardSummaryEn)}
              </div>
            </div>

            <div className="fb-modal-footer">
              {resolution.canMitigateWithFate && (
                <button
                  type="button"
                  data-testid="btn-event-mitigate-fate"
                  className="fb-btn fb-btn-gold"
                  onClick={() => mitigateEvent(false)}
                >
                  ✦ {t('btnMitigateFate')}
                </button>
              )}
              <button
                type="button"
                data-testid="btn-event-continue"
                className="fb-btn fb-btn-primary"
                onClick={() => mitigateEvent(true)}
              >
                {resolution.outcome === 'failure' ? t('btnAcceptFailure') : t('btnContinueEvent')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default EventModal;
