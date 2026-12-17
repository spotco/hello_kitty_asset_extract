/**
 * Branching DialogueEngine — data-driven NPC conversations with quest hooks,
 * gift-giving branch, friendship reactions, and custom action callbacks.
 * Pure JS (no DOM/Three.js dependencies).
 */
export class DialogueEngine {
  constructor({ registry, gameState, events }) {
    this.registry = registry;
    this.state = gameState;
    this.events = events;
    this.session = null;
  }

  isOpen() {
    return this.session !== null;
  }

  startNpcDialogue(npcId) {
    const npc = this.registry.getNpc(npcId);
    if (!npc) return null;

    // Daily first-talk friendship bump!
    const friend = this.state.getFriendship(npcId);
    if (!friend.talkedToday) {
      this.state.data.friendship[npcId].talkedToday = true;
      this.state.addFriendship(npcId, 5, 'daily_chat');
    }

    const node = this._resolveEntryNode(npc);
    this.session = { npcId, npc, node };
    this.events.emit('dialogue:opened', this.getViewModel());
    return this.getViewModel();
  }

  _questsForNpc(npc) {
    const ids = new Set(npc.questIds || []);
    for (const q of this.registry.getAllQuests()) {
      if (q.giverNpcId === npc.id) ids.add(q.id);
    }
    return Array.from(ids);
  }

  _resolveEntryNode(npc) {
    const npcQuestIds = this._questsForNpc(npc);
    // 1. Check if any quest given by this NPC is READY to turn in!
    for (const qid of npcQuestIds) {
      const q = this.registry.getQuest(qid);
      if (q && this.state.getQuestStatus(qid) === 'ready') {
        return {
          id: `quest_ready_${qid}`,
          text: q.dialogue.readyText,
          emote: 'EmoteC',
          choices: [
            {
              label: q.dialogue.turnInLabel || `Complete "${q.title}"`,
              accent: 'primary',
              action: { type: 'complete_quest', questId: qid },
            },
            { label: 'Just saying hi!', next: 'hub' },
          ],
        };
      }
    }

    // 2. Check if any quest given by this NPC is AVAILABLE to start!
    for (const qid of npcQuestIds) {
      const q = this.registry.getQuest(qid);
      if (!q) continue;
      if (q.requiresQuest && this.state.getQuestStatus(q.requiresQuest) !== 'completed') continue;
      if (this.state.getQuestStatus(qid) === 'available') {
        return {
          id: `quest_offer_${qid}`,
          text: q.dialogue.offerText,
          emote: 'EmoteB',
          choices: [
            {
              label: q.dialogue.acceptLabel || `I'll help! (${q.title})`,
              accent: 'primary',
              action: { type: 'start_quest', questId: qid },
            },
            { label: 'Maybe later', next: 'hub' },
          ],
        };
      }
    }

    // 3. Otherwise open the friendly conversation hub!
    return this._buildHubNode(npc);
  }

  _buildHubNode(npc) {
    const friend = this.state.getFriendship(npc.id);
    const activeQuest = this._questsForNpc(npc)
      .map((qid) => this.registry.getQuest(qid))
      .find((q) => q && this.state.getQuestStatus(q.id) === 'active');

    const greeting =
      activeQuest && activeQuest.dialogue.reminderText
        ? activeQuest.dialogue.reminderText
        : typeof npc.greeting === 'function'
          ? npc.greeting(friend, this.state)
          : npc.greeting;

    const choices = [];

    // Custom branching topics from NPC definition
    for (const branch of npc.branches || []) {
      if (branch.when && !branch.when(this.state)) continue;
      choices.push({
        label: branch.label,
        accent: branch.accent || 'default',
        responseText: branch.responseText,
        action: branch.action || null,
      });
    }

    // Gift-giving branch if player holds any giftable item!
    const giftables = this.state
      .getInventoryEntries()
      .filter((e) => e.def && e.def.giftable);
    if (giftables.length > 0) {
      choices.push({
        label: '🎁 Give a gift',
        accent: 'gift',
        next: 'gift_picker',
      });
    }

    choices.push({ label: 'See you soon!', action: { type: 'close' } });

    return {
      id: 'hub',
      text: greeting,
      emote: 'EmoteB',
      choices,
    };
  }

  _buildGiftPickerNode(npc) {
    const giftables = this.state
      .getInventoryEntries()
      .filter((e) => e.def && e.def.giftable);

    const choices = giftables.map((entry) => {
      const isFav = Array.isArray(npc.favoriteItems) && npc.favoriteItems.includes(entry.id);
      return {
        label: `${entry.def.icon || '🎁'} ${entry.def.name} (x${entry.count})${isFav ? ' ★' : ''}`,
        accent: isFav ? 'primary' : 'default',
        action: { type: 'give_gift', itemId: entry.id },
      };
    });
    choices.push({ label: '← Back', next: 'hub' });

    return {
      id: 'gift_picker',
      text: `What would you like to share with ${npc.name}?`,
      emote: 'EmoteB',
      choices,
    };
  }

