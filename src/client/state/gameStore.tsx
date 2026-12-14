import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  CLASSES,
  EQUIPMENT_CATALOG,
  applyRunAction,
  createRunState,
  getMetaStatBonuses,
  getSkillDef,
  unlockCombatTreeNode,
  unlockSubRoleTier,
} from '../../shared/index.js';
import type {
  CombatCommand,
  CombatUnit,
  EquipmentSlot,
  GameMode,
  MainClassId,
  MetaProgressionState,
  PlayerLoadout,
  RoomSnapshot,
  RunAction,
  RunState,
  SubRoleId,
  ViewMode,
  VoteState,
  WsClientMessage,
  WsServerMessage,
} from '../../shared/types.js';
import { soundEngine } from '../audio/soundEngine.js';
import {
  loadMeta,
  loadPlayerName,
  recordRunRewardsIdempotent,
  saveMeta,
  savePlayerName,
} from './storage.js';

export type CampTabId = 'loadout' | 'skill_trees' | 'party';

export interface SkillTriggerEvent {
  seq: number;
  actorId: string;
  targetId?: string;
  kind: 'physical' | 'magic' | 'heal' | 'guard';
}

export interface ErrorBanner {
  code: string;
  messageTh: string;
  messageEn: string;
}

interface GameStoreValue {
  view: ViewMode;
  mode: GameMode;
  setMode: (mode: GameMode) => void;
  meta: MetaProgressionState;
  unlockCombatNode: (nodeId: string) => void;
  unlockSubRole: (subRoleId: SubRoleId) => void;

  activeCampTab: CampTabId;
  setActiveCampTab: (tab: CampTabId) => void;

  hero1Loadout: PlayerLoadout;
  hero2Loadout: PlayerLoadout;
  updateHeroLoadout: (slot: 1 | 2, patch: Partial<PlayerLoadout>) => void;

  forgePreviewIndex: number;
  previewForgeSwap: () => void;
  campPreviewHeroes: CombatUnit[];

  runState: RunState | null;
  voteState: VoteState | null;
  turnTimer: { activeUnitId: string; turnId: number; endsAtMs: number; durationMs: number } | null;
  lastSkillTrigger: SkillTriggerEvent | undefined;

  // Co-op Room / WS state
  wsConnected: boolean;
  roomSnapshot: RoomSnapshot | null;
  selfPlayerId: string | null;
  createRoom: (isPublic?: boolean) => void;
  joinRoom: (roomCode: string) => void;
  quickJoin: () => void;
  addBot: (classId?: MainClassId, subRoleId?: SubRoleId) => void;
  removeBot: (botId: string) => void;

  // Run Actions (unified Solo + Co-op)
  startRun: (seed?: number) => void;
  selectOrVoteCard: (cardIndex: 0 | 1 | 2) => void;
  rerollCards: (useScoutPathfinder?: boolean) => void;
  resolveEventChoice: (choiceId: string, heroId: string) => void;
  mitigateEvent: (acceptFailure: boolean) => void;
  brewPotion: (kind: 'heal_potion' | 'mana_potion') => void;
  shopAction: (payload: {
    action: 'buy' | 'sell' | 'haggle' | 'barter_buy' | 'leave';
    itemId?: string;
    heroId?: string;
    barterType?: 'hp' | 'boon';
    boonId?: string;
  }) => void;
  campfireAction: (payload: {
    action: 'rest' | 'upgrade' | 'reforge' | 'socket_rune' | 'brew' | 'leave';
    heroId?: string;
    slot?: EquipmentSlot;
    sacrificeItemIds?: [string, string];
    runeId?: string;
  }) => void;
  lootAction: (payload: {
    action: 'pick' | 'reroll';
    rewardIndex?: number;
    targetHeroId?: string;
  }) => void;
  sendCombatCommand: (command: CombatCommand) => void;
  returnToCamp: () => void;

  // Audio & Error
  audioMuted: boolean;
  toggleAudio: () => void;
  errorBanner: ErrorBanner | null;
  clearError: () => void;
}

