import { createCozyButton, createCozyPanel } from '../ui/components.js';

/**
 * Developer Debug & Playtest Tools — strictly gated behind `?debug=1` (or localStorage `cozy_debug=1`).
 * Never renders any debug UI during ordinary play.
 * Exposes `window.__DEBUG__` for machine-driven Playwright tests & quick human playtesting.
 */
export function isDebugEnabled(search = '') {
  try {
    const params = new URLSearchParams(search || (typeof window !== 'undefined' ? window.location.search : ''));
    if (params.get('debug') === '1' || params.get('debug') === 'true') return true;
    if (typeof window !== 'undefined' && window.localStorage?.getItem('cozy_debug') === '1') return true;
  } catch {
    // ignore
  }
  return false;
}

export class DebugTools {
  constructor({
    registry,
    events,
    saveManager,
    clock,
    gameState,
    features,
    assets,
    player,
    areaManager,
    dialogue,
    interactions,
    placement,
    activities,
    ui,
    travelToArea,
    equipOutfitById,
    resetToFresh,
    replaceActiveSave = null,
    snapCameraToPlayer = null,
  }) {
    this.ctx = {
      registry,
      events,
      saveManager,
      clock,
      gameState,
      features,
      assets,
      player,
      areaManager,
      dialogue,
      interactions,
      placement,
      activities,
      ui,
      travelToArea,
      equipOutfitById,
      resetToFresh,
      replaceActiveSave,
      snapCameraToPlayer,
    };
    this.logs = [];
    this.panelEl = null;

    // Capture compact ring buffer of game events for debugging
    events.on('*', ({ event, payload }) => {
      if (event === 'clock:tick' || event === 'activity:hud') return;
      this.logs.push({
        t: new Date().toISOString().slice(11, 19),
        event,
        detail: this._summarizePayload(payload),
      });
      if (this.logs.length > 60) this.logs.shift();
    });
  }

  _summarizePayload(p) {
    if (!p || typeof p !== 'object') return '';
    const keys = Object.keys(p).slice(0, 4);
    return keys
      .map((k) => {
        const v = p[k];
        if (v === null || v === undefined) return `${k}=${v}`;
        if (typeof v === 'object') return `${k}=${v.id || v.name || '{…}'}`;
        return `${k}=${v}`;
      })
      .join(' ');
  }

