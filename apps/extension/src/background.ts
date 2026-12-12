// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { flushQueue } from './queue';
import type { DetectedMetadata } from './types';

// Periodic alarm to flush offline queue if desktop app comes online
if (typeof chrome !== 'undefined' && chrome.alarms) {
  chrome.alarms.create('flush_offline_queue', { periodInMinutes: 2 });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'flush_offline_queue') {
      flushQueue().catch((err) => {
        console.debug('Periodic offline queue flush attempt:', err);
      });
    }
  });
}

// Background startup
if (typeof chrome !== 'undefined' && chrome.runtime?.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    flushQueue().catch(console.error);
  });
}

// Handle runtime messages
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'PAGE_DETECTED') {
      const metadata: DetectedMetadata = message.metadata;
      const tabId = sender.tab?.id;
      if (tabId && metadata) {
        if (metadata.confidence === 'high') {
          chrome.action.setBadgeText({ tabId, text: 'DOC' });
          chrome.action.setBadgeBackgroundColor({ tabId, color: '#2563eb' });
        } else {
          chrome.action.setBadgeText({ tabId, text: '' });
        }
      }
      sendResponse({ received: true });
    } else if (message.type === 'FLUSH_QUEUE') {
      flushQueue()
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ error: String(err) }));
      return true;
    }
    return true;
  });
}
