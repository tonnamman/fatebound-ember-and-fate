import { applyRunAction, createRunState } from '../shared/index.js';
import type {
  CombatCommand,
  CombatUnit,
  MetaProgressionState,
  PlayerLoadout,
  RoomPlayer,
  RunAction,
  RunState,
  SubRoleId,
  VoteState,
  WsClientMessage,
  WsServerMessage,
} from '../shared/index.js';
import { chooseBotCombatAction } from './botController.js';

export interface SessionRoomAdapter {
  readonly roomCode: string;
  readonly hostId: string;
  readonly players: RoomPlayer[];
  sendError: (playerId: string, code: string, messageEn: string, messageTh: string) => void;
  broadcast: (msg: WsServerMessage) => void;
}

export interface TurnTimerSnapshot {
  activeUnitId: string;
  turnId: number;
  endsAtMs: number;
  durationMs: number;
}

const SUB_ROLES: readonly SubRoleId[] = ['merchant', 'blacksmith', 'scout', 'alchemist'];

export class GameSession {
  private readonly room: SessionRoomAdapter;
  private runState: RunState;
  private voteState: VoteState | undefined;
  private readonly shopLeaveVotes = new Set<string>();
  private readonly campfireLeaveVotes = new Set<string>();
  private turnTimerHandle: ReturnType<typeof setTimeout> | null = null;
  private botTimerHandle: ReturnType<typeof setTimeout> | null = null;
  private activeTurnTimer: TurnTimerSnapshot | undefined;
  private disposed = false;

  constructor(room: SessionRoomAdapter, seed?: number) {
    this.room = room;

    const loadouts: PlayerLoadout[] = room.players.map((p) => ({
      ...p.loadout,
      playerId: p.playerId,
      playerName: p.playerName,
      isBot: p.isBot,
    }));
    const metaList: MetaProgressionState[] = room.players.map((p) => p.meta);

    this.runState = createRunState({
      mode: 'coop',
      loadouts,
      metaList,
      seed: seed ?? Date.now(),
    });

    this.mergePartySubRolesFromRoom();
    this.syncPhaseState(true);
  }

  public getRunState(): RunState {
    return this.sanitizeRunForClient(this.runState);
  }

  public getVoteState(): VoteState | undefined {
    return this.voteState
      ? {
          votes: { ...this.voteState.votes },
          weightedTotals: [...this.voteState.weightedTotals] as [number, number, number],
          resolvedCardIndex: this.voteState.resolvedCardIndex,
        }
      : undefined;
  }

  public getTurnTimer(): TurnTimerSnapshot | undefined {
    return this.activeTurnTimer ? { ...this.activeTurnTimer } : undefined;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearCombatTimers();
  }

  public broadcastRunState(): void {
    if (this.disposed) return;
    this.room.broadcast({
      type: 'RUN_STATE',
      run: this.sanitizeRunForClient(this.runState),
      voteState: this.getVoteState(),
      turnTimer: this.getTurnTimer(),
    });
  }

