// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import * as ReactDOM from 'react-dom/client';
import { App } from './App';
import { RecoveryScreen } from './components/backups/RecoveryScreen';
import './index.css';
import { installLinkGuard } from './lib/externalLinks';
import { ipc } from './lib/ipc';
import { installPackageText } from './lib/packageText';

const rootElement = document.getElementById('root');

/**
 * The Quick Capture window loads this same page with `?window=quick-capture`. It gets only the
 * small capture screen, so it opens fast and never runs the main app's start-up work.
 */
async function start() {
  if (!rootElement) return;
  installPackageText();
  installLinkGuard();
  let screen: React.ReactElement;
  if (new URLSearchParams(window.location.search).get('window') === 'quick-capture') {
    const { QuickCaptureWindow } = await import('./components/quickcapture/QuickCaptureWindow');
    screen = <QuickCaptureWindow />;
  } else {
    const reason = await ipc.recoveryStatus().catch(() => null);
    screen = reason ? <RecoveryScreen reason={reason} /> : <App />;
  }
  ReactDOM.createRoot(rootElement).render(<React.StrictMode>{screen}</React.StrictMode>);

  // The canvas benchmark runs only in development builds; production builds drop this branch.
  if (import.meta.env.DEV) {
    const asked =
      new URLSearchParams(window.location.search).get('bench') === 'canvas' ||
      import.meta.env.VITE_NOTEBARN_BENCH === 'canvas';
    if (asked) {
      const { startCanvasBench } = await import('./components/canvas/bench/canvasBench');
      void startCanvasBench().catch((err) => console.error('Canvas benchmark failed:', err));
    }
  }
}

void start();
