// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { detectPageMetadata } from './detectors';
import { enqueueCapture, flushQueue, getConfig, sendCaptureToBridge } from './queue';
import { generateHtmlSnapshot } from './snapshot';
import type {
  BridgeContextResponse,
  CaptureOptions,
  CapturePayload,
  DetectedMetadata,
} from './types';

interface PopupState {
  metadata: DetectedMetadata | null;
  isConnected: boolean;
  isPaired: boolean;
  port: number;
  token: string;
  collections: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
  isCapturing: boolean;
  captureResult: { success: boolean; message: string; queued?: boolean } | null;
}

const state: PopupState = {
  metadata: null,
  isConnected: false,
  isPaired: false,
  port: 23120,
  token: '',
  collections: [],
  tags: [],
  isCapturing: false,
  captureResult: null,
};

async function initPopup(): Promise<void> {
  const config = await getConfig();
  state.port = config.port;
  state.token = config.token;

  // 1. Detect page metadata from active tab
  await loadActiveTabMetadata();

  // 2. Check desktop bridge status
  await checkBridgeStatus();

  // 3. Render popup
  render();
}

async function loadActiveTabMetadata(): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      if (activeTab?.id && activeTab.url) {
        // Try requesting metadata from content script
        try {
          const resp = await chrome.tabs.sendMessage(activeTab.id, { type: 'GET_PAGE_METADATA' });
          if (resp?.success && resp.metadata) {
            state.metadata = resp.metadata;
            return;
          }
        } catch (_msgErr) {
          // Content script not yet injected; execute directly in tab
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: activeTab.id },
              func: () => {
                return {
                  title: document.title,
                  url: window.location.href,
                  html: document.documentElement.outerHTML,
                };
              },
            });
            const res = results[0]?.result;
            if (res) {
              const parser = new DOMParser();
              const doc = parser.parseFromString(res.html, 'text/html');
              state.metadata = detectPageMetadata(doc, res.url);
              return;
            }
          } catch (_execErr) {
            // Fallback to tab title
          }
        }

        // Basic fallback from tab object
        state.metadata = {
          itemType: 'webpage',
          title: activeTab.title || activeTab.url,
          url: activeTab.url,
          creators: [],
          confidence: 'low',
          detectorName: 'tab_fallback',
        };
      }
    }
  } catch (err) {
    console.error('Failed to load active tab metadata:', err);
  }

  if (!state.metadata) {
    state.metadata = {
      itemType: 'webpage',
      title: 'Current Page',
      url: window.location.href,
      creators: [],
      confidence: 'low',
      detectorName: 'default',
    };
  }
}

async function checkBridgeStatus(): Promise<void> {
  try {
    const url = `http://127.0.0.1:${state.port}/api/v1/ping`;
    const headers: Record<string, string> = {};
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }

    const resp = await fetch(url, { headers, signal: AbortSignal.timeout(1500) });
    if (resp.ok) {
      const data = await resp.json();
      state.isConnected = true;
      state.isPaired = !!data.paired;

      if (state.isPaired) {
        // Load collections and tags
        await loadContext();
        // Automatically flush any pending offline captures
        flushQueue().catch(console.error);
      }
    } else {
      state.isConnected = false;
      state.isPaired = false;
    }
  } catch (_e) {
    state.isConnected = false;
    state.isPaired = false;
  }
}