  public handleClientMessage(playerId: string, msg: WsClientMessage): void {
    if (this.disposed) return;

    switch (msg.type) {
      case 'VOTE_CARD':
        this.handleVoteCard(playerId, msg.cardIndex);
        return;

      case 'REROLL_CARDS':
        this.handleRerollCards(playerId, msg.useScoutPathfinder);
        return;

      case 'RESOLVE_EVENT_CHOICE':
        if (this.runState.view !== 'map' || this.runState.mapPhase !== 'event') {
          this.room.sendError(
            playerId,
            'INVALID_MAP_PHASE',
            'No active Event right now.',
            'ขณะนี้ไม่ได้อยู่ในช่วงเหตุการณ์'
          );
          return;
        }
        this.applyAndBroadcast(playerId, {
          type: 'RESOLVE_EVENT_CHOICE',
          choiceId: msg.choiceId,
          heroId: msg.heroId,
        });
        return;

      case 'MITIGATE_EVENT':
        if (this.runState.view !== 'map' || this.runState.mapPhase !== 'event') {
          this.room.sendError(
            playerId,
            'INVALID_MAP_PHASE',
            'No active Event resolution to mitigate.',
            'ไม่มีผลลัพธ์เหตุการณ์ให้แก้ไข'
          );
          return;
        }
        this.applyAndBroadcast(playerId, {
          type: 'MITIGATE_EVENT',
          acceptFailure: msg.acceptFailure,
        });
        return;

      case 'BREW_POTION':
        if (this.runState.view !== 'map') {
          this.room.sendError(
            playerId,
            'INVALID_MAP_PHASE',
            'Can only brew potions outside combat.',
            'ปรุงยาได้เฉพาะนอกการต่อสู้เท่านั้น'
          );
          return;
        }
        this.applyAndBroadcast(playerId, {
          type: 'BREW_POTION',
          kind: msg.kind,
        });
        return;

      case 'SHOP_ACTION':
        this.handleShopAction(playerId, msg);
        return;

      case 'CAMPFIRE_ACTION':
        this.handleCampfireAction(playerId, msg);
        return;

      case 'LOOT_ACTION':
        if (this.runState.view !== 'map' || this.runState.mapPhase !== 'loot') {
          this.room.sendError(
            playerId,
            'INVALID_MAP_PHASE',
            'No active Loot selection right now.',
            'ขณะนี้ไม่ได้อยู่ในช่วงเลือกรางวัล'
          );
          return;
        }
        this.applyAndBroadcast(playerId, {
          type: 'LOOT_ACTION',
          action: msg.action,
          rewardIndex: msg.rewardIndex,
          targetHeroId: msg.targetHeroId,
        });
        return;

      case 'COMBAT_COMMAND':
        this.handleCombatCommand(playerId, msg.command);
        return;

      default:
        this.room.sendError(
          playerId,
          'INVALID_IN_RUN_MESSAGE',
          'Action not permitted during an active run.',
          'ไม่สามารถทำคำสั่งนี้ระหว่างการผจญภัยได้'
        );
    }
  }

  public onPlayerDisconnected(playerId: string): void {
    if (this.disposed) return;

    this.setHeroBotStatus(playerId, true);
    if (this.voteState) {
      delete this.voteState.votes[playerId];
    }
    this.shopLeaveVotes.delete(playerId);
    this.campfireLeaveVotes.delete(playerId);

    const connectedHumans = this.getConnectedHumans();
    if (connectedHumans.length === 0) {
      this.dispose();
      return;
    }

    if (this.runState.view === 'map' && this.runState.mapPhase === 'choose_card') {
      const resolved = this.evaluateVotes();
      if (resolved) {
        return;
      }
      this.broadcastRunState();
      return;
    }

    if (this.runState.view === 'map' && this.runState.mapPhase === 'shop') {
      if (connectedHumans.every((p) => this.shopLeaveVotes.has(p.playerId))) {
        this.applyAndBroadcast(connectedHumans[0].playerId, {
          type: 'SHOP_ACTION',
          action: 'leave',
        });
        return;
      }
    }

    if (this.runState.view === 'map' && this.runState.mapPhase === 'campfire') {
      if (connectedHumans.every((p) => this.campfireLeaveVotes.has(p.playerId))) {
        this.applyAndBroadcast(connectedHumans[0].playerId, {
          type: 'CAMPFIRE_ACTION',
          action: 'leave',
        });
        return;
      }
    }

    if (this.runState.view === 'combat' && this.runState.combat?.result === 'ongoing') {
      const activeUnit = this.runState.combat.units.find(
        (u) => u.id === this.runState.combat?.activeUnitId
      );
      if (activeUnit && activeUnit.ownerPlayerId === playerId) {
        this.scheduleActiveTurn();
      }
    }

    this.broadcastRunState();
  }

  public onPlayerReconnected(playerId: string): void {
    if (this.disposed) return;

    this.setHeroBotStatus(playerId, false);

    if (this.runState.view === 'combat' && this.runState.combat?.result === 'ongoing') {
      const activeUnit = this.runState.combat.units.find(
        (u) => u.id === this.runState.combat?.activeUnitId
      );
      if (activeUnit && activeUnit.ownerPlayerId === playerId) {
        this.scheduleActiveTurn();
      }
    }

    this.broadcastRunState();
  }

