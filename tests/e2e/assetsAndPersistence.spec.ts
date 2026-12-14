import { expect, test } from '@playwright/test';
import { ALL_ASSET_PATHS } from '../../src/client/assets/manifest.js';
import type { MetaProgressionState } from '../../src/shared/types.js';
import {
  assertNoDiceTerms,
  assertVisibleImagesLoaded,
  attachErrorGuards,
  extractFirstInt,
  waitForDebugScene,
} from './helpers.js';

test.describe('Static 2D Assets, Bilingual TH/EN & Meta-Progression Persistence', () => {
  test('all 20 ASSET_MANIFEST images return HTTP 200 and decode with naturalWidth > 0 in Chromium', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);
    expect(ALL_ASSET_PATHS.length).toBe(20);

    await page.goto('/');
    await expect(page.getByTestId('view-camp')).toBeVisible();

    const results = await page.evaluate(async (paths) => {
      const checks: Array<{
        path: string;
        httpStatus: number;
        contentType: string;
        complete: boolean;
        naturalWidth: number;
        naturalHeight: number;
      }> = [];

      for (const path of paths) {
        const res = await fetch(path);
        const contentType = res.headers.get('content-type') ?? '';
        const imgLoad = await new Promise<{
          complete: boolean;
          naturalWidth: number;
          naturalHeight: number;
        }>((resolve) => {
          const img = new Image();
          img.onload = () =>
            resolve({
              complete: img.complete,
              naturalWidth: img.naturalWidth,
              naturalHeight: img.naturalHeight,
            });
          img.onerror = () =>
            resolve({
              complete: false,
              naturalWidth: 0,
              naturalHeight: 0,
            });
          img.src = path;
        });

        checks.push({
          path,
          httpStatus: res.status,
          contentType,
          ...imgLoad,
        });
      }

      return checks;
    }, ALL_ASSET_PATHS);

    for (const item of results) {
      expect(item.httpStatus, `${item.path} HTTP status`).toBe(200);
      expect(item.contentType, `${item.path} Content-Type`).toContain('image/png');
      expect(item.complete, `${item.path} image.complete`).toBe(true);
      expect(item.naturalWidth, `${item.path} naturalWidth`).toBeGreaterThan(0);
      expect(item.naturalHeight, `${item.path} naturalHeight`).toBeGreaterThan(0);
    }

    await assertVisibleImagesLoaded(page);
    errors.assertClean();
  });

  test('bilingual TH/EN toggle updates UI cleanly across Camp & Map with zero dice terms', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/');
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    // Initial load: Thai primary UI
    const initialBodyTh = await page.evaluate(() => document.body.innerText ?? '');
    expect(initialBodyTh).toMatch(/[\u0E00-\u0E7F]/);
    await assertNoDiceTerms(page, 'Camp (TH)');

    // Switch to English
    await page.getByTestId('lang-toggle').click();
    const enBody = await page.evaluate(() => document.body.innerText ?? '');
    expect(enBody).not.toBe(initialBodyTh);
    expect(enBody).toMatch(/Solo|Start|Vanguard|Camp/i);
    await assertNoDiceTerms(page, 'Camp (EN)');

    // Switch back to Thai
    await page.getByTestId('lang-toggle').click();
    const backThBody = await page.evaluate(() => document.body.innerText ?? '');
    expect(backThBody).toMatch(/[\u0E00-\u0E7F]/);
    await assertNoDiceTerms(page, 'Camp (TH restored)');

    // Enter Solo run and verify bilingual toggle inside Card Node Map
    await page.getByTestId('mode-solo-1').click();
    await page.getByTestId('btn-start-run').click();
    await expect(page.getByTestId('view-map')).toBeVisible();
    await assertNoDiceTerms(page, 'Card Map (TH)');

    const mapTextTh = await page.evaluate(() => document.body.innerText ?? '');
    await page.getByTestId('lang-toggle').click();
    const mapTextEn = await page.evaluate(() => document.body.innerText ?? '');
    expect(mapTextEn).not.toBe(mapTextTh);
    await assertNoDiceTerms(page, 'Card Map (EN)');

    await page.getByTestId('lang-toggle').click();
    await assertNoDiceTerms(page, 'Card Map (TH restored)');

    await assertVisibleImagesLoaded(page);
    errors.assertClean();
  });

  test('Dual Skill Trees unlock nodes and persist fatebound_meta_v1 in localStorage across reload', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);

    const seededMeta: MetaProgressionState = {
      soulShards: 60,
      survivalPoints: 60,
      combatTreeNodes: [],
      subRoleTiers: {
        merchant: 0,
        blacksmith: 0,
        scout: 0,
        alchemist: 0,
      },
      totalRuns: 2,
      victories: 1,
    };

    await page.goto('/');
    await page.evaluate((meta) => {
      window.localStorage.setItem('fatebound_meta_v1', JSON.stringify(meta));
    }, seededMeta);

    await page.reload();
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    await page.getByTestId('tab-skill-trees').click();

    await expect(page.getByTestId('meta-soul-shards')).toBeVisible();
    await expect(page.getByTestId('meta-survival-points')).toBeVisible();
    expect(extractFirstInt(await page.getByTestId('meta-soul-shards').textContent())).toBe(60);
    expect(extractFirstInt(await page.getByTestId('meta-survival-points').textContent())).toBe(60);

    // Unlock Combat Mastery node (cm_hp_1 costs 15 Soul Shards) & Sub-Role tier (scout T1 costs 15 Survival Points)
    await page.getByTestId('unlock-combat-node-cm_hp_1').click();
    await page.getByTestId('unlock-subrole-scout-t1').click();

    expect(extractFirstInt(await page.getByTestId('meta-soul-shards').textContent())).toBe(45);
    expect(extractFirstInt(await page.getByTestId('meta-survival-points').textContent())).toBe(45);

    // Reload browser page and verify persistence in both UI and localStorage
    await page.reload();
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await page.getByTestId('tab-skill-trees').click();

    expect(extractFirstInt(await page.getByTestId('meta-soul-shards').textContent())).toBe(45);
    expect(extractFirstInt(await page.getByTestId('meta-survival-points').textContent())).toBe(45);

    const persistedRaw = await page.evaluate(() => window.localStorage.getItem('fatebound_meta_v1'));
    expect(persistedRaw).toBeTruthy();
    const persisted = JSON.parse(persistedRaw!) as MetaProgressionState;
    expect(persisted.soulShards).toBe(45);
    expect(persisted.survivalPoints).toBe(45);
    expect(persisted.combatTreeNodes).toContain('cm_hp_1');
    expect(persisted.subRoleTiers.scout).toBe(1);

    errors.assertClean();
  });
});