const GameStoreContext = createContext<GameStoreValue | null>(null);

function buildPreviewHero(
  loadout: PlayerLoadout,
  idx: number,
  meta: MetaProgressionState,
  forgeSwapCount: number
): CombatUnit {
  const cls = CLASSES[loadout.classId];
  const bonuses = getMetaStatBonuses(meta);
  const equipment = {
    weapon: { ...cls.startingEquipment.weapon, statBonuses: { ...cls.startingEquipment.weapon.statBonuses } },
    helmet: { ...cls.startingEquipment.helmet, statBonuses: { ...cls.startingEquipment.helmet.statBonuses } },
    cloak: { ...cls.startingEquipment.cloak, statBonuses: { ...cls.startingEquipment.cloak.statBonuses } },
  };

  if ((meta.subRoleTiers?.blacksmith ?? 0) >= 1) {
    equipment.weapon.upgradeLevel = 1;
    equipment.helmet.upgradeLevel = 1;
  }

  if (forgeSwapCount > 0) {
    const classGear = EQUIPMENT_CATALOG.filter((eq) => eq.classAffinity === loadout.classId);
    const weapons = classGear.filter((g) => g.slot === 'weapon');
    const helmets = classGear.filter((g) => g.slot === 'helmet');
    const cloaks = classGear.filter((g) => g.slot === 'cloak');

    const wPool = [cls.startingEquipment.weapon, ...weapons];
    const hPool = [cls.startingEquipment.helmet, ...helmets];
    const cPool = [cls.startingEquipment.cloak, ...cloaks];

    equipment.weapon = {
      ...wPool[forgeSwapCount % wPool.length],
      upgradeLevel: Math.max(equipment.weapon.upgradeLevel, forgeSwapCount % 3),
    };
    equipment.helmet = {
      ...hPool[forgeSwapCount % hPool.length],
      upgradeLevel: Math.max(equipment.helmet.upgradeLevel, forgeSwapCount % 2),
    };
    equipment.cloak = {
      ...cPool[forgeSwapCount % cPool.length],
    };
  }

  const maxHp = cls.baseStats.maxHp + bonuses.maxHp;
  const maxMana = cls.baseStats.maxMana + bonuses.maxMana;

  return {
    id: `preview_${idx}_${loadout.playerId}`,
    name: loadout.playerName || cls.nameEn,
    isPlayer: true,
    isBot: Boolean(loadout.isBot),
    ownerPlayerId: loadout.playerId,
    slotIndex: idx,
    classId: loadout.classId,
    subRoleId: loadout.subRoleId,
    hp: maxHp,
    maxHp,
    mana: Math.round(maxMana * 0.6),
    maxMana,
    shield: 0,
    stats: {
      STR: cls.baseStats.STR + bonuses.STR,
      DEX: cls.baseStats.DEX + bonuses.DEX,
      INT: cls.baseStats.INT + bonuses.INT,
      SPD: cls.baseStats.SPD + bonuses.SPD,
      maxHp,
      maxMana,
    },
    statuses: [],
    evolvedSkillIds: [],
    equipment,
    alive: true,
  };
}

function classifySkillTriggerKind(
  command: CombatCommand,
  actor?: CombatUnit
): 'physical' | 'magic' | 'heal' | 'guard' {
  if (command.type === 'GUARD') return 'guard';
  if (command.type === 'FOCUS' || command.type === 'USE_ITEM') return 'heal';
  if (command.type === 'BASIC_ATTACK') {
    return actor?.classId === 'arcanist' || actor?.classId === 'warden' ? 'magic' : 'physical';
  }
  if (command.type === 'SKILL' && actor?.classId && command.skillId) {
    const skill = getSkillDef(actor.classId, command.skillId);
    if (skill) {
      if (skill.tags.includes('heal')) return 'heal';
      if (skill.tags.includes('buff')) return 'guard';
      if (skill.tags.includes('magic')) return 'magic';
    }
  }
  return 'physical';
}

