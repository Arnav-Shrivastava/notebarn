// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { detectPageMetadata } from './detectors';
import type { DetectedMetadata } from './types';

// Run detection when page is loaded
function extractCurrentPage(): DetectedMetadata {
  return detectPageMetadata(document, window.location.href);
}

// Notify background worker of detected page type
try {
  const metadata = extractCurrentPage();
  if (chrome?.runtime?.sendMessage) {
    chrome.runtime.sendMessage({
      type: 'PAGE_DETECTED',
      metadata,
    });
  }
} catch (_e) {
  // Ignored in non-extension contexts or restricted origins
}

// Respond to popup requests for metadata
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === 'GET_PAGE_METADATA') {
      const meta = extractCurrentPage();
      sendResponse({ success: true, metadata: meta });
    }
    return true;
  });
}
