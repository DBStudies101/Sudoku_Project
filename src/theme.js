// Light and dark mode. Follows the device setting until the player picks one with the button;
// after that, their choice is remembered. (index.html sets the first value before the page paints,
// so there is no flash of the wrong colours.)

const STORE_KEY = 'sudoku:theme';

// What to show, given a remembered choice (or none) and whether the device prefers dark
export function resolveTheme(stored, systemPrefersDark) {
  if (stored === 'light' || stored === 'dark') return stored;
  return systemPrefersDark ? 'dark' : 'light';
}

function remembered() {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

export function initTheme(button) {
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  const apply = (theme) => {
    root.dataset.theme = theme;
    button.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    // Colour the browser's own bar to match the page
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(root).getPropertyValue('--stone').trim();
  };

  apply(resolveTheme(remembered(), media.matches));

  // If the device switches (say, at sunset) and the player has not chosen, follow it
  media.addEventListener('change', (e) => {
    if (!remembered()) apply(resolveTheme(null, e.matches));
  });

  button.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(STORE_KEY, next);
    } catch {
      /* not saved; the choice still applies for this visit */
    }
    apply(next);
  });
}
