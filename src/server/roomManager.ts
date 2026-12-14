import { randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { createDefaultMeta } from '../shared/index.js';
import type {
  MainClassId,
  MetaProgressionState,
  PlayerLoadout,
  RoomPlayer,
  RoomSnapshot,
  SubRoleId,
  WsClientMessage,
  WsServerMessage,
} from '../shared/index.js';
import { GameSession } from './gameSession.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MAX_ROOM_PLAYERS = 4;

const DEFAULT_CLASSES: readonly MainClassId[] = ['vanguard', 'arcanist', 'shadowblade', 'warden'];
const DEFAULT_SUB_ROLES: readonly SubRoleId[] = ['scout', 'alchemist', 'blacksmith', 'merchant'];

interface RoomRecord {
  roomCode: string;
  hostId: string;
  status: 'lobby' | 'in_run';
  isPublic: boolean;
  createdSeq: number;
  players: RoomPlayer[];
  sockets: Map<string, WebSocket>;
  session?: GameSession;
}

interface ClientBinding {
  roomCode: string;
  playerId: string;
}

function sanitizePlayerName(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed.length > 0 ? trimmed.slice(0, 32) : 'Adventurer';
}

function normalizeMeta(meta?: MetaProgressionState): MetaProgressionState {
  const base = createDefaultMeta();
  if (!meta) return base;
  return {
    soulShards: Number.isFinite(meta.soulShards) ? meta.soulShards : base.soulShards,
    survivalPoints: Number.isFinite(meta.survivalPoints) ? meta.survivalPoints : base.survivalPoints,
    combatTreeNodes: Array.isArray(meta.combatTreeNodes) ? [...meta.combatTreeNodes] : [],
    subRoleTiers: {
      merchant: meta.subRoleTiers?.merchant ?? 0,
      blacksmith: meta.subRoleTiers?.blacksmith ?? 0,
      scout: meta.subRoleTiers?.scout ?? 0,
      alchemist: meta.subRoleTiers?.alchemist ?? 0,
    },
    totalRuns: Number.isFinite(meta.totalRuns) ? meta.totalRuns : base.totalRuns,
    victories: Number.isFinite(meta.victories) ? meta.victories : base.victories,
  };
}

function normalizeLoadout(
  loadout: PlayerLoadout | undefined,
  playerId: string,
  playerName: string,
  isBot: boolean
): PlayerLoadout {
  const validClass: MainClassId =
    loadout && DEFAULT_CLASSES.includes(loadout.classId) ? loadout.classId : 'vanguard';
  const validSubRole: SubRoleId =
    loadout && DEFAULT_SUB_ROLES.includes(loadout.subRoleId) ? loadout.subRoleId : 'scout';

  return {
    playerId,
    playerName,
    classId: validClass,
    subRoleId: validSubRole,
    isBot,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly clients = new Map<WebSocket, ClientBinding>();
  private seqCounter = 0;

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getRoomSnapshot(roomCode: string): RoomSnapshot | undefined {
    const room = this.rooms.get(roomCode.toUpperCase());
    return room ? this.toRoomSnapshot(room) : undefined;
  }

  public disposeAll(): void {
    for (const room of this.rooms.values()) {
      room.session?.dispose();
    }
    this.rooms.clear();
    this.clients.clear();
  }

  public handleMessage(ws: WebSocket, msg: WsClientMessage): void {
    switch (msg.type) {
      case 'CREATE_ROOM':
        this.handleCreateRoom(ws, msg);
        return;

      case 'JOIN_ROOM':
        this.handleJoinRoom(ws, msg);
        return;

      case 'QUICK_JOIN':
        this.handleQuickJoin(ws, msg);
        return;

      case 'UPDATE_LOADOUT':
        this.handleUpdateLoadout(ws, msg);
        return;

      case 'ADD_BOT':
        this.handleAddBot(ws, msg);
        return;

      case 'REMOVE_BOT':
        this.handleRemoveBot(ws, msg);
        return;

      case 'START_RUN':
        this.handleStartRun(ws, msg);
        return;

      default: {
        const binding = this.clients.get(ws);
        if (!binding) {
          this.sendSocketError(
            ws,
            'NOT_IN_ROOM',
            'You must join a room first.',
            'กรุณาเข้าร่วมห้องก่อนดำเนินการ'
          );
          return;
        }
        const room = this.rooms.get(binding.roomCode);
        if (!room || room.status !== 'in_run' || !room.session) {
          this.sendSocketError(
            ws,
            'RUN_NOT_STARTED',
            'The expedition has not started yet.',
            'การผจญภัยยังไม่เริ่มต้น'
          );
          return;
        }
        room.session.handleClientMessage(binding.playerId, msg);
      }
    }
  }

  public handleDisconnect(ws: WebSocket): void {
    const binding = this.clients.get(ws);
    if (!binding) return;
    this.clients.delete(ws);

    const room = this.rooms.get(binding.roomCode);
    if (!room) return;

    if (room.sockets.get(binding.playerId) !== ws) {
      return;
    }
    room.sockets.delete(binding.playerId);

    if (room.status === 'lobby') {
      room.players = room.players.filter((p) => p.playerId !== binding.playerId);
      const remainingHumans = room.players.filter((p) => !p.isBot && p.connected);
      if (remainingHumans.length === 0) {
        room.session?.dispose();
        this.rooms.delete(room.roomCode);
        return;
      }

      if (room.hostId === binding.playerId) {
        room.hostId = remainingHumans[0].playerId;
        for (const player of room.players) {
          player.isHost = player.playerId === room.hostId;
        }
      }

      this.broadcastRoomState(room);
      return;
    }

    // In-run disconnect handling
    const player = room.players.find((p) => p.playerId === binding.playerId);
    if (player && !player.isBot) {
      player.connected = false;
      player.isBot = true;
      player.loadout.isBot = true;
    }

    const connectedHumans = room.players.filter((p) => !p.isBot && p.connected);
    if (connectedHumans.length === 0) {
      room.session?.dispose();
      this.rooms.delete(room.roomCode);
      return;
    }

    this.broadcastRoomState(room);
    room.session?.onPlayerDisconnected(binding.playerId);
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 64; attempt += 1) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_CHARS[randomInt(ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Failed to generate unique room code');
  }

  private nextPlayerId(prefix = 'p'): string {
    this.seqCounter += 1;
    return `${prefix}_${this.seqCounter}`;
  }

  private createRoomInternal(
    ws: WebSocket,
    params: {
      playerName: string;
      loadout: PlayerLoadout;
      meta: MetaProgressionState;
      isPublic: boolean;
    }
  ): RoomRecord {
    this.handleDisconnect(ws);

    const roomCode = this.generateRoomCode();
    const playerId = this.nextPlayerId('p');
    const playerName = sanitizePlayerName(params.playerName);

    const hostPlayer: RoomPlayer = {
      playerId,
      playerName,
      loadout: normalizeLoadout(params.loadout, playerId, playerName, false),
      meta: normalizeMeta(params.meta),
      isHost: true,
      isBot: false,
      connected: true,
    };

    this.seqCounter += 1;
    const room: RoomRecord = {
      roomCode,
      hostId: playerId,
      status: 'lobby',
      isPublic: Boolean(params.isPublic),
      createdSeq: this.seqCounter,
      players: [hostPlayer],
      sockets: new Map([[playerId, ws]]),
    };

    this.rooms.set(roomCode, room);
    this.clients.set(ws, { roomCode, playerId });
    this.broadcastRoomState(room);
    return room;
  }

  private joinLobbyRoom(
    ws: WebSocket,
    room: RoomRecord,
    params: { playerName: string; loadout: PlayerLoadout; meta: MetaProgressionState }
  ): void {
    if (room.players.length >= MAX_ROOM_PLAYERS) {
      this.sendSocketError(
        ws,
        'ROOM_FULL',
        `Room ${room.roomCode} is full (max ${MAX_ROOM_PLAYERS} players).`,
        `ห้อง ${room.roomCode} เต็มแล้ว (สูงสุด ${MAX_ROOM_PLAYERS} คน)`
      );
      return;
    }

    const playerId = this.nextPlayerId('p');
    const playerName = sanitizePlayerName(params.playerName);
    const newPlayer: RoomPlayer = {
      playerId,
      playerName,
      loadout: normalizeLoadout(params.loadout, playerId, playerName, false),
      meta: normalizeMeta(params.meta),
      isHost: false,
      isBot: false,
      connected: true,
    };

    room.players.push(newPlayer);
    room.sockets.set(playerId, ws);
    this.clients.set(ws, { roomCode: room.roomCode, playerId });
    this.broadcastRoomState(room);
  }

  private handleCreateRoom(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'CREATE_ROOM' }>
  ): void {
    this.createRoomInternal(ws, {
      playerName: msg.playerName,
      loadout: msg.loadout,
      meta: msg.meta,
      isPublic: msg.isPublic,
    });
  }

  private handleJoinRoom(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'JOIN_ROOM' }>
  ): void {
    const normalizedCode = (msg.roomCode ?? '').trim().toUpperCase();
    const room = this.rooms.get(normalizedCode);
    if (!room) {
      this.sendSocketError(
        ws,
        'ROOM_NOT_FOUND',
        `Room "${normalizedCode}" was not found.`,
        `ไม่พบห้องรหัส "${normalizedCode}"`
      );
      return;
    }

    const requestedName = sanitizePlayerName(msg.playerName);

    if (room.status === 'in_run') {
      const existingDisconnected = room.players.find(
        (p) => p.playerName === requestedName && !p.connected
      );
      if (!existingDisconnected) {
        this.sendSocketError(
          ws,
          'ROOM_ALREADY_IN_RUN',
          'Cannot join a room whose expedition is already in progress.',
          'ไม่สามารถเข้าร่วมห้องที่เริ่มการผจญภัยไปแล้วได้'
        );
        return;
      }

      this.handleDisconnect(ws);
      existingDisconnected.connected = true;
      existingDisconnected.isBot = false;
      existingDisconnected.loadout.isBot = false;
      room.sockets.set(existingDisconnected.playerId, ws);
      this.clients.set(ws, { roomCode: room.roomCode, playerId: existingDisconnected.playerId });

      this.broadcastRoomState(room);
      room.session?.onPlayerReconnected(existingDisconnected.playerId);
      return;
    }

    this.handleDisconnect(ws);
    this.joinLobbyRoom(ws, room, {
      playerName: requestedName,
      loadout: msg.loadout,
      meta: msg.meta,
    });
  }

  private handleQuickJoin(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'QUICK_JOIN' }>
  ): void {
    this.handleDisconnect(ws);

    const candidates = Array.from(this.rooms.values())
      .filter((r) => r.isPublic && r.status === 'lobby' && r.players.length < MAX_ROOM_PLAYERS)
      .sort((a, b) => a.createdSeq - b.createdSeq);

    const targetRoom = candidates[0];
    if (targetRoom) {
      this.joinLobbyRoom(ws, targetRoom, {
        playerName: msg.playerName,
        loadout: msg.loadout,
        meta: msg.meta,
      });
      return;
    }

    this.createRoomInternal(ws, {
      playerName: msg.playerName,
      loadout: msg.loadout,
      meta: msg.meta,
      isPublic: true,
    });
  }

  private handleUpdateLoadout(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'UPDATE_LOADOUT' }>
  ): void {
    const binding = this.clients.get(ws);
    if (!binding) {
      this.sendSocketError(ws, 'NOT_IN_ROOM', 'You are not in a room.', 'คุณไม่ได้อยู่ในห้อง');
      return;
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room || room.status !== 'lobby') {
      this.sendSocketError(
        ws,
        'NOT_IN_LOBBY',
        'Loadout can only be changed in the lobby.',
        'เปลี่ยนชุดตัวละครได้เฉพาะในล็อบบี้เท่านั้น'
      );
      return;
    }

    const player = room.players.find((p) => p.playerId === binding.playerId);
    if (!player) return;

    const updatedName = msg.loadout?.playerName
      ? sanitizePlayerName(msg.loadout.playerName)
      : player.playerName;
    player.playerName = updatedName;
    player.loadout = normalizeLoadout(msg.loadout, player.playerId, updatedName, false);
    if (msg.meta) {
      player.meta = normalizeMeta(msg.meta);
    }

    this.broadcastRoomState(room);
  }

  private handleAddBot(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'ADD_BOT' }>
  ): void {
    const binding = this.clients.get(ws);
    if (!binding) {
      this.sendSocketError(ws, 'NOT_IN_ROOM', 'You are not in a room.', 'คุณไม่ได้อยู่ในห้อง');
      return;
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room || room.status !== 'lobby') {
      this.sendSocketError(
        ws,
        'NOT_IN_LOBBY',
        'Bots can only be added in the lobby.',
        'เพิ่มบอทได้เฉพาะในล็อบบี้เท่านั้น'
      );
      return;
    }
    if (room.hostId !== binding.playerId) {
      this.sendSocketError(
        ws,
        'HOST_ONLY',
        'Only the room host can add bots.',
        'เฉพาะหัวหน้าห้องเท่านั้นที่สามารถเพิ่มบอทได้'
      );
      return;
    }
    if (room.players.length >= MAX_ROOM_PLAYERS) {
      this.sendSocketError(
        ws,
        'ROOM_FULL',
        `Party is already full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS}).`,
        `ปาร์ตี้เต็มแล้ว (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS})`
      );
      return;
    }

    const usedClasses = new Set(room.players.map((p) => p.loadout.classId));
    const usedSubRoles = new Set(room.players.map((p) => p.loadout.subRoleId));

    const classId: MainClassId =
      msg.classId && DEFAULT_CLASSES.includes(msg.classId)
        ? msg.classId
        : DEFAULT_CLASSES.find((c) => !usedClasses.has(c)) ??
          DEFAULT_CLASSES[room.players.length % DEFAULT_CLASSES.length];

    const subRoleId: SubRoleId =
      msg.subRoleId && DEFAULT_SUB_ROLES.includes(msg.subRoleId)
        ? msg.subRoleId
        : DEFAULT_SUB_ROLES.find((s) => !usedSubRoles.has(s)) ??
          DEFAULT_SUB_ROLES[room.players.length % DEFAULT_SUB_ROLES.length];

    const botId = this.nextPlayerId('bot');
    const botNumber = room.players.filter((p) => p.isBot).length + 1;
    const botName = `AI ${classId.charAt(0).toUpperCase() + classId.slice(1)} #${botNumber}`;

    const botPlayer: RoomPlayer = {
      playerId: botId,
      playerName: botName,
      loadout: {
        playerId: botId,
        playerName: botName,
        classId,
        subRoleId,
        isBot: true,
      },
      meta: createDefaultMeta(),
      isHost: false,
      isBot: true,
      connected: true,
    };

    room.players.push(botPlayer);
    this.broadcastRoomState(room);
  }

  private handleRemoveBot(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'REMOVE_BOT' }>
  ): void {
    const binding = this.clients.get(ws);
    if (!binding) {
      this.sendSocketError(ws, 'NOT_IN_ROOM', 'You are not in a room.', 'คุณไม่ได้อยู่ในห้อง');
      return;
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room || room.status !== 'lobby') {
      this.sendSocketError(
        ws,
        'NOT_IN_LOBBY',
        'Bots can only be removed in the lobby.',
        'ลบบอทได้เฉพาะในล็อบบี้เท่านั้น'
      );
      return;
    }
    if (room.hostId !== binding.playerId) {
      this.sendSocketError(
        ws,
        'HOST_ONLY',
        'Only the room host can remove bots.',
        'เฉพาะหัวหน้าห้องเท่านั้นที่สามารถลบบอทได้'
      );
      return;
    }

    const idx = room.players.findIndex((p) => p.playerId === msg.botId && p.isBot);
    if (idx === -1) {
      this.sendSocketError(ws, 'BOT_NOT_FOUND', 'Bot not found.', 'ไม่พบบอทที่ระบุ');
      return;
    }

    room.players.splice(idx, 1);
    this.broadcastRoomState(room);
  }

  private handleStartRun(
    ws: WebSocket,
    msg: Extract<WsClientMessage, { type: 'START_RUN' }>
  ): void {
    const binding = this.clients.get(ws);
    if (!binding) {
      this.sendSocketError(ws, 'NOT_IN_ROOM', 'You are not in a room.', 'คุณไม่ได้อยู่ในห้อง');
      return;
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) return;

    if (room.status !== 'lobby') {
      this.sendSocketError(
        ws,
        'ROOM_ALREADY_IN_RUN',
        'Run has already started.',
        'การผจญภัยเริ่มต้นไปแล้ว'
      );
      return;
    }
    if (room.hostId !== binding.playerId) {
      this.sendSocketError(
        ws,
        'HOST_ONLY',
        'Only the room host can start the run.',
        'เฉพาะหัวหน้าห้องเท่านั้นที่สามารถเริ่มเกมได้'
      );
      return;
    }

    room.status = 'in_run';
    room.session = new GameSession(
      {
        roomCode: room.roomCode,
        get hostId() {
          return room.hostId;
        },
        get players() {
          return room.players;
        },
        sendError: (playerId, code, messageEn, messageTh) => {
          this.sendPlayerError(room, playerId, code, messageEn, messageTh);
        },
        broadcast: (serverMsg) => {
          this.broadcastMessage(room, serverMsg);
        },
      },
      msg.seed
    );

    this.broadcastRoomState(room);
    room.session.broadcastRunState();
  }

  private toRoomSnapshot(room: RoomRecord): RoomSnapshot {
    return {
      roomCode: room.roomCode,
      hostId: room.hostId,
      status: room.status,
      isPublic: room.isPublic,
      players: room.players.map((p) => ({
        ...p,
        loadout: { ...p.loadout },
        meta: {
          ...p.meta,
          combatTreeNodes: [...p.meta.combatTreeNodes],
          subRoleTiers: { ...p.meta.subRoleTiers },
        },
      })),
    };
  }

  private broadcastRoomState(room: RoomRecord): void {
    const snapshot = this.toRoomSnapshot(room);
    for (const [playerId, socket] of room.sockets.entries()) {
      this.sendRaw(socket, {
        type: 'ROOM_STATE',
        room: snapshot,
        selfPlayerId: playerId,
      });
    }
  }

  private broadcastMessage(room: RoomRecord, msg: WsServerMessage): void {
    for (const socket of room.sockets.values()) {
      this.sendRaw(socket, msg);
    }
  }

  private sendPlayerError(
    room: RoomRecord,
    playerId: string,
    code: string,
    messageEn: string,
    messageTh: string
  ): void {
    const socket = room.sockets.get(playerId);
    if (!socket) return;
    this.sendSocketError(socket, code, messageEn, messageTh);
  }

  private sendSocketError(
    ws: WebSocket,
    code: string,
    messageEn: string,
    messageTh: string
  ): void {
    this.sendRaw(ws, {
      type: 'ERROR',
      code,
      messageEn,
      messageTh,
    });
  }

  private sendRaw(ws: WebSocket, msg: WsServerMessage): void {
    if (ws.readyState === 1 /* WebSocket.OPEN */) {
      ws.send(JSON.stringify(msg));
    }
  }
}
