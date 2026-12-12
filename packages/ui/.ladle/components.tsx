// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { GlobalProvider } from '@ladle/react';
import * as React from 'react';
import '../src/tokens.css';

export const Provider: GlobalProvider = ({ children, globalState }) => {
  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', globalState.theme);
  }, [globalState.theme]);

  return (
    <div
      style={{
        padding: '24px',
        minHeight: '100vh',
        backgroundColor: 'var(--bg-page)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      {children}
    </div>
  );
};
