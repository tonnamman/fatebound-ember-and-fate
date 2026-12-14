import React, { useState } from 'react';
import {
  BIOMES,
  CLASSES,
  CLASS_LIST,
  COMBAT_TREE_NODES,
  SUB_ROLES,
  SUB_ROLE_LIST,
  SURVIVAL_FATE_NODE,
} from '../../shared/index.js';
import type { MainClassId, SubRoleId } from '../../shared/types.js';
import { useLanguage } from '../i18n/LanguageContext.js';
import { useGameStore } from '../state/gameStore.js';
import { ThreeViewport } from '../three/ThreeViewport.js';
import { AssetImage } from '../components/AssetImage.js';

export const CampView: React.FC = () => {
  const { t, bi } = useLanguage();
  const {
    mode,
    setMode,
    meta,
    unlockCombatNode,
    unlockSubRole,
    activeCampTab,
    setActiveCampTab,
    hero1Loadout,
    hero2Loadout,
    updateHeroLoadout,
    previewForgeSwap,
    campPreviewHeroes,
    wsConnected,
    roomSnapshot,
    selfPlayerId,
    createRoom,
    joinRoom,
    quickJoin,
    addBot,
    removeBot,
    startRun,
  } = useGameStore();

  const [editingSlot, setEditingSlot] = useState<1 | 2>(1);
  const [roomCodeInput, setRoomCodeInput] = useState('');

  const activeEditingSlot: 1 | 2 = mode === 'solo_2' && editingSlot === 2 ? 2 : 1;
  const currentLoadout = activeEditingSlot === 2 ? hero2Loadout : hero1Loadout;
  const selectedClass = CLASSES[currentLoadout.classId];
  const leaderPreview = campPreviewHeroes[0];

  const handleHotspotClick = (
    hotspot: 'expedition' | 'loadout' | 'blacksmith' | 'skill_trees'
  ) => {
    if (hotspot === 'expedition') {
      setActiveCampTab('party');
    } else if (hotspot === 'loadout') {
      setActiveCampTab('loadout');
    } else if (hotspot === 'blacksmith') {
      previewForgeSwap();
    } else if (hotspot === 'skill_trees') {
      setActiveCampTab('skill_trees');
    }
  };

  const isHostInCoop =
    mode !== 'coop' || !roomSnapshot || roomSnapshot.hostId === selfPlayerId;

  const canStartRun =
    mode !== 'coop' ||
    (Boolean(roomSnapshot) && isHostInCoop && roomSnapshot!.players.length >= 2);

  return (
    <div className="fb-view-camp" data-testid="view-camp">
      <div className="fb-camp-left">
        <div className="fb-camp-viewport-wrap fb-panel">
          <ThreeViewport
            scene="camp"
            heroes={campPreviewHeroes}
            onHotspotClick={handleHotspotClick}
            testId="camp-canvas"
          />
        </div>

        <div className="fb-forge-preview-bar fb-panel">
          <div className="fb-forge-gear-info">
            <div className="fb-eyebrow">{t('forgePreviewCurrent')}</div>
            {leaderPreview && (
              <div className="fb-gear-pills">
                <span className="fb-badge fb-badge-ember">
                  ⚔ {bi(leaderPreview.equipment.weapon.nameTh, leaderPreview.equipment.weapon.nameEn)} [
                  {leaderPreview.equipment.weapon.visualKey}]
                </span>
                <span className="fb-badge fb-badge-blue">
                  ⛑ {bi(leaderPreview.equipment.helmet.nameTh, leaderPreview.equipment.helmet.nameEn)} [
                  {leaderPreview.equipment.helmet.visualKey}]
                </span>
                <span className="fb-badge fb-badge-green">
                  🧥 {bi(leaderPreview.equipment.cloak.nameTh, leaderPreview.equipment.cloak.nameEn)} [
                  {leaderPreview.equipment.cloak.visualKey}]
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            data-testid="btn-preview-forge-swap"
            className="fb-btn fb-btn-gold"
            onClick={previewForgeSwap}
          >
            ⚒ {t('previewForgeSwapBtn')}
          </button>
        </div>

        <div className="fb-biome-strip fb-panel">
          {Object.values(BIOMES).map((b) => (
            <div key={b.id} className="fb-biome-mini">
              <AssetImage kind="biome" assetKey={b.id} className="fb-biome-mini-img" alt={b.nameEn} />
              <div>
                <div className="fb-biome-mini-order">Biome {b.order}</div>
                <div className="fb-biome-mini-name">{bi(b.nameTh, b.nameEn)}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="fb-camp-right fb-panel">
        <div className="fb-camp-header">
          <div>
            <h1 className="fb-h1">{t('campTitle')}</h1>
            <p className="fb-muted">{t('campSubtitle')}</p>
          </div>
        </div>

        {/* Mode Selector Bar */}
        <div className="fb-mode-bar">
          <button
            type="button"
            data-testid="mode-solo-1"
            className={`fb-mode-btn ${mode === 'solo_1' ? 'is-active' : ''}`}
            onClick={() => setMode('solo_1')}
          >
            {t('modeSolo1')}
          </button>
          <button
            type="button"
            data-testid="mode-solo-2"
            className={`fb-mode-btn ${mode === 'solo_2' ? 'is-active' : ''}`}
            onClick={() => setMode('solo_2')}
          >
            {t('modeSolo2')}
          </button>
          <button
            type="button"
            data-testid="mode-coop"
            className={`fb-mode-btn ${mode === 'coop' ? 'is-active' : ''}`}
            onClick={() => setMode('coop')}
          >
            {t('modeCoop')}
          </button>
        </div>

        {/* Camp Tabs */}
        <div className="fb-tabs">
          <button
            type="button"
            data-testid="tab-loadout"
            className={`fb-tab-btn ${activeCampTab === 'loadout' ? 'is-active' : ''}`}
            onClick={() => setActiveCampTab('loadout')}
          >
            {t('tabLoadout')}
          </button>
          <button
            type="button"
            data-testid="tab-skill-trees"
            className={`fb-tab-btn ${activeCampTab === 'skill_trees' ? 'is-active' : ''}`}
            onClick={() => setActiveCampTab('skill_trees')}
          >
            {t('tabSkillTrees')}
          </button>
          <button
            type="button"
            data-testid="tab-party"
            className={`fb-tab-btn ${activeCampTab === 'party' ? 'is-active' : ''}`}
            onClick={() => setActiveCampTab('party')}
          >
            {t('tabParty')}
          </button>
        </div>

        <div className="fb-camp-tab-body">
          {activeCampTab === 'loadout' && (
            <div className="fb-loadout-tab">
              {mode === 'solo_2' && (
                <div className="fb-chip-row">
                  <button
                    type="button"
                    className={`fb-chip-btn ${activeEditingSlot === 1 ? 'is-selected' : ''}`}
                    onClick={() => setEditingSlot(1)}
                  >
                    {t('heroSlot1')}: {hero1Loadout.playerName}
                  </button>
                  <button
                    type="button"
                    className={`fb-chip-btn ${activeEditingSlot === 2 ? 'is-selected' : ''}`}
                    onClick={() => setEditingSlot(2)}
                  >
                    {t('heroSlot2')}: {hero2Loadout.playerName}
                  </button>
                </div>
              )}

              <div className="fb-name-row">
                <label className="fb-label" htmlFor="hero-name-input">
                  {t('heroNameLabel')}
                </label>
                <input
                  id="hero-name-input"
                  type="text"
                  className="fb-input"
                  value={currentLoadout.playerName}
                  maxLength={24}
                  onChange={(e) =>
                    updateHeroLoadout(activeEditingSlot, { playerName: e.target.value })
                  }
                />
              </div>

              <div className="fb-section-title">{t('mainClassTitle')}</div>
              <div className="fb-class-grid">
                {CLASS_LIST.map((cls) => {
                  const selected = currentLoadout.classId === cls.id;
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      data-testid={`class-card-${cls.id}`}
                      className={`fb-select-card ${selected ? 'is-selected' : ''}`}
                      onClick={() =>
                        updateHeroLoadout(activeEditingSlot, { classId: cls.id as MainClassId })
                      }
                    >
                      <AssetImage kind="class" assetKey={cls.id} className="fb-class-thumb" alt={cls.nameEn} />
                      <div className="fb-select-card-body">
                        <div className="fb-select-card-title">{bi(cls.nameTh, cls.nameEn)}</div>
                        <div className="fb-select-card-sub">{bi(cls.roleTh, cls.roleEn)}</div>
                        <div className="fb-stat-mini-row">
                          <span className="fb-badge fb-badge-ember">{cls.primaryStat}</span>
                          <span>HP {cls.baseStats.maxHp}</span>
                          <span>SPD {cls.baseStats.SPD}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="fb-skills-preview">
                <div className="fb-section-title">
                  {t('skillsPreviewTitle')} — {bi(selectedClass.nameTh, selectedClass.nameEn)}
                </div>
                <div className="fb-skill-mini-list">
                  {selectedClass.skills.map((sk) => (
                    <div key={sk.id} className="fb-skill-mini-card">
                      <div className="fb-skill-mini-top">
                        <strong>{bi(sk.nameTh, sk.nameEn)}</strong>
                        <span className="fb-badge fb-badge-blue">
                          {sk.manaCost} {t('manaCostLabel')}
                        </span>
                      </div>
                      <div className="fb-muted-sm">{bi(sk.descTh, sk.descEn)}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="fb-section-title">{t('subRoleTitle')}</div>
              <div className="fb-subrole-grid">
                {SUB_ROLE_LIST.map((sr) => {
                  const selected = currentLoadout.subRoleId === sr.id;
                  const unlockedTier = meta.subRoleTiers[sr.id] ?? 0;
                  return (
                    <button
                      key={sr.id}
                      type="button"
                      data-testid={`subrole-card-${sr.id}`}
                      className={`fb-subrole-card ${selected ? 'is-selected' : ''}`}
                      onClick={() =>
                        updateHeroLoadout(activeEditingSlot, { subRoleId: sr.id as SubRoleId })
                      }
                    >
                      <div className="fb-subrole-top">
                        <strong>{bi(sr.nameTh, sr.nameEn)}</strong>
                        <span className="fb-badge fb-badge-gold">
                          {t('tierLabel')} {unlockedTier}/3
                        </span>
                      </div>
                      <div className="fb-muted-sm">
                        <strong>{t('passiveLabel')}:</strong> {bi(sr.passiveTh, sr.passiveEn)}
                      </div>
                      <div className="fb-muted-sm">
                        <strong>{t('nodeActionLabel')}:</strong>{' '}
                        {bi(sr.nodeActionNameTh, sr.nodeActionNameEn)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeCampTab === 'skill_trees' && (
            <div className="fb-trees-tab">
              <div className="fb-meta-summary-bar">
                <div className="fb-meta-stat" data-testid="meta-soul-shards">
                  <span className="fb-muted-sm">{t('soulShardsLabel')}</span>
                  <strong>✦ {meta.soulShards}</strong>
                </div>
                <div className="fb-meta-stat" data-testid="meta-survival-points">
                  <span className="fb-muted-sm">{t('survivalPointsLabel')}</span>
                  <strong>❖ {meta.survivalPoints}</strong>
                </div>
                <div className="fb-meta-stat">
                  <span className="fb-muted-sm">{t('runsCompletedLabel')}</span>
                  <strong>
                    {meta.totalRuns} ({t('victoriesLabel')}: {meta.victories})
                  </strong>
                </div>
              </div>

              <div className="fb-section-title">{t('combatTreeTitle')}</div>
              <div className="fb-tree-nodes-grid">
                {[...COMBAT_TREE_NODES, SURVIVAL_FATE_NODE].map((node) => {
                  const unlocked = meta.combatTreeNodes.includes(node.id);
                  const prereqMet =
                    !node.prerequisiteId || meta.combatTreeNodes.includes(node.prerequisiteId);
                  const balance =
                    node.currency === 'soulShards' ? meta.soulShards : meta.survivalPoints;
                  const canUnlock = !unlocked && prereqMet && balance >= node.cost;

                  return (
                    <div
                      key={node.id}
                      className={`fb-tree-node ${unlocked ? 'is-unlocked' : ''}`}
                    >
                      <div className="fb-tree-node-top">
                        <strong>{bi(node.nameTh, node.nameEn)}</strong>
                        <span
                          className={`fb-badge ${
                            node.currency === 'soulShards' ? 'fb-badge-ember' : 'fb-badge-gold'
                          }`}
                        >
                          {node.cost} {node.currency === 'soulShards' ? 'Shards' : 'Survival'}
                        </span>
                      </div>
                      <div className="fb-muted-sm">{bi(node.descTh, node.descEn)}</div>
                      {!prereqMet && !unlocked && (
                        <div className="fb-warn-sm">{t('requiresPrereq')}</div>
                      )}
                      <button
                        type="button"
                        data-testid={`unlock-combat-node-${node.id}`}
                        className={`fb-btn ${unlocked ? 'fb-btn-green' : 'fb-btn-primary'}`}
                        disabled={!canUnlock}
                        onClick={() => unlockCombatNode(node.id)}
                      >
                        {unlocked ? `✓ ${t('unlockedLabel')}` : `${t('unlockBtn')} (${node.cost})`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="fb-section-title">{t('subRoleTreeTitle')}</div>
              <div className="fb-subrole-tree-grid">
                {SUB_ROLE_LIST.map((sr) => {
                  const currentTier = meta.subRoleTiers[sr.id] ?? 0;
                  return (
                    <div key={sr.id} className="fb-subrole-tree-card">
                      <div className="fb-subrole-tree-header">
                        <strong>{bi(sr.nameTh, sr.nameEn)}</strong>
                        <span className="fb-badge fb-badge-gold">
                          {t('tierLabel')} {currentTier}/3
                        </span>
                      </div>
                      <div className="fb-tier-list">
                        {([1, 2, 3] as const).map((tierNum) => {
                          const tierDef = SUB_ROLES[sr.id].tiers[tierNum];
                          const isUnlocked = currentTier >= tierNum;
                          const isNext = currentTier === tierNum - 1;
                          const canUnlock =
                            isNext && meta.survivalPoints >= tierDef.cost;
                          return (
                            <div
                              key={tierNum}
                              className={`fb-tier-row ${isUnlocked ? 'is-unlocked' : ''}`}
                            >
                              <div className="fb-tier-info">
                                <div className="fb-tier-title">
                                  {bi(tierDef.titleTh, tierDef.titleEn)}
                                </div>
                                <div className="fb-muted-sm">
                                  {bi(tierDef.descTh, tierDef.descEn)}
                                </div>
                              </div>
                              <button
                                type="button"
                                data-testid={`unlock-subrole-${sr.id}-t${tierNum}`}
                                className={`fb-btn ${
                                  isUnlocked ? 'fb-btn-green' : 'fb-btn-gold'
                                }`}
                                disabled={!canUnlock}
                                onClick={() => unlockSubRole(sr.id)}
                              >
                                {isUnlocked
                                  ? `✓ T${tierNum}`
                                  : `${t('unlockBtn')} (${tierDef.cost})`}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeCampTab === 'party' && (
            <div className="fb-party-tab">
              <div className="fb-mode-desc-box">
                {mode === 'solo_1' && t('modeSolo1Desc')}
                {mode === 'solo_2' && t('modeSolo2Desc')}
                {mode === 'coop' && t('modeCoopDesc')}
              </div>

              {mode !== 'coop' ? (
                <div className="fb-solo-party-preview">
                  <div className="fb-party-member-card">
                    <strong>{hero1Loadout.playerName}</strong> —{' '}
                    {bi(CLASSES[hero1Loadout.classId].nameTh, CLASSES[hero1Loadout.classId].nameEn)} /{' '}
                    {bi(SUB_ROLES[hero1Loadout.subRoleId].nameTh, SUB_ROLES[hero1Loadout.subRoleId].nameEn)}
                  </div>
                  {mode === 'solo_2' && (
                    <div className="fb-party-member-card">
                      <strong>{hero2Loadout.playerName}</strong> —{' '}
                      {bi(CLASSES[hero2Loadout.classId].nameTh, CLASSES[hero2Loadout.classId].nameEn)} /{' '}
                      {bi(SUB_ROLES[hero2Loadout.subRoleId].nameTh, SUB_ROLES[hero2Loadout.subRoleId].nameEn)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="fb-coop-lobby">
                  <div className="fb-coop-status-row">
                    <strong>{t('coopLobbyTitle')}</strong>
                    <span
                      className={`fb-badge ${
                        wsConnected && roomSnapshot ? 'fb-badge-green' : 'fb-badge-muted'
                      }`}
                    >
                      {wsConnected && roomSnapshot
                        ? t('wsStatusConnected')
                        : t('wsStatusDisconnected')}
                    </span>
                  </div>

                  <div className="fb-coop-controls">
                    <button
                      type="button"
                      data-testid="btn-create-room"
                      className="fb-btn fb-btn-primary"
                      onClick={() => createRoom(true)}
                    >
                      {t('btnCreateRoom')}
                    </button>
                    <button
                      type="button"
                      data-testid="btn-quick-join"
                      className="fb-btn fb-btn-gold"
                      onClick={quickJoin}
                    >
                      {t('btnQuickJoin')}
                    </button>
                    <div className="fb-join-group">
                      <input
                        type="text"
                        data-testid="input-room-code"
                        className="fb-input"
                        placeholder={t('roomCodePlaceholder')}
                        value={roomCodeInput}
                        maxLength={6}
                        onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                      />
                      <button
                        type="button"
                        data-testid="btn-join-room"
                        className="fb-btn fb-btn-secondary"
                        onClick={() => joinRoom(roomCodeInput)}
                      >
                        {t('btnJoinRoom')}
                      </button>
                    </div>
                  </div>

                  {roomSnapshot ? (
                    <div className="fb-room-box">
                      <div className="fb-room-header">
                        <div>
                          <span className="fb-muted-sm">{t('roomCodeLabel')}: </span>
                          <strong className="fb-room-code" data-testid="room-code-display">
                            {roomSnapshot.roomCode}
                          </strong>
                        </div>
                        {isHostInCoop && (
                          <button
                            type="button"
                            data-testid="btn-add-bot"
                            className="fb-btn fb-btn-secondary"
                            disabled={roomSnapshot.players.length >= 4}
                            onClick={() => addBot()}
                          >
                            + {t('btnAddBot')} ({roomSnapshot.players.length}/4)
                          </button>
                        )}
                      </div>

                      <div className="fb-roster-list">
                        {roomSnapshot.players.map((p) => (
                          <div key={p.playerId} className="fb-roster-row">
                            <div>
                              <strong>{p.playerName}</strong>
                              <div className="fb-muted-sm">
                                {bi(CLASSES[p.loadout.classId].nameTh, CLASSES[p.loadout.classId].nameEn)} •{' '}
                                {bi(SUB_ROLES[p.loadout.subRoleId].nameTh, SUB_ROLES[p.loadout.subRoleId].nameEn)}
                              </div>
                            </div>
                            <div className="fb-roster-badges">
                              {p.isHost && (
                                <span className="fb-badge fb-badge-gold">{t('hostBadge')}</span>
                              )}
                              {p.isBot && (
                                <span className="fb-badge fb-badge-blue">{t('botBadge')}</span>
                              )}
                              {p.playerId === selfPlayerId && (
                                <span className="fb-badge fb-badge-green">{t('youBadge')}</span>
                              )}
                              {p.isBot && isHostInCoop && (
                                <button
                                  type="button"
                                  className="fb-btn fb-btn-ghost"
                                  onClick={() => removeBot(p.playerId)}
                                >
                                  {t('btnRemoveBot')}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="fb-muted-sm" data-testid="room-code-display">
                      {t('coopNeedRoomHint')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="fb-camp-footer">
          {mode === 'coop' && roomSnapshot && !isHostInCoop && (
            <span className="fb-muted-sm">{t('waitingForHost')}</span>
          )}
          <button
            type="button"
            data-testid="btn-start-run"
            className="fb-btn fb-btn-primary fb-btn-lg"
            disabled={!canStartRun}
            onClick={() => startRun()}
          >
            ⚔ {t('btnStartRun')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CampView;
