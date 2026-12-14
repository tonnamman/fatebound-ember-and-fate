import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { startServer, type FateboundServerInstance } from '../../src/server/index.js';
import { createDefaultMeta } from '../../src/shared/index.js';
import type {
  MainClassId,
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
  return { playerId: 'temp', playerName, classId, subRoleId };
}

async function connectClient(port: number): Promise<TestWsClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages: WsServerMessage[] = [];
  const consumed = new Set<number>();
  const listeners = new Set<() => void>();

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  ws.on('message', (data) => {
    messages.push(JSON.parse(data.toString()) as WsServerMessage);
    listeners.forEach((fn) => fn());
  });

  const waitFor = <T extends WsServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<WsServerMessage, { type: T }>) => boolean,
    timeoutMs = 4000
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

    const hit = findMatch();
    if (hit) return Promise.resolve(hit);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        listeners.delete(onUpdate);
        reject(new Error(`Timed out waiting for ${type}`));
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

  return {
    ws,
    messages,
    send: (msg) => ws.send(JSON.stringify(msg)),
    waitFor,
    close: async () => {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

describe('Co-op Server Adversarial Concurrency & Redaction Probes', () => {
  const servers: FateboundServerInstance[] = [];
  const clients: TestWsClient[] = [];
  const origTimeout = process.env.TURN_TIMEOUT_MS;
  const origBotDelay = process.env.BOT_TURN_DELAY_MS;

  afterEach(async () => {
    for (const c of clients.splice(0)) await c.close();
    for (const s of servers.splice(0)) await s.close();
    if (origTimeout === undefined) delete process.env.TURN_TIMEOUT_MS;
    else process.env.TURN_TIMEOUT_MS = origTimeout;
    if (origBotDelay === undefined) delete process.env.BOT_TURN_DELAY_MS;
    else process.env.BOT_TURN_DELAY_MS = origBotDelay;
  });

  it('unblocks pending VOTE_CARD on host in_run disconnect, redacts enemy intents, and prevents double turn execution at TURN_TIMEOUT_MS boundary', async () => {
    process.env.TURN_TIMEOUT_MS = '90';
    process.env.BOT_TURN_DELAY_MS = '25';
    const srv = await startServer(0);
    servers.push(srv);

    const host = await connectClient(srv.port);
    const guest = await connectClient(srv.port);
    clients.push(host, guest);

    host.send({
      type: 'CREATE_ROOM',
      playerName: 'HostOne',
      loadout: makeLoadout('HostOne', 'vanguard', 'blacksmith'),
      meta: createDefaultMeta(),
      isPublic: false,
    });
    const rm = await host.waitFor('ROOM_STATE');

    guest.send({
      type: 'JOIN_ROOM',
      roomCode: rm.room.roomCode,
      playerName: 'GuestTwo',
      loadout: makeLoadout('GuestTwo', 'shadowblade', 'scout'),
      meta: createDefaultMeta(),
    });
    await host.waitFor('ROOM_STATE', (m) => m.room.players.length === 2);

    host.send({ type: 'START_RUN', seed: 777 });
    await host.waitFor('RUN_STATE');

    // Guest votes while Host has not voted -> Host disconnects mid-run -> unblocks vote!
    guest.send({ type: 'VOTE_CARD', cardIndex: 0 });
    await host.waitFor('VOTE_UPDATE');
    await host.close();

    const combatRun = await guest.waitFor('RUN_STATE', (m) => m.run.view === 'combat');
    for (const enemy of combatRun.run.combat!.units.filter((u) => !u.isPlayer)) {
      expect(enemy.intent).toBeDefined();
      expect(enemy.intent!.resolvedSkillId).toBe('');
      expect(enemy.intent!.resolvedTargetId).toBeUndefined();
    }

    // Host reconnects cleanly
    const hostRecon = await connectClient(srv.port);
    clients.push(hostRecon);
    hostRecon.send({
      type: 'JOIN_ROOM',
      roomCode: rm.room.roomCode,
      playerName: 'HostOne',
      loadout: makeLoadout('HostOne', 'vanguard', 'blacksmith'),
      meta: createDefaultMeta(),
    });
    const reconRun = await hostRecon.waitFor('RUN_STATE');
    const curCombat = reconRun.run.combat!;
    const activeUnit = curCombat.units.find((u) => u.id === curCombat.activeUnitId)!;
    const activeClient = activeUnit.ownerPlayerId === rm.selfPlayerId ? hostRecon : guest;

    // Race boundary: send manual command right near TURN_TIMEOUT_MS
    await new Promise((r) => setTimeout(r, 85));
    activeClient.send({
      type: 'COMBAT_COMMAND',
      command: { unitId: activeUnit.id, turnId: curCombat.turnId, type: 'GUARD' },
    });
    await new Promise((r) => setTimeout(r, 150));

    const runStates = guest.messages.filter(
      (m): m is Extract<WsServerMessage, { type: 'RUN_STATE' }> => m.type === 'RUN_STATE'
    );
    const latestCombat = runStates[runStates.length - 1].run.combat!;
    const actorLogsForTurn = latestCombat.logs.filter(
      (l) => l.turnId === curCombat.turnId && l.actorId !== 'system'
    );
    expect(actorLogsForTurn).toHaveLength(1);
  });
});
