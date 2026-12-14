import React from 'react';
import { BIOMES, CLASSES } from '../../shared/index.js';
import { AssetImage } from '../components/AssetImage.js';
import { CampfireModal } from '../components/CampfireModal.js';
import { EventModal } from '../components/EventModal.js';
import { LootModal } from '../components/LootModal.js';
import { ShopModal } from '../components/ShopModal.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';

export const CardMapView: React.FC = () => {
  const { t, bi } = useLanguage();
  const {
    runState,
    voteState,
    selfPlayerId,
    selectOrVoteCard,
    rerollCards,
    brewPotion,
  } = useGameStore();

  if (!runState) return null;

  const biome = BIOMES[runState.biomeId];
  const hasScout = runState.partySubRoles.includes('scout');
  const hasAlchemist = runState.partySubRoles.includes('alchemist');
  const maxConsumables = hasAlchemist ? 4 : 3;
  const totalConsumables = runState.consumables.reduce((s, c) => s + c.quantity, 0);
  const canBrew =
    runState.mapPhase === 'choose_card' || runState.mapPhase === 'campfire'
      ? hasAlchemist && runState.herbs >= 1 && totalConsumables < maxConsumables
      : hasAlchemist && runState.herbs >= 1 && totalConsumables < maxConsumables;

  const isChooseCard = runState.mapPhase === 'choose_card';
  const myVote = selfPlayerId && voteState ? voteState.votes[selfPlayerId] : undefined;

  return (
    <div className="fb-view-map" data-testid="view-map">
      {/* Top Biome Banner & Run Resources */}
      <div className="fb-map-header fb-panel">
        <div className="fb-biome-banner">
          <AssetImage
            kind="biome"
            assetKey={runState.biomeId}
            className="fb-biome-banner-img"
            alt={biome.nameEn}
          />
          <div className="fb-biome-banner-info">
            <div className="fb-step-badge" data-testid="map-step-indicator">
              {t('stepLabel')} {runState.step} / {runState.totalSteps}
            </div>
            <h1 className="fb-h2" data-testid="map-biome-indicator">
              {bi(biome.nameTh, biome.nameEn)}
            </h1>
            <p className="fb-muted-sm">{bi(biome.descTh, biome.descEn)}</p>
          </div>
        </div>

        <div className="fb-map-resources">
          <div className="fb-res-pill fb-badge-gold" data-testid="fate-tokens-count">
            <span>✦ {t('fateTokensLabel')}:</span>
            <strong>{runState.fateTokens}</strong>
          </div>
          <div className="fb-res-pill fb-badge-amber">
            <span>💰 {t('goldLabel')}:</span>
            <strong>{runState.gold}</strong>
          </div>
          <div className="fb-res-pill fb-badge-blue" data-testid="materials-count">
            <span>⚒ {t('materialsLabel')}:</span>
            <strong>{runState.materials}</strong>
          </div>
          <div className="fb-res-pill fb-badge-green" data-testid="herbs-count">
            <span>🌿 {t('herbsLabel')}:</span>
            <strong>{runState.herbs}</strong>
          </div>
        </div>
      </div>

      {/* Main Tabletop Area */}
      <div className="fb-map-main-grid">
        <div className="fb-map-board fb-panel">
          <div className="fb-board-top">
            <div>
              <h2 className="fb-h2">{t('chooseRouteTitle')}</h2>
              {runState.mode === 'coop' && (
                <div className="fb-sub-note">{t('chooseRouteCoopHint')}</div>
              )}
            </div>

            <div className="fb-board-actions">
              <button
                type="button"
                data-testid="btn-reroll-cards-fate"
                className="fb-btn fb-btn-gold"
                disabled={!isChooseCard || runState.step >= 12 || runState.fateTokens < 1}
                onClick={() => rerollCards(false)}
              >
                ✦ {t('rerollFateBtn')}
              </button>
              <button
                type="button"
                data-testid="btn-reroll-cards-scout"
                className="fb-btn fb-btn-green"
                disabled={!isChooseCard || runState.step >= 12 || runState.freeRouteRerolls < 1}
                onClick={() => rerollCards(true)}
              >
                🧭 {t('rerollScoutBtn')} ({runState.freeRouteRerolls})
              </button>
            </div>
          </div>

          {/* 3 Encounter Cards */}
          <div className="fb-encounter-cards-row">
            {runState.currentStepCards.map((card, idx) => {
              const cardIdx = idx as 0 | 1 | 2;
              const voteTotal = voteState ? voteState.weightedTotals[cardIdx] : 0;
              const isMyVote = myVote === cardIdx;

              return (
                <button
                  key={`${runState.step}_${cardIdx}_${card.type}_${card.titleEn}`}
                  type="button"
                  data-testid={`encounter-card-${cardIdx}`}
                  className={`fb-encounter-card type-${card.type} ${
                    isMyVote ? 'is-voted' : ''
                  }`}
                  disabled={!isChooseCard}
                  onClick={() => selectOrVoteCard(cardIdx)}
                >
                  <div className="fb-card-art-frame">
                    <AssetImage
                      kind="card"
                      assetKey={card.artKey}
                      className="fb-card-art"
                      alt={card.titleEn}
                    />
                    <span className={`fb-card-type-pill type-${card.type}`}>
                      {card.type.replace('_', ' ').toUpperCase()}
                    </span>
                    <span className="fb-card-danger-pill">
                      {'★'.repeat(card.dangerRating)}
                    </span>
                  </div>
                  <div className="fb-card-body">
                    <div className="fb-card-title">{bi(card.titleTh, card.titleEn)}</div>
                    <div className="fb-card-sub">{bi(card.subtitleTh, card.subtitleEn)}</div>
                    {runState.mode === 'coop' && (
                      <div className="fb-card-vote-pill">
                        {t('votesLabel')}: <strong>{voteTotal.toFixed(1)}</strong>
                        {isMyVote ? ' ✓' : ''}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Scout +1 Step Lookahead Panel */}
          <div className="fb-lookahead-panel" data-testid="lookahead-panel">
            <div className="fb-lookahead-header">
              <strong>🧭 {t('lookaheadTitle')}</strong>
              {!hasScout && <span className="fb-muted-sm">{t('lookaheadLocked')}</span>}
            </div>
            {hasScout && runState.nextStepCards.length > 0 && (
              <div className="fb-lookahead-cards">
                {runState.nextStepCards.map((nc, idx) => (
                  <div key={`next_${idx}_${nc.type}`} className="fb-lookahead-chip">
                    <AssetImage
                      kind="card"
                      assetKey={nc.artKey}
                      className="fb-lookahead-thumb"
                      alt={nc.titleEn}
                    />
                    <div>
                      <div className="fb-lookahead-type">{nc.type.replace('_', ' ').toUpperCase()}</div>
                      <div className="fb-lookahead-title">{bi(nc.titleTh, nc.titleEn)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Side Party & Alchemist Field Brewing Panel */}
        <aside className="fb-map-sidebar fb-panel">
          <div className="fb-section-title">{t('partyStatusTitle')}</div>
          <div className="fb-sidebar-heroes">
            {runState.heroes.map((h) => {
              const hpPct = Math.max(0, Math.min(100, Math.round((h.hp / h.maxHp) * 100)));
              return (
                <div key={h.id} className="fb-mini-hero-card">
                  <div className="fb-mini-hero-top">
                    <AssetImage
                      kind="class"
                      assetKey={h.classId ?? 'vanguard'}
                      className="fb-mini-hero-avatar"
                      alt={h.name}
                    />
                    <div>
                      <strong>{h.name}</strong>
                      <div className="fb-muted-sm">
                        {h.classId ? bi(CLASSES[h.classId].nameTh, CLASSES[h.classId].nameEn) : ''} •{' '}
                        {h.subRoleId}
                      </div>
                    </div>
                  </div>
                  <div className="fb-bar-wrap">
                    <div className="fb-bar-fill fb-bar-hp" style={{ width: `${hpPct}%` }} />
                    <span className="fb-bar-text">
                      HP {h.hp}/{h.maxHp}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="fb-section-title">🧪 Alchemist Field Brewing</div>
          <div className="fb-brew-row">
            <button
              type="button"
              data-testid="btn-brew-heal"
              className="fb-btn fb-btn-green"
              disabled={!canBrew}
              onClick={() => brewPotion('heal_potion')}
            >
              {t('brewHealBtn')}
            </button>
            <button
              type="button"
              data-testid="btn-brew-mana"
              className="fb-btn fb-btn-blue"
              disabled={!canBrew}
              onClick={() => brewPotion('mana_potion')}
            >
              {t('brewManaBtn')}
            </button>
          </div>

          <div className="fb-section-title">
            {t('potionsTitle')} ({totalConsumables}/{maxConsumables})
          </div>
          <div className="fb-chip-col">
            {runState.consumables.length === 0 ? (
              <span className="fb-muted-sm">{t('noneYet')}</span>
            ) : (
              runState.consumables.map((c) => (
                <div key={c.id} className="fb-badge fb-badge-green">
                  {bi(c.nameTh, c.nameEn)} ×{c.quantity}
                </div>
              ))
            )}
          </div>

          <div className="fb-section-title">{t('boonsTitle')}</div>
          <div className="fb-chip-col">
            {runState.boons.length === 0 ? (
              <span className="fb-muted-sm">{t('noneYet')}</span>
            ) : (
              runState.boons.map((b) => (
                <div key={b.id} className="fb-boon-mini">
                  <AssetImage kind="boon" assetKey={b.artKey} className="fb-boon-mini-img" alt={b.nameEn} />
                  <span>{bi(b.nameTh, b.nameEn)}</span>
                </div>
              ))
            )}
          </div>

          <div className="fb-section-title">{t('synergiesTitle')}</div>
          <div className="fb-chip-col">
            {runState.synergies.length === 0 ? (
              <span className="fb-muted-sm">{t('noneYet')}</span>
            ) : (
              runState.synergies.map((s) => (
                <div key={s.id} className="fb-badge fb-badge-gold">
                  {bi(s.nameTh, s.nameEn)}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Phase Modals */}
      <EventModal />
      <ShopModal />
      <CampfireModal />
      <LootModal />
    </div>
  );
};

export default CardMapView;
