/**
 * Cozy GameClock with coordinated sky/horizon/fog/water/lighting palettes
 * across Morning, Day, Golden, and Starlight phases (WORLD_AND_GAME_DESIGN.md Section 3.6),
 * smooth 20-in-game-minute transitions around phase boundaries, daily rollover events,
 * and optional real-time vs gentle accelerated cozy clock.
 */

const PHASE_PALETTES = {
  morning: {
    sky: 0x9fddef,
    skyTop: 0x9fddef,
    horizon: 0xfff1d9,
    fog: 0xd9eee9,
    waterBase: 0x70c9ce,
    sun: 0xfff0d0,
    hemiSky: 0xf7fbff,
    hemiGround: 0x98d486,
    hemiInt: 1.42,
    sunInt: 1.85,
    rimInt: 0.42,
    fogNear: 24,
    fogFar: 66,
    lanternGlow: 0.16,
    sunDir: [16, 17, 10],
  },
  day: {
    sky: 0x84d7f4,
    skyTop: 0x84d7f4,
    horizon: 0xe6faf5,
    fog: 0xc9edec,
    waterBase: 0x49c7ce,
    sun: 0xfff1d6,
    hemiSky: 0xf6fcff,
    hemiGround: 0x96cf82,
    hemiInt: 1.48,
    sunInt: 2.10,
    rimInt: 0.38,
    fogNear: 30,
    fogFar: 78,
    lanternGlow: 0.06,
    sunDir: [12, 22, 14],
  },
  golden: {
    sky: 0xf7a78e,
    skyTop: 0xf7a78e,
    horizon: 0xffe0b2,
    fog: 0xf5d4b5,
    waterBase: 0x75b6ba,
    sun: 0xffcc96,
    hemiSky: 0xffe6d4,
    hemiGround: 0xb09678,
    hemiInt: 1.32,
    sunInt: 1.65,
    rimInt: 0.58,
    fogNear: 23,
    fogFar: 62,
    lanternGlow: 0.72,
    sunDir: [-18, 12, 13],
  },
  starlight: {
    sky: 0x354374,
    skyTop: 0x354374,
    horizon: 0x9c91ca,
    fog: 0x777eab,
    waterBase: 0x4774a3,
    sun: 0xccd8ff,
    hemiSky: 0x8995ce,
    hemiGround: 0x525a82,
    hemiInt: 1.08,
    sunInt: 0.72,
    rimInt: 0.52,
    fogNear: 18,
    fogFar: 52,
    lanternGlow: 1.0,
    sunDir: [-11, 18, -12],
  },
};

function lerpNum(a, b, t) {
  return a + (b - a) * t;
}

function lerpColorHex(hexA, hexB, t) {
  const rA = (hexA >> 16) & 255;
  const gA = (hexA >> 8) & 255;
  const bA = hexA & 255;
  const rB = (hexB >> 16) & 255;
  const gB = (hexB >> 8) & 255;
  const bB = hexB & 255;
  const r = Math.round(lerpNum(rA, rB, t));
  const g = Math.round(lerpNum(gA, gB, t));
  const b = Math.round(lerpNum(bA, bB, t));
  return (r << 16) | (g << 8) | b;
}

function blendPalettes(a, b, t) {
  if (t <= 0) return { ...a, sunDir: a.sunDir.slice() };
  if (t >= 1) return { ...b, sunDir: b.sunDir.slice() };
  const s = t * t * (3 - 2 * t);
  return {
    sky: lerpColorHex(a.sky, b.sky, s),
    skyTop: lerpColorHex(a.skyTop, b.skyTop, s),
    horizon: lerpColorHex(a.horizon, b.horizon, s),
    fog: lerpColorHex(a.fog, b.fog, s),
    waterBase: lerpColorHex(a.waterBase, b.waterBase, s),
    sun: lerpColorHex(a.sun, b.sun, s),
    hemiSky: lerpColorHex(a.hemiSky, b.hemiSky, s),
    hemiGround: lerpColorHex(a.hemiGround, b.hemiGround, s),
    hemiInt: lerpNum(a.hemiInt, b.hemiInt, s),
    sunInt: lerpNum(a.sunInt, b.sunInt, s),
    rimInt: lerpNum(a.rimInt, b.rimInt, s),
    fogNear: lerpNum(a.fogNear, b.fogNear, s),
    fogFar: lerpNum(a.fogFar, b.fogFar, s),
    lanternGlow: lerpNum(a.lanternGlow, b.lanternGlow, s),
    sunDir: [
      lerpNum(a.sunDir[0], b.sunDir[0], s),
      lerpNum(a.sunDir[1], b.sunDir[1], s),
      lerpNum(a.sunDir[2], b.sunDir[2], s),
    ],
  };
}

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
   * Coordinated sky, fog, water, and light palette with smooth 20-minute boundary blends.
   */
  getLightingPalette() {
    const m = ((this.minutesOfDay % 1440) + 1440) % 1440;
    const halfBlend = 10; // ±10 in-game minutes around each boundary (20 min total blend)
    const boundaries = [
      { at: 6 * 60, from: 'starlight', to: 'morning' },
      { at: 11 * 60, from: 'morning', to: 'day' },
      { at: 17 * 60, from: 'day', to: 'golden' },
      { at: 20.5 * 60, from: 'golden', to: 'starlight' },
    ];
    for (const b of boundaries) {
      if (m >= b.at - halfBlend && m <= b.at + halfBlend) {
        const t = (m - (b.at - halfBlend)) / (halfBlend * 2);
        return blendPalettes(PHASE_PALETTES[b.from], PHASE_PALETTES[b.to], t);
      }
    }
    const phase = this.getPhase();
    const pal = PHASE_PALETTES[phase] || PHASE_PALETTES.day;
    return { ...pal, sunDir: pal.sunDir.slice() };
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
    this._accumSec += dt;
    if (this._accumSec >= 3.0) {
      const mins = Math.floor(this._accumSec / 3.0);
      this._accumSec -= mins * 3.0;
      this.advanceMinutes(mins);
    }
  }
}
