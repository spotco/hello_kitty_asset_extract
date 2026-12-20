/**
 * Extensible ActivityRunner — hosts pluggable cozy minigames (e.g. Cloud Star Catch,
 * future fishing/bug-catching/rhythm/delivery challenges) with a uniform lifecycle.
 */
export class ActivityRunner {
  constructor({ registry, scene, assets = null, gameState, events, sound }) {
    this.registry = registry;
    this.scene = scene;
    this.assets = assets;
    this.state = gameState;
    this.events = events;
    this.sound = sound;
    this.current = null;
    this.currentDef = null;
  }

  isRunning() {
    return this.current !== null;
  }

  start(activityId, context) {
    if (this.current) {
      this.cancel();
    }
    const def = this.registry.getActivity(activityId);
    if (!def || typeof def.createInstance !== 'function') return false;

    this.currentDef = def;
    this.current = def.createInstance({
      scene: this.scene,
      assets: this.assets,
      state: this.state,
      events: this.events,
      sound: this.sound,
      ...context,
      finish: (summary) => this._handleFinish(summary),
    });
    if (typeof this.current.start === 'function') {
      this.current.start();
    }
    this.events.emit('activity:started', {
      activityId,
      title: def.title,
      subtitle: def.subtitle || '',
      hud: this.current.getHudState ? this.current.getHudState() : null,
    });
    return true;
  }

  update(dt, elapsed, playerPos, playerHover) {
    if (!this.current) return;
    this.current.update(dt, elapsed, playerPos, playerHover);
    if (this.current && this.current.getHudState) {
      this.events.emit('activity:hud', this.current.getHudState());
    }
  }

  _handleFinish(summary) {
    if (!this.current || !this.currentDef) return;
    const def = this.currentDef;
    if (typeof this.current.dispose === 'function') {
      this.current.dispose();
    }
    this.current = null;
    this.currentDef = null;

    const score = summary.score || 0;
    const pearls = summary.pearls || 0;
    if (pearls > 0) {
      this.state.addPearls(pearls, `activity:${def.id}`);
    }
    const record = this.state.recordActivityScore(def.id, score);
    this.sound.playQuestFanfare();
    this.events.emit('activity:finished', {
      activityId: def.id,
      title: def.title,
      score,
      pearls,
      best: record.best,
      isBest: record.isBest,
      message: summary.message || `Caught ${score}! Earned +${pearls} Pearls!`,
    });
  }

  cancel() {
    if (!this.current) return;
    const id = this.currentDef?.id;
    if (typeof this.current.dispose === 'function') {
      this.current.dispose();
    }
    this.current = null;
    this.currentDef = null;
    this.events.emit('activity:cancelled', { activityId: id });
  }
}