async function loadContext(): Promise<void> {
  try {
    const url = `http://127.0.0.1:${state.port}/api/v1/context`;
    const resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${state.token}`,
      },
      signal: AbortSignal.timeout(2000),
    });
    if (resp.ok) {
      const ctx: BridgeContextResponse = await resp.json();
      state.collections = ctx.collections || [];
      state.tags = ctx.tags || [];
    }
  } catch (e) {
    console.warn('Could not load context from NoteBarn bridge:', e);
  }
}

function getItemTypeLabel(type: string): string {
  switch (type) {
    case 'journalArticle':
      return 'Journal Article';
    case 'preprint':
      return 'Preprint';
    case 'newspaperArticle':
      return 'News Article';
    case 'magazineArticle':
      return 'Article';
    case 'book':
      return 'Book';
    case 'report':
      return 'Report';
    default:
      return 'Web Page';
  }
}

function render(): void {
  const container = document.getElementById('app');
  if (!container || !state.metadata) return;

  const m = state.metadata;
  const authorNames = m.creators
    .map((c) => c.name || `${c.firstName || ''} ${c.lastName || ''}`.trim())
    .filter(Boolean)
    .join(', ');

  const hasPdf = !!m.pdfUrl;

  container.innerHTML = `
    <div class="popup-container">
      <div class="header">
        <div class="brand">
          <img src="icons/icon-48.png" alt="NoteBarn" class="brand-icon" />
          <span>NoteBarn</span>
        </div>
        <div class="status-badge">
          <span class="status-dot ${state.isConnected ? 'online' : 'offline'}"></span>
          <span>${state.isConnected ? (state.isPaired ? 'Connected' : 'Unpaired') : 'Offline'}</span>
        </div>
      </div>

      ${
        !state.isConnected
          ? `
        <div class="alert alert-warning">
          <span>NoteBarn is closed. Item will be queued and imported when NoteBarn opens.</span>
        </div>
      `
          : ''
      }

      ${
        state.isConnected && !state.isPaired
          ? `
        <div class="alert alert-warning">
          <span>Bridge is online but unpaired. Set pairing token in Settings &rarr; Connector.</span>
        </div>
      `
          : ''
      }

      ${
        state.captureResult
          ? `
        <div class="alert ${state.captureResult.success ? 'alert-success' : 'alert-warning'}">
          <span>${state.captureResult.message}</span>
        </div>
      `
          : ''
      }

      <div class="meta-card">
        <span class="item-type-badge">${getItemTypeLabel(m.itemType)}</span>
        <h3 class="item-title" title="${escapeHtml(m.title)}">${escapeHtml(m.title)}</h3>
        ${authorNames ? `<div class="item-authors" title="${escapeHtml(authorNames)}">${escapeHtml(authorNames)}</div>` : ''}
        ${m.publicationTitle || m.year ? `<div class="item-publication">${escapeHtml([m.publicationTitle, m.year].filter(Boolean).join(' · '))}</div>` : ''}
      </div>

      <div class="options-group">
        <label class="checkbox-label">
          <input type="checkbox" id="opt-item" checked />
          <span>Save reference metadata</span>
        </label>
        <label class="checkbox-label">
          <input type="checkbox" id="opt-pdf" ${hasPdf ? 'checked' : ''} ${!hasPdf ? 'title="No direct PDF detected"' : ''} />
          <span>Attach PDF ${hasPdf ? '(Detected)' : '(if available)'}</span>
        </label>
        <label class="checkbox-label">
          <input type="checkbox" id="opt-snapshot" />
          <span>Save single-file HTML snapshot</span>
        </label>
      </div>

      <div class="form-group">
        <label class="form-label" for="select-collection">Collection</label>
        <select id="select-collection">
          <option value="">None (Library Root)</option>
          ${state.collections.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="input-tags">Tags (comma-separated)</label>
        <input type="text" id="input-tags" placeholder="e.g. quantum, survey" />
      </div>

      <button id="btn-save" class="btn-primary" ${state.isCapturing ? 'disabled' : ''}>
        ${state.isCapturing ? 'Saving...' : state.isConnected && state.isPaired ? 'Save to NoteBarn' : 'Queue for NoteBarn'}
      </button>

      <div class="footer">
        <a id="link-options">Options & Settings</a>
        ${!state.isConnected ? '<a href="notebarn://open" id="link-launch">Launch NoteBarn</a>' : ''}
      </div>
    </div>
  `;

  // Attach event handlers
  document.getElementById('btn-save')?.addEventListener('click', handleSave);
  document.getElementById('link-options')?.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    }
  });
}

async function handleSave(): Promise<void> {
  if (!state.metadata || state.isCapturing) return;

  state.isCapturing = true;
  render();

  const optItem = (document.getElementById('opt-item') as HTMLInputElement)?.checked ?? true;
  const optPdf = (document.getElementById('opt-pdf') as HTMLInputElement)?.checked ?? false;
  const optSnapshot =
    (document.getElementById('opt-snapshot') as HTMLInputElement)?.checked ?? false;
  const collectionId =
    (document.getElementById('select-collection') as HTMLSelectElement)?.value || undefined;
  const rawTags = (document.getElementById('input-tags') as HTMLInputElement)?.value || '';
  const tags = rawTags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const captureOptions: CaptureOptions = {
    saveItem: optItem,
    savePdf: optPdf,
    saveSnapshot: optSnapshot,
    collectionId,
    tags,
  };

  let snapshotHtml: string | undefined;
  if (optSnapshot) {
    try {
      // Capture HTML from current DOM
      snapshotHtml = generateHtmlSnapshot(document);
    } catch (_snapErr) {
      // Ignore
    }
  }

  const payload: CapturePayload = {
    metadata: state.metadata,
    options: captureOptions,
    snapshotHtml,
  };

  if (state.isConnected && state.isPaired) {
    try {
      const res = await sendCaptureToBridge(state.port, state.token, payload);
      state.captureResult = {
        success: true,
        message: `Saved "${res.title}" to NoteBarn!`,
      };
    } catch (_err) {
      // If direct send fails, queue it
      await enqueueOffline(payload);
    }
  } else {
    // Offline queue
    await enqueueOffline(payload);
  }

  state.isCapturing = false;
  render();
}

async function enqueueOffline(payload: CapturePayload): Promise<void> {
  const queuedItem = {
    id: `queue_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    capturedAt: new Date().toISOString(),
    metadata: payload.metadata,
    options: payload.options,
    snapshotHtml: payload.snapshotHtml,
    status: 'queued' as const,
  };

  await enqueueCapture(queuedItem);
  state.captureResult = {
    success: true,
    queued: true,
    message: 'Saved, will import when NoteBarn opens.',
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Start popup
initPopup().catch(console.error);
