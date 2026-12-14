import { chooseBotCombatCommand } from '../shared/index.js';
import type { CombatCommand, CombatState, EncounterCard, RunState } from '../shared/index.js';

function scoreEncounterCard(card: EncounterCard, hpRatio: number): number {
  if (card.type === 'secret') {
    return 120;
  }

  const isLowHp = hpRatio < 0.65;
  if (isLowHp) {
    switch (card.type) {
      case 'campfire':
        return 100;
      case 'treasure':
        return 75;
      case 'shop':
        return 65;
      case 'event':
        return 45;
      case 'monster':
        return 20 - card.dangerRating * 10;
      case 'elite':
      case 'mini_boss':
      case 'final_boss':
        return 5 - card.dangerRating * 15;
    }
  }

  let baseScore = 40;
  switch (card.type) {
    case 'treasure':
      baseScore = 80;
      break;
    case 'monster':
      baseScore = 65;
      break;
    case 'event':
      baseScore = 55;
      break;
    case 'elite':
      baseScore = 50;
      break;
    case 'shop':
      baseScore = 45;
      break;
    case 'campfire':
      baseScore = 30;
      break;
    case 'mini_boss':
    case 'final_boss':
      baseScore = 40;
      break;
  }

  if (hpRatio < 0.8 && card.dangerRating >= 3) {
    baseScore -= 15;
  }

  return baseScore;
}

export function chooseBotVoteCard(run: RunState, _botPlayerId?: string): 0 | 1 | 2 {
  const cards = run.currentStepCards;
  if (!cards || cards.length === 0) {
    return 0;
  }

  const aliveHeroes = run.heroes.filter((h) => h.alive && h.hp > 0);
  const totalHp = aliveHeroes.reduce((sum, h) => sum + h.hp, 0);
  const totalMaxHp = aliveHeroes.reduce((sum, h) => sum + h.maxHp, 0);
  const hpRatio = totalMaxHp > 0 ? totalHp / totalMaxHp : 0;

  let bestCard = cards[0];
  let bestScore = scoreEncounterCard(cards[0], hpRatio);

  for (let i = 1; i < cards.length; i += 1) {
    const candidate = cards[i];
    const score = scoreEncounterCard(candidate, hpRatio);
    if (score > bestScore || (score === bestScore && candidate.index < bestCard.index)) {
      bestCard = candidate;
      bestScore = score;
    }
  }

  return bestCard.index;
}

export function chooseBotCombatAction(
  combat: CombatState,
  unitId: string,
  rngState: number
): { command: CombatCommand; rngState: number } {
  const res = chooseBotCombatCommand(combat, unitId, rngState);
  return {
    command: {
      ...res.command,
      turnId: combat.turnId,
    },
    rngState: res.rngState,
  };
}
