import { expect, type Page } from '@playwright/test';
import type { FateboundDebugSnapshot } from '../../src/client/three/ThreeViewport.js';

export const BANNED_DICE_PATTERNS: RegExp[] = [
  /\bD20\b/i,
  /\b1d4\b/i,
  /\bd6\b/i,
  /\bdice\b/i,
  /roll\s+dice/i,
  /ทอยเต๋า/,
  /ลูกเต๋า/,
  /Critical Fail \(1\)/i,
];

export interface ErrorCollector {
  pageErrors: string[];
  consoleErrors: string[];
  failedResponses: Array<{ url: string; status: number }>;
  assertClean: () => void;
}

export function attachErrorGuards(page: Page): ErrorCollector {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedResponses: Array<{ url: string; status: number }> = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedResponses.push({ url: res.url(), status: res.status() });
    }
  });

  return {
    pageErrors,
    consoleErrors,
    failedResponses,
    assertClean: () => {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
      expect(
        failedResponses,
        `Failed network responses: ${JSON.stringify(failedResponses)}`
      ).toEqual([]);
    },
  };
}

export async function assertNoDiceTerms(page: Page, contextLabel = 'page'): Promise<void> {
  const bodyText = await page.evaluate(() => document.body.innerText ?? '');
  for (const pattern of BANNED_DICE_PATTERNS) {
    expect(
      bodyText,
      `Strict NO-DICE rule violated (${pattern}) in ${contextLabel}`
    ).not.toMatch(pattern);
  }
}

export async function assertVisibleImagesLoaded(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        return page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll('img'));
          return imgs
            .filter((img) => {
              const style = window.getComputedStyle(img);
              return style.display !== 'none' && style.visibility !== 'hidden';
            })
            .filter((img) => !img.complete || img.naturalWidth <= 0)
            .map((img) => ({
              src: img.getAttribute('src') ?? '',
              complete: img.complete,
              naturalWidth: img.naturalWidth,
            }));
        });
      },
      {
        message: 'Waiting for all visible <img> elements to finish loading with naturalWidth > 0',
        timeout: 5000,
      }
    )
    .toEqual([]);
}

export async function getDebugSnapshot(page: Page): Promise<FateboundDebugSnapshot> {
  const snap = await page.evaluate(() => window.__FATEBOUND_DEBUG__);
  expect(snap, 'window.__FATEBOUND_DEBUG__ should be defined').toBeTruthy();
  return snap!;
}

export async function waitForDebugScene(
  page: Page,
  scene: 'camp' | 'combat',
  timeout = 10000
): Promise<FateboundDebugSnapshot> {
  await page.waitForFunction(
    (expected) => window.__FATEBOUND_DEBUG__?.activeScene === expected,
    scene,
    { timeout }
  );
  return getDebugSnapshot(page);
}

export function extractFirstInt(text: string | null): number {
  const match = (text ?? '').replace(/,/g, '').match(/-?\d+/);
  if (!match) {
    throw new Error(`Could not extract integer from text: "${text}"`);
  }
  return Number.parseInt(match[0], 10);
}

export async function resolveCombatTurnLoop(
  page: Page,
  options: { maxTurns?: number } = {}
): Promise<'loot' | 'map' | 'summary'> {
  const maxTurns = options.maxTurns ?? 60;

  for (let i = 0; i < maxTurns; i += 1) {
    if (await page.getByTestId('view-summary').isVisible().catch(() => false)) {
      return 'summary';
    }
    if (await page.getByTestId('loot-modal').isVisible().catch(() => false)) {
      return 'loot';
    }
    if (await page.getByTestId('view-map').isVisible().catch(() => false)) {
      return 'map';
    }

    // Select first living enemy HUD if clickable to ensure single-target skills have a valid target
    const enemyHuds = page.locator('[data-testid^="unit-hud-enemy_"]');
    const enemyCount = await enemyHuds.count();
    for (let e = 0; e < enemyCount; e += 1) {
      const hud = enemyHuds.nth(e);
      if (await hud.isVisible().catch(() => false)) {
        const disabled = await hud.getAttribute('aria-disabled');
        if (disabled !== 'true') {
          await hud.click({ force: true }).catch(() => {});
          break;
        }
      }
    }

    // Prefer skill-0 if enabled, else skill-2, else basic attack, else guard
    const actionOrder = [
      'btn-action-skill-0',
      'btn-action-skill-2',
      'btn-action-basic',
      'btn-action-guard',
      'btn-action-focus',
    ];

    let acted = false;
    for (const testId of actionOrder) {
      const btn = page.getByTestId(testId);
      if ((await btn.isVisible().catch(() => false)) && (await btn.isEnabled().catch(() => false))) {
        await btn.click();
        acted = true;
        break;
      }
    }

    await page.waitForTimeout(acted ? 90 : 60);
  }

  if (await page.getByTestId('view-summary').isVisible().catch(() => false)) return 'summary';
  if (await page.getByTestId('loot-modal').isVisible().catch(() => false)) return 'loot';
  if (await page.getByTestId('view-map').isVisible().catch(() => false)) return 'map';
  throw new Error(`Combat did not finish within ${maxTurns} loop iterations`);
}
