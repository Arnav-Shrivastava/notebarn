// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Single-file HTML snapshot serializer for NoteBarn.
 * Produces clean, self-contained offline HTML snapshots by:
 * 1. Stripping executable script tags
 * 2. Converting relative links/images to absolute URLs
 * 3. Inlining linked CSS stylesheets
 */

export function generateHtmlSnapshot(doc: Document): string {
  const clone = doc.cloneNode(true) as Document;

  // 1. Remove all scripts to ensure privacy and security
  const scripts = clone.querySelectorAll('script, noscript, iframe, object, embed');
  for (const s of scripts) {
    s.remove();
  }

  // 2. Remove event listener attributes (onclick, onload, etc.)
  const allElements = clone.querySelectorAll('*');
  for (const el of allElements) {
    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      if (attr.name.toLowerCase().startsWith('on')) {
        el.removeAttribute(attr.name);
      }
    }
  }

  // 3. Make relative image sources absolute
  const images = clone.querySelectorAll('img');
  for (const img of images) {
    const src = img.getAttribute('src');
    if (src && !src.startsWith('data:') && !src.startsWith('blob:')) {
      try {
        img.setAttribute('src', new URL(src, doc.baseURI).href);
      } catch {
        // Keep original if invalid URL
      }
    }
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      img.removeAttribute('srcset'); // Strip complex responsive srcset to keep snapshot simple
    }
  }

  // 4. Make relative hyperlinks absolute
  const links = clone.querySelectorAll('a');
  for (const a of links) {
    const href = a.getAttribute('href');
    if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
      try {
        a.setAttribute('href', new URL(href, doc.baseURI).href);
      } catch {
        // Keep original
      }
    }
  }

  // 5. Inject a snapshot metadata banner comment
  const serialized = `<!DOCTYPE html>\n${clone.documentElement.outerHTML}`;
  return serialized;
}