  private getConnectedHumans(): RoomPlayer[] {
    return this.room.players.filter((p) => !p.isBot && p.connected);
  }

  private getTurnDurationMs(): number {
    const parsed = Number(process.env.TURN_TIMEOUT_MS ?? 25_000);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 25_000;
  }

  private getBotDelayMs(): number {
    const parsed = Number(process.env.BOT_TURN_DELAY_MS ?? 150);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 150;
  }

  private mergePartySubRolesFromRoom(): void {
    const mergedSubRoles = new Set<SubRoleId>(this.runState.partySubRoles);
    const mergedTiers: Record<SubRoleId, 0 | 1 | 2 | 3> = { ...this.runState.partySubRoleTiers };

    for (const player of this.room.players) {
      mergedSubRoles.add(player.loadout.subRoleId);
      for (const sr of SUB_ROLES) {
        const tier = player.meta.subRoleTiers?.[sr] ?? 0;
        if (tier > mergedTiers[sr]) {
          mergedTiers[sr] = tier;
        }
      }
    }

    this.runState.partySubRoles = Array.from(mergedSubRoles);
    this.runState.partySubRoleTiers = mergedTiers;
  }

  private setHeroBotStatus(playerId: string, isBot: boolean): void {
    for (const hero of this.runState.heroes) {
      if (hero.ownerPlayerId === playerId) {
        hero.isBot = isBot;
      }
    }
    if (this.runState.combat) {
      for (const unit of this.runState.combat.units) {
        if (unit.isPlayer && unit.ownerPlayerId === playerId) {
          unit.isBot = isBot;
        }
      }
    }
  }

  private clearCombatTimers(): void {
    if (this.turnTimerHandle !== null) {
      clearTimeout(this.turnTimerHandle);
      this.turnTimerHandle = null;
    }
    if (this.botTimerHandle !== null) {
      clearTimeout(this.botTimerHandle);
      this.botTimerHandle = null;
    }
    this.activeTurnTimer = undefined;
  }

  private syncPhaseState(resetVote: boolean): void {
    if (this.runState.view === 'combat' && this.runState.combat?.result === 'ongoing') {
      this.voteState = undefined;
      this.shopLeaveVotes.clear();
      this.campfireLeaveVotes.clear();
      this.scheduleActiveTurn();
      return;
    }

    this.clearCombatTimers();

    if (this.runState.view === 'map' && this.runState.mapPhase === 'choose_card') {
      this.shopLeaveVotes.clear();
      this.campfireLeaveVotes.clear();
      if (resetVote || !this.voteState) {
        this.voteState = {
          votes: {},
          weightedTotals: [0, 0, 0],
        };
      }
      return;
    }

    this.voteState = undefined;
    if (this.runState.view !== 'map' || this.runState.mapPhase !== 'shop') {
      this.shopLeaveVotes.clear();
    }
    if (this.runState.view !== 'map' || this.runState.mapPhase !== 'campfire') {
      this.campfireLeaveVotes.clear();
    }
  }

  private applyAndBroadcast(playerId: string, action: RunAction): void {
    const prevView = this.runState.view;
    const prevPhase = this.runState.mapPhase;
    const prevStep = this.runState.step;

    const res = applyRunAction(this.runState, action);
    if (res.error) {
      this.room.sendError(playerId, res.error, `Action rejected: ${res.error}`, `คำสั่งไม่ถูกต้อง: ${res.error}`);
      return;
    }

    this.runState = res.state;
    const enteredChooseCard =
      this.runState.view === 'map' &&
      this.runState.mapPhase === 'choose_card' &&
      (prevView !== 'map' || prevPhase !== 'choose_card' || prevStep !== this.runState.step);

    this.syncPhaseState(enteredChooseCard);
    this.broadcastRunState();
  }

