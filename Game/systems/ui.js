import { getOutfitPearlPrice } from '../content/items.js';
import { createCozyItemCard, renderFlexibleActivityHud } from '../ui/components.js';

/**
 * Shared Cozy UI Controller — manages HUD pills, Context Interaction prompt,
 * Branching Dialogue modal, Quest Journal, Bag/Inventory (with Place hook),
 * Wardrobe (with Pearl unlocks & live swap), Island Map, Placement bar,
 * Activity HUD, and Save/Settings popover.
 */
export class GameUI {
  constructor({ registry, gameState, clock, events, dialogue, sound, placement, features = null, callbacks }) {
    this.registry = registry;
    this.state = gameState;
    this.clock = clock;
    this.events = events;
    this.dialogue = dialogue;
    this.sound = sound;
    this.placement = placement;
    this.features = features;
    this.callbacks = callbacks;

    this.cinnamorollOutfits = [];
    this.activeModal = null;
    this._toastTimer = 0;

    // Cache DOM refs
    this.els = {
      locationIcon: document.getElementById('locationIcon'),
      locationName: document.getElementById('locationName'),
      clockText: document.getElementById('clockText'),
      locationPill: document.getElementById('locationPill'),
      pearlsCount: document.getElementById('pearlsCount'),
      activeOutfitLabel: document.getElementById('activeOutfitLabel'),
      outfitChip: document.getElementById('outfitChip'),
      btnMute: document.getElementById('btnMute'),
      btnTimeCycle: document.getElementById('btnTimeCycle'),
      btnSettings: document.getElementById('btnSettings'),

      interactPrompt: document.getElementById('interactPrompt'),
      interactIcon: document.getElementById('interactIcon'),
      interactLabel: document.getElementById('interactLabel'),

      placementBar: document.getElementById('placementBar'),
      placementLabel: document.getElementById('placementLabel'),
      btnPlaceRotate: document.getElementById('btnPlaceRotate'),
      btnPlaceConfirm: document.getElementById('btnPlaceConfirm'),
      btnPlaceCancel: document.getElementById('btnPlaceCancel'),

      activityHud: document.getElementById('activityHud'),
      activityTitle: document.getElementById('activityTitle'),
      btnActivityCancel: document.getElementById('btnActivityCancel'),

      speechBubble: document.getElementById('speechBubble'),
      speechText: document.getElementById('speechText'),

      dialogueBox: document.getElementById('dialogueBox'),
      dialogueSpeaker: document.getElementById('dialogueSpeaker'),
      dialogueRole: document.getElementById('dialogueRole'),
      dialogueHearts: document.getElementById('dialogueHearts'),
      dialogueText: document.getElementById('dialogueText'),
      dialogueChoices: document.getElementById('dialogueChoices'),

      btnMap: document.getElementById('btnMap'),
      btnQuests: document.getElementById('btnQuests'),
      questBadge: document.getElementById('questBadge'),
      btnBag: document.getElementById('btnBag'),
      btnOutfits: document.getElementById('btnOutfits'),
      btnFly: document.getElementById('btnFly'),
      flyLabel: document.getElementById('flyLabel'),

      modalBackdrop: document.getElementById('modalBackdrop'),
      modalTitle: document.getElementById('modalTitle'),
      modalSubtitle: document.getElementById('modalSubtitle'),
      modalBody: document.getElementById('modalBody'),
      btnCloseModal: document.getElementById('btnCloseModal'),

      fadeOverlay: document.getElementById('fadeOverlay'),
      loadingOverlay: document.getElementById('loadingOverlay'),
      loadingSub: document.getElementById('loadingSub'),
    };

    this._bindButtons();
    this._bindEvents();
    this.refreshHud();
  }

  setOutfitsCatalog(outfits) {
    this.cinnamorollOutfits = outfits || [];
    this.refreshHud();
  }

  setLoading(visible, text = '') {
    this.els.loadingOverlay.hidden = !visible;
    if (text) this.els.loadingSub.textContent = text;
  }

  async withFade(fn) {
    this.els.fadeOverlay.classList.add('active');
    await new Promise((r) => setTimeout(r, 220));
    try {
      await fn();
    } finally {
      await new Promise((r) => setTimeout(r, 80));
      this.els.fadeOverlay.classList.remove('active');
    }
  }