  /**
   * Build the machine-drivable API attached to `window.__DEBUG__` (and used by browser smoke tests).
   */
  createApi() {
    const c = this.ctx;
    return {
      teleport: async (areaId, x = null, z = null, yaw = 0) => {
        const customPos = x !== null && z !== null ? [x, z, yaw] : null;
        if (areaId && areaId !== c.areaManager.currentAreaDef?.id) {
          await c.travelToArea(areaId, { customPos, fade: false });
        } else if (customPos && c.areaManager.currentEnv) {
          const gy = c.areaManager.currentEnv.getGroundHeight(x, z) ?? 0;
          c.player.setPosition(x, gy, z, yaw);
          const distId = c.areaManager.currentEnv.getDistrictAt ? c.areaManager.currentEnv.getDistrictAt(x, z) : areaId;
          c.player.loco.districtId = distId;
          c.gameState.data.player.districtId = distId;
          if (c.ui && typeof c.ui._applyDistrictLabel === 'function') {
            c.ui._applyDistrictLabel(c.areaManager.currentAreaDef, distId);
          }
          if (typeof c.snapCameraToPlayer === 'function') c.snapCameraToPlayer();
        }
        return this.getSnapshot();
      },
      grantItem: (itemId, qty = 1) => {
        c.gameState.addItem(itemId, qty, 'debug');
        return c.gameState.getItemCount(itemId);
      },
      grantPearls: (amount = 100) => c.gameState.addPearls(amount, 'debug'),
      unlockOutfit: (outfitId) => c.gameState.unlockOutfit(outfitId),
      unlockAllOutfits: (enabled = true) => {
        c.gameState.data.player.sandboxUnlockAll = Boolean(enabled);
        c.gameState.touch({ immediate: true });
      },
      setQuest: (questId, action = 'start') => {
        if (action === 'start') return c.gameState.startQuest(questId);
        if (action === 'complete') {
          if (c.gameState.getQuestStatus(questId) === 'available') c.gameState.startQuest(questId);
          // Force objectives satisfied for debug shortcut if needed
          const def = c.registry.getQuest(questId);
          if (def) {
            for (const obj of def.objectives || []) {
              if (obj.type === 'collect') {
                const need = Math.max(0, obj.count - c.gameState.getItemCount(obj.itemId));
                if (need > 0) c.gameState.addItem(obj.itemId, need, 'debug_quest');
              } else if (obj.type === 'flag') {
                c.gameState.setFlag(obj.flag, true);
              } else if (obj.type === 'activity_score') {
                c.gameState.recordActivityScore(obj.activityId, obj.target);
              }
            }
          }
          return c.gameState.completeQuest(questId);
        }
        return false;
      },
      setFlag: (key, value = true) => c.gameState.setFlag(key, value),
      setFriendship: (npcId, points) => {
        c.gameState.getFriendship(npcId);
        c.gameState.data.friendship[npcId].points = Math.max(0, Number(points) || 0);
        c.gameState.touch({ immediate: true });
        return c.gameState.getFriendship(npcId);
      },
      setTime: (day, minutesOfDay) => {
        c.gameState.data.clock.mode = 'cozy';
        if (day !== undefined && day !== null) c.gameState.data.clock.day = Math.max(1, Number(day));
        if (minutesOfDay !== undefined && minutesOfDay !== null) {
          c.gameState.data.clock.minutesOfDay = ((Number(minutesOfDay) % 1440) + 1440) % 1440;
        }
        c.areaManager.applyLighting();
        c.ui.refreshHud();
        c.gameState.touch({ immediate: true });
        return { day: c.clock.day, phase: c.clock.getPhase(), formatted: c.clock.getFormattedTime() };
      },
      setPhase: (phase) => {
        const map = { morning: 9 * 60, day: 13 * 60 + 25, golden: 18 * 60 + 15, starlight: 21 * 60 + 30 };
        const mins = map[phase] ?? map.day;
        return this.createApi().setTime(c.clock.day, mins);
      },
      nextDay: () => {
        c.clock.advanceToNextDay();
        c.gameState.touch({ immediate: true });
        return c.clock.day;
      },
      startActivity: (activityId) => {
        c.events.emit('activity:requestStart', { activityId });
      },
      setFeature: (packId, enabled) => {
        const ok = c.features.setEnabled(packId, enabled);
        c.gameState.touch({ immediate: true });
        return ok;
      },
      listFeatures: () => c.features.listPacks(),
      exportSave: () => c.saveManager.exportJson(c.gameState.data),
      importSave: (jsonText) => {
        const res = c.saveManager.safeImportJson(jsonText);
        if (res.ok) {
          if (typeof c.replaceActiveSave === 'function') {
            c.replaceActiveSave(res.data);
          } else {
            c.gameState.replaceData(res.data);
            c.clock.data = res.data;
            c.features.setSaveData(res.data);
          }
        }
        return res;
      },
      resetSave: () => c.resetToFresh(),
      getLogs: () => this.logs.slice(),
      getSnapshot: () => this.getSnapshot(),
    };
  }

  getSnapshot() {
    const c = this.ctx;
    return {
      areaId: c.areaManager.currentAreaDef?.id || null,
      pos: c.player.root.position.toArray().map((v) => Number(v.toFixed(2))),
      yaw: Number(c.player.yaw.toFixed(2)),
      flying: c.player.isFlying,
      outfit: c.player.currentOutfitId,
      pearls: c.gameState.getPearls(),
      day: c.clock.day,
      phase: c.clock.getPhase(),
      inventory: { ...c.gameState.data.inventory },
      quests: {
        active: Object.keys(c.gameState.data.quests.active),
        completed: [...c.gameState.data.quests.completed],
      },
      features: c.features.listPacks(),
      fallbackMode: Boolean(c.assets.forceProceduralFallback),
      extractedPropsLoaded: c.assets._propIndex.size,
      saveKey: c.saveManager.key,
    };
  }

