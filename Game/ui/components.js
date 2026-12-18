/**
 * Shared Cozy UI Component Library — reusable storybook UI builders using Game/styles.css tokens.
 * Future agents can import these helpers for new modals, minigame HUDs, shop/crafting panels,
 * and surprise content packs without inventing ad-hoc markup or drifting from the cozy visual feel.
 */

export function createCozyButton({ label, icon = '', variant = 'default', title = '', onClick = null, disabled = false }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  const variantClass =
    variant === 'primary'
      ? ' cozy-btn-primary'
      : variant === 'mint'
        ? ' cozy-btn-mint'
        : variant === 'danger'
          ? ' cozy-btn-danger'
          : '';
  btn.className = `cozy-btn${variantClass}`;
  btn.textContent = icon ? `${icon} ${label}` : label;
  if (title) btn.title = title;
  btn.disabled = disabled;
  if (onClick) btn.addEventListener('click', onClick);
  return btn;
}

export function createCozyBadge(text, variant = 'default') {
  const span = document.createElement('span');
  span.className = `mini-badge ${variant}`;
  span.textContent = text;
  return span;
}

export function createCozyTabs({ tabs = [], activeId = null, onChange = null }) {
  const nav = document.createElement('div');
  nav.className = 'cozy-tabs';
  nav.setAttribute('role', 'tablist');
  const firstId = activeId || (tabs[0] && tabs[0].id);

  tabs.forEach((t) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    const active = t.id === firstId;
    btn.className = `cozy-tab${active ? ' active' : ''}`;
    btn.setAttribute('aria-selected', String(active));
    btn.dataset.tabId = t.id;
    btn.textContent = t.icon ? `${t.icon} ${t.label}` : t.label;
    btn.addEventListener('click', () => {
      nav.querySelectorAll('.cozy-tab').forEach((el) => {
        const isSel = el === btn;
        el.classList.toggle('active', isSel);
        el.setAttribute('aria-selected', String(isSel));
      });
      if (onChange) onChange(t.id);
    });
    nav.append(btn);
  });
  return nav;
}

export function createCozyPanel({ title = '', subtitle = '', badgeText = '', badgeVariant = 'default', bodyEl = null, actions = [] }) {
  const card = document.createElement('div');
  card.className = 'cozy-panel';
  if (title || badgeText) {
    const head = document.createElement('div');
    head.className = 'cozy-panel-head';
    const left = document.createElement('div');
    if (title) {
      const strong = document.createElement('strong');
      strong.textContent = title;
      left.append(strong);
    }
    if (subtitle) {
      const sub = document.createElement('div');
      sub.className = 'cozy-panel-sub';
      sub.textContent = subtitle;
      left.append(sub);
    }
    head.append(left);
    if (badgeText) head.append(createCozyBadge(badgeText, badgeVariant));
    card.append(head);
  }
  if (bodyEl) card.append(bodyEl);
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'cozy-panel-actions';
    actions.forEach((a) => row.append(a));
    card.append(row);
  }
  return card;
}

export function createCozyItemCard({
  icon = '✨',
  name,
  count = null,
  description = '',
  action = null,
  tag = '',
}) {
  const card = document.createElement('div');
  card.className = 'item-card';
  if (count !== null && count !== undefined) {
    const c = document.createElement('span');
    c.className = 'item-count';
    c.textContent = `x${count}`;
    card.append(c);
  }
  const ic = document.createElement('span');
  ic.className = 'item-icon';
  ic.textContent = icon;
  const nm = document.createElement('strong');
  nm.className = 'item-name';
  nm.textContent = name;
  const ds = document.createElement('span');
  ds.className = 'item-desc';
  ds.textContent = description;
  card.append(ic, nm, ds);

  if (action) {
    const btn = createCozyButton({
      label: action.label,
      icon: action.icon || '',
      variant: action.variant || 'mint',
      onClick: action.onClick,
    });
    btn.classList.add('card-action-btn');
    card.append(btn);
  } else if (tag) {
    const t = document.createElement('span');
    t.className = 'item-tag';
    t.textContent = tag;
    card.append(t);
  }
  return card;
}

/**
 * Render flexible activity HUD state — supports timed score games ({ score, timeLeft }),
 * untimed chill/melody/puzzle activities ({ statusText, pills: [{ text, accent }], progress: { current, max }, action }),
 * without requiring activity-specific changes to core UI.
 */
export function renderFlexibleActivityHud(containerEl, hud) {
  if (!containerEl || !hud) return;
  const titleEl = containerEl.querySelector('#activityTitle');
  const slotsEl = containerEl.querySelector('#activitySlots');
  // The HUD container is reused across activities, so always refresh the title from
  // the current activity's HUD state (the `activity:started` event also sets it).
  if (titleEl && hud.title && titleEl.textContent !== hud.title) {
    titleEl.textContent = hud.title;
  }
  if (!slotsEl) return;

  const pills = Array.isArray(hud.pills) ? hud.pills.slice() : [];
  if (!pills.length) {
    if (hud.score !== undefined) pills.push({ text: `⭐ ${hud.score}` });
    if (hud.timeLeft !== undefined) pills.push({ text: `${hud.timeLeft}s` });
  }
  if (hud.statusText) {
    pills.push({ text: hud.statusText, accent: 'mint' });
  }

  const pct =
    hud.progress && hud.progress.max > 0
      ? Math.max(0, Math.min(100, Math.round((hud.progress.current / hud.progress.max) * 100)))
      : null;

  // Always keep latest action callback without detaching button DOM nodes on unchanged frames
  slotsEl._primaryActionHandler = hud.primaryAction?.onClick || null;

  const sig = JSON.stringify({
    pills,
    pct,
    actionLabel: hud.primaryAction?.label || null,
  });
  if (slotsEl.dataset.hudSig === sig) {
    return;
  }
  slotsEl.dataset.hudSig = sig;
  slotsEl.innerHTML = '';

  for (const p of pills) {
    const span = document.createElement('span');
    span.className = `activity-pill${p.accent ? ` accent-${p.accent}` : ''}`;
    span.textContent = p.text;
    slotsEl.append(span);
  }

  if (pct !== null) {
    const bar = document.createElement('div');
    bar.className = 'activity-progress';
    const fill = document.createElement('div');
    fill.className = 'activity-progress-fill';
    fill.style.width = `${pct}%`;
    bar.append(fill);
    slotsEl.append(bar);
  }

  if (hud.primaryAction && hud.primaryAction.label) {
    const btn = createCozyButton({
      label: hud.primaryAction.label,
      variant: 'primary',
      onClick: () => {
        if (typeof slotsEl._primaryActionHandler === 'function') {
          slotsEl._primaryActionHandler();
        }
      },
    });
    btn.classList.add('activity-action-btn');
    slotsEl.append(btn);
  }
}
