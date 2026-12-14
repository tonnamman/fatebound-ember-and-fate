import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyRunAction, createDefaultMeta, createRunState } from '../../src/shared/index.js';

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('Strict NO-DICE Rule & Determinism', () => {
  it('contains zero dice mechanics, dice terms, or Math.random in src/shared', () => {
    const sharedDir = path.resolve(process.cwd(), 'src/shared');
    const files = collectTsFiles(sharedDir);
    expect(files.length).toBeGreaterThan(5);

    const bannedPatterns = [
      /\bD20\b/i,
      /\b1d4\b/i,
      /\bd6\b/i,
      /\bdice\b/i,
      /ทอยเต๋า/,
      /ลูกเต๋า/,
      /Math\.random\s*\(/,
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of bannedPatterns) {
        expect(content, `Banned pattern ${pattern} found in ${file}`).not.toMatch(pattern);
      }
    }
  });

  it('produces identical RunState and CombatState for identical seeds', () => {
    const meta = createDefaultMeta();
    const params = {
      mode: 'solo_2' as const,
      loadouts: [
        { playerId: 'p1', playerName: 'Aria', classId: 'vanguard' as const, subRoleId: 'blacksmith' as const },
        { playerId: 'p2', playerName: 'Lyra', classId: 'arcanist' as const, subRoleId: 'scout' as const },
      ],
      metaList: [meta, meta],
      seed: 987654,
    };

    const runA = createRunState(params);
    const runB = createRunState(params);
    expect(runA).toEqual(runB);

    const afterSelectA = applyRunAction(runA, { type: 'SELECT_CARD', cardIndex: 0 });
    const afterSelectB = applyRunAction(runB, { type: 'SELECT_CARD', cardIndex: 0 });
    expect(afterSelectA.state).toEqual(afterSelectB.state);
  });
});
