(function () {
  const THEME_KEY = 'scms_theme';

  function getSavedTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-bs-theme', theme);
  }

  function updateToggleButtons(theme) {
    const isDark = theme === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.innerHTML = isDark
        ? '<i class="bi bi-moon-stars-fill"></i><span class="d-none d-md-inline ms-1">Dark</span>'
        : '<i class="bi bi-sun-fill"></i><span class="d-none d-md-inline ms-1">Light</span>';
      btn.setAttribute(
        'aria-label',
        isDark ? 'Dark mode active. Click to switch to Light mode' : 'Light mode active. Click to switch to Dark mode'
      );
      btn.setAttribute(
        'title',
        isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'
      );
    });
  }

  // Apply immediately before body paints to prevent theme flashing
  const initialTheme = getSavedTheme();
  applyTheme(initialTheme);

  document.addEventListener('DOMContentLoaded', () => {
    const currentTheme = getSavedTheme();
    updateToggleButtons(currentTheme);

    // Enable smooth color transitions only after initial paint
    requestAnimationFrame(() => {
      document.documentElement.classList.add('theme-transition');
    });

    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const activeTheme = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light';
        const nextTheme = activeTheme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(THEME_KEY, nextTheme);
        applyTheme(nextTheme);
        updateToggleButtons(nextTheme);
      });
    });
  });
})();
