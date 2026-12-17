/**
 * Lightweight pub/sub EventBus for decoupled game systems and future content packs.
 * Pure JS (no DOM/Three.js dependencies) so core systems remain directly unit-testable.
 */
export class EventBus {
  constructor() {
    this._listeners = new Map();
  }

  on(eventName, handler) {
    if (!this._listeners.has(eventName)) {
      this._listeners.set(eventName, new Set());
    }
    this._listeners.get(eventName).add(handler);
    return () => this.off(eventName, handler);
  }

  once(eventName, handler) {
    const off = this.on(eventName, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off(eventName, handler) {
    const set = this._listeners.get(eventName);
    if (set) {
      set.delete(handler);
      if (set.size === 0) this._listeners.delete(eventName);
    }
  }

  emit(eventName, payload = {}) {
    const set = this._listeners.get(eventName);
    if (set) {
      for (const fn of Array.from(set)) {
        fn(payload);
      }
    }
    const wild = this._listeners.get('*');
    if (wild) {
      for (const fn of Array.from(wild)) {
        fn({ event: eventName, payload });
      }
    }
  }
}
