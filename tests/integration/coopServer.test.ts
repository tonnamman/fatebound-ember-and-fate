import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startServer, type FateboundServerInstance } from '../../src/server/index.js';
import { chooseBotVoteCard } from '../../src/server/botController.js';
import { createDefaultMeta, createRunState } from '../../src/shared/index.js';
import type {
  MainClassId,
  MetaProgressionState,
  PlayerLoadout,
  SubRoleId,
  WsClientMessage,
  WsServerMessage,
} from '../../src/shared/index.js';

interface TestWsClient {
  ws: WebSocket;
  messages: WsServerMessage[];
  send: (msg: WsClientMessage) => void;
  waitFor: <T extends WsServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<WsServerMessage, { type: T }>) => boolean,
    timeoutMs?: number
  ) => Promise<Extract<WsServerMessage, { type: T }>>;
  close: () => Promise<void>;
}

function makeLoadout(
  playerName: string,
  classId: MainClassId = 'vanguard',
  subRoleId: SubRoleId = 'scout'
): PlayerLoadout {
  return {
    playerId: 'client_temp',
    playerName,
    classId,
    subRoleId,
  };
}

async function connectClient(port: number): Promise<TestWsClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages: WsServerMessage[] = [];
  const consumed = new Set<number>();
  const listeners = new Set<() => void>();

  await new Promise<void>((resolve, reject) => {
    const onOpen = () => {
      ws.off('error', onError);
      resolve();
    };
    const onError = (err: Error) => {
      ws.off('open', onOpen);
      reject(err);
    };
    ws.once('open', onOpen);
    ws.once('error', onError);
  });

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString()) as WsServerMessage;
    messages.push(parsed);
    for (const notify of listeners) {
      notify();
    }
  });

  const waitFor = <T extends WsServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<WsServerMessage, { type: T }>) => boolean,
    timeoutMs = 5000
  ): Promise<Extract<WsServerMessage, { type: T }>> => {
    const findMatch = () => {
      for (let i = 0; i < messages.length; i += 1) {
        if (consumed.has(i)) continue;
        const msg = messages[i];
        if (msg.type === type) {
          const typed = msg as Extract<WsServerMessage, { type: T }>;
          if (!predicate || predicate(typed)) {
            consumed.add(i);
            return typed;
          }
        }
      }
      return undefined;
    };

    const existing = findMatch();
    if (existing) {
      return Promise.resolve(existing);
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        listeners.delete(onUpdate);
        reject(new Error(`Timed out waiting for WS message type=${type}`));
      }, timeoutMs);

      const onUpdate = () => {
        const found = findMatch();
        if (found) {
          clearTimeout(timer);
          listeners.delete(onUpdate);
          resolve(found);
        }
      };

      listeners.add(onUpdate);
    });
  };

  const send = (msg: WsClientMessage) => {
    ws.send(JSON.stringify(msg));
  };

  const close = async () => {
    if (ws.readyState === WebSocket.CLOSED) return;
    await new Promise<void>((resolve) => {
      ws.once('close', () => resolve());
      ws.close();
    });
  };

  return { ws, messages, send, waitFor, close };
}

