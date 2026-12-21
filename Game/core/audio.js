/**
 * Cozy Web Audio synthesizer — gentle pastel marimba/bell chimes with zero external audio files.
 * Lazily unlocks on first user gesture and respects mute state.
 *
 * BGM (Task 5): looping AudioBuffer tracks from Game/assets/audio/ (human-approved
 * Lyria generations; see docs/audio/prompts.json). Chain per track:
 *   AudioBufferSourceNode (loop=true) -> per-track GainNode -> bgmGain -> ctx.destination
 * Tracks are fetched/decoded lazily once per track and cached; switching crossfades
 * (~1.4 s). All BGM work is best-effort: fetch/decode failures are swallowed silently
 * and every BGM entry point is a no-op in headless Node (no window/fetch/AudioContext).
 */
export const BGM_TRACKS = Object.freeze({
  overworld: './assets/audio/overworld.mp3',
  inside_house: './assets/audio/inside_house.mp3',
  starlight_beach: './assets/audio/starlight_beach.mp3',
  blossom_garden: './assets/audio/blossom_garden.mp3',
  cloudrest_heights: './assets/audio/cloudrest_heights.mp3',
});

const BGM_CROSSFADE_SEC = 1.4;
const BGM_BASE_GAIN = 0.55;
const BGM_DUCKED_GAIN = 0.18;

export class SoundEngine {
  constructor(initialMuted = false) {
    this.muted = Boolean(initialMuted);
    this._ctx = null;
    // --- BGM state ---
    this._desiredTrack = null; // last requested trackId (or null) — survives unlock/mute
    this._currentTrack = null; // trackId currently playing (or null)
    this._bgmGain = null; // master BGM gain (mute + duck target)
    this._bgmDucked = false;
    this._bgmBuffers = new Map(); // trackId -> decoded AudioBuffer
    this._bgmLoading = new Set(); // trackIds with an in-flight fetch/decode
    this._bgmNodes = null; // { source, gain } for the currently playing track
    this._bgmUnlocked = false; // true after first user-gesture unlock attempt
    this._bgmUnlockHandlers = null;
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
    if (this._bgmGain && this._ctx) {
      // Smoothly mute/unmute BGM alongside SFX. If muted initially, _ensureCtx()
      // never created a context, so nothing was loaded/started — unmuting simply
      // lets the next unlock / setMusicTrack call start playback.
      const target = this.muted ? 0 : this._bgmTargetGain();
      this._bgmGain.gain.setTargetAtTime(target, this._ctx.currentTime, 0.08);
    }
    if (!this.muted && this._desiredTrack) {
      // Unmuting after a muted start: try to (re)start the desired track.
      this._startBgm(this._desiredTrack);
    }
  }

  // --- BGM -----------------------------------------------------------------

  _bgmTargetGain() {
    return this.muted ? 0 : this._bgmDucked ? BGM_DUCKED_GAIN : BGM_BASE_GAIN;
  }

  _ensureBgmGain(ctx) {
    if (!this._bgmGain) {
      this._bgmGain = ctx.createGain();
      this._bgmGain.gain.value = this._bgmTargetGain();
      this._bgmGain.connect(ctx.destination);
    }
    return this._bgmGain;
  }

  /**
   * Request a BGM track: 'overworld' | 'inside_house' | 'starlight_beach' |
   * 'blossom_garden' | 'cloudrest_heights' | null (stop). Records the desired
   * track and starts playback when possible; otherwise it is picked up on the
   * next unlock / unmute. Safe to call in headless Node.
   */
  setMusicTrack(trackId) {
    if (trackId != null && !(trackId in BGM_TRACKS)) return;
    this._desiredTrack = trackId || null;
    if (!trackId) {
      this._stopBgmSource();
      this._currentTrack = null;
      return;
    }
    if (this._currentTrack === trackId && this._bgmNodes) return;
    this._startBgm(trackId);
  }

  /** Gentle dip of the BGM master gain (e.g. while the melody-chime activity plays). */
  setBgmDucked(ducked) {
    this._bgmDucked = Boolean(ducked);
    if (this._bgmGain && this._ctx) {
      this._bgmGain.gain.setTargetAtTime(this._bgmTargetGain(), this._ctx.currentTime, 0.12);
    }
  }

