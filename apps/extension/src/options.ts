// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { clearQueue, flushQueue, getConfig, getQueue, saveConfig } from './queue';

async function initOptions(): Promise<void> {
  const container = document.getElementById('options-app');
  if (!container) return;

  const config = await getConfig();
  const queue = await getQueue();

  container.innerHTML = `
    <div>
      <h1 class="options-title">NoteBarn Connector Settings</h1>
      <p class="options-desc">Configure local loopback connection and manage offline capture queue.</p>

      <div class="section">
        <h2 class="section-title">Desktop App Connection</h2>
        
        <div class="field">
          <label for="cfg-port">Loopback Port</label>
          <input type="number" id="cfg-port" value="${config.port}" placeholder="23120" />
        </div>

        <div class="field">
          <label for="cfg-token">Pairing Token</label>
          <input type="password" id="cfg-token" value="${config.token}" placeholder="Paste token generated in Settings &rarr; Connector" />
        </div>

        <div class="button-row">
          <button id="btn-save-cfg" class="btn btn-primary">Save Settings</button>
          <button id="btn-test-conn" class="btn btn-secondary">Test Connection</button>
        </div>

        <div id="status-conn" style="display: none;"></div>
      </div>

      <div class="section">
        <h2 class="section-title">Offline Capture Queue</h2>
        <p style="font-size: 12px; color: var(--text-secondary); margin: 0;">
          Items captured while NoteBarn is closed are saved locally and automatically imported when NoteBarn opens.
        </p>

        <div style="font-size: 13px; font-weight: 500;">
          Queued items: <span id="queue-count">${queue.length}</span>
        </div>

        <div class="button-row">
          <button id="btn-flush-queue" class="btn btn-primary" ${queue.length === 0 ? 'disabled' : ''}>Sync Now</button>
          <button id="btn-clear-queue" class="btn btn-secondary" ${queue.length === 0 ? 'disabled' : ''}>Clear Queue</button>
        </div>

        <div id="status-queue" style="display: none;"></div>
      </div>
    </div>
  `;

  // Attach event handlers
  document.getElementById('btn-save-cfg')?.addEventListener('click', async () => {
    const port =
      parseInt((document.getElementById('cfg-port') as HTMLInputElement).value, 10) || 23120;
    const token = (document.getElementById('cfg-token') as HTMLInputElement).value.trim();
    await saveConfig({ port, token });

    const statusEl = document.getElementById('status-conn');
    if (statusEl) {
      statusEl.className = 'status-message status-success';
      statusEl.style.display = 'block';
      statusEl.textContent = 'Settings saved successfully.';
      setTimeout(() => {
        statusEl.style.display = 'none';
      }, 2500);
    }
  });

  document.getElementById('btn-test-conn')?.addEventListener('click', async () => {
    const port =
      parseInt((document.getElementById('cfg-port') as HTMLInputElement).value, 10) || 23120;
    const token = (document.getElementById('cfg-token') as HTMLInputElement).value.trim();
    const statusEl = document.getElementById('status-conn');
    if (!statusEl) return;

    statusEl.style.display = 'block';
    statusEl.className = 'status-message';
    statusEl.textContent = 'Pinging NoteBarn...';

    try {
      const resp = await fetch(`http://127.0.0.1:${port}/api/v1/ping`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(2000),
      });

      if (resp.ok) {
        const data = await resp.json();
        if (data.paired) {
          statusEl.className = 'status-message status-success';
          statusEl.textContent = `Connected and Paired with NoteBarn on port ${port}!`;
        } else {
          statusEl.className = 'status-message status-error';
          statusEl.textContent = `Connected to NoteBarn, but pairing token is invalid or missing.`;
        }
      } else {
        statusEl.className = 'status-message status-error';
        statusEl.textContent = `NoteBarn returned HTTP ${resp.status}.`;
      }
    } catch (_err) {
      statusEl.className = 'status-message status-error';
      statusEl.textContent = `Could not connect to NoteBarn on 127.0.0.1:${port}. Make sure NoteBarn is running.`;
    }
  });

  document.getElementById('btn-flush-queue')?.addEventListener('click', async () => {
    const statusQueue = document.getElementById('status-queue');
    if (statusQueue) {
      statusQueue.style.display = 'block';
      statusQueue.className = 'status-message';
      statusQueue.textContent = 'Syncing queued captures...';
    }

    const res = await flushQueue();
    const currentQueue = await getQueue();
    const countEl = document.getElementById('queue-count');
    if (countEl) countEl.textContent = String(currentQueue.length);

    if (statusQueue) {
      if (res.synced > 0) {
        statusQueue.className = 'status-message status-success';
        statusQueue.textContent = `Successfully synced ${res.synced} item(s) to NoteBarn.`;
      } else if (res.failed > 0) {
        statusQueue.className = 'status-message status-error';
        statusQueue.textContent = `Failed to sync ${res.failed} item(s). Ensure NoteBarn is open and paired.`;
      } else {
        statusQueue.className = 'status-message status-success';
        statusQueue.textContent = 'No queued items to sync.';
      }
    }
  });

  document.getElementById('btn-clear-queue')?.addEventListener('click', async () => {
    await clearQueue();
    const countEl = document.getElementById('queue-count');
    if (countEl) countEl.textContent = '0';
    const statusQueue = document.getElementById('status-queue');
    if (statusQueue) {
      statusQueue.className = 'status-message status-success';
      statusQueue.style.display = 'block';
      statusQueue.textContent = 'Queue cleared.';
      setTimeout(() => {
        statusQueue.style.display = 'none';
      }, 2000);
    }
  });
}

initOptions().catch(console.error);