  private handleVoteCard(playerId: string, cardIndex: 0 | 1 | 2): void {
    if (this.runState.view !== 'map' || this.runState.mapPhase !== 'choose_card') {
      this.room.sendError(
        playerId,
        'NOT_IN_CHOOSE_CARD_PHASE',
        'Voting is only allowed while choosing a route card.',
        'โหวตได้เฉพาะช่วงเลือกการ์ดเส้นทางเท่านั้น'
      );
      return;
    }
    if (cardIndex !== 0 && cardIndex !== 1 && cardIndex !== 2) {
      this.room.sendError(playerId, 'INVALID_CARD_INDEX', 'Invalid card index.', 'หมายเลขการ์ดไม่ถูกต้อง');
      return;
    }
    if (!this.runState.currentStepCards[cardIndex]) {
      this.room.sendError(playerId, 'INVALID_CARD_INDEX', 'Card does not exist.', 'ไม่พบการ์ดที่เลือก');
      return;
    }

    if (!this.voteState) {
      this.voteState = { votes: {}, weightedTotals: [0, 0, 0] };
    }

    this.voteState.votes[playerId] = cardIndex;
    this.evaluateVotes();
  }

  private evaluateVotes(): boolean {
    if (!this.voteState) return false;

    const connectedHumans = this.getConnectedHumans();
    if (connectedHumans.length === 0) return false;

    const weightedTotals: [number, number, number] = [0, 0, 0];
    const cleanVotes: Record<string, 0 | 1 | 2> = {};

    for (const human of connectedHumans) {
      const idx = this.voteState.votes[human.playerId];
      if (idx === 0 || idx === 1 || idx === 2) {
        cleanVotes[human.playerId] = idx;
        const weight = human.loadout.subRoleId === 'scout' ? 1.5 : 1.0;
        weightedTotals[idx] += weight;
      }
    }

    this.voteState = {
      votes: cleanVotes,
      weightedTotals,
    };

    const allVoted = connectedHumans.every((h) => cleanVotes[h.playerId] !== undefined);
    if (!allVoted) {
      this.room.broadcast({
        type: 'VOTE_UPDATE',
        voteState: this.getVoteState()!,
      });
      return false;
    }

    const maxWeight = Math.max(...weightedTotals);
    const tied = ([0, 1, 2] as const).filter((idx) => weightedTotals[idx] === maxWeight);
    let winningIndex: 0 | 1 | 2 = tied[0];

    if (tied.length > 1) {
      const hostVote = cleanVotes[this.room.hostId];
      if (hostVote !== undefined && tied.includes(hostVote)) {
        winningIndex = hostVote;
      }
    }

    this.voteState.resolvedCardIndex = winningIndex;
    this.room.broadcast({
      type: 'VOTE_UPDATE',
      voteState: this.getVoteState()!,
    });

    const selectRes = applyRunAction(this.runState, {
      type: 'SELECT_CARD',
      cardIndex: winningIndex,
    });
    if (selectRes.error) {
      this.room.sendError(
        this.room.hostId,
        selectRes.error,
        `Failed to select card: ${selectRes.error}`,
        `เลือกการ์ดไม่สำเร็จ: ${selectRes.error}`
      );
      return false;
    }

    this.runState = selectRes.state;
    this.syncPhaseState(false);
    this.broadcastRunState();
    return true;
  }

  private handleRerollCards(playerId: string, useScoutPathfinder?: boolean): void {
    if (this.runState.view !== 'map' || this.runState.mapPhase !== 'choose_card') {
      this.room.sendError(
        playerId,
        'NOT_IN_CHOOSE_CARD_PHASE',
        'Cannot reroll cards outside route selection.',
        'รีโรลการ์ดได้เฉพาะช่วงเลือกเส้นทางเท่านั้น'
      );
      return;
    }

    const res = applyRunAction(this.runState, {
      type: 'REROLL_CARDS',
      useScoutPathfinder,
    });
    if (res.error) {
      this.room.sendError(playerId, res.error, `Reroll rejected: ${res.error}`, `รีโรลไม่สำเร็จ: ${res.error}`);
      return;
    }

    this.runState = res.state;
    this.voteState = { votes: {}, weightedTotals: [0, 0, 0] };
    this.broadcastRunState();
  }