describe('Fatebound Co-op WebSocket Server Integration', () => {
  const servers: FateboundServerInstance[] = [];
  const clients: TestWsClient[] = [];
  const originalTimeoutEnv = process.env.TURN_TIMEOUT_MS;
  const originalBotDelayEnv = process.env.BOT_TURN_DELAY_MS;

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      await client.close();
    }
    for (const srv of servers.splice(0)) {
      await srv.close();
    }
    if (originalTimeoutEnv === undefined) {
      delete process.env.TURN_TIMEOUT_MS;
    } else {
      process.env.TURN_TIMEOUT_MS = originalTimeoutEnv;
    }
    if (originalBotDelayEnv === undefined) {
      delete process.env.BOT_TURN_DELAY_MS;
    } else {
      process.env.BOT_TURN_DELAY_MS = originalBotDelayEnv;
    }
  });

  async function bootServer(): Promise<FateboundServerInstance> {
    const srv = await startServer(0);
    servers.push(srv);
    return srv;
  }

  async function openClient(port: number): Promise<TestWsClient> {
    const c = await connectClient(port);
    clients.push(c);
    return c;
  }

  it('responds 200 ok on GET /api/health', async () => {
    const srv = await bootServer();
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; mode: string };
    expect(body).toEqual({ ok: true, mode: 'fatebound-server' });
  });

  it('supports CREATE_ROOM, JOIN_ROOM, QUICK_JOIN, UPDATE_LOADOUT, ADD_BOT (4-slot cap) & REMOVE_BOT', async () => {
    const srv = await bootServer();
    const host = await openClient(srv.port);
    const guest = await openClient(srv.port);
    const quick = await openClient(srv.port);

    // Private room should not be picked by QUICK_JOIN
    host.send({
      type: 'CREATE_ROOM',
      playerName: 'HostOne',
      loadout: makeLoadout('HostOne', 'vanguard', 'blacksmith'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const created = await host.waitFor('ROOM_STATE');
    expect(created.room.roomCode).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(created.room.hostId).toBe(created.selfPlayerId);
    expect(created.room.players).toHaveLength(1);

    // Guest joins private room via code
    guest.send({
      type: 'JOIN_ROOM',
      roomCode: created.room.roomCode,
      playerName: 'GuestTwo',
      loadout: makeLoadout('GuestTwo', 'arcanist', 'alchemist'),
      meta: createDefaultMeta(),
    });
    const joined = await guest.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);
    expect(joined.room.roomCode).toBe(created.room.roomCode);

    // Non-host cannot add bot
    guest.send({ type: 'ADD_BOT' });
    const hostOnlyErr = await guest.waitFor('ERROR');
    expect(hostOnlyErr.code).toBe('HOST_ONLY');

    // Host updates loadout
    host.send({
      type: 'UPDATE_LOADOUT',
      loadout: makeLoadout('HostOne', 'warden', 'merchant'),
    });
    const updated = await host.waitFor(
      'ROOM_STATE',
      (m) => m.room.players.some((p) => p.playerId === created.selfPlayerId && p.loadout.classId === 'warden')
    );
    expect(updated.room.players.find((p) => p.isHost)?.loadout.subRoleId).toBe('merchant');

    // Host adds 2 bots -> reaches 4/4 cap
    host.send({ type: 'ADD_BOT', classId: 'shadowblade', subRoleId: 'scout' });
    const withBot1 = await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 3);
    const bot1Id = withBot1.room.players[2].playerId;
    expect(withBot1.room.players[2].isBot).toBe(true);

    host.send({ type: 'ADD_BOT', classId: 'arcanist', subRoleId: 'blacksmith' });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 4);

    // 5th slot rejected
    host.send({ type: 'ADD_BOT' });
    const fullErr = await host.waitFor('ERROR');
    expect(fullErr.code).toBe('ROOM_FULL');

    // Remove bot works for host
    host.send({ type: 'REMOVE_BOT', botId: bot1Id });
    const afterRemove = await host.waitFor(
      'ROOM_STATE',
      (m) => m.room.players.length === 3 && !m.room.players.some((p) => p.playerId === bot1Id)
    );
    expect(afterRemove.room.players.some((p) => p.playerId === bot1Id)).toBe(false);

    // Host disconnects in lobby -> guest promoted to host
    const guestSelfId = joined.selfPlayerId;
    await host.close();
    const promoted = await guest.waitFor(
      'ROOM_STATE',
      (m) => m.room.hostId === guestSelfId
    );
    expect(promoted.room.hostId).toBe(guestSelfId);
    expect(promoted.room.players.find((p) => p.playerId === guestSelfId)?.isHost).toBe(true);

    // QUICK_JOIN skips private room and creates a new public room, then another quick joiner joins it
    quick.send({
      type: 'QUICK_JOIN',
      playerName: 'QuickA',
      loadout: makeLoadout('QuickA', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });
    const qRoom1 = await quick.waitFor('ROOM_STATE');
    expect(qRoom1.room.isPublic).toBe(true);
    expect(qRoom1.room.roomCode).not.toBe(created.room.roomCode);

    const quick2 = await openClient(srv.port);
    quick2.send({
      type: 'QUICK_JOIN',
      playerName: 'QuickB',
      loadout: makeLoadout('QuickB', 'vanguard', 'merchant'),
      meta: createDefaultMeta(),
    });
    const qRoom2 = await quick2.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);
    expect(qRoom2.room.roomCode).toBe(qRoom1.room.roomCode);
  });

  it('resolves route voting with Scout 1.5x weight, host & lowest-index tie-breakers, without bots blocking', async () => {
    const srv = await bootServer();
    const host = await openClient(srv.port);
    const scout = await openClient(srv.port);

    host.send({
      type: 'CREATE_ROOM',
      playerName: 'HostTank',
      loadout: makeLoadout('HostTank', 'vanguard', 'blacksmith'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const roomRes = await host.waitFor('ROOM_STATE');

    scout.send({
      type: 'JOIN_ROOM',
      roomCode: roomRes.room.roomCode,
      playerName: 'ScoutAlly',
      loadout: makeLoadout('ScoutAlly', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    // Add 2 bots to confirm bots do not block voting or skew Scout 1.5x resolution
    host.send({ type: 'ADD_BOT', classId: 'arcanist', subRoleId: 'alchemist' });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 3);
    host.send({ type: 'ADD_BOT', classId: 'warden', subRoleId: 'merchant' });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 4);

    host.send({ type: 'START_RUN', seed: 42 });
    const runStart = await host.waitFor('RUN_STATE');
    expect(runStart.run.mapPhase).toBe('choose_card');
    expect(runStart.run.currentStepCards).toHaveLength(3);

    // Host (1.0x) votes card 0, Scout (1.5x) votes card 1 -> Scout wins (1.5 > 1.0), bots don't block
    host.send({ type: 'VOTE_CARD', cardIndex: 0 });
    const votePending = await scout.waitFor('VOTE_UPDATE');
    expect(votePending.voteState.weightedTotals).toEqual([1, 0, 0]);
    expect(votePending.voteState.resolvedCardIndex).toBeUndefined();

    scout.send({ type: 'VOTE_CARD', cardIndex: 1 });
    const voteDone = await host.waitFor('VOTE_UPDATE', (m) => m.voteState.resolvedCardIndex !== undefined);
    expect(voteDone.voteState.weightedTotals).toEqual([1, 1.5, 0]);
    expect(voteDone.voteState.resolvedCardIndex).toBe(1);

    const postVoteState = await host.waitFor('RUN_STATE', (m) => m.run.mapPhase !== 'choose_card');
    expect(['event', 'shop', 'campfire', 'loot']).toContain(postVoteState.run.mapPhase);
  });

  it('breaks equal vote ties using host vote first, then lowest cardIndex when host is not in tie', async () => {
    const srv = await bootServer();
    const host = await openClient(srv.port);
    const scout1 = await openClient(srv.port);
    const scout2 = await openClient(srv.port);

    // Host (1.0x), Scout1 (1.5x), Scout2 (1.5x)
    host.send({
      type: 'CREATE_ROOM',
      playerName: 'Host',
      loadout: makeLoadout('Host', 'vanguard', 'merchant'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const r = await host.waitFor('ROOM_STATE');

    scout1.send({
      type: 'JOIN_ROOM',
      roomCode: r.room.roomCode,
      playerName: 'ScoutOne',
      loadout: makeLoadout('ScoutOne', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    scout2.send({
      type: 'JOIN_ROOM',
      roomCode: r.room.roomCode,
      playerName: 'ScoutTwo',
      loadout: makeLoadout('ScoutTwo', 'arcanist', 'scout'),
      meta: createDefaultMeta(),
    });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 3);

    host.send({ type: 'START_RUN', seed: 100 });
    await host.waitFor('RUN_STATE');

    // Card 0 = 1.5 (Scout1), Card 1 = 1.5 (Scout2), Card 2 = 1.0 (Host) -> tie between [0, 1], Host not tied -> lowest index 0 wins!
    host.send({ type: 'VOTE_CARD', cardIndex: 2 });
    scout1.send({ type: 'VOTE_CARD', cardIndex: 1 });
    scout2.send({ type: 'VOTE_CARD', cardIndex: 0 });

    const resolved1 = await host.waitFor('VOTE_UPDATE', (m) => m.voteState.resolvedCardIndex !== undefined);
    expect(resolved1.voteState.weightedTotals).toEqual([1.5, 1.5, 1]);
    expect(resolved1.voteState.resolvedCardIndex).toBe(0);

    // Second server/room for Host tie-breaker: Host (1.0) votes 2, Guest (1.0) votes 0 -> tie [0, 2] -> Host picks 2
    const host2 = await openClient(srv.port);
    const guest2 = await openClient(srv.port);
    host2.send({
      type: 'CREATE_ROOM',
      playerName: 'HostTie',
      loadout: makeLoadout('HostTie', 'vanguard', 'merchant'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const r2 = await host2.waitFor('ROOM_STATE');
    guest2.send({
      type: 'JOIN_ROOM',
      roomCode: r2.room.roomCode,
      playerName: 'GuestTie',
      loadout: makeLoadout('GuestTie', 'arcanist', 'alchemist'),
      meta: createDefaultMeta(),
    });
    await host2.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);
    host2.send({ type: 'START_RUN', seed: 100 });
    await host2.waitFor('RUN_STATE');

    host2.send({ type: 'VOTE_CARD', cardIndex: 2 });
    guest2.send({ type: 'VOTE_CARD', cardIndex: 0 });
    const resolved2 = await host2.waitFor('VOTE_UPDATE', (m) => m.voteState.resolvedCardIndex !== undefined);
    expect(resolved2.voteState.weightedTotals).toEqual([1, 0, 1]);
    expect(resolved2.voteState.resolvedCardIndex).toBe(2);
  });

  it('enforces fast TURN_TIMEOUT_MS Auto-Guard and rejects stale turnId / out-of-turn COMBAT_COMMAND', async () => {
    process.env.TURN_TIMEOUT_MS = '120';
    process.env.BOT_TURN_DELAY_MS = '30';
    const srv = await bootServer();
    const p1 = await openClient(srv.port);
    const p2 = await openClient(srv.port);

    p1.send({
      type: 'CREATE_ROOM',
      playerName: 'VanguardP1',
      loadout: makeLoadout('VanguardP1', 'vanguard', 'blacksmith'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const r = await p1.waitFor('ROOM_STATE');

    p2.send({
      type: 'JOIN_ROOM',
      roomCode: r.room.roomCode,
      playerName: 'ShadowP2',
      loadout: makeLoadout('ShadowP2', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });
    await p1.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    p1.send({ type: 'START_RUN', seed: 777 });
    const runInit = await p1.waitFor('RUN_STATE');

    // Card 0 is always monster/elite in regular steps
    expect(['monster', 'elite']).toContain(runInit.run.currentStepCards[0].type);
    p1.send({ type: 'VOTE_CARD', cardIndex: 0 });
    p2.send({ type: 'VOTE_CARD', cardIndex: 0 });

    const combatStart = await p1.waitFor('RUN_STATE', (m) => m.run.view === 'combat');
    const combat1 = combatStart.run.combat!;
    expect(combat1.result).toBe('ongoing');
    expect(combatStart.turnTimer?.durationMs).toBe(120);
    expect(combatStart.turnTimer?.turnId).toBe(combat1.turnId);

    // Wait for Auto-Guard timeout to fire automatically
    const afterTimeout = await p1.waitFor(
      'RUN_STATE',
      (m) =>
        m.run.view === 'combat' &&
        (m.run.combat?.logs.some((l) => l.messageEn.includes('Auto-Guard')) ?? false),
      3000
    );
    const combat2 = afterTimeout.run.combat!;
    expect(combat2.turnId).toBeGreaterThan(combat1.turnId);

    // Send stale turnId command -> must be rejected with STALE_TURN
    const activeHero = combat2.units.find((u) => u.id === combat2.activeUnitId)!;
    const activeClient = activeHero.ownerPlayerId === r.selfPlayerId ? p1 : p2;
    const otherClient = activeClient === p1 ? p2 : p1;

    activeClient.send({
      type: 'COMBAT_COMMAND',
      command: {
        unitId: activeHero.id,
        turnId: combat1.turnId, // stale!
        type: 'BASIC_ATTACK',
      },
    });
    const staleErr = await activeClient.waitFor('ERROR');
    expect(staleErr.code).toBe('STALE_TURN');

    // Out-of-turn sender -> must also be rejected with STALE_TURN
    otherClient.send({
      type: 'COMBAT_COMMAND',
      command: {
        unitId: activeHero.id,
        turnId: combat2.turnId,
        type: 'BASIC_ATTACK',
      },
    });
    const outOfTurnErr = await otherClient.waitFor('ERROR');
    expect(outOfTurnErr.code).toBe('STALE_TURN');

    // Active client sends valid synchronized command with current turnId
    const targetEnemy = combat2.units.find((u) => !u.isPlayer && u.alive)!;
    activeClient.send({
      type: 'COMBAT_COMMAND',
      command: {
        unitId: activeHero.id,
        turnId: combat2.turnId,
        type: 'BASIC_ATTACK',
        targetId: targetEnemy.id,
      },
    });
    const afterManual = await otherClient.waitFor(
      'RUN_STATE',
      (m) => m.run.view === 'combat' && (m.run.combat?.turnId ?? 0) > combat2.turnId
    );
    expect(afterManual.run.combat!.turnId).toBeGreaterThan(combat2.turnId);
  });

  it('handles human disconnect mid-run -> bot takeover -> reconnect restoration', async () => {
    process.env.TURN_TIMEOUT_MS = '5000';
    process.env.BOT_TURN_DELAY_MS = '40';
    const srv = await bootServer();
    const host = await openClient(srv.port);
    const guest = await openClient(srv.port);

    host.send({
      type: 'CREATE_ROOM',
      playerName: 'HostWarrior',
      loadout: makeLoadout('HostWarrior', 'vanguard', 'blacksmith'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const r = await host.waitFor('ROOM_STATE');

    guest.send({
      type: 'JOIN_ROOM',
      roomCode: r.room.roomCode,
      playerName: 'GuestRogue',
      loadout: makeLoadout('GuestRogue', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    host.send({ type: 'START_RUN', seed: 999 });
    await host.waitFor('RUN_STATE');

    // Enter combat (card 0)
    host.send({ type: 'VOTE_CARD', cardIndex: 0 });
    guest.send({ type: 'VOTE_CARD', cardIndex: 0 });
    const combatState = await host.waitFor('RUN_STATE', (m) => m.run.view === 'combat');
    // Shadowblade SPD 17 > Vanguard SPD 10 -> GuestRogue acts first
    const guestHero = combatState.run.heroes.find((h) => h.name === 'GuestRogue')!;
    expect(combatState.run.combat!.activeUnitId).toBe(guestHero.id);
    const initialTurnId = combatState.run.combat!.turnId;

    // Guest disconnects mid-run during their turn -> Bot takes over and acts automatically!
    await guest.close();

    const dcRoomState = await host.waitFor(
      'ROOM_STATE',
      (m) => m.room.players.some((p) => p.playerName === 'GuestRogue' && !p.connected && p.isBot)
    );
    expect(dcRoomState.room.players.find((p) => p.playerName === 'GuestRogue')?.isBot).toBe(true);

    // Bot executes GuestRogue's turn automatically -> advances to HostWarrior (or next turn)
    const afterBotTurn = await host.waitFor(
      'RUN_STATE',
      (m) => m.run.view === 'combat' && (m.run.combat?.turnId ?? 0) > initialTurnId
    );
    expect(afterBotTurn.run.heroes.find((h) => h.id === guestHero.id)?.isBot).toBe(true);

    // Guest reconnects via JOIN_ROOM with matching roomCode & playerName
    const guestReconnected = await openClient(srv.port);
    guestReconnected.send({
      type: 'JOIN_ROOM',
      roomCode: r.room.roomCode,
      playerName: 'GuestRogue',
      loadout: makeLoadout('GuestRogue', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });

    const restoredRoom = await guestReconnected.waitFor('ROOM_STATE');
    const restoredPlayer = restoredRoom.room.players.find((p) => p.playerName === 'GuestRogue')!;
    expect(restoredPlayer.connected).toBe(true);
    expect(restoredPlayer.isBot).toBe(false);

    const restoredRun = await guestReconnected.waitFor('RUN_STATE');
    expect(restoredRun.run.heroes.find((h) => h.id === guestHero.id)?.isBot).toBe(false);
  });

  it('merges shared Sub-Role tiers across party and enforces Shop/Campfire leave authority', async () => {
    const srv = await bootServer();

    const merchantMeta: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 2, blacksmith: 0, scout: 0, alchemist: 0 },
    };
    const smithMeta: MetaProgressionState = {
      ...createDefaultMeta(),
      subRoleTiers: { merchant: 0, blacksmith: 2, scout: 0, alchemist: 1 },
    };

    // 1. Deterministic Shop run (seed: 4 puts Shop on card 2)
    const host1 = await openClient(srv.port);
    const guest1 = await openClient(srv.port);
    host1.send({
      type: 'CREATE_ROOM',
      playerName: 'HostMerchant',
      loadout: makeLoadout('HostMerchant', 'warden', 'merchant'),
      meta: merchantMeta,
      isPublic: false,
    });
    const r1 = await host1.waitFor('ROOM_STATE');

    guest1.send({
      type: 'JOIN_ROOM',
      roomCode: r1.room.roomCode,
      playerName: 'GuestSmith',
      loadout: makeLoadout('GuestSmith', 'vanguard', 'blacksmith'),
      meta: smithMeta,
    });
    await host1.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    host1.send({ type: 'START_RUN', seed: 4 });
    const startShopRun = await host1.waitFor('RUN_STATE');
    expect(startShopRun.run.partySubRoles).toEqual(expect.arrayContaining(['merchant', 'blacksmith']));
    expect(startShopRun.run.partySubRoleTiers.merchant).toBe(2);
    expect(startShopRun.run.partySubRoleTiers.blacksmith).toBe(2);
    expect(startShopRun.run.partySubRoleTiers.alchemist).toBe(1);
    expect(startShopRun.run.gold).toBe(120); // 60 base + 60 Merchant T1
    expect(startShopRun.run.currentStepCards[2].type).toBe('shop');

    host1.send({ type: 'VOTE_CARD', cardIndex: 2 });
    guest1.send({ type: 'VOTE_CARD', cardIndex: 2 });
    const shopState = await host1.waitFor('RUN_STATE', (m) => m.run.mapPhase === 'shop');
    expect(shopState.run.activeShop?.items.some((i) => i.isSpecialSlot)).toBe(true);

    // Non-host leaves -> stays in shop until host also leaves
    guest1.send({ type: 'SHOP_ACTION', action: 'leave' });
    host1.send({ type: 'SHOP_ACTION', action: 'haggle' });
    const haggled = await host1.waitFor('RUN_STATE', (m) => Boolean(m.run.activeShop?.haggleUsed));
    expect(haggled.run.mapPhase).toBe('shop');

    // Host leaves -> transitions to step 2 choose_card
    host1.send({ type: 'SHOP_ACTION', action: 'leave' });
    const afterShop = await host1.waitFor(
      'RUN_STATE',
      (m) => m.run.step === 2 && m.run.mapPhase === 'choose_card'
    );
    expect(afterShop.run.step).toBe(2);

    // 2. Deterministic Campfire run (seed: 2 puts Campfire on card 2)
    const host2 = await openClient(srv.port);
    const guest2 = await openClient(srv.port);
    host2.send({
      type: 'CREATE_ROOM',
      playerName: 'HostAlch',
      loadout: makeLoadout('HostAlch', 'arcanist', 'alchemist'),
      meta: merchantMeta,
      isPublic: false,
    });
    const r2 = await host2.waitFor('ROOM_STATE');

    guest2.send({
      type: 'JOIN_ROOM',
      roomCode: r2.room.roomCode,
      playerName: 'GuestBlacksmith',
      loadout: makeLoadout('GuestBlacksmith', 'vanguard', 'blacksmith'),
      meta: smithMeta,
    });
    await host2.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    host2.send({ type: 'START_RUN', seed: 2 });
    const startCampRun = await host2.waitFor('RUN_STATE');
    expect(startCampRun.run.currentStepCards[2].type).toBe('campfire');

    host2.send({ type: 'VOTE_CARD', cardIndex: 2 });
    guest2.send({ type: 'VOTE_CARD', cardIndex: 2 });
    const campState = await host2.waitFor('RUN_STATE', (m) => m.run.mapPhase === 'campfire');
    expect(campState.run.activeCampfire?.campActionsRemaining).toBe(1);

    // Alchemist Field Brewing inside Campfire works via shared Sub-Roles (herbs 3 -> 2, potions 3 -> 4)
    guest2.send({ type: 'CAMPFIRE_ACTION', action: 'brew' });
    const brewed = await host2.waitFor('RUN_STATE', (m) => m.run.herbs === 2);
    expect(brewed.run.herbs).toBe(2);

    // Non-host leave waits for host; Rest works and consumes camp action
    guest2.send({ type: 'CAMPFIRE_ACTION', action: 'leave' });
    host2.send({ type: 'CAMPFIRE_ACTION', action: 'rest' });
    const rested = await host2.waitFor(
      'RUN_STATE',
      (m) => Boolean(m.run.activeCampfire?.restUsed)
    );
    expect(rested.run.activeCampfire?.campActionsRemaining).toBe(0);
    expect(rested.run.mapPhase).toBe('campfire');

    // Host leaves -> transitions immediately to step 2 choose_card
    host2.send({ type: 'CAMPFIRE_ACTION', action: 'leave' });
    const afterCamp = await host2.waitFor(
      'RUN_STATE',
      (m) => m.run.step === 2 && m.run.mapPhase === 'choose_card'
    );
    expect(afterCamp.run.step).toBe(2);
  });

  it('deterministically chooses safer cards for bots when party HP is low', () => {
    const run = createRunState({
      mode: 'coop',
      loadouts: [
        makeLoadout('BotA', 'vanguard', 'blacksmith'),
        makeLoadout('BotB', 'arcanist', 'alchemist'),
      ],
      metaList: [createDefaultMeta(), createDefaultMeta()],
      seed: 55,
    });

    run.currentStepCards = [
      {
        index: 0,
        type: 'elite',
        titleTh: 'Elite',
        titleEn: 'Elite',
        subtitleTh: '',
        subtitleEn: '',
        biomeId: 'cursed_forest',
        artKey: '/assets/cards/monster.png',
        dangerRating: 3,
      },
      {
        index: 1,
        type: 'campfire',
        titleTh: 'Campfire',
        titleEn: 'Campfire',
        subtitleTh: '',
        subtitleEn: '',
        biomeId: 'cursed_forest',
        artKey: '/assets/cards/campfire.png',
        dangerRating: 1,
      },
      {
        index: 2,
        type: 'monster',
        titleTh: 'Monster',
        titleEn: 'Monster',
        subtitleTh: '',
        subtitleEn: '',
        biomeId: 'cursed_forest',
        artKey: '/assets/cards/monster.png',
        dangerRating: 2,
      },
    ];

    // Healthy party prefers monster/treasure over campfire
    expect(chooseBotVoteCard(run, 'bot_1')).toBe(2);

    // Injured party prefers campfire and avoids high danger
    run.heroes[0].hp = Math.round(run.heroes[0].maxHp * 0.3);
    run.heroes[1].hp = Math.round(run.heroes[1].maxHp * 0.3);
    expect(chooseBotVoteCard(run, 'bot_1')).toBe(1);
  });
});
