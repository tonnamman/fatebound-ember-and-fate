import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { BiomeId, CombatUnit } from '../../shared/types.js';
import {
  CAMP_HOTSPOT_IDS,
  type CampHotspotId,
  CampfireSceneController,
} from './campfireScene.js';
import { computeEquipmentSignature } from './characterRig.js';
import { CombatSceneController } from './combatScene.js';

export interface ThreeViewportProps {
  scene: 'camp' | 'combat';
  biomeId?: BiomeId;
  heroes: CombatUnit[];
  enemies?: CombatUnit[];
  activeUnitId?: string;
  lastSkillTrigger?: {
    seq: number;
    actorId: string;
    targetId?: string;
    kind: 'physical' | 'magic' | 'heal' | 'guard';
  };
  onHotspotClick?: (hotspot: 'expedition' | 'loadout' | 'blacksmith' | 'skill_trees') => void;
  onUnitClick?: (unitId: string) => void;
  testId?: string;
}

export interface FateboundDebugSnapshot {
  activeScene: 'camp' | 'combat';
  biomeId: BiomeId | null;
  cameraAzimuth: number;
  cameraPolar: number;
  cameraZoom: number;
  isSkillZoomActive: boolean;
  equipmentSwapCount: number;
  heroRigs: Array<{
    heroId: string;
    weaponKey: string;
    helmetKey: string;
    cloakKey: string;
  }>;
  enemyRigCount: number;
  hotspots: string[];
}

declare global {
  interface Window {
    __FATEBOUND_DEBUG__?: FateboundDebugSnapshot;
  }
}

const HOTSPOT_META: Record<
  CampHotspotId,
  { icon: string; label: string; fallbackX: string; fallbackY: string }
> = {
  expedition: { icon: '🚩', label: 'Expedition', fallbackX: '24%', fallbackY: '32%' },
  loadout: { icon: '⚔', label: 'Loadout', fallbackX: '76%', fallbackY: '32%' },
  blacksmith: { icon: '⚒', label: 'Forge', fallbackX: '76%', fallbackY: '68%' },
  skill_trees: { icon: '✦', label: 'Skill Trees', fallbackX: '24%', fallbackY: '68%' },
};

