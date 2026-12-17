/**
 * Cozy GameClock with time-of-day lighting phases, daily rollover events,
 * and optional real-time vs gentle accelerated cozy clock.
 */
export class GameClock {
  constructor(saveData, events) {
    this.data = saveData;
    this.events = events;
    this._lastPhase = this.getPhase();
    this._accumSec = 0;
  }

  get day() {
    return this.data.clock.day;
  }

  get minutesOfDay() {
    if (this.data.clock.mode === 'realtime') {
      const now = new Date();
      return now.getHours() * 60 + now.getMinutes();
    }
    return this.data.clock.minutesOfDay;
  }

  getPhase() {
    const h = this.minutesOfDay / 60;
    if (h >= 6 && h < 11) return 'morning';
    if (h >= 11 && h < 17) return 'day';
    if (h >= 17 && h < 20.5) return 'golden';
    return 'starlight';
  }

  getFormattedTime() {
    const mins = Math.floor(this.minutesOfDay) % (24 * 60);
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const phase = this.getPhase();
    const icon = phase === 'starlight' ? '🌙' : phase === 'golden' ? '🌅' : '☀️';
    return `${icon} Day ${this.day} · ${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  }

  /**
   * Soft pastel lighting preset for each time-of-day phase (keeps the island cozy and bright even at starlight!).
   */
  getLightingPalette() {
    const phase = this.getPhase();
    if (phase === 'morning') {
      return { sky: 0xc8f0ff, fog: 0xd4f4ff, sun: 0xfff5dc, sunInt: 1.28, hemiSky: 0xfff8f0, hemiInt: 1.32 };
    }
    if (phase === 'golden') {
      return { sky: 0xffd5b8, fog: 0xffdfc8, sun: 0xffc688, sunInt: 1.22, hemiSky: 0xffe8d6, hemiInt: 1.2 };
    }
    if (phase === 'starlight') {
      return { sky: 0x5c72b8, fog: 0x6e84c6, sun: 0xcad8ff, sunInt: 0.92, hemiSky: 0x9cb4f0, hemiInt: 1.05 };
    }
    // Sunny pastel day (default Cloudberry Cove aesthetic!)
    return { sky: 0xbcebfa, fog: 0xc4eefb, sun: 0xfff7e6, sunInt: 1.35, hemiSky: 0xf6fcff, hemiInt: 1.38 };
  }

  advanceMinutes(deltaMinutes) {
    let next = this.data.clock.minutesOfDay + deltaMinutes;
    let rolledDay = false;
    while (next >= 24 * 60) {
      next -= 24 * 60;
      this.data.clock.day += 1;
      rolledDay = true;
    }
    this.data.clock.minutesOfDay = next;
    const phase = this.getPhase();
    if (phase !== this._lastPhase) {
      this._lastPhase = phase;
      this.events.emit('clock:phase', { phase, day: this.day });
    }
    if (rolledDay) {
      this.events.emit('clock:newDay', { day: this.day });
    }
    this.events.emit('clock:tick', { day: this.day, minutesOfDay: next, phase });
  }

  advanceToNextDay() {
    this.data.clock.day += 1;
    this.data.clock.minutesOfDay = 9 * 60;
    this._lastPhase = this.getPhase();
    this.events.emit('clock:newDay', { day: this.day });
    this.events.emit('clock:phase', { phase: this._lastPhase, day: this.day });
    this.events.emit('clock:tick', { day: this.day, minutesOfDay: this.data.clock.minutesOfDay, phase: this._lastPhase });
  }

  cycleTimePhase() {
    const targets = [
      9 * 60,        // Morning
      13 * 60 + 25,  // Sunny Day
      18 * 60 + 15,  // Golden Hour
      21 * 60 + 30,  // Starlight
    ];
    const cur = this.minutesOfDay;
    const next = targets.find((t) => t > cur + 20) ?? targets[0];
    this.data.clock.mode = 'cozy';
    if (next <= cur) {
      this.data.clock.day += 1;
      this.events.emit('clock:newDay', { day: this.day });
    }
    this.data.clock.minutesOfDay = next;
    const phase = this.getPhase();
    this._lastPhase = phase;
    this.events.emit('clock:phase', { phase, day: this.day });
    this.events.emit('clock:tick', { day: this.day, minutesOfDay: next, phase });
    return phase;
  }

  static formatLocalDateKey(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /**
   * Check real-time calendar date rollover (fixes realtime-mode daily respawn & NPC chat reset).
   * Returns true if a new calendar day was triggered.
   */
  checkRealtimeRollover(nowDate = new Date()) {
    if (this.data.clock.mode !== 'realtime') return false;
    const todayKey = GameClock.formatLocalDateKey(nowDate);
    const prevKey = this.data.clock.lastRealDate;
    this.data.clock.lastRealDate = todayKey;
    if (prevKey && prevKey !== todayKey && todayKey > prevKey) {
      this.data.clock.day += 1;
      this._lastPhase = this.getPhase();
      this.events.emit('clock:newDay', { day: this.day, dateKey: todayKey });
      this.events.emit('clock:phase', { phase: this._lastPhase, day: this.day });
      this.events.emit('clock:tick', { day: this.day, minutesOfDay: this.minutesOfDay, phase: this._lastPhase });
      return true;
    }
    return false;
  }

  update(dt, nowDate = new Date()) {
    if (this.data.clock.mode === 'realtime') {
      this._accumSec += dt;
      if (this._accumSec >= 5.0) {
        this._accumSec = 0;
        const rolled = this.checkRealtimeRollover(nowDate);
        const phase = this.getPhase();
        if (!rolled && phase !== this._lastPhase) {
          this._lastPhase = phase;
          this.events.emit('clock:phase', { phase, day: this.day });
        }
        this.events.emit('clock:tick', { day: this.day, minutesOfDay: this.minutesOfDay, phase });
      }
      return;
    }
    // Gentle 1 in-game minute per 3 real seconds (relaxing 72-minute full day)
    this._accumSec += dt;
    if (this._accumSec >= 3.0) {
      const mins = Math.floor(this._accumSec / 3.0);
      this._accumSec -= mins * 3.0;
      this.advanceMinutes(mins);
    }
  }
}
