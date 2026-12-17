# Cozy Island UI Style Guide & Component Library

All UI in `Game/` shares a warm pastel storybook aesthetic defined in `Game/styles.css` and reusable DOM builders in `Game/ui/components.js`.

## Design Tokens (`Game/styles.css`)

| Token | Value | Use |
|---|---|---|
| `--cream` | `#fffcf5` | Primary surface for cards, modals, dialogue boxes, HUD pills |
| `--cream-soft` | `#fdf5e8` | Subtle secondary toolbar & inset backgrounds |
| `--brown-ink` | `#5a4035` | Primary warm ink text (never harsh `#000`) |
| `--brown-muted` | `#8a6d60` | Subtitles, secondary descriptions, time labels |
| `--border-warm` | `#e8d5bd` | 2px–3px rounded warm borders across pills & cards |
| `--pink-accent` / `--pink-deep` | `#e56a9d` / `#be3d74` | Active selections, primary CTAs, quest-ready highlights |
| `--mint-soft` / `--mint-ink` | `#dff6ec` / `#27785c` | Success badges (`✓ Done`), gift/place actions |
| `--gold-soft` | `#fff4cc` | Pearls currency pills & locked-price tags |

## Layout, Touch & Accessibility Conventions
- **Touch targets**: Keep interactive buttons ≥ `40px` tall (`48px–64px` on the bottom dock); modals keep generous `16px` outer padding and scroll vertically inside `.modal-body`.
- **Keyboard & Escape**: Every modal and dialogue box closes on `Escape`; text inputs pause WASD/hotkey handlers automatically.
- **Visibility**: Always toggle visibility with the native `hidden` attribute (`[hidden] { display: none !important; }` is enforced globally).
- **Non-blocking HUD**: `.hud-top` uses `pointer-events: none` on the wrapper and `pointer-events: auto` on individual `.pill` elements so canvas click/tap-to-walk stays unobstructed.

## Reusable Components (`Game/ui/components.js`)

```js
import {
  createCozyButton,
  createCozyBadge,
  createCozyTabs,
  createCozyPanel,
  createCozyItemCard,
  renderFlexibleActivityHud,
} from '../ui/components.js';

// Primary pill button
const btn = createCozyButton({
  label: 'Play Melody',
  icon: '🎵',
  variant: 'primary', // 'default' | 'primary' | 'mint' | 'danger'
  onClick: () => console.log('chime!'),
});

// Tabbed content panel
const tabs = createCozyTabs({
  tabs: [
    { id: 'all', label: 'All', icon: '✨' },
    { id: 'decor', label: 'Decor', icon: '🏡' },
  ],
  activeId: 'all',
  onChange: (tabId) => renderTab(tabId),
});

// Flexible Activity HUD (works for timed, untimed, checklist, or melody minigames!)
// Return this shape from your activity's getHudState():
return {
  title: 'Tropical Melody Chime',
  pills: [{ text: '🎵 3 / 5 Notes', accent: 'mint' }],
  progress: { current: 3, max: 5 },
  primaryAction: { label: 'Chime!', onClick: () => playNextNote() },
};
```
