// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@notebarn/core';
import { ipc } from '../ipc';
import { writeNewPageDocument } from '../pageDocument';
import type { PageTemplate } from './templates';

/**
 * Makes a page from a template, at the top level of the workspace. Templates that include a
 * database create it first, so the page opens with it already in place.
 */
export async function createPageFromTemplate(
  workspaceId: string,
  template: PageTemplate,
): Promise<Page> {
  const built = await template.build(workspaceId);
  const page = await ipc.createPage({
    workspaceId,
    parentPageId: null,
    title: built.title,
    icon: built.icon,
    coverUrl: null,
    position: null,
  });
  await writeNewPageDocument(workspaceId, page.id, built.doc);
  return page;
}
