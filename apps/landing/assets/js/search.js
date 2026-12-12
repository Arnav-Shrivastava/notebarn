// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Search of the website. The index is one static file, /search-index.json, made by
 * `pnpm build:site`; the search runs in the browser and sends nothing anywhere. The index is
 * fetched when someone first clicks in the search box.
 *
 * An index entry is { url, title, heading, text }: one per section of a page.
 */
(function (root) {
  'use strict';

  function words(text) {
    return String(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  }

  /** Every query word must start some word of the entry. Title and heading count for more. */
  function score(entry, queryWords) {
    var title = words(entry.title);
    var heading = words(entry.heading || '');
    var text = words(entry.text);
    var total = 0;
    for (var i = 0; i < queryWords.length; i += 1) {
      var q = queryWords[i];
      var starts = function (w) { return w.indexOf(q) === 0; };
      var inTitle = title.some(starts);
      var inHeading = heading.some(starts);
      var inText = text.some(starts);
      if (!inTitle && !inHeading && !inText) return 0;
      total += (inTitle ? 10 : 0) + (inHeading ? 5 : 0) + (inText ? 1 : 0);
    }
    return total;
  }

  function snippet(entry, queryWords) {
    var text = entry.text;
    var lower = text.toLowerCase();
    var at = -1;
    for (var i = 0; i < queryWords.length && at < 0; i += 1) at = lower.indexOf(queryWords[i]);
    if (at < 0) return text.slice(0, 120);
    var start = Math.max(0, at - 40);
    return (start > 0 ? '\u2026' : '') + text.slice(start, start + 130) + (start + 130 < text.length ? '\u2026' : '');
  }

  /** The best matches, best first: { entry, score, snippet }. */
  function search(index, query, limit) {
    var queryWords = words(query);
    if (queryWords.length === 0) return [];
    var hits = [];
    for (var i = 0; i < index.length; i += 1) {
      var s = score(index[i], queryWords);
      if (s > 0) hits.push({ entry: index[i], score: s, snippet: snippet(index[i], queryWords) });
    }
    hits.sort(function (a, b) { return b.score - a.score; });
    return hits.slice(0, limit || 8);
  }

  var api = { words: words, search: search };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NotebarnSearch = api;

  if (typeof document === 'undefined') return;

  function init() {
    // The contents list is open in the page, so it shows on a wide screen without a script. On a
    // phone it starts folded, to leave room for the page.
    var toc = document.querySelector('.toc-toggle');
    if (toc && window.matchMedia && !window.matchMedia('(min-width: 960px)').matches) toc.removeAttribute('open');
    var input = document.getElementById('site-search');
    var list = document.getElementById('site-search-results');
    var status = document.getElementById('site-search-status');
    if (!input || !list) return;
    var index = null;
    var loading = null;

    function load() {
      if (index) return Promise.resolve(index);
      if (!loading) {
        loading = fetch('/search-index.json')
          .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); })
          .then(function (data) { index = data; return data; })
          .catch(function () { loading = null; status.textContent = 'Search could not load. Reload the page to try again.'; return []; });
      }
      return loading;
    }

    function render() {
      var query = input.value.trim();
      list.textContent = '';
      status.textContent = '';
      if (!query) return;
      load().then(function (data) {
        if (input.value.trim() !== query) return;
        var hits = search(data, query, 8);
        status.textContent = hits.length ? hits.length + (hits.length === 1 ? ' result' : ' results') : 'Nothing found for \u201c' + query + '\u201d.';
        hits.forEach(function (hit) {
          var li = document.createElement('li');
          var a = document.createElement('a');
          a.href = hit.entry.url;
          var t = document.createElement('span');
          t.className = 'hit-title';
          t.textContent = hit.entry.heading ? hit.entry.title + ': ' + hit.entry.heading : hit.entry.title;
          var s = document.createElement('span');
          s.className = 'hit-snippet';
          s.textContent = hit.snippet;
          a.appendChild(t);
          a.appendChild(s);
          li.appendChild(a);
          list.appendChild(li);
        });
      });
    }

    input.addEventListener('focus', load, { once: true });
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { input.value = ''; render(); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
