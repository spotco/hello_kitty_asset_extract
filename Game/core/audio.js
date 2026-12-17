/**
 * Cozy Web Audio synthesizer — gentle pastel marimba/bell chimes with zero external audio files.
 * Lazily unlocks on first user gesture and respects mute state.
 */
export class SoundEngine {
  constructor(initialMuted = false) {
    this.muted = Boolean(initialMuted);
    this._ctx = null;
  }

  _ensureCtx() {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this._ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this._ctx = new AudioCtx();
    }
    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }
    return this._ctx;
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
  }

  playTone(freq, { duration = 0.14, type = 'sine', volume = 0.08, delay = 0, slideTo = null } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playPickup(combo = 0) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = scale[combo % scale.length];
    this.playTone(base, { duration: 0.12, type: 'triangle', volume: 0.09 });
    this.playTone(base * 1.25, { duration: 0.16, type: 'sine', volume: 0.07, delay: 0.06 });
  }

  playQuestFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, { duration: 0.24, type: 'triangle', volume: 0.09, delay: i * 0.09 });
    });
  }

  playDialogueBlip() {
    this.playTone(580 + Math.random() * 140, { duration: 0.055, type: 'sine', volume: 0.045 });
  }

  playPlaceProp() {
    this.playTone(392, { duration: 0.1, type: 'triangle', volume: 0.08, slideTo: 523.25 });
  }

  playPortal() {
    this.playTone(440, { duration: 0.2, type: 'sine', volume: 0.06, slideTo: 660 });
    this.playTone(660, { duration: 0.24, type: 'sine', volume: 0.05, delay: 0.1, slideTo: 880 });
  }

  playOutfitSparkle() {
    [659.25, 783.99, 987.77, 1318.5].forEach((n, i) => {
      this.playTone(n, { duration: 0.16, type: 'sine', volume: 0.06, delay: i * 0.055 });
    });
  }
}