  private handleShopAction(
    playerId: string,
    msg: Extract<WsClientMessage, { type: 'SHOP_ACTION' }>
  ): void {
    if (this.runState.view !== 'map' || this.runState.mapPhase !== 'shop') {
      this.room.sendError(
        playerId,
        'INVALID_MAP_PHASE',
        'No active Shop right now.',
        'ขณะนี้ไม่ได้อยู่ในร้านค้า'
      );
      return;
    }

    if (msg.action === 'leave') {
      this.shopLeaveVotes.add(playerId);
      const connectedHumans = this.getConnectedHumans();
      const shouldLeave =
        playerId === this.room.hostId ||
        connectedHumans.every((p) => this.shopLeaveVotes.has(p.playerId));

      if (!shouldLeave) {
        return;
      }

      this.applyAndBroadcast(playerId, { type: 'SHOP_ACTION', action: 'leave' });
      return;
    }

    this.applyAndBroadcast(playerId, {
      type: 'SHOP_ACTION',
      action: msg.action,
      itemId: msg.itemId,
      heroId: msg.heroId,
      barterType: msg.barterType,
      boonId: msg.boonId,
    });
  }

  private handleCampfireAction(
    playerId: string,
    msg: Extract<WsClientMessage, { type: 'CAMPFIRE_ACTION' }>
  ): void {
    if (this.runState.view !== 'map' || this.runState.mapPhase !== 'campfire') {
      this.room.sendError(
        playerId,
        'INVALID_MAP_PHASE',
        'No active Campfire right now.',
        'ขณะนี้ไม่ได้อยู่ที่แคมป์ไฟ'
      );
      return;
    }

    if (msg.action === 'leave') {
      this.campfireLeaveVotes.add(playerId);
      const connectedHumans = this.getConnectedHumans();
      const shouldLeave =
        playerId === this.room.hostId ||
        connectedHumans.every((p) => this.campfireLeaveVotes.has(p.playerId));

      if (!shouldLeave) {
        return;
      }

      this.applyAndBroadcast(playerId, { type: 'CAMPFIRE_ACTION', action: 'leave' });
      return;
    }

    this.applyAndBroadcast(playerId, {
      type: 'CAMPFIRE_ACTION',
      action: msg.action,
      heroId: msg.heroId,
      slot: msg.slot,
      sacrificeItemIds: msg.sacrificeItemIds,
      runeId: msg.runeId,
    });
  }

  private handleCombatCommand(playerId: string, command: CombatCommand): void {
    if (this.runState.view !== 'combat' || !this.runState.combat || this.runState.combat.result !== 'ongoing') {
      this.room.sendError(
        playerId,
        'NOT_IN_COMBAT',
        'No ongoing combat.',
        'ไม่ได้อยู่ในการต่อสู้'
      );
      return;
    }

    const combat = this.runState.combat;
    if (command.turnId !== undefined && command.turnId !== combat.turnId) {
      this.room.sendError(
        playerId,
        'STALE_TURN',
        `Turn ${command.turnId} is stale (current turn is ${combat.turnId}).`,
        `เทิร์น ${command.turnId} หมดเวลาแล้ว (เทิร์นปัจจุบันคือ ${combat.turnId})`
      );
      return;
    }

    const activeUnit = combat.units.find((u) => u.id === combat.activeUnitId);
    if (
      !activeUnit ||
      !activeUnit.isPlayer ||
      activeUnit.isBot ||
      activeUnit.ownerPlayerId !== playerId ||
      command.unitId !== combat.activeUnitId
    ) {
      this.room.sendError(
        playerId,
        'STALE_TURN',
        'It is not your active unit turn.',
        'ยังไม่ถึงเทิร์นของตัวละครคุณ'
      );
      return;
    }

    const normalizedCommand: CombatCommand = {
      ...command,
      turnId: combat.turnId,
    };

    const res = applyRunAction(this.runState, {
      type: 'COMBAT_COMMAND',
      command: normalizedCommand,
    });
    if (res.error) {
      this.room.sendError(
        playerId,
        res.error,
        `Combat command rejected: ${res.error}`,
        `คำสั่งต่อสู้ไม่ถูกต้อง: ${res.error}`
      );
      return;
    }

    // Synchronously clear active turn/bot timers before advancing state
    this.clearCombatTimers();
    this.runState = res.state;
    this.syncPhaseState(this.runState.view === 'map' && this.runState.mapPhase === 'choose_card');
    this.broadcastRunState();
  }

