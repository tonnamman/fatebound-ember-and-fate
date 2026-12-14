import React from 'react';
import { AssetImage } from '../components/AssetImage.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';

export const SummaryView: React.FC = () => {
  const { t } = useLanguage();
  const { runState, meta, returnToCamp } = useGameStore();

  if (!runState || !runState.summary) return null;

  const summary = runState.summary;

  return (
    <div className="fb-view-summary" data-testid="view-summary">
      <div className={`fb-summary-card fb-panel ${summary.victory ? 'is-victory' : 'is-defeat'}`}>
        <div className="fb-summary-banner">
          <AssetImage
            kind="biome"
            assetKey={runState.biomeId}
            className="fb-summary-bg"
            alt={runState.biomeId}
          />
          <div className="fb-summary-overlay">
            <h1 className="fb-summary-title" data-testid="summary-result">
              {summary.victory ? t('summaryVictory') : t('summaryDefeat')}
            </h1>
            <p className="fb-summary-sub">
              {summary.victory ? t('summarySubtitleVictory') : t('summarySubtitleDefeat')}
            </p>
          </div>
        </div>

        <div className="fb-summary-rewards-row">
          <div className="fb-reward-tile fb-tile-ember">
            <div className="fb-muted-sm">{t('earnedShardsLabel')}</div>
            <div className="fb-reward-val" data-testid="summary-earned-shards">
              +{summary.earnedSoulShards}
            </div>
            <div className="fb-muted-sm">Total: {meta.soulShards}</div>
          </div>
          <div className="fb-reward-tile fb-tile-gold">
            <div className="fb-muted-sm">{t('earnedSurvivalLabel')}</div>
            <div className="fb-reward-val" data-testid="summary-earned-survival">
              +{summary.earnedSurvivalPoints}
            </div>
            <div className="fb-muted-sm">Total: {meta.survivalPoints}</div>
          </div>
        </div>

        <div className="fb-summary-stats-grid">
          <div className="fb-stat-box">
            <span className="fb-muted-sm">{t('statsBiomesCleared')}</span>
            <strong>{summary.biomesCleared} / 3</strong>
          </div>
          <div className="fb-stat-box">
            <span className="fb-muted-sm">{t('statsStepsCompleted')}</span>
            <strong>
              {summary.stepsCompleted} / {runState.totalSteps}
            </strong>
          </div>
          <div className="fb-stat-box">
            <span className="fb-muted-sm">{t('statsEnemiesDefeated')}</span>
            <strong>{summary.enemiesDefeated}</strong>
          </div>
          <div className="fb-stat-box">
            <span className="fb-muted-sm">{t('statsEventsResolved')}</span>
            <strong>{summary.eventsResolved}</strong>
          </div>
        </div>

        <div className="fb-muted-sm" style={{ textAlign: 'center' }}>
          {t('metaSavedNote')}
        </div>

        <div className="fb-summary-footer">
          <button
            type="button"
            data-testid="btn-return-camp"
            className="fb-btn fb-btn-primary fb-btn-lg"
            onClick={returnToCamp}
          >
            🔥 {t('btnReturnCamp')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SummaryView;