  choose(index) {
    if (!this.session) return null;
    const choice = this.session.node.choices[index];
    if (!choice) return this.getViewModel();

    const { npcId, npc } = this.session;

    if (choice.action) {
      const act = choice.action;
      if (act.type === 'close') {
        this.close();
        return null;
      }
      if (act.type === 'start_quest') {
        const q = this.registry.getQuest(act.questId);
        this.state.startQuest(act.questId);
        this.session.node = {
          id: `quest_started_${act.questId}`,
          text: (q && q.dialogue.acceptedText) || 'Yay! Thank you so much!',
          emote: 'EmoteC',
          choices: [{ label: 'On it!', action: { type: 'close' } }],
        };
        this.events.emit('dialogue:updated', this.getViewModel());
        return this.getViewModel();
      }
      if (act.type === 'complete_quest') {
        const q = this.registry.getQuest(act.questId);
        const res = this.state.completeQuest(act.questId);
        const rewardBits = [];
        if (res.rewards?.pearls) rewardBits.push(`+${res.rewards.pearls} Pearls`);
        if (res.rewards?.items?.length) {
          res.rewards.items.forEach((ir) => {
            const def = this.registry.getItem(ir.id);
            if (def) rewardBits.push(`${def.icon || '✨'} ${def.name}`);
          });
        }
        if (res.rewards?.outfits?.length) {
          rewardBits.push(`👗 New Outfit Unlocked!`);
        }
        const suffix = rewardBits.length ? `\n\nRewards: ${rewardBits.join(' · ')}` : '';
        this.session.node = {
          id: `quest_done_${act.questId}`,
          text: `${(q && q.dialogue.completedText) || 'Thank you so much!'}${suffix}`,
          emote: 'EmoteC',
          choices: [{ label: 'Yay! ✨', action: { type: 'close' } }],
        };
        this.events.emit('dialogue:updated', this.getViewModel());
        return this.getViewModel();
      }
      if (act.type === 'give_gift') {
        const res = this.state.giveGiftToNpc(npcId, act.itemId);
        if (!res.ok) {
          this.close();
          return null;
        }
        const item = this.registry.getItem(act.itemId);
        const reaction = res.isFav
          ? npc.favoriteGiftLine || `Oh!! ${item.name} is my absolute favorite! Thank you, Cinnamoroll!`
          : npc.normalGiftLine || `Aww, thank you for the ${item.name}! That's so sweet of you!`;
        const levelLine = res.leveledUp ? ` Friendship reached Lv.${res.level}! 💖` : '';
        this.session.node = {
          id: 'gift_thanks',
          text: `${reaction}\n\n(+${res.pts} Friendship · +${res.pearlBonus} Pearls${levelLine})`,
          emote: 'EmoteC',
          choices: [{ label: 'Happy to share!', action: { type: 'close' } }],
        };
        this.events.emit('dialogue:updated', this.getViewModel());
        return this.getViewModel();
      }
      if (act.type === 'start_activity') {
        this.close();
        this.events.emit('activity:requestStart', { activityId: act.activityId });
        return null;
      }
      if (act.type === 'travel') {
        this.close();
        this.events.emit('area:requestTravel', { areaId: act.areaId, spawnId: act.spawnId || 'default' });
        return null;
      }
      if (act.type === 'custom' && typeof act.run === 'function') {
        act.run(this.state, this.events);
      }
    }

    if (choice.next === 'hub') {
      this.session.node = this._buildHubNode(npc);
      this.events.emit('dialogue:updated', this.getViewModel());
      return this.getViewModel();
    }
    if (choice.next === 'gift_picker') {
      this.session.node = this._buildGiftPickerNode(npc);
      this.events.emit('dialogue:updated', this.getViewModel());
      return this.getViewModel();
    }
    if (choice.responseText) {
      this.session.node = {
        id: 'branch_reply',
        text: choice.responseText,
        emote: 'EmoteB',
        choices: [
          { label: 'Tell me more', next: 'hub' },
          { label: 'Bye for now!', action: { type: 'close' } },
        ],
      };
      this.events.emit('dialogue:updated', this.getViewModel());
      return this.getViewModel();
    }

    this.close();
    return null;
  }

  close() {
    if (!this.session) return;
    const prev = this.session;
    this.session = null;
    this.events.emit('dialogue:closed', { npcId: prev.npcId });
  }

  getViewModel() {
    if (!this.session) return null;
    const friend = this.state.getFriendship(this.session.npcId);
    return {
      npcId: this.session.npcId,
      speaker: this.session.npc.name,
      role: this.session.npc.role || 'Island Friend',
      friendshipLevel: friend.level,
      friendshipPoints: friend.points,
      text: this.session.node.text,
      emote: this.session.node.emote || 'EmoteB',
      choices: this.session.node.choices,
    };
  }
}