export const GameStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [meta, setMeta] = useState<MetaProgressionState>(() => loadMeta());
  const [mode, setModeState] = useState<GameMode>('solo_1');
  const [activeCampTab, setActiveCampTab] = useState<CampTabId>('loadout');
  const [forgePreviewIndex, setForgePreviewIndex] = useState(0);

  const [hero1Loadout, setHero1Loadout] = useState<PlayerLoadout>(() => ({
    playerId: 'solo_1',
    playerName: loadPlayerName(),
    classId: 'vanguard',
    subRoleId: 'scout',
  }));
  const [hero2Loadout, setHero2Loadout] = useState<PlayerLoadout>({
    playerId: 'solo_2',
    playerName: 'Lyra',
    classId: 'arcanist',
    subRoleId: 'alchemist',
  });

  const [runState, setRunState] = useState<RunState | null>(null);
  const [voteState, setVoteState] = useState<VoteState | null>(null);
  const [turnTimer, setTurnTimer] = useState<{
    activeUnitId: string;
    turnId: number;
    endsAtMs: number;
    durationMs: number;
  } | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [roomSnapshot, setRoomSnapshot] = useState<RoomSnapshot | null>(null);
  const [selfPlayerId, setSelfPlayerId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<ErrorBanner | null>(null);
  const [audioMuted, setAudioMuted] = useState<boolean>(() => soundEngine.isMuted());

  const [lastSkillTrigger, setLastSkillTrigger] = useState<SkillTriggerEvent | undefined>(undefined);
  const skillSeqRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const pendingWsQueueRef = useRef<WsClientMessage[]>([]);
  const prevTurnIdRef = useRef<number | null>(null);

  const view: ViewMode = runState ? runState.view : 'camp';

  const clearError = useCallback(() => setErrorBanner(null), []);

  const triggerCombatVfxAndSfx = useCallback(
    (kind: 'physical' | 'magic' | 'heal' | 'guard', actorId: string, targetId?: string) => {
      skillSeqRef.current += 1;
      setLastSkillTrigger({
        seq: skillSeqRef.current,
        actorId,
        targetId,
        kind,
      });

      if (kind === 'guard') soundEngine.playShieldGuard();
      else if (kind === 'heal') soundEngine.playHealChime();
      else if (kind === 'magic') soundEngine.playHitMagic();
      else soundEngine.playHitPhysical();
    },
    []
  );

  // Ambient music sync
  useEffect(() => {
    if (view === 'camp' || view === 'summary') {
      soundEngine.startAmbient('camp');
    } else if (runState) {
      soundEngine.startAmbient(runState.biomeId);
    }
  }, [view, runState?.biomeId]);

  // Idempotent Meta-Progression persistence when reaching 'summary' in BOTH Solo & Co-op
  useEffect(() => {
    if (runState?.view === 'summary' && runState.summary) {
      const { meta: updated, newlyRecorded } = recordRunRewardsIdempotent({
        runId: runState.runId,
        earnedSoulShards: runState.summary.earnedSoulShards,
        earnedSurvivalPoints: runState.summary.earnedSurvivalPoints,
        victory: runState.summary.victory,
      });
      if (newlyRecorded) {
        setMeta(updated);
        if (runState.summary.victory) {
          soundEngine.playEventSuccess();
        } else {
          soundEngine.playEventFail();
        }
      }
    }
  }, [runState?.view, runState?.runId, runState?.summary]);

  // Clean up WebSocket on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  const sendWs = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const ensureWsConnectedAndSend = useCallback(
    (initialMsg: WsClientMessage) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(initialMsg));
        return;
      }

      if (wsRef.current && wsRef.current.readyState === WebSocket.CONNECTING) {
        pendingWsQueueRef.current.push(initialMsg);
        return;
      }

      pendingWsQueueRef.current = [initialMsg];
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        const queued = [...pendingWsQueueRef.current];
        pendingWsQueueRef.current = [];
        for (const q of queued) {
          ws.send(JSON.stringify(q));
        }
      };

      ws.onmessage = (event) => {
        let parsed: WsServerMessage;
        try {
          parsed = JSON.parse(String(event.data)) as WsServerMessage;
        } catch {
          return;
        }

        if (parsed.type === 'ROOM_STATE') {
          setRoomSnapshot(parsed.room);
          setSelfPlayerId(parsed.selfPlayerId);
          setErrorBanner(null);
        } else if (parsed.type === 'VOTE_UPDATE') {
          setVoteState(parsed.voteState);
        } else if (parsed.type === 'RUN_STATE') {
          setRunState((prev) => {
            // Detect combat turn advancement in Co-op for VFX/SFX
            if (
              parsed.run.view === 'combat' &&
              parsed.run.combat &&
              prevTurnIdRef.current !== null &&
              parsed.run.combat.turnId !== prevTurnIdRef.current
            ) {
              const lastLog = parsed.run.combat.logs[parsed.run.combat.logs.length - 1];
              const actorId = lastLog?.actorId ?? parsed.run.combat.activeUnitId;
              skillSeqRef.current += 1;
              setLastSkillTrigger({
                seq: skillSeqRef.current,
                actorId,
                kind: 'physical',
              });
            }
            prevTurnIdRef.current = parsed.run.combat ? parsed.run.combat.turnId : null;
            if (prev?.view === 'map' && prev.mapPhase === 'event' && parsed.run.activeEvent?.resolution) {
              const out = parsed.run.activeEvent.resolution.outcome;
              if (out === 'failure') soundEngine.playEventFail();
              else soundEngine.playEventSuccess();
            }
            return parsed.run;
          });
          setVoteState(parsed.voteState ?? null);
          setTurnTimer(parsed.turnTimer ?? null);
          setErrorBanner(null);
        } else if (parsed.type === 'ERROR') {
          setErrorBanner({
            code: parsed.code,
            messageTh: parsed.messageTh,
            messageEn: parsed.messageEn,
          });
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
      };

      ws.onerror = () => {
        setErrorBanner({
          code: 'WS_CONNECTION_ERROR',
          messageTh: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ Co-op ได้',
          messageEn: 'Could not connect to the Co-op WebSocket server.',
        });
      };
    },
    []
  );

  const setMode = useCallback((nextMode: GameMode) => {
    soundEngine.playUiClick();
    setModeState(nextMode);
    if (nextMode === 'coop') {
      setActiveCampTab('party');
    }
  }, []);

  const unlockCombatNode = useCallback((nodeId: string) => {
    soundEngine.playUiClick();
    setMeta((prev) => {
      const next = unlockCombatTreeNode(prev, nodeId);
      if (next !== prev) {
        saveMeta(next);
        soundEngine.playEventSuccess();
      }
      return next;
    });
  }, []);

  const unlockSubRole = useCallback((subRoleId: SubRoleId) => {
    soundEngine.playUiClick();
    setMeta((prev) => {
      const next = unlockSubRoleTier(prev, subRoleId);
      if (next !== prev) {
        saveMeta(next);
        soundEngine.playEventSuccess();
      }
      return next;
    });
  }, []);

  const updateHeroLoadout = useCallback(
    (slot: 1 | 2, patch: Partial<PlayerLoadout>) => {
      soundEngine.playUiClick();
      if (slot === 1) {
        setHero1Loadout((prev) => {
          const updated = { ...prev, ...patch };
          if (patch.playerName !== undefined) {
            savePlayerName(patch.playerName);
          }
          if (mode === 'coop' && roomSnapshot && roomSnapshot.status === 'lobby') {
            sendWs({ type: 'UPDATE_LOADOUT', loadout: updated, meta });
          }
          return updated;
        });
      } else {
        setHero2Loadout((prev) => ({ ...prev, ...patch }));
      }
    },
    [mode, roomSnapshot, meta, sendWs]
  );

  const previewForgeSwap = useCallback(() => {
    soundEngine.playForgeHammer();
    setForgePreviewIndex((prev) => prev + 1);
  }, []);

  const campPreviewHeroes = useMemo<CombatUnit[]>(() => {
    if (mode === 'coop' && roomSnapshot && roomSnapshot.players.length > 0) {
      return roomSnapshot.players.map((p, idx) =>
        buildPreviewHero(
          p.loadout,
          idx,
          p.meta,
          p.playerId === selfPlayerId ? forgePreviewIndex : 0
        )
      );
    }
    const list = [buildPreviewHero(hero1Loadout, 0, meta, forgePreviewIndex)];
    if (mode === 'solo_2') {
      list.push(buildPreviewHero(hero2Loadout, 1, meta, 0));
    }
    return list;
  }, [mode, roomSnapshot, selfPlayerId, hero1Loadout, hero2Loadout, meta, forgePreviewIndex]);

  const createRoom = useCallback(
    (isPublic = true) => {
      soundEngine.playUiClick();
      setModeState('coop');
      ensureWsConnectedAndSend({
        type: 'CREATE_ROOM',
        playerName: hero1Loadout.playerName || 'Aria',
        loadout: hero1Loadout,
        meta,
        isPublic,
      });
    },
    [hero1Loadout, meta, ensureWsConnectedAndSend]
  );

  const joinRoom = useCallback(
    (roomCode: string) => {
      const code = roomCode.trim().toUpperCase();
      if (!code) return;
      soundEngine.playUiClick();
      setModeState('coop');
      ensureWsConnectedAndSend({
        type: 'JOIN_ROOM',
        roomCode: code,
        playerName: hero1Loadout.playerName || 'Aria',
        loadout: hero1Loadout,
        meta,
      });
    },
    [hero1Loadout, meta, ensureWsConnectedAndSend]
  );

  const quickJoin = useCallback(() => {
    soundEngine.playUiClick();
    setModeState('coop');
    ensureWsConnectedAndSend({
      type: 'QUICK_JOIN',
      playerName: hero1Loadout.playerName || 'Aria',
      loadout: hero1Loadout,
      meta,
    });
  }, [hero1Loadout, meta, ensureWsConnectedAndSend]);

  const addBot = useCallback(
    (classId?: MainClassId, subRoleId?: SubRoleId) => {
      soundEngine.playUiClick();
      sendWs({ type: 'ADD_BOT', classId, subRoleId });
    },
    [sendWs]
  );

  const removeBot = useCallback(
    (botId: string) => {
      soundEngine.playUiClick();
      sendWs({ type: 'REMOVE_BOT', botId });
    },
    [sendWs]
  );

  const applyLocalAction = useCallback((action: RunAction) => {
    setRunState((prev) => {
      if (!prev) return prev;
      const res = applyRunAction(prev, action);
      if (res.error) {
        setErrorBanner({
          code: res.error,
          messageTh: `ไม่สามารถดำเนินการได้ (${res.error})`,
          messageEn: `Action rejected (${res.error})`,
        });
        return prev;
      }
      setErrorBanner(null);
      return res.state;
    });
  }, []);

  const startRun = useCallback(
    (seed?: number) => {
      soundEngine.playCardFlip();
      setErrorBanner(null);

      if (mode === 'coop') {
        if (!roomSnapshot) {
          setErrorBanner({
            code: 'NO_ROOM',
            messageTh: 'กรุณาสร้างห้องหรือเข้าร่วมห้อง Co-op ก่อนเริ่มเกม',
            messageEn: 'Create or join a Co-op room before starting.',
          });
          return;
        }
        sendWs({ type: 'START_RUN', seed });
        return;
      }

      const loadouts: PlayerLoadout[] =
        mode === 'solo_2' ? [hero1Loadout, hero2Loadout] : [hero1Loadout];
      const metaList = loadouts.map(() => meta);
      const created = createRunState({
        mode,
        loadouts,
        metaList,
        seed: seed ?? Date.now(),
      });
      setRunState(created);
      setVoteState(null);
      setTurnTimer(null);
      prevTurnIdRef.current = null;
    },
    [mode, roomSnapshot, sendWs, hero1Loadout, hero2Loadout, meta]
  );

  const selectOrVoteCard = useCallback(
    (cardIndex: 0 | 1 | 2) => {
      soundEngine.playCardFlip();
      if (runState?.mode === 'coop') {
        sendWs({ type: 'VOTE_CARD', cardIndex });
      } else {
        applyLocalAction({ type: 'SELECT_CARD', cardIndex });
      }
    },
    [runState?.mode, sendWs, applyLocalAction]
  );

  const rerollCards = useCallback(
    (useScoutPathfinder?: boolean) => {
      if (useScoutPathfinder) soundEngine.playCardFlip();
      else soundEngine.playFateToken();

      if (runState?.mode === 'coop') {
        sendWs({ type: 'REROLL_CARDS', useScoutPathfinder });
      } else {
        applyLocalAction({ type: 'REROLL_CARDS', useScoutPathfinder });
      }
    },
    [runState?.mode, sendWs, applyLocalAction]
  );

  const resolveEventChoice = useCallback(
    (choiceId: string, heroId: string) => {
      if (runState?.mode === 'coop') {
        sendWs({ type: 'RESOLVE_EVENT_CHOICE', choiceId, heroId });
      } else {
        setRunState((prev) => {
          if (!prev) return prev;
          const res = applyRunAction(prev, { type: 'RESOLVE_EVENT_CHOICE', choiceId, heroId });
          if (res.error) {
            setErrorBanner({
              code: res.error,
              messageTh: `ไม่สามารถเลือกทางเลือกนี้ได้ (${res.error})`,
              messageEn: `Choice rejected (${res.error})`,
            });
            return prev;
          }
          const outcome = res.state.activeEvent?.resolution?.outcome;
          if (outcome === 'failure') soundEngine.playEventFail();
          else soundEngine.playEventSuccess();
          setErrorBanner(null);
          return res.state;
        });
      }
    },
    [runState?.mode, sendWs]
  );

  const mitigateEvent = useCallback(
    (acceptFailure: boolean) => {
      if (!acceptFailure) soundEngine.playFateToken();
      else soundEngine.playUiClick();

      if (runState?.mode === 'coop') {
        sendWs({ type: 'MITIGATE_EVENT', acceptFailure });
      } else {
        setRunState((prev) => {
          if (!prev) return prev;
          const res = applyRunAction(prev, { type: 'MITIGATE_EVENT', acceptFailure });
          if (res.error) {
            setErrorBanner({
              code: res.error,
              messageTh: `ไม่สามารถดำเนินการได้ (${res.error})`,
              messageEn: `Action rejected (${res.error})`,
            });
            return prev;
          }
          if (!acceptFailure) {
            soundEngine.playEventSuccess();
          }
          setErrorBanner(null);
          return res.state;
        });
      }
    },
    [runState?.mode, sendWs]
  );

  const brewPotion = useCallback(
    (kind: 'heal_potion' | 'mana_potion') => {
      soundEngine.playHealChime();
      if (runState?.mode === 'coop') {
        sendWs({ type: 'BREW_POTION', kind });
      } else {
        applyLocalAction({ type: 'BREW_POTION', kind });
      }
    },
    [runState?.mode, sendWs, applyLocalAction]
  );

  const shopAction = useCallback(
    (payload: {
      action: 'buy' | 'sell' | 'haggle' | 'barter_buy' | 'leave';
      itemId?: string;
      heroId?: string;
      barterType?: 'hp' | 'boon';
      boonId?: string;
    }) => {
      if (payload.action === 'haggle') soundEngine.playCardFlip();
      else if (payload.action === 'leave') soundEngine.playUiClick();
      else soundEngine.playFateToken();

      if (runState?.mode === 'coop') {
        sendWs({ type: 'SHOP_ACTION', ...payload });
      } else {
        applyLocalAction({ type: 'SHOP_ACTION', ...payload });
      }
    },
    [runState?.mode, sendWs, applyLocalAction]
  );

  const campfireAction = useCallback(
    (payload: {
      action: 'rest' | 'upgrade' | 'reforge' | 'socket_rune' | 'brew' | 'leave';
      heroId?: string;
      slot?: EquipmentSlot;
      sacrificeItemIds?: [string, string];
      runeId?: string;
    }) => {
      if (payload.action === 'rest' || payload.action === 'brew') soundEngine.playHealChime();
      else if (
        payload.action === 'upgrade' ||
        payload.action === 'reforge' ||
        payload.action === 'socket_rune'
      ) {
        soundEngine.playForgeHammer();
      } else {
        soundEngine.playUiClick();
      }

      if (runState?.mode === 'coop') {
        sendWs({ type: 'CAMPFIRE_ACTION', ...payload });
      } else {
        applyLocalAction({ type: 'CAMPFIRE_ACTION', ...payload });
      }
    },
    [runState?.mode, sendWs, applyLocalAction]
  );

  const lootAction = useCallback(
    (payload: { action: 'pick' | 'reroll'; rewardIndex?: number; targetHeroId?: string }) => {
      if (payload.action === 'reroll') soundEngine.playFateToken();
      else soundEngine.playEventSuccess();

      if (runState?.mode === 'coop') {
        sendWs({ type: 'LOOT_ACTION', ...payload });
      } else {
        applyLocalAction({ type: 'LOOT_ACTION', ...payload });
      }
    },
    [runState?.mode, sendWs, applyLocalAction]
  );

  const sendCombatCommand = useCallback(
    (command: CombatCommand) => {
      const actor = runState?.combat?.units.find((u) => u.id === command.unitId);
      const kind = classifySkillTriggerKind(command, actor);
      triggerCombatVfxAndSfx(kind, command.unitId, command.targetId);

      if (runState?.mode === 'coop') {
        sendWs({ type: 'COMBAT_COMMAND', command });
      } else {
        applyLocalAction({ type: 'COMBAT_COMMAND', command });
      }
    },
    [runState?.mode, runState?.combat?.units, triggerCombatVfxAndSfx, sendWs, applyLocalAction]
  );

  const returnToCamp = useCallback(() => {
    soundEngine.playUiClick();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsConnected(false);
    setRoomSnapshot(null);
    setSelfPlayerId(null);
    setRunState(null);
    setVoteState(null);
    setTurnTimer(null);
    setErrorBanner(null);
    prevTurnIdRef.current = null;
  }, []);

  const toggleAudio = useCallback(() => {
    const nextMuted = !soundEngine.isMuted();
    soundEngine.setMuted(nextMuted);
    setAudioMuted(nextMuted);
    if (!nextMuted) {
      soundEngine.playUiClick();
      if (view === 'camp' || view === 'summary') {
        soundEngine.startAmbient('camp');
      } else if (runState) {
        soundEngine.startAmbient(runState.biomeId);
      }
    }
  }, [view, runState]);

  const value: GameStoreValue = {
    view,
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
    forgePreviewIndex,
    previewForgeSwap,
    campPreviewHeroes,
    runState,
    voteState,
    turnTimer,
    lastSkillTrigger,
    wsConnected,
    roomSnapshot,
    selfPlayerId,
    createRoom,
    joinRoom,
    quickJoin,
    addBot,
    removeBot,
    startRun,
    selectOrVoteCard,
    rerollCards,
    resolveEventChoice,
    mitigateEvent,
    brewPotion,
    shopAction,
    campfireAction,
    lootAction,
    sendCombatCommand,
    returnToCamp,
    audioMuted,
    toggleAudio,
    errorBanner,
    clearError,
  };

  return <GameStoreContext.Provider value={value}>{children}</GameStoreContext.Provider>;
};

export function useGameStore(): GameStoreValue {
  const ctx = useContext(GameStoreContext);
  if (!ctx) {
    throw new Error('useGameStore must be used within GameStoreProvider');
  }
  return ctx;
}
