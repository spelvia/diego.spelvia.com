// How Pandora looks on this device: theme, text size and the dots around the
// photo. app.css does the rest, from attributes on <html>.
export const THEMES = [['paper', 'Paper'], ['grey', 'Grey'], ['ink', 'Ink'], ['device', 'Same as device']];
export const TEXTS = [['normal', 'Normal'], ['large', 'Large']];
export const LOOK_KEYS = ['pandora.theme', 'pandora.text', 'pandora.dots'];
export const FIRST = { theme: 'paper', text: 'normal', dots: true };

const oneOf = (list, v, other) => (list.some(([k]) => k === v) ? v : other);

/** { theme, text, dots }; anything unknown is as at first. */
export function loadUi(storage) {
  try {
    const [theme, text, dots] = LOOK_KEYS.map((k) => storage.getItem(k));
    return { theme: oneOf(THEMES, theme, FIRST.theme), text: oneOf(TEXTS, text, FIRST.text), dots: dots !== 'off' };
  } catch { return { ...FIRST }; } // storage blocked
}

/** Only what differs from the start is stored. */
export function storeUi(storage, ui) {
  try {
    for (const [key, name, value] of [[LOOK_KEYS[0], 'theme', ui.theme], [LOOK_KEYS[1], 'text', ui.text], [LOOK_KEYS[2], 'dots', ui.dots ? true : 'off']]) {
      if (value === FIRST[name]) storage.removeItem(key); else storage.setItem(key, value);
    }
  } catch { /* storage blocked: it lasts until the page closes */ }
}

/** The theme to draw: 'device' is Paper by day and Ink by night. */
export const themeFor = (theme, night) => (theme === 'device' ? (night ? 'ink' : 'paper') : theme);

export const night = () => matchMedia('(prefers-color-scheme: dark)');

export function showUi(ui, root = document.documentElement) {
  root.dataset.theme = themeFor(ui.theme, night().matches);
  root.dataset.text = ui.text;
  root.dataset.dots = ui.dots ? 'on' : 'off';
}