  private scheduleActiveTurn(): void {
    this.clearCombatTimers();

    if (this.disposed) return;
    if (this.runState.view !== 'combat' || !this.runState.combat || this.runState.combat.result !== 'ongoing') {
      return;
    }

    const combat = this.runState.combat;
    const expectedTurnId = combat.turnId;
    const expectedUnitId = combat.activeUnitId;
    const activeUnit = combat.units.find((u) => u.id === expectedUnitId);
    if (!activeUnit || !activeUnit.alive) {
      return;
    }

    if (activeUnit.isBot) {
      const delayMs = this.getBotDelayMs();
      this.botTimerHandle = setTimeout(() => {
        if (this.disposed) return;
        const currentCombat = this.runState.combat;
        if (
          this.runState.view !== 'combat' ||
          !currentCombat ||
          currentCombat.result !== 'ongoing' ||
          currentCombat.turnId !== expectedTurnId ||
          currentCombat.activeUnitId !== expectedUnitId
        ) {
          return;
        }
        const liveUnit = currentCombat.units.find((u) => u.id === expectedUnitId);
        if (!liveUnit || !liveUnit.isBot || !liveUnit.alive) {
          return;
        }

        this.clearCombatTimers();
        const botChoice = chooseBotCombatAction(currentCombat, expectedUnitId, this.runState.rngState);
        this.runState = {
          ...this.runState,
          rngState: botChoice.rngState,
        };

        const res = applyRunAction(this.runState, {
          type: 'COMBAT_COMMAND',
          command: botChoice.command,
        });
        if (res.error) {
          // Fallback to Guard if chosen skill failed for any reason
          const guardRes = applyRunAction(this.runState, {
            type: 'COMBAT_COMMAND',
            command: {
              unitId: expectedUnitId,
              turnId: expectedTurnId,
              type: 'GUARD',
            },
          });
          if (guardRes.error) return;
          this.runState = guardRes.state;
        } else {
          this.runState = res.state;
        }

        this.syncPhaseState(this.runState.view === 'map' && this.runState.mapPhase === 'choose_card');
        this.broadcastRunState();
      }, delayMs);
      return;
    }

    const durationMs = this.getTurnDurationMs();
    this.activeTurnTimer = {
      activeUnitId: expectedUnitId,
      turnId: expectedTurnId,
      endsAtMs: Date.now() + durationMs,
      durationMs,
    };

    this.turnTimerHandle = setTimeout(() => {
      if (this.disposed) return;
      const currentCombat = this.runState.combat;
      if (
        this.runState.view !== 'combat' ||
        !currentCombat ||
        currentCombat.result !== 'ongoing' ||
        currentCombat.turnId !== expectedTurnId ||
        currentCombat.activeUnitId !== expectedUnitId
      ) {
        return;
      }

      this.clearCombatTimers();
      const res = applyRunAction(this.runState, {
        type: 'COMBAT_COMMAND',
        command: {
          unitId: expectedUnitId,
          turnId: expectedTurnId,
          type: 'GUARD',
          isAutoGuard: true,
        },
      });
      if (res.error) return;

      this.runState = res.state;
      this.syncPhaseState(this.runState.view === 'map' && this.runState.mapPhase === 'choose_card');
      this.broadcastRunState();
    }, durationMs);
  }

  private sanitizeRunForClient(run: RunState): RunState {
    if (!run.combat) return run;

    const sanitizedUnits: CombatUnit[] = run.combat.units.map((u) => {
      if (!u.isPlayer && u.intent) {
        return {
          ...u,
          intent: {
            category: u.intent.category,
            resolvedSkillId: '',
          },
        };
      }
      return u;
    });

    return {
      ...run,
      combat: {
        ...run.combat,
        units: sanitizedUnits,
      },
    };
  }
}