  /**
   * Mount lightweight floating Dev pill + collapsible drawer ONLY when debug mode is enabled.
   */
  mountOverlay() {
    const c = this.ctx;
    const api = this.createApi();

    const pill = document.createElement('button');
    pill.id = 'debugToggleBtn';
    pill.type = 'button';
    pill.className = 'pill debug-pill';
    pill.textContent = '🛠️ Dev';
    pill.title = 'Toggle Developer Playtest Drawer (?debug=1)';

    const drawer = document.createElement('aside');
    drawer.id = 'debugDrawer';
    drawer.className = 'debug-drawer';
    drawer.hidden = true;

    const renderDrawer = () => {
      drawer.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'debug-head';
      head.innerHTML = `<strong>🛠️ Cozy Dev Tools</strong><span class="mini-badge">save: ${c.saveManager.key}</span>`;
      const close = createCozyButton({ label: '✕', onClick: () => (drawer.hidden = true) });
      head.append(close);
      drawer.append(head);

      // 1. Area Teleports
      const areaBtns = c.registry.getAllAreas().map((a) =>
        createCozyButton({
          label: a.name,
          icon: a.icon,
          onClick: async () => {
            await api.teleport(a.id);
            renderDrawer();
          },
        }),
      );
      drawer.append(createCozyPanel({ title: 'Teleport Area', actions: areaBtns }));

      // 2. Quick Grants & Time
      const grantBtns = [
        createCozyButton({ label: '+100 Pearls', icon: '⭐', variant: 'primary', onClick: () => { api.grantPearls(100); renderDrawer(); } }),
        createCozyButton({ label: '+3 Cloudberries', icon: '🍓', onClick: () => { api.grantItem('cloudberry', 3); renderDrawer(); } }),
        createCozyButton({ label: '+3 Seashells', icon: '🐚', onClick: () => { api.grantItem('seashell', 3); renderDrawer(); } }),
        createCozyButton({ label: 'Unlock All Outfits', icon: '👗', variant: 'mint', onClick: () => { api.unlockAllOutfits(true); renderDrawer(); } }),
      ];
      drawer.append(createCozyPanel({ title: 'Grants', actions: grantBtns }));

      const timeBtns = ['morning', 'day', 'golden', 'starlight'].map((ph) =>
        createCozyButton({ label: ph, onClick: () => { api.setPhase(ph); renderDrawer(); } }),
      );
      timeBtns.push(createCozyButton({ label: 'Next Day', icon: '☀️', onClick: () => { api.nextDay(); renderDrawer(); } }));
      drawer.append(createCozyPanel({ title: 'Time & Day', actions: timeBtns }));

      // 3. Feature Pack Toggles
      const featBtns = c.features.listPacks().map((f) =>
        createCozyButton({
          label: `${f.name}: ${f.enabled ? 'ON' : 'OFF'}`,
          variant: f.enabled ? 'mint' : 'default',
          onClick: () => {
            api.setFeature(f.id, !f.enabled);
            c.ui.notify(`Feature '${f.id}' set to ${!f.enabled ? 'ON' : 'OFF'} (reload to apply cleanly).`, 3.2);
            renderDrawer();
          },
        }),
      );
      if (featBtns.length) {
        drawer.append(createCozyPanel({ title: 'Feature Packs', actions: featBtns }));
      }

      // 4. Recent Logs
      const logBox = document.createElement('pre');
      logBox.className = 'debug-logs';
      logBox.textContent =
        this.logs
          .slice(-10)
          .reverse()
          .map((l) => `[${l.t}] ${l.event} ${l.detail}`)
          .join('\n') || '(no events yet)';
      drawer.append(createCozyPanel({ title: 'Event Log', bodyEl: logBox }));
    };

    pill.addEventListener('click', () => {
      drawer.hidden = !drawer.hidden;
      if (!drawer.hidden) renderDrawer();
    });

    const viewport = document.getElementById('gameViewport');
    if (viewport) {
      viewport.append(pill, drawer);
    }
    this.panelEl = drawer;
  }
}
