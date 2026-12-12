// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Click on a picture to see it large. Without this script the picture is a plain link to the
 * large file, so it still works. The enlarged view is a <dialog>, so Escape closes it and the
 * keyboard focus is held inside it.
 */
(function () {
  'use strict';
  if (typeof HTMLDialogElement === 'undefined') return;

  var dialog = null;

  function open(link) {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'zoom-dialog';
      dialog.setAttribute('aria-label', 'Enlarged picture');
      dialog.innerHTML = '<button type="button" class="btn" data-close>Close</button><img alt=""><p></p>';
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog || event.target.hasAttribute('data-close')) dialog.close();
      });
      document.body.appendChild(dialog);
    }
    var figure = link.closest('figure');
    var visible = Array.prototype.find.call(link.querySelectorAll('picture'), function (p) {
      return p.offsetParent !== null;
    });
    var source = visible ? visible.querySelector('img') : link.querySelector('img');
    var image = dialog.querySelector('img');
    var theme = visible && visible.classList.contains('shot-dark') ? '-dark' : '';
    image.src = theme ? link.getAttribute('href').replace(/\.png/, '-dark.png') : link.getAttribute('href');
    image.alt = source ? source.alt : '';
    var caption = figure && figure.querySelector('figcaption');
    dialog.querySelector('p').textContent = caption ? caption.firstChild.textContent : '';
    dialog.showModal();
  }

  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[data-zoom]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    open(link);
  });
})();
