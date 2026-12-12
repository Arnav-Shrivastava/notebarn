// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export const CITATIONS_PACKAGE_NAME = '@notebarn/citations';

export function getCitationsVersion(): string {
  return '0.1.0';
}

export * from './checklist';
export * from './citation_key';
export * from './formatter';
export * from './identifiers';
export * from './requiredFields';
