// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Theme toggle controller for Notebarn
 * Supports 'system', 'light', and 'dark' states with localStorage persistence.
 */
(function () {
  'use strict';

  function getStoredTheme() {
    try {
      return localStorage.getItem('theme') || 'system';
    } catch (e) {
      return 'system';
    }
  }

  function setStoredTheme(theme) {
    try {
      if (theme === 'system') {
        localStorage.removeItem('theme');
      } else {
        localStorage.setItem('theme', theme);
      }
    } catch (e) {
      // localStorage may be disabled in private mode
    }
  }

  function applyTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    updateToggleUI(theme);
  }

  function updateToggleUI(theme) {
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;

    var nextTheme = theme === 'system' ? 'light' : (theme === 'light' ? 'dark' : 'system');
    btn.setAttribute('aria-label', 'Theme: ' + theme + '. Switch to ' + nextTheme + '.');
    btn.setAttribute('title', 'Theme: ' + theme + ' (click for ' + nextTheme + ')');

    var iconSun = btn.querySelector('.theme-icon-sun');
    var iconMoon = btn.querySelector('.theme-icon-moon');
    var iconSystem = btn.querySelector('.theme-icon-system');

    if (iconSun && iconMoon && iconSystem) {
      iconSun.classList.toggle('hidden', theme !== 'light');
      iconMoon.classList.toggle('hidden', theme !== 'dark');
      iconSystem.classList.toggle('hidden', theme !== 'system');
    }
  }

  function cycleTheme() {
    var current = getStoredTheme();
    var next = current === 'system' ? 'light' : (current === 'light' ? 'dark' : 'system');
    setStoredTheme(next);
    applyTheme(next);
  }

  function init() {
    var stored = getStoredTheme();
    applyTheme(stored);

    var btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', cycleTheme);
    }

    try {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', function () {
        if (getStoredTheme() === 'system') {
          updateToggleUI('system');
        }
      });
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
