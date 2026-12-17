/**
 * Proximity InteractionSystem — resolves the closest actionable target around Cinnamoroll
 * (NPCs, forageables, doorways/portals, mailbox, or placed decorations) and triggers it
 * via keyboard [E] or tapping the floating context prompt pill.
 */
export class InteractionSystem {
  constructor(events) {
    this.events = events;
    this.activeTarget = null;
  }

  update(playerPos, interactables, { disabled = false } = {}) {
    if (disabled) {
      if (this.activeTarget !== null) {
        this.activeTarget = null;
        this.events.emit('interaction:changed', { target: null });
      }
      return null;
    }

    let best = null;
    let bestScore = Infinity;

    for (const item of interactables) {
      if (item.enabled === false) continue;
      const dist = Math.hypot(playerPos.x - item.x, playerPos.z - item.z);
      const radius = item.radius || 2.0;
      if (dist <= radius) {
        // Priority bonus lets forageables / portals / NPCs rank cleanly when overlapping
        const score = dist - (item.priority || 0) * 0.45;
        if (score < bestScore) {
          bestScore = score;
          best = item;
        }
      }
    }

    const prevId = this.activeTarget ? this.activeTarget.id : null;
    const nextId = best ? best.id : null;
    this.activeTarget = best;

    if (prevId !== nextId) {
      this.events.emit('interaction:changed', { target: best });
    }
    return best;
  }

  trigger() {
    if (!this.activeTarget || typeof this.activeTarget.onInteract !== 'function') {
      return false;
    }
    this.activeTarget.onInteract();
    return true;
  }
}