export const ThreeViewport: React.FC<ThreeViewportProps> = ({
  scene,
  biomeId = 'cursed_forest',
  heroes,
  enemies = [],
  activeUnitId,
  lastSkillTrigger,
  onHotspotClick,
  onUnitClick,
  testId,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hotspotBtnRefs = useRef<Record<CampHotspotId, HTMLButtonElement | null>>({
    expedition: null,
    loadout: null,
    blacksmith: null,
    skill_trees: null,
  });

  const [webglFailed, setWebglFailed] = useState(false);

  // Latest props in refs for animation loop & event handlers
  const propsRef = useRef({
    scene,
    biomeId,
    heroes,
    enemies,
    activeUnitId,
    lastSkillTrigger,
    onHotspotClick,
    onUnitClick,
  });
  propsRef.current = {
    scene,
    biomeId,
    heroes,
    enemies,
    activeUnitId,
    lastSkillTrigger,
    onHotspotClick,
    onUnitClick,
  };

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const campCtrlRef = useRef<CampfireSceneController | null>(null);
  const combatCtrlRef = useRef<CombatSceneController | null>(null);

  const equipmentSwapCountRef = useRef(0);
  const prevHeroSignaturesRef = useRef<Map<string, string>>(new Map());
  const prevCampSwapRef = useRef(0);
  const prevCombatSwapRef = useRef(0);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    lastX: number;
    lastY: number;
    totalMove: number;
  }>({
    active: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
    totalMove: 0,
  });

  const publishDebugSnapshot = () => {
    const { scene: curScene, biomeId: curBiome, heroes: curHeroes, enemies: curEnemies } =
      propsRef.current;
    const campCtrl = campCtrlRef.current;
    const combatCtrl = combatCtrlRef.current;

    let heroRigs: FateboundDebugSnapshot['heroRigs'] = [];
    if (curScene === 'camp' && campCtrl) {
      heroRigs = campCtrl.getHeroEquipmentSnapshots(curHeroes);
    } else if (curScene === 'combat' && combatCtrl) {
      heroRigs = combatCtrl.getHeroEquipmentSnapshots(curHeroes);
    } else {
      heroRigs = curHeroes.map((h) => ({
        heroId: h.id,
        weaponKey: h.equipment.weapon?.visualKey ?? 'none',
        helmetKey: h.equipment.helmet?.visualKey ?? 'none',
        cloakKey: h.equipment.cloak?.visualKey ?? 'none',
      }));
    }

    window.__FATEBOUND_DEBUG__ = {
      activeScene: curScene,
      biomeId: curScene === 'combat' ? curBiome : null,
      cameraAzimuth: campCtrl ? Number(campCtrl.azimuth.toFixed(4)) : 0,
      cameraPolar: campCtrl ? Number(campCtrl.polar.toFixed(4)) : 0,
      cameraZoom: campCtrl ? Number(campCtrl.zoom.toFixed(4)) : 0,
      isSkillZoomActive: curScene === 'combat' && combatCtrl ? combatCtrl.isSkillZoomActive : false,
      equipmentSwapCount: equipmentSwapCountRef.current,
      heroRigs,
      enemyRigCount:
        curScene === 'combat'
          ? combatCtrl
            ? combatCtrl.getEnemyRigCount()
            : curEnemies.length
          : 0,
      hotspots: curScene === 'camp' ? [...CAMP_HOTSPOT_IDS] : [],
    };
  };

  // Initialize WebGL renderer, controllers, resize observer, and RAF loop
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || 960));
    const height = Math.max(1, Math.floor(rect.height || 540));
    const aspect = width / height;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      rendererRef.current = renderer;
      setWebglFailed(false);
    } catch {
      rendererRef.current = null;
      setWebglFailed(true);
      publishDebugSnapshot();
      return;
    }

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);

    const campCtrl = new CampfireSceneController(aspect);
    const combatCtrl = new CombatSceneController(propsRef.current.biomeId, aspect);
    campCtrlRef.current = campCtrl;
    combatCtrlRef.current = combatCtrl;

    // Initial sync
    campCtrl.syncHeroes(propsRef.current.heroes);
    combatCtrl.syncUnits(propsRef.current.heroes, propsRef.current.enemies);
    prevCampSwapRef.current = campCtrl.equipmentSwapCount;
    prevCombatSwapRef.current = combatCtrl.equipmentSwapCount;
    publishDebugSnapshot();

    const resize = () => {
      const r = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      renderer?.setSize(w, h, false);
      campCtrl.resize(w, h);
      combatCtrl.resize(w, h);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', resize);
    }

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const updateHotspotOverlays = (w: number, h: number) => {
      if (propsRef.current.scene !== 'camp') return;
      const projected = campCtrl.projectHotspots(w, h);
      for (const p of projected) {
        const btn = hotspotBtnRefs.current[p.id];
        if (!btn) continue;
        if (!p.visible) {
          btn.style.opacity = '0';
          btn.style.pointerEvents = 'none';
        } else {
          const clampedX = Math.max(48, Math.min(w - 48, p.x));
          const clampedY = Math.max(24, Math.min(h - 24, p.y));
          btn.style.opacity = '1';
          btn.style.pointerEvents = 'auto';
          btn.style.left = `${clampedX}px`;
          btn.style.top = `${clampedY}px`;
        }
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      const {
        scene: curScene,
        heroes: curHeroes,
        enemies: curEnemies,
        activeUnitId: curActiveId,
      } = propsRef.current;

      const r = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width || 960));
      const h = Math.max(1, Math.floor(r.height || 540));

      if (curScene === 'camp') {
        campCtrl.update(dt, elapsed, curHeroes);
        renderer?.render(campCtrl.scene, campCtrl.camera);
        updateHotspotOverlays(w, h);
      } else {
        combatCtrl.update(dt, elapsed, curHeroes, curEnemies, curActiveId);
        renderer?.render(combatCtrl.scene, combatCtrl.camera);
      }

      publishDebugSnapshot();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', resize);
      }
      campCtrl.dispose();
      combatCtrl.dispose();
      renderer?.dispose();
      campCtrlRef.current = null;
      combatCtrlRef.current = null;
      rendererRef.current = null;
    };
  }, []);

  // Non-passive wheel listener so zooming never scrolls the page
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheelNative = (e: WheelEvent) => {
      if (propsRef.current.scene !== 'camp') return;
      e.preventDefault();
      const campCtrl = campCtrlRef.current;
      if (campCtrl) {
        campCtrl.zoomBy(e.deltaY);
        publishDebugSnapshot();
      }
    };

    container.addEventListener('wheel', onWheelNative, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheelNative);
    };
  }, []);

  // Sync scene, biome, heroes, enemies, and Modular Equipment swaps reactively
  useEffect(() => {
    const campCtrl = campCtrlRef.current;
    const combatCtrl = combatCtrlRef.current;

    if (combatCtrl && scene === 'combat') {
      combatCtrl.setBiome(biomeId);
    }

    if (campCtrl) {
      campCtrl.syncHeroes(heroes);
      const delta = campCtrl.equipmentSwapCount - prevCampSwapRef.current;
      if (delta > 0) {
        equipmentSwapCountRef.current += delta;
        prevCampSwapRef.current = campCtrl.equipmentSwapCount;
      }
    }

    if (combatCtrl) {
      combatCtrl.syncUnits(heroes, enemies);
      const delta = combatCtrl.equipmentSwapCount - prevCombatSwapRef.current;
      if (delta > 0) {
        equipmentSwapCountRef.current += delta;
        prevCombatSwapRef.current = combatCtrl.equipmentSwapCount;
      }
    }

    // Also track fallback swap counts if WebGL failed
    if (!campCtrl && !combatCtrl) {
      for (const h of heroes) {
        const sig = `${h.classId ?? 'vanguard'}|${computeEquipmentSignature(h.equipment)}`;
        const prev = prevHeroSignaturesRef.current.get(h.id);
        if (prev !== undefined && prev !== sig) {
          equipmentSwapCountRef.current += 1;
        }
        prevHeroSignaturesRef.current.set(h.id, sig);
      }
    } else {
      for (const h of heroes) {
        const sig = `${h.classId ?? 'vanguard'}|${computeEquipmentSignature(h.equipment)}`;
        prevHeroSignaturesRef.current.set(h.id, sig);
      }
    }

    publishDebugSnapshot();
  }, [scene, biomeId, heroes, enemies]);

  // Trigger Dynamic Skill Zoom when lastSkillTrigger.seq increments
  useEffect(() => {
    if (scene !== 'combat' || !lastSkillTrigger) return;
    const combatCtrl = combatCtrlRef.current;
    if (combatCtrl) {
      combatCtrl.triggerSkill(lastSkillTrigger);
      publishDebugSnapshot();
    }
  }, [scene, lastSkillTrigger?.seq]);

  const toNdc = (clientX: number, clientY: number): [number, number] => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const x = ((clientX - rect.left) / w) * 2 - 1;
    const y = -((clientY - rect.top) / h) * 2 + 1;
    return [x, y];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
      totalMove: 0,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failure in synthetic tests
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (drag.active && propsRef.current.scene === 'camp') {
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      drag.totalMove += Math.hypot(dx, dy);

      const campCtrl = campCtrlRef.current;
      if (campCtrl) {
        campCtrl.orbitBy(dx, dy);
        publishDebugSnapshot();
      }
      return;
    }

    if (propsRef.current.scene === 'camp' && campCtrlRef.current) {
      const [ndcX, ndcY] = toNdc(e.clientX, e.clientY);
      const hovered = campCtrlRef.current.handlePointerMove(ndcX, ndcY);
      e.currentTarget.style.cursor = hovered ? 'pointer' : 'grab';
    } else if (propsRef.current.scene === 'combat' && combatCtrlRef.current) {
      const [ndcX, ndcY] = toNdc(e.clientX, e.clientY);
      const hitUnit = combatCtrlRef.current.handleClick(ndcX, ndcY);
      e.currentTarget.style.cursor = hitUnit ? 'pointer' : 'default';
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    const wasClick = drag.totalMove < 6;
    drag.active = false;
    drag.pointerId = null;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (!wasClick) return;
    const [ndcX, ndcY] = toNdc(e.clientX, e.clientY);

    if (propsRef.current.scene === 'camp' && campCtrlRef.current) {
      const hotspot = campCtrlRef.current.handleClick(ndcX, ndcY);
      if (hotspot) {
        propsRef.current.onHotspotClick?.(hotspot);
      }
    } else if (propsRef.current.scene === 'combat' && combatCtrlRef.current) {
      const unitId = combatCtrlRef.current.handleClick(ndcX, ndcY);
      if (unitId) {
        propsRef.current.onUnitClick?.(unitId);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: '280px',
        overflow: 'hidden',
        borderRadius: '12px',
        background: 'radial-gradient(circle at 50% 45%, #1d2244 0%, #0d1021 100%)',
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragStateRef.current.active = false;
        }}
        style={{
          display: webglFailed ? 'none' : 'block',
          width: '100%',
          height: '100%',
        }}
      />

      {webglFailed && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#e5d4b0',
            background: 'radial-gradient(circle at 50% 50%, #261b2e 0%, #101426 100%)',
            padding: '16px',
            textAlign: 'center',
            gap: '8px',
          }}
        >
          <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#ffb86c' }}>
            {scene === 'camp' ? 'Campfire Sanctuary (2D Fallback)' : `Combat Arena: ${biomeId}`}
          </div>
          <div style={{ fontSize: '0.85rem', opacity: 0.8 }}>
            WebGL 3D context unavailable — interactive controls remain active.
          </div>
        </div>
      )}

      {scene === 'camp' &&
        CAMP_HOTSPOT_IDS.map((id) => {
          const meta = HOTSPOT_META[id];
          return (
            <button
              key={id}
              type="button"
              ref={(el) => {
                hotspotBtnRefs.current[id] = el;
              }}
              data-testid={`hotspot-${id}`}
              onClick={(e) => {
                e.stopPropagation();
                onHotspotClick?.(id);
              }}
              style={{
                position: 'absolute',
                left: meta.fallbackX,
                top: meta.fallbackY,
                transform: 'translate(-50%, -50%)',
                padding: '5px 10px',
                borderRadius: '999px',
                border: '1px solid rgba(255, 184, 108, 0.75)',
                background: 'rgba(15, 18, 36, 0.86)',
                color: '#ffdfae',
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.02em',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: '0 2px 10px rgba(0, 0, 0, 0.55), 0 0 8px rgba(255, 158, 68, 0.25)',
                whiteSpace: 'nowrap',
                zIndex: 5,
              }}
            >
              <span aria-hidden="true">{meta.icon}</span>
              <span>{meta.label}</span>
            </button>
          );
        })}
    </div>
  );
};

export default ThreeViewport;
