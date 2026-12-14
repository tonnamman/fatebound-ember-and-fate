import { expect, test } from '@playwright/test';
import type { MetaProgressionState } from '../../src/shared/types.js';
import {
  assertNoDiceTerms,
  assertVisibleImagesLoaded,
  attachErrorGuards,
  extractFirstInt,
  getDebugSnapshot,
  resolveCombatTurnLoop,
  waitForDebugScene,
} from './helpers.js';

const BROAD_INTENT_REGEX =
  /Heavy Attack|โจมตีรุนแรง|Cast\/Buff|ร่ายเวท\/บัฟ|Special \(\?\)|ท่าพิเศษ \(\?\)/i;

test.describe('Fatebound: Ember & Fate — Core E2E Acceptance Suite', () => {
  test('Campfire 3D Lobby: camera drag orbit, 4 hotspots, and Modular Equipment 3D swap', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/');
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await expect(page.getByTestId('camp-canvas')).toBeVisible();

    const initialDebug = await waitForDebugScene(page, 'camp');
    expect(initialDebug.heroRigs.length).toBeGreaterThanOrEqual(1);
    expect(initialDebug.hotspots).toEqual(
      expect.arrayContaining(['expedition', 'loadout', 'blacksmith', 'skill_trees'])
    );

    // Drag across Campfire 3D canvas to rotate cameraAzimuth
    const canvasLocator = page.locator('[data-testid="camp-canvas"] canvas');
    const targetBox =
      (await canvasLocator.isVisible().catch(() => false))
        ? await canvasLocator.boundingBox()
        : await page.getByTestId('camp-canvas').boundingBox();
    expect(targetBox).toBeTruthy();

    const startX = targetBox!.x + targetBox!.width * 0.5;
    const startY = targetBox!.y + targetBox!.height * 0.5;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 160, startY + 25, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(250);

    const afterOrbit = await getDebugSnapshot(page);
    expect(Math.abs(afterOrbit.cameraAzimuth - initialDebug.cameraAzimuth)).toBeGreaterThan(0.05);

    // Click all 4 hotspots and verify corresponding camp panels/actions respond
    await page.getByTestId('hotspot-skill_trees').click();
    await expect(page.getByTestId('meta-soul-shards')).toBeVisible();

    await page.getByTestId('hotspot-expedition').click();
    await expect(page.getByTestId('mode-solo-1')).toBeVisible();
    await expect(page.getByTestId('btn-start-run')).toBeVisible();

    await page.getByTestId('hotspot-loadout').click();
    await expect(page.getByTestId('class-card-vanguard')).toBeVisible();
    await expect(page.getByTestId('class-card-arcanist')).toBeVisible();

    // Modular Equipment 3D swap via hotspot-blacksmith and/or btn-preview-forge-swap
    const beforeSwap = await getDebugSnapshot(page);
    const beforeHeroRig = beforeSwap.heroRigs[0];

    await page.getByTestId('hotspot-blacksmith').click();
    await page.waitForTimeout(150);

    let afterSwap = await getDebugSnapshot(page);
    const previewBtn = page.getByTestId('btn-preview-forge-swap');
    if (
      afterSwap.equipmentSwapCount === beforeSwap.equipmentSwapCount &&
      (await previewBtn.isVisible().catch(() => false))
    ) {
      await previewBtn.click();
      await page.waitForTimeout(150);
      afterSwap = await getDebugSnapshot(page);
    } else if (await previewBtn.isVisible().catch(() => false)) {
      // Also click explicit preview button to verify it works directly too
      await previewBtn.click();
      await page.waitForTimeout(150);
      afterSwap = await getDebugSnapshot(page);
    }

    expect(afterSwap.equipmentSwapCount).toBeGreaterThan(beforeSwap.equipmentSwapCount);
    const afterHeroRig = afterSwap.heroRigs[0];
    const gearChanged =
      afterHeroRig.weaponKey !== beforeHeroRig.weaponKey ||
      afterHeroRig.helmetKey !== beforeHeroRig.helmetKey ||
      afterHeroRig.cloakKey !== beforeHeroRig.cloakKey;
    expect(gearChanged).toBe(true);

    // Switching class also swaps the hero's 3D rig weapon visualKey
    await page.getByTestId('tab-loadout').click();
    await page.getByTestId('class-card-arcanist').click();
    await page.waitForTimeout(150);
    const arcanistSnap = await getDebugSnapshot(page);
    expect(arcanistSnap.heroRigs[0].weaponKey).toContain('staff');

    await assertNoDiceTerms(page, 'Campfire 3D Lobby');
    await assertVisibleImagesLoaded(page);
    errors.assertClean();
  });

  test('Card Node Map: 3 Encounter Cards, Fate Token reroll, Scout lookahead & non-dice Event stat-check', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/');
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    // Select Vanguard + Scout so lookahead-panel and Scout Passive (+2 Exploration/Trap) are active
    await page.getByTestId('tab-loadout').click();
    await page.getByTestId('class-card-vanguard').click();
    await page.getByTestId('subrole-card-scout').click();

    await page.getByTestId('tab-party').click();
    await page.getByTestId('mode-solo-1').click();
    await page.getByTestId('btn-start-run').click();

    await expect(page.getByTestId('view-map')).toBeVisible();
    await expect(page.getByTestId('map-step-indicator')).toBeVisible();
    await expect(page.getByTestId('map-biome-indicator')).toBeVisible();
    await expect(page.getByTestId('lookahead-panel')).toBeVisible();

    await expect(page.getByTestId('encounter-card-0')).toBeVisible();
    await expect(page.getByTestId('encounter-card-1')).toBeVisible();
    await expect(page.getByTestId('encounter-card-2')).toBeVisible();

    const initialTokens = extractFirstInt(
      await page.getByTestId('fate-tokens-count').textContent()
    );
    expect(initialTokens).toBeGreaterThanOrEqual(3);

    // Test Fate Token route card reroll
    await page.getByTestId('btn-reroll-cards-fate').click();
    const tokensAfterReroll = extractFirstInt(
      await page.getByTestId('fate-tokens-count').textContent()
    );
    expect(tokensAfterReroll).toBe(initialTokens - 1);
    await expect(page.getByTestId('encounter-card-0')).toBeVisible();
    await expect(page.getByTestId('encounter-card-1')).toBeVisible();
    await expect(page.getByTestId('encounter-card-2')).toBeVisible();

    // Test Scout Pathfinder free reroll if available
    const scoutRerollBtn = page.getByTestId('btn-reroll-cards-scout');
    if ((await scoutRerollBtn.isVisible().catch(() => false)) && (await scoutRerollBtn.isEnabled().catch(() => false))) {
      await scoutRerollBtn.click();
      expect(
        extractFirstInt(await page.getByTestId('fate-tokens-count').textContent())
      ).toBe(tokensAfterReroll);
    }

    // Card index 1 is deterministically an Event on regular steps
    await page.getByTestId('encounter-card-1').click();
    await expect(page.getByTestId('event-modal')).toBeVisible();
    await assertNoDiceTerms(page, 'Event Modal (pre-choice)');

    await expect(page.getByTestId('event-choice-0')).toBeVisible();
    await page.getByTestId('event-choice-0').click();

    await expect(page.getByTestId('event-resolution-outcome')).toBeVisible();
    await assertNoDiceTerms(page, 'Event Resolution Outcome');

    // If raw failure occurred and Fate mitigation button is offered, test Fate Token mitigation!
    const mitigateBtn = page.getByTestId('btn-event-mitigate-fate');
    if (await mitigateBtn.isVisible().catch(() => false)) {
      const tokensBeforeMitigate = extractFirstInt(
        await page.getByTestId('fate-tokens-count').textContent()
      );
      await mitigateBtn.click();
      await expect(page.getByTestId('event-resolution-outcome')).toBeVisible();
      expect(
        extractFirstInt(await page.getByTestId('fate-tokens-count').textContent())
      ).toBe(tokensBeforeMitigate - 1);
    }

    await page.getByTestId('btn-event-continue').click();
    await expect(page.getByTestId('event-modal')).toBeHidden();

    // If Event failure triggered an ambush combat (only possible if not mitigated), clear it cleanly
    if (await page.getByTestId('view-combat').isVisible().catch(() => false)) {
      const outcome = await resolveCombatTurnLoop(page);
      if (outcome === 'loot') {
        await page.getByTestId('loot-option-0').click();
      }
    }

    await expect(page.getByTestId('view-map')).toBeVisible();
    expect(extractFirstInt(await page.getByTestId('map-step-indicator').textContent())).toBe(2);

    await assertVisibleImagesLoaded(page);
    errors.assertClean();
  });

  test('Combat Arena 3D Diorama: timeline (6 turns), broad enemy intents, Guard/Focus/Skills & Loot', async ({
    page,
  }) => {
    const errors = attachErrorGuards(page);

    await page.goto('/');
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    await page.getByTestId('tab-loadout').click();
    await page.getByTestId('class-card-vanguard').click();
    await page.getByTestId('subrole-card-blacksmith').click();
    await page.getByTestId('tab-party').click();
    await page.getByTestId('mode-solo-1').click();
    await page.getByTestId('btn-start-run').click();

    await expect(page.getByTestId('view-map')).toBeVisible();

    // Card index 0 is deterministically a Monster / Elite combat on regular steps
    await page.getByTestId('encounter-card-0').click();
    await expect(page.getByTestId('view-combat')).toBeVisible();
    await expect(page.getByTestId('combat-canvas')).toBeVisible();

    const combatDebug = await waitForDebugScene(page, 'combat');
    expect(combatDebug.biomeId).toBe('cursed_forest');
    expect(combatDebug.enemyRigCount).toBeGreaterThan(0);

    // Verify 6-turn initiative timeline bar
    await expect(page.getByTestId('timeline-bar')).toBeVisible();
    for (let i = 0; i < 6; i += 1) {
      await expect(page.getByTestId(`timeline-entry-${i}`)).toBeVisible();
    }

    // Verify broad Enemy Intent badges (never exact hidden skill name)
    const intentBadges = page.locator('[data-testid^="enemy-intent-"]');
    const badgeCount = await intentBadges.count();
    expect(badgeCount).toBeGreaterThan(0);
    for (let i = 0; i < badgeCount; i += 1) {
      const badgeText = (await intentBadges.nth(i).innerText()).trim();
      expect(badgeText).toMatch(BROAD_INTENT_REGEX);
    }

    // Wait for player's turn controls to be enabled
    await expect(page.getByTestId('btn-action-guard')).toBeEnabled({ timeout: 8000 });

    // Execute Guard, Focus, and Class Skill 0 cleanly
    await page.getByTestId('btn-action-guard').click();
    await page.waitForTimeout(250);

    await expect(page.getByTestId('btn-action-focus')).toBeEnabled({ timeout: 8000 });
    await page.getByTestId('btn-action-focus').click();
    await page.waitForTimeout(250);

    await expect(page.getByTestId('btn-action-skill-0')).toBeEnabled({ timeout: 8000 });
    const firstEnemyHud = page.locator('[data-testid^="unit-hud-enemy_"]').first();
    if (await firstEnemyHud.isVisible().catch(() => false)) {
      await firstEnemyHud.click({ force: true }).catch(() => {});
    }
    await page.getByTestId('btn-action-skill-0').click();
    await page.waitForTimeout(300);

    await assertNoDiceTerms(page, 'Combat Arena');
    await assertVisibleImagesLoaded(page);

    // Finish combat to reach Loot Modal (or Summary)
    const result = await resolveCombatTurnLoop(page, { maxTurns: 60 });
    expect(['loot', 'map', 'summary']).toContain(result);

    if (result === 'loot') {
      await expect(page.getByTestId('loot-modal')).toBeVisible();
      await expect(page.getByTestId('loot-option-0')).toBeVisible();
      await expect(page.getByTestId('loot-option-1')).toBeVisible();
      await expect(page.getByTestId('loot-option-2')).toBeVisible();
      await page.getByTestId('loot-option-0').click();
      await expect(page.getByTestId('view-map')).toBeVisible();
    }

    errors.assertClean();
  });

  test('Full Solo Run reaches Run Summary and persists earned Soul Shards & Survival Points across reload', async ({
    page,
  }) => {
    test.slow();
    const errors = attachErrorGuards(page);

    await page.goto('/');
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    // Clear prior meta so we can verify exact post-run reward persistence
    await page.evaluate(() => {
      window.localStorage.removeItem('fatebound_meta_v1');
    });
    await page.reload();
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    await page.getByTestId('tab-loadout').click();
    await page.getByTestId('class-card-vanguard').click();
    await page.getByTestId('subrole-card-alchemist').click();
    await page.getByTestId('tab-party').click();
    await page.getByTestId('mode-solo-1').click();
    await page.getByTestId('btn-start-run').click();

    await expect(page.getByTestId('view-map')).toBeVisible();

    // Drive the 12-step run cleanly until Summary appears (either Victory or Defeat)
    for (let guard = 0; guard < 120; guard += 1) {
      if (await page.getByTestId('view-summary').isVisible().catch(() => false)) {
        break;
      }

      if (await page.getByTestId('view-combat').isVisible().catch(() => false)) {
        const outcome = await resolveCombatTurnLoop(page, { maxTurns: 65 });
        if (outcome === 'summary') break;
        if (outcome === 'loot') {
          await page.getByTestId('loot-option-0').click();
        }
        continue;
      }

      if (await page.getByTestId('loot-modal').isVisible().catch(() => false)) {
        await page.getByTestId('loot-option-0').click();
        await page.waitForTimeout(100);
        continue;
      }

      if (await page.getByTestId('event-modal').isVisible().catch(() => false)) {
        const continueBtn = page.getByTestId('btn-event-continue');
        const mitigateBtn = page.getByTestId('btn-event-mitigate-fate');
        if (await continueBtn.isVisible().catch(() => false)) {
          await continueBtn.click();
        } else if (await mitigateBtn.isVisible().catch(() => false)) {
          await mitigateBtn.click();
        } else {
          await page.getByTestId('event-choice-0').click();
        }
        await page.waitForTimeout(100);
        continue;
      }

      if (await page.getByTestId('shop-modal').isVisible().catch(() => false)) {
        await page.getByTestId('btn-shop-leave').click();
        await page.waitForTimeout(100);
        continue;
      }

      if (await page.getByTestId('campfire-modal').isVisible().catch(() => false)) {
        const restBtn = page.getByTestId('btn-camp-rest');
        if ((await restBtn.isVisible().catch(() => false)) && (await restBtn.isEnabled().catch(() => false))) {
          await restBtn.click();
          await page.waitForTimeout(100);
        }
        await page.getByTestId('btn-camp-leave').click();
        await page.waitForTimeout(100);
        continue;
      }

      // On Card Node Map: pick card 2 (Shop/Campfire/Treasure/Event on regular steps, Boss on Boss steps)
      const card2 = page.getByTestId('encounter-card-2');
      if (await card2.isVisible().catch(() => false)) {
        await card2.click();
        await page.waitForTimeout(120);
        continue;
      }

      await page.waitForTimeout(120);
    }

    await expect(page.getByTestId('view-summary')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('summary-result')).toBeVisible();
    await expect(page.getByTestId('summary-earned-shards')).toBeVisible();
    await expect(page.getByTestId('summary-earned-survival')).toBeVisible();

    const earnedShards = extractFirstInt(
      await page.getByTestId('summary-earned-shards').textContent()
    );
    const earnedSurvival = extractFirstInt(
      await page.getByTestId('summary-earned-survival').textContent()
    );
    expect(earnedShards).toBeGreaterThanOrEqual(10);
    expect(earnedSurvival).toBeGreaterThanOrEqual(10);
    await assertNoDiceTerms(page, 'Run Summary');

    // Return to Camp and verify meta rewards persisted to localStorage across reload
    await page.getByTestId('btn-return-camp').click();
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await waitForDebugScene(page, 'camp');

    await page.getByTestId('tab-skill-trees').click();
    expect(extractFirstInt(await page.getByTestId('meta-soul-shards').textContent())).toBe(
      earnedShards
    );
    expect(extractFirstInt(await page.getByTestId('meta-survival-points').textContent())).toBe(
      earnedSurvival
    );

    await page.reload();
    await expect(page.getByTestId('view-camp')).toBeVisible();
    await page.getByTestId('tab-skill-trees').click();

    expect(extractFirstInt(await page.getByTestId('meta-soul-shards').textContent())).toBe(
      earnedShards
    );
    expect(extractFirstInt(await page.getByTestId('meta-survival-points').textContent())).toBe(
      earnedSurvival
    );

    const metaRaw = await page.evaluate(() => window.localStorage.getItem('fatebound_meta_v1'));
    expect(metaRaw).toBeTruthy();
    const meta = JSON.parse(metaRaw!) as MetaProgressionState;
    expect(meta.soulShards).toBe(earnedShards);
    expect(meta.survivalPoints).toBe(earnedSurvival);
    expect(meta.totalRuns).toBeGreaterThanOrEqual(1);

    errors.assertClean();
  });
});