  isBlockingInput() {
    return this.activeModal !== null || this.dialogue.isOpen();
  }

  notify(text, duration = 3.4) {
    this.els.speechText.textContent = text;
    this.els.speechBubble.hidden = false;
    this._toastTimer = duration;
  }

  update(dt) {
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) {
        this.els.speechBubble.hidden = true;
      }
    }
  }

  _bindButtons() {
    this.els.locationPill.addEventListener('click', () => this.openModal('map'));
    this.els.outfitChip.addEventListener('click', () => this.openModal('outfits'));
    this.els.btnMap.addEventListener('click', () => this.openModal('map'));
    this.els.btnQuests.addEventListener('click', () => this.openModal('quests'));
    this.els.btnBag.addEventListener('click', () => this.openModal('bag'));
    this.els.btnOutfits.addEventListener('click', () => this.openModal('outfits'));
    // Contextual Jump / Glide / Land button: triggers immediately on pointerdown with independent pointer capture
    this._jumpPointerId = null;
    this.els.btnFly.addEventListener('pointerdown', (e) => {
      if (this.els.btnFly.disabled || this.isBlockingInput()) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      this._jumpPointerId = e.pointerId;
      try {
        this.els.btnFly.setPointerCapture(e.pointerId);
      } catch {
        // synthetic events in tests may not support capture
      }
      if (this.callbacks.onJumpPointerDown) this.callbacks.onJumpPointerDown(e);
      else if (this.callbacks.onToggleFly) this.callbacks.onToggleFly();
    });
    const endJumpPointer = (e) => {
      if (this._jumpPointerId !== null && e.pointerId !== undefined && e.pointerId !== this._jumpPointerId) return;
      this._jumpPointerId = null;
      if (this.callbacks.onJumpPointerUp) this.callbacks.onJumpPointerUp(e);
    };
    this.els.btnFly.addEventListener('pointerup', endJumpPointer);
    this.els.btnFly.addEventListener('pointercancel', endJumpPointer);
    this.els.btnFly.addEventListener('lostpointercapture', () => {
      if (this._jumpPointerId !== null) {
        this._jumpPointerId = null;
        if (this.callbacks.onJumpPointerUp) this.callbacks.onJumpPointerUp();
      }
    });

    this.els.interactPrompt.addEventListener('click', () => this.callbacks.onInteract());
    this.els.btnPlaceRotate.addEventListener('click', () => this.placement.rotate(Math.PI / 4));
    this.els.btnPlaceConfirm.addEventListener('click', () => this.callbacks.onConfirmPlace());
    this.els.btnPlaceCancel.addEventListener('click', () => this.placement.cancel());
    this.els.btnActivityCancel.addEventListener('click', () => this.callbacks.onCancelActivity());

    this.els.btnMute.addEventListener('click', () => {
      const next = !this.state.data.settings.muted;
      this.state.data.settings.muted = next;
      this.sound.setMuted(next);
      this.state.touch();
      this.refreshHud();
    });
    this.els.btnTimeCycle.addEventListener('click', () => {
      const phase = this.clock.cycleTimePhase();
      this.state.touch();
      const labels = { morning: 'Morning Breeze', day: 'Sunny Day', golden: 'Golden Hour', starlight: 'Starlight Evening' };
      this.notify(`🕰️ Time shifted to ${labels[phase] || phase}!`, 2.2);
      this.refreshHud();
    });
    this.els.btnSettings.addEventListener('click', () => this.openModal('settings'));

    this.els.btnCloseModal.addEventListener('click', () => this.closeModal());
    this.els.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.els.modalBackdrop) this.closeModal();
    });
  }

  _bindEvents() {
    this.events.on('state:changed', () => {
      this.refreshHud();
      if (this.activeModal) this._renderModal(this.activeModal);
    });
    this.events.on('clock:tick', () => this.refreshHud());
    this.events.on('area:loaded', ({ def, districtId }) => {
      this._applyDistrictLabel(def, districtId);
      const canJump = def.allowJump !== false && def.allowFly !== false;
      this.els.btnFly.disabled = !canJump;
      this.els.btnFly.style.opacity = canJump ? '1' : '0.45';
      this.refreshHud();
    });
    this.events.on('player:districtEntered', ({ to }) => {
      const curArea = this.registry.getArea(this.state.data.player.areaId);
      if (curArea) {
        this._applyDistrictLabel(curArea, to);
      }
    });
    this.events.on('interaction:changed', ({ target }) => {
      if (!target || this.placement.isPlacing()) {
        this.els.interactPrompt.hidden = true;
        return;
      }
      this.els.interactIcon.textContent = target.icon || '✨';
      this.els.interactLabel.textContent = target.label;
      this.els.interactPrompt.hidden = false;
    });
    this.events.on('placement:started', ({ itemDef }) => {
      this.els.interactPrompt.hidden = true;
      this.els.placementLabel.textContent = `Placing ${itemDef.icon || '✨'} ${itemDef.name}`;
      this.els.placementBar.hidden = false;
    });
    this.events.on('placement:ended', () => {
      this.els.placementBar.hidden = true;
    });
    this.events.on('dialogue:opened', (vm) => this._renderDialogue(vm));
    this.events.on('dialogue:updated', (vm) => this._renderDialogue(vm));
    this.events.on('dialogue:closed', () => {
      this.els.dialogueBox.hidden = true;
    });
    this.events.on('quest:started', ({ def }) => {
      this.sound.playPickup(3);
      this.notify(`📓 New Quest: ${def.title}!`, 3.4);
    });
    this.events.on('quest:completed', ({ def }) => {
      this.sound.playQuestFanfare();
      this.notify(`🎉 Quest Complete: ${def.title}!`, 3.8);
    });
    this.events.on('activity:started', ({ title, hud }) => {
      this.els.activityTitle.textContent = title;
      if (hud) {
        renderFlexibleActivityHud(this.els.activityHud, hud);
      }
      this.els.activityHud.hidden = false;
    });
    this.events.on('activity:hud', (hud) => {
      renderFlexibleActivityHud(this.els.activityHud, hud);
    });
    this.events.on('activity:finished', ({ message }) => {
      this.els.activityHud.hidden = true;
      this.notify(`⭐ ${message}`, 4.5);
    });
    this.events.on('activity:cancelled', () => {
      this.els.activityHud.hidden = true;
    });
  }

  _applyDistrictLabel(areaDef, districtId) {
    const dist = areaDef?.districts?.[districtId];
    if (dist) {
      this.els.locationIcon.textContent = dist.icon || areaDef.icon || '🗺️';
      this.els.locationName.textContent = dist.name || areaDef.name;
    } else if (areaDef) {
      this.els.locationIcon.textContent = areaDef.icon || '🗺️';
      this.els.locationName.textContent = areaDef.name;
    }
  }

  setFlyButtonState(modeOrFlying) {
    let mode = modeOrFlying;
    if (typeof modeOrFlying === 'boolean') {
      mode = modeOrFlying ? 'HOVERING' : 'GROUNDED';
    }
    const isHovering = mode === 'HOVERING';
    const isGliding = mode === 'GLIDING';
    const isAirborne = mode === 'RISING' || mode === 'FALLING' || isGliding;
    this.els.btnFly.classList.toggle('active', isHovering || isGliding);
    this.els.flyLabel.textContent = isHovering ? 'Land' : isAirborne ? 'Glide' : 'Jump';
  }

  refreshHud() {
    this.els.clockText.textContent = this.clock.getFormattedTime();
    this.els.pearlsCount.textContent = String(this.state.getPearls());
    this.els.btnMute.textContent = this.state.data.settings.muted ? '🔇' : '🔊';

    const eqId = this.state.data.player.outfitId || 'default';
    const found = this.cinnamorollOutfits.find((o) => o.id === eqId);
    this.els.activeOutfitLabel.textContent = eqId === 'default' ? 'Little Sailor' : found ? found.label : eqId;

    // Quest notification badge (count active + ready quests)
    const quests = this.registry.getAllQuests();
    const readyCount = quests.filter((q) => this.state.getQuestStatus(q.id) === 'ready').length;
    const activeCount = quests.filter((q) => this.state.getQuestStatus(q.id) === 'active').length;
    const badgeNum = readyCount || activeCount;
    if (badgeNum > 0) {
      this.els.questBadge.hidden = false;
      this.els.questBadge.textContent = readyCount > 0 ? '!' : String(activeCount);
      this.els.questBadge.classList.toggle('ready', readyCount > 0);
    } else {
      this.els.questBadge.hidden = true;
    }
  }

  _renderDialogue(vm) {
    if (!vm) return;
    this.sound.playDialogueBlip();
    this.els.dialogueSpeaker.textContent = vm.speaker;
    this.els.dialogueRole.textContent = vm.role;
    const hearts = '♥'.repeat(vm.friendshipLevel) + '♡'.repeat(Math.max(0, 5 - vm.friendshipLevel));
    this.els.dialogueHearts.textContent = `Lv.${vm.friendshipLevel} ${hearts}`;
    this.els.dialogueText.textContent = vm.text;

    this.els.dialogueChoices.innerHTML = '';
    vm.choices.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `choice-btn${ch.accent === 'primary' ? ' primary' : ch.accent === 'gift' ? ' gift' : ''}`;
      btn.textContent = ch.label;
      btn.addEventListener('click', () => {
        this.dialogue.choose(idx);
      });
      this.els.dialogueChoices.append(btn);
    });
    this.els.dialogueBox.hidden = false;
  }

  openModal(kind) {
    if (this.dialogue.isOpen()) this.dialogue.close();
    if (this.placement.isPlacing()) this.placement.cancel();
    this.activeModal = kind;
    this._renderModal(kind);
    this.els.modalBackdrop.hidden = false;
  }

  closeModal() {
    this.activeModal = null;
    this.els.modalBackdrop.hidden = true;
  }

  _renderModal(kind) {
    const body = this.els.modalBody;
    body.innerHTML = '';

    if (kind === 'quests') {
      this.els.modalTitle.textContent = 'Island Quests & Friends';
      this.els.modalSubtitle.textContent = 'Hang out, forage, decorate, and earn Pearls & outfits!';

      const quests = this.registry.getAllQuests();
      const qList = document.createElement('div');
      qList.className = 'stack-list';

      quests.forEach((q) => {
        const st = this.state.getQuestStatus(q.id);
        const npc = this.registry.getNpc(q.giverNpcId);
        const card = document.createElement('div');
        card.className = `quest-card status-${st}`;

        const badgeLabel =
          st === 'completed' ? '✓ Done' : st === 'ready' ? '✨ Turn in!' : st === 'active' ? 'In Progress' : 'Available';

        const objLines = (q.objectives || [])
          .map((obj) => {
            const p = this.state.getObjectiveProgress(q.id, obj);
            return `<div class="quest-obj">${p.done ? '✅' : '▫️'} ${obj.label} (${p.current}/${p.target})</div>`;
          })
          .join('');

        card.innerHTML = `
          <div class="quest-head">
            <strong>${q.title}</strong>
            <span class="mini-badge ${st}">${badgeLabel}</span>
          </div>
          <p class="quest-summary">${q.summary}</p>
          ${st !== 'completed' ? objLines : ''}
          <div class="quest-meta">
            <span>From: <strong>${npc ? npc.name : q.giverNpcId}</strong></span>
            <span>Reward: ⭐ ${q.rewards?.pearls || 0} Pearls${q.rewards?.outfits?.length ? ' + 👗 Outfit' : ''}</span>
          </div>
        `;
        qList.append(card);
      });

      // Friendship roster
      const fTitle = document.createElement('h3');
      fTitle.className = 'section-heading';
      fTitle.textContent = 'Island Friends';
      const fGrid = document.createElement('div');
      fGrid.className = 'friend-grid';

      this.registry.getAllNpcs().forEach((npc) => {
        const f = this.state.getFriendship(npc.id);
        const area = this.registry.getArea(npc.areaId);
        const dist = area?.districts?.[npc.districtId];
        const locLabel = dist ? `${dist.icon} ${dist.name}` : area ? `${area.icon} ${area.name}` : npc.areaId;
        const card = document.createElement('div');
        card.className = 'friend-card';
        card.innerHTML = `
          <strong>${npc.name}</strong>
          <span class="friend-hearts">Lv.${f.level} ${'♥'.repeat(f.level)}${'♡'.repeat(5 - f.level)}</span>
          <span class="friend-loc">${locLabel}</span>
        `;
        fGrid.append(card);
      });

      body.append(qList, fTitle, fGrid);
      return;
    }

    if (kind === 'bag') {
      this.els.modalTitle.textContent = "Cinnamoroll's Bag";
      this.els.modalSubtitle.textContent = 'Foraged treasures, treats for gifting, & placeable decorations';

      const entries = this.state.getInventoryEntries();
      if (!entries.length) {
        body.innerHTML = `<div class="empty-msg">Your bag is cozy and empty! Walk around Cloudberry Cove or Starlight Beach to forage Cloudberries & Seashells.</div>`;
        return;
      }

      const grid = document.createElement('div');
      grid.className = 'item-grid';
      entries.forEach(({ id, count, def }) => {
        const card = createCozyItemCard({
          icon: def.icon || '✨',
          name: def.name,
          count,
          description: def.description || '',
          action: def.placeable
            ? {
                label: 'Place Here',
                icon: '🏡',
                variant: 'mint',
                onClick: () => {
                  this.closeModal();
                  this.callbacks.onStartPlace(id, def);
                },
              }
            : null,
          tag: !def.placeable && def.giftable ? '🎁 Giftable' : '',
        });
        grid.append(card);
      });
      body.append(grid);
      return;
    }

    if (kind === 'outfits') {
      this.els.modalTitle.textContent = "Cinnamoroll's Wardrobe";
      this.els.modalSubtitle.textContent = `${this.cinnamorollOutfits.length} official outfits · ⭐ ${this.state.getPearls()} Pearls available`;

      const toolbar = document.createElement('div');
      toolbar.className = 'wardrobe-toolbar-inner';

      const search = document.createElement('input');
      search.type = 'search';
      search.className = 'wardrobe-search';
      search.placeholder = 'Search outfits (Fairy, Lion, Tea, Spooky, Cocoa, Royal)…';

      const emoteRow = document.createElement('div');
      emoteRow.className = 'emote-row';
      ['EmoteA', 'EmoteB', 'EmoteC', 'EmoteD', 'EmoteE'].forEach((em, i) => {
        const icons = ['😊 A', '😄 B', '✨ C', '😮 D', '😌 E'];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `emote-chip${this.state.data.player.emote === em ? ' active' : ''}`;
        chip.textContent = icons[i];
        chip.addEventListener('click', () => {
          this.callbacks.onSetEmote(em);
          emoteRow.querySelectorAll('.emote-chip').forEach((c) => c.classList.remove('active'));
          chip.classList.add('active');
        });
        emoteRow.append(chip);
      });

      const grid = document.createElement('div');
      grid.className = 'wardrobe-grid';

      const renderCards = () => {
        const q = search.value.trim().toLowerCase();
        grid.innerHTML = '';
        this.cinnamorollOutfits
          .filter((o) => !q || o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q))
          .forEach((outfit) => {
            const unlocked = this.state.isOutfitUnlocked(outfit.id);
            const wearing = this.state.data.player.outfitId === outfit.id;
            const price = getOutfitPearlPrice(outfit.id);

            const card = document.createElement('button');
            card.type = 'button';
            card.className = `outfit-card${wearing ? ' wearing' : ''}${!unlocked ? ' locked' : ''}`;
            card.dataset.outfitId = outfit.id;

            const badgeText = wearing ? '✓ Wearing' : unlocked ? '✓ Mine' : `⭐ ${price}`;
            card.innerHTML = `
              <span class="outfit-badge">${badgeText}</span>
              <span class="outfit-emoji">${this._pickOutfitEmoji(outfit.id, outfit.label)}</span>
              <span class="outfit-name">${outfit.id === 'default' ? 'Little Sailor (Default)' : outfit.label}</span>
            `;
            card.addEventListener('click', async () => {
              if (!unlocked) {
                const ok = this.state.purchaseOutfit(outfit.id, price);
                if (!ok) {
                  this.notify(`Need ⭐ ${price} Pearls! Forage, finish quests, or play Cloud Star Catch!`, 3.0);
                  return;
                }
                this.sound.playQuestFanfare();
              }
              await this.callbacks.onSelectOutfit(outfit);
              this.closeModal();
            });
            grid.append(card);
          });
      };

      search.addEventListener('input', renderCards);
      toolbar.append(search, emoteRow);
      body.append(toolbar, grid);
      renderCards();
      return;
    }

    if (kind === 'map') {
      this.els.modalTitle.textContent = 'Island Map & Activities';
      this.els.modalSubtitle.textContent = 'Walk freely across all four districts or fast-travel to any landmark!';

      const list = document.createElement('div');
      list.className = 'stack-list';

      const curAreaId = this.state.data.player.areaId;
      const curDistrictId = this.state.data.player.districtId || curAreaId;

      this.registry.getAllAreas().forEach((area) => {
        if (Array.isArray(area.exploreDestinations) && area.exploreDestinations.length > 0) {
          area.exploreDestinations.forEach((dest) => {
            const isHere = curAreaId === dest.areaId && curDistrictId === dest.districtId;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `map-card${isHere ? ' current' : ''}`;
            btn.dataset.destId = dest.id;
            btn.dataset.areaId = dest.areaId;
            btn.innerHTML = `
              <span class="map-icon">${dest.icon || '🏝️'}</span>
              <div class="map-info">
                <strong>${dest.name} ${isHere ? '(Here)' : ''}</strong>
                <span>${dest.subtitle || ''}</span>
              </div>
              <span class="map-go">${isHere ? '✓' : 'Go →'}</span>
            `;
            btn.addEventListener('click', () => {
              this.closeModal();
              this.events.emit('area:requestTravel', { areaId: dest.areaId, spawnId: dest.spawnId || 'default' });
            });
            list.append(btn);
          });
          return;
        }

        const isHere = curAreaId === area.id;
        const npcsHere = this.registry
          .getAllNpcs()
          .filter((n) => n.areaId === area.id)
          .map((n) => n.name);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `map-card${isHere ? ' current' : ''}`;
        btn.dataset.areaId = area.id;
        btn.innerHTML = `
          <span class="map-icon">${area.icon || '🏝️'}</span>
          <div class="map-info">
            <strong>${area.name} ${isHere ? '(Here)' : ''}</strong>
            <span>${npcsHere.length ? `Friends: ${npcsHere.join(', ')}` : 'Your personal cozy sanctuary to decorate!'}</span>
          </div>
          <span class="map-go">${isHere ? '✓' : 'Go →'}</span>
        `;
        btn.addEventListener('click', () => {
          this.closeModal();
          if (!isHere) {
            this.events.emit('area:requestTravel', { areaId: area.id, spawnId: 'default' });
          }
        });
        list.append(btn);
      });

      const actHeading = document.createElement('h3');
      actHeading.className = 'section-heading';
      actHeading.textContent = 'Cozy Activities';

      const actList = document.createElement('div');
      actList.className = 'stack-list';
      this.registry.getAllActivities().forEach((act) => {
        const best = this.state.data.activities.bestScores[act.id] || 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'map-card';
        btn.innerHTML = `
          <span class="map-icon">⭐</span>
          <div class="map-info">
            <strong>${act.title}</strong>
            <span>${act.subtitle} · Best: ${best}</span>
          </div>
          <span class="map-go">Play →</span>
        `;
        btn.addEventListener('click', () => {
          this.closeModal();
          this.events.emit('activity:requestStart', { activityId: act.id });
        });
        actList.append(btn);
      });

      body.append(list, actHeading, actList);
      return;
    }

    if (kind === 'settings') {
      this.els.modalTitle.textContent = 'Island Settings & Save';
      this.els.modalSubtitle.textContent = `Save Schema v${this.state.data.schemaVersion} · Auto-saved locally`;

      const wrap = document.createElement('div');
      wrap.className = 'settings-stack';

      const addRow = (title, desc, btnText, onClick, danger = false) => {
        const row = document.createElement('div');
        row.className = 'setting-row';
        row.innerHTML = `<div><strong>${title}</strong><p>${desc}</p></div>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `setting-btn${danger ? ' danger' : ''}`;
        btn.textContent = btnText;
        btn.addEventListener('click', onClick);
        row.append(btn);
        wrap.append(row);
      };

      const sandboxOn = Boolean(this.state.data.player.sandboxUnlockAll);
      addRow(
        'Wardrobe Sandbox Mode',
        'Unlock all 31 Cinnamoroll outfits immediately for free dress-up.',
        sandboxOn ? 'On ✓' : 'Enable',
        () => {
          this.state.data.player.sandboxUnlockAll = !this.state.data.player.sandboxUnlockAll;
          this.state.touch({ immediate: true });
          this._renderModal('settings');
        },
      );

      addRow(
        'Advance to Next Morning',
        'Starts a fresh island day and respawns all Cloudberries & Seashells.',
        '☀️ Next Day',
        () => {
          this.clock.advanceToNextDay();
          this.state.touch({ immediate: true });
          this.closeModal();
          this.notify(`☀️ Good morning! Welcome to Day ${this.clock.day} — fresh forageables appeared!`, 3.4);
        },
      );

      addRow('Camera Perspective', 'Cycle Cozy / Close / Scenic Animal Crossing camera presets.', '📷 Switch', () => {
        this.callbacks.onCycleCamera();
      });

      addRow('Export Save JSON', 'Copy your persistent save JSON to clipboard for backup.', '📋 Export', async () => {
        const json = this.callbacks.onExportSave();
        try {
          await navigator.clipboard.writeText(json);
          this.notify('📋 Save JSON copied to clipboard!', 2.6);
        } catch {
          console.log(json);
          this.notify('Save JSON printed to browser console.', 2.6);
        }
      });

      if (this.callbacks.onImportSave) {
        addRow('Import Save JSON', 'Safely validate and import a backup save without corrupting active data.', '📥 Import', () => {
          const raw = window.prompt('Paste Cozy Island Save JSON:');
          if (!raw) return;
          const res = this.callbacks.onImportSave(raw);
          if (res?.ok) {
            this.closeModal();
            this.notify('📥 Save imported safely! Reloading area…', 3.0);
          } else {
            this.notify(`⚠️ Import rejected: ${res?.error || 'Invalid save'}`, 4.0);
          }
        });
      }

      if (this.features) {
        for (const pack of this.features.listPacks()) {
          addRow(
            `Content Pack: ${pack.name}`,
            `${pack.description} (Progress stays safely saved when toggled off.)`,
            pack.enabled ? 'On ✓' : 'Off',
            () => {
              this.features.setEnabled(pack.id, !pack.enabled);
              this.state.touch({ immediate: true });
              this._renderModal('settings');
              this.notify(`Pack '${pack.name}' ${!pack.enabled ? 'enabled' : 'disabled'} — reload to apply.`, 3.2);
            },
          );
        }
      }

      addRow(
        'Reset Island Save',
        'Reset quests, inventory, pearls, and placed decorations back to Day 1.',
        'Reset Save',
        () => {
          this.closeModal();
          this.callbacks.onResetSave();
        },
        true,
      );

      body.append(wrap);
    }
  }

  _pickOutfitEmoji(id, label) {
    const s = `${id} ${label}`.toLowerCase();
    if (s.includes('default')) return '⚓';
    if (s.includes('wing') || s.includes('fairy') || s.includes('ccourt')) return '🦋';
    if (s.includes('lion') || s.includes('luck')) return '🦁';
    if (s.includes('magical')) return '🪄';
    if (s.includes('spooky') || s.includes('kuromi')) return '🎀';
    if (s.includes('cocoa')) return '☕';
    if (s.includes('chef')) return '👨‍🍳';
    if (s.includes('royal') || s.includes('prince')) return '👑';
    if (s.includes('detective')) return '🔎';
    if (s.includes('tea')) return '🍵';
    if (s.includes('50s') || s.includes('friendship')) return '👓';
    if (s.includes('city')) return '🧢';
    if (s.includes('race') || s.includes('track')) return '🏁';
    if (s.includes('armor') || s.includes('imagination')) return '🛡️';
    if (s.includes('sunshine')) return '🌺';
    if (s.includes('jam') || s.includes('blueberry')) return '🫐';
    if (s.includes('sci')) return '🚀';
    if (s.includes('give') || s.includes('sweater') || s.includes('winter')) return '❄️';
    return '✨';
  }
}
