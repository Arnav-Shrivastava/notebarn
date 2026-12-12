// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';
import { snippetParts } from '../../lib/snippetParts';

/**
 * A search snippet. The text comes from titles, notes and PDFs that other people wrote, so it is
 * drawn as text: only the markers search puts around a match become bold, and anything else that
 * looks like HTML stays the characters it is.
 */
export function Snippet({ text }: { text: string }) {
  return (
    <>
      {snippetParts(text).map((part) =>
        part.match ? (
          <b key={part.start}>{part.text}</b>
        ) : (
          <React.Fragment key={part.start}>{part.text}</React.Fragment>
        ),
      )}
    </>
  );
}