  /**
   * Unlock/resume the AudioContext on a user gesture and (re)start the desired
   * track. Idempotent; safe to call repeatedly and in headless Node.
   */
  unlockAudio() {
    if (typeof window === 'undefined') return;
    if (!this._bgmUnlocked) {
      this._bgmUnlocked = true;
      // One-shot gesture listeners: resume + start the desired track.
      const handler = () => {
        this._removeBgmUnlockHandlers();
        this._startBgm(this._desiredTrack);
      };
      this._bgmUnlockHandlers = handler;
      window.addEventListener('pointerdown', handler, { once: true });
      window.addEventListener('keydown', handler, { once: true });
    }
    this._startBgm(this._desiredTrack);
  }

  _removeBgmUnlockHandlers() {
    if (!this._bgmUnlockHandlers || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this._bgmUnlockHandlers);
    window.removeEventListener('keydown', this._bgmUnlockHandlers);
    this._bgmUnlockHandlers = null;
  }

  async _startBgm(trackId) {
    if (!trackId || this.muted || typeof window === 'undefined') return;
    if (typeof fetch !== 'function') return;
    const ctx = this._ensureCtx();
    if (!ctx || typeof ctx.decodeAudioData !== 'function') return;
    if (this._currentTrack === trackId && this._bgmNodes) return;
    if (this._bgmLoading.has(trackId)) return;

    let buffer = this._bgmBuffers.get(trackId);
    if (!buffer) {
      this._bgmLoading.add(trackId);
      try {
        const resp = await fetch(BGM_TRACKS[trackId]);
        if (!resp || !resp.ok) return;
        const arrayBuffer = await resp.arrayBuffer();
        buffer = await ctx.decodeAudioData(arrayBuffer);
        this._bgmBuffers.set(trackId, buffer);
      } catch {
        // Silent: BGM is decorative; never surface fetch/decode failures.
        return;
      } finally {
        this._bgmLoading.delete(trackId);
      }
    }
    // Re-check after the async decode: the player may have moved on (or muted).
    if (this.muted || this._desiredTrack !== trackId) return;
    if (this._currentTrack === trackId && this._bgmNodes) return;
    this._playBgmBuffer(trackId, buffer);
  }

  _playBgmBuffer(trackId, buffer) {
    const ctx = this._ctx;
    if (!ctx || typeof ctx.createBufferSource !== 'function') return;
    const bgmGain = this._ensureBgmGain(ctx);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(bgmGain);
    const prev = this._bgmNodes;
    this._bgmNodes = { source, gain };
    this._currentTrack = trackId;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + BGM_CROSSFADE_SEC);
    try {
      source.start(now);
    } catch {
      this._bgmNodes = null;
      this._currentTrack = null;
      return;
    }
    if (prev) {
      // Crossfade the outgoing track out, then stop it.
      try {
        prev.gain.gain.cancelScheduledValues(now);
        prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
        prev.gain.gain.linearRampToValueAtTime(0, now + BGM_CROSSFADE_SEC);
        prev.source.stop(now + BGM_CROSSFADE_SEC + 0.05);
      } catch {
        // Already stopped — nothing to fade.
      }
    }
  }

  _stopBgmSource() {
    const prev = this._bgmNodes;
    this._bgmNodes = null;
    if (!prev || !this._ctx) return;
    try {
      const now = this._ctx.currentTime;
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
      prev.gain.gain.linearRampToValueAtTime(0, now + BGM_CROSSFADE_SEC);
      prev.source.stop(now + BGM_CROSSFADE_SEC + 0.05);
    } catch {
      // Already stopped — nothing to fade.
    }
  }

  /** Stop BGM, drop cached buffers, and remove gesture listeners. */
  dispose() {
    this._removeBgmUnlockHandlers();
    this._desiredTrack = null;
    this._stopBgmSource();
    this._currentTrack = null;
    this._bgmBuffers.clear();
    this._bgmLoading.clear();
    this._bgmNodes = null;
    this._bgmGain = null;
    this._bgmDucked = false;
    this._bgmUnlocked = false;
  }

  // --- SFX (unchanged) ------------------------------------------------------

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
