// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';

/**
 * A message with marked-up parts in it. The message keeps `{name}` where each part goes, so a
 * translation can put it where its sentence needs it.
 */
export function richText(message: string, parts: Record<string, React.ReactNode>) {
  let at = 0;
  return message.split(/(\{\w+\})/).map((piece) => {
    const name = /^\{(\w+)\}$/.exec(piece)?.[1];
    const start = at;
    at += piece.length;
    return (
      <React.Fragment key={start}>{name && name in parts ? parts[name] : piece}</React.Fragment>
    );
  });
}
