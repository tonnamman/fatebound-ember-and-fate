import React, { useEffect, useState } from 'react';
import { BIOMES, CLASSES } from '../../shared/index.js';
import type { CombatUnit } from '../../shared/types.js';
import { getIntentDisplay, getStatusLabel } from '../i18n/translations.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';
import { ThreeViewport } from '../three/ThreeViewport.js';

export const CombatView: React.FC = () => {
  const { lang, t, bi } = useLanguage();
  const {
    runState,
    selfPlayerId,
    turnTimer,
    lastSkillTrigger,
    sendCombatCommand,
  } = useGameStore();

  const [selectedEnemyId, setSelectedEnemyId] = useState<string>('');
  const [selectedAllyId, setSelectedAllyId] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!turnTimer) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => clearInterval(id);
  }, [turnTimer?.turnId, turnTimer?.endsAtMs]);

  if (!runState || !runState.combat) return null;

  const combat = runState.combat;
  const biome = BIOMES[combat.biomeId];
  const heroes = combat.units.filter((u) => u.isPlayer);
  const enemies = combat.units.filter((u) => !u.isPlayer);
  const aliveEnemies = enemies.filter((e) => e.alive && e.hp > 0);
  const aliveHeroes = heroes.filter((h) => h.alive && h.hp > 0);

  const activeUnit = combat.units.find((u) => u.id === combat.activeUnitId);
  const isMyTurn = Boolean(
    activeUnit &&
      activeUnit.isPlayer &&
      activeUnit.alive &&
      combat.result === 'ongoing' &&
      (runState.mode !== 'coop' ||
        (!activeUnit.isBot && activeUnit.ownerPlayerId === selfPlayerId))
  );

  const effectiveEnemyTarget =
    aliveEnemies.find((e) => e.id === selectedEnemyId) ?? aliveEnemies[0];
  const effectiveAllyTarget =
    aliveHeroes.find((h) => h.id === selectedAllyId) ??
    (activeUnit?.isPlayer ? activeUnit : aliveHeroes[0]);

  const handleUnitClick = (unitId: string) => {
    const clicked = combat.units.find((u) => u.id === unitId);
    if (!clicked || !clicked.alive) return;
    if (clicked.isPlayer) {
      setSelectedAllyId(clicked.id);
    } else {
      setSelectedEnemyId(clicked.id);
    }
  };

  const activeClassDef = activeUnit?.classId ? CLASSES[activeUnit.classId] : undefined;

  const remainingSec = turnTimer
    ? Math.max(0, Math.ceil((turnTimer.endsAtMs - nowMs) / 1000))
    : null;

  const getStatusChipClass = (statusId: string) => {
    if (['burn', 'bleed', 'poison', 'stun', 'slow', 'vulnerable', 'freeze'].includes(statusId)) {
      return 'status-debuff';
    }
    if (['guarding', 'taunt'].includes(statusId)) {
      return 'status-guard';
    }
    return 'status-buff';
  };

  const renderUnitHud = (u: CombatUnit) => {
    const hpPct = Math.max(0, Math.min(100, Math.round((u.hp / Math.max(1, u.maxHp)) * 100)));
    const manaPct = Math.max(
      0,
      Math.min(100, Math.round((u.mana / Math.max(1, u.maxMana)) * 100))
    );
    const isActive = u.id === combat.activeUnitId;
    const isSelectedTarget =
      (!u.isPlayer && effectiveEnemyTarget?.id === u.id) ||
      (u.isPlayer && effectiveAllyTarget?.id === u.id);
    const intentDisplay = !u.isPlayer && u.intent ? getIntentDisplay(u.intent.category, lang) : null;

    return (
      <div
        key={u.id}
        data-testid={`unit-hud-${u.id}`}
        onClick={() => handleUnitClick(u.id)}
        className={`fb-unit-hud ${u.isPlayer ? 'is-hero' : 'is-enemy'} ${
          isActive ? 'is-active' : ''
        } ${isSelectedTarget ? 'is-target' : ''} ${!u.alive ? 'is-dead' : ''}`}
      >
        <div className="fb-unit-hud-top">
          <div className="fb-unit-name">
            <strong>{u.name}</strong>
            {u.isBoss && <span className="fb-badge fb-badge-red">BOSS</span>}
            {isActive && <span className="fb-badge fb-badge-gold">{t('activeTurnBadge')}</span>}
          </div>
          <div className="fb-unit-spd">SPD {u.stats.SPD}</div>
        </div>

        <div className="fb-bar-wrap">
          <div className="fb-bar-fill fb-bar-hp" style={{ width: `${hpPct}%` }} />
          <span className="fb-bar-text">
            HP {u.hp}/{u.maxHp}
            {u.shield > 0 ? ` (+${u.shield} Shield)` : ''}
          </span>
        </div>

        {u.isPlayer && (
          <div className="fb-bar-wrap fb-bar-wrap-sm">
            <div className="fb-bar-fill fb-bar-mana" style={{ width: `${manaPct}%` }} />
            <span className="fb-bar-text">
              Mana {u.mana}/{u.maxMana}
            </span>
          </div>
        )}

        {intentDisplay && u.alive && (
          <div className="fb-intent-row">
            <span className="fb-muted-sm">{t('enemyIntentLabel')}:</span>
            <span
              data-testid={`enemy-intent-${u.id}`}
              className={`fb-intent-badge ${intentDisplay.colorClass}`}
            >
              {intentDisplay.label}
            </span>
          </div>
        )}

        {u.statuses.length > 0 && (
          <div className="fb-status-row">
            {u.statuses.map((st, idx) => (
              <span key={`${st.id}_${idx}`} className={`fb-status-chip ${getStatusChipClass(st.id)}`}>
                {getStatusLabel(st.id, lang)} {st.stacks > 1 ? `×${st.stacks}` : ''} ({st.duration}t)
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fb-view-combat" data-testid="view-combat">
      {/* Top SPD Timeline & Turn Timer */}
      <div className="fb-combat-top fb-panel">
        <div className="fb-timeline-wrap">
          <div className="fb-timeline-title">
            <strong>{t('timelineTitle')}</strong>
            <span className="fb-badge fb-badge-muted">{bi(biome.nameTh, biome.nameEn)}</span>
          </div>
          <div className="fb-timeline-bar" data-testid="timeline-bar">
            {Array.from({ length: 6 }).map((_, idx) => {
              const entry = combat.timeline[idx];
              if (!entry) {
                return (
                  <div
                    key={`tl_${idx}`}
                    data-testid={`timeline-entry-${idx}`}
                    className="fb-timeline-entry is-empty"
                  >
                    —
                  </div>
                );
              }
              return (
                <div
                  key={`tl_${idx}_${entry.unitId}`}
                  data-testid={`timeline-entry-${idx}`}
                  className={`fb-timeline-entry ${entry.isPlayer ? 'is-hero' : 'is-enemy'} ${
                    idx === 0 ? 'is-now' : ''
                  }`}
                >
                  <span className="fb-tl-name">{entry.name}</span>
                  <span className="fb-tl-spd">SPD {entry.effectiveSpd}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="fb-turn-timer-box" data-testid="turn-timer">
          {remainingSec !== null ? (
            <span className={`fb-badge ${remainingSec <= 6 ? 'fb-badge-red' : 'fb-badge-gold'}`}>
              ⏱ {t('turnTimerCoop')}: {remainingSec}s
            </span>
          ) : (
            <span className="fb-badge fb-badge-blue">⏱ {t('turnTimerSolo')}</span>
          )}
        </div>
      </div>

      {/* Main Arena: Heroes HUD | 3D Diorama | Enemies HUD */}
      <div className="fb-combat-arena-grid">
        <div className="fb-units-col fb-panel">
          <div className="fb-section-title">{t('heroesSideTitle')}</div>
          <div className="fb-units-list">{heroes.map(renderUnitHud)}</div>
        </div>

        <div className="fb-combat-canvas-col fb-panel">
          <ThreeViewport
            scene="combat"
            biomeId={combat.biomeId}
            heroes={heroes}
            enemies={enemies}
            activeUnitId={combat.activeUnitId}
            lastSkillTrigger={lastSkillTrigger}
            onUnitClick={handleUnitClick}
            testId="combat-canvas"
          />
        </div>

        <div className="fb-units-col fb-panel">
          <div className="fb-section-title">{t('enemiesSideTitle')}</div>
          <div className="fb-units-list">{enemies.map(renderUnitHud)}</div>
        </div>
      </div>

      {/* Bottom Action Bar & Combat Log */}
      <div className="fb-combat-bottom-grid">
        <div className="fb-action-bar fb-panel">
          <div className="fb-action-bar-header">
            <strong>
              {t('actionBarTitle')}{' '}
              {activeUnit ? `— ${activeUnit.name}` : ''}
            </strong>
            {effectiveEnemyTarget && (
              <span className="fb-badge fb-badge-red">
                {t('selectedTargetBadge')}: {effectiveEnemyTarget.name}
              </span>
            )}
          </div>

          {!isMyTurn && (
            <div className="fb-muted-sm" style={{ marginBottom: '6px' }}>
              {t('waitingOtherTurn')}
            </div>
          )}

          <div className="fb-action-buttons">
            <button
              type="button"
              data-testid="btn-action-basic"
              className="fb-btn fb-btn-primary"
              disabled={!isMyTurn || !effectiveEnemyTarget}
              onClick={() =>
                activeUnit &&
                effectiveEnemyTarget &&
                sendCombatCommand({
                  unitId: activeUnit.id,
                  turnId: combat.turnId,
                  type: 'BASIC_ATTACK',
                  targetId: effectiveEnemyTarget.id,
                })
              }
            >
              ⚔ {t('btnActionBasic')}
            </button>

            {[0, 1, 2].map((slotIdx) => {
              const sk = activeClassDef?.skills[slotIdx];
              if (!sk) {
                return (
                  <button
                    key={`sk_empty_${slotIdx}`}
                    type="button"
                    data-testid={`btn-action-skill-${slotIdx}`}
                    className="fb-btn fb-btn-secondary"
                    disabled
                  >
                    Skill {slotIdx + 1}
                  </button>
                );
              }
              const isEvolved = Boolean(
                activeUnit &&
                  (activeUnit.evolvedSkillIds.includes(sk.id) ||
                    (sk.evolved && activeUnit.evolvedSkillIds.includes(sk.evolved.id)))
              );
              const cost = isEvolved && sk.evolved ? sk.evolved.manaCost : sk.manaCost;
              const name =
                isEvolved && sk.evolved
                  ? bi(sk.evolved.nameTh, sk.evolved.nameEn)
                  : bi(sk.nameTh, sk.nameEn);
              const desc =
                isEvolved && sk.evolved
                  ? bi(sk.evolved.descTh, sk.evolved.descEn)
                  : bi(sk.descTh, sk.descEn);
              const canCast = isMyTurn && Boolean(activeUnit && activeUnit.mana >= cost);
              const targetId =
                sk.targetType === 'single_enemy'
                  ? effectiveEnemyTarget?.id
                  : sk.targetType === 'single_ally'
                  ? effectiveAllyTarget?.id
                  : undefined;

              return (
                <button
                  key={sk.id}
                  type="button"
                  data-testid={`btn-action-skill-${slotIdx}`}
                  className={`fb-btn ${isEvolved ? 'fb-btn-gold' : 'fb-btn-secondary'}`}
                  title={desc}
                  disabled={!canCast}
                  onClick={() =>
                    activeUnit &&
                    sendCombatCommand({
                      unitId: activeUnit.id,
                      turnId: combat.turnId,
                      type: 'SKILL',
                      skillId: sk.id,
                      targetId,
                    })
                  }
                >
                  ✦ {name} ({cost}M)
                </button>
              );
            })}

            <button
              type="button"
              data-testid="btn-action-guard"
              className="fb-btn fb-btn-blue"
              disabled={!isMyTurn}
              onClick={() =>
                activeUnit &&
                sendCombatCommand({
                  unitId: activeUnit.id,
                  turnId: combat.turnId,
                  type: 'GUARD',
                })
              }
            >
              🛡 {t('btnActionGuard')}
            </button>

            <button
              type="button"
              data-testid="btn-action-focus"
              className="fb-btn fb-btn-green"
              disabled={!isMyTurn}
              onClick={() =>
                activeUnit &&
                sendCombatCommand({
                  unitId: activeUnit.id,
                  turnId: combat.turnId,
                  type: 'FOCUS',
                })
              }
            >
              ✧ {t('btnActionFocus')}
            </button>

            {runState.consumables.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                data-testid={`btn-action-item-${idx}`}
                className="fb-btn fb-btn-ghost"
                disabled={!isMyTurn || item.quantity < 1}
                onClick={() =>
                  activeUnit &&
                  sendCombatCommand({
                    unitId: activeUnit.id,
                    turnId: combat.turnId,
                    type: 'USE_ITEM',
                    itemId: item.id,
                    targetId: effectiveAllyTarget?.id ?? activeUnit.id,
                  })
                }
              >
                🧪 {bi(item.nameTh, item.nameEn)} ×{item.quantity}
              </button>
            ))}
          </div>
        </div>

        <div className="fb-combat-log fb-panel">
          <div className="fb-section-title">{t('combatLogTitle')}</div>
          <div className="fb-log-scroll">
            {[...combat.logs].reverse().map((entry, idx) => (
              <div
                key={`${entry.turnId}_${idx}`}
                className={`fb-log-line ${entry.isHighlight ? 'is-highlight' : ''}`}
              >
                <span className="fb-log-turn">T{entry.turnId}</span>
                <span>{bi(entry.messageTh, entry.messageEn)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CombatView;
