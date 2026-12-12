// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  AddCreatorInput,
  Canvas,
  CreateCanvasConnectorsInput,
  CreateCanvasInput,
  CreateCanvasItemsInput,
  CreateItemInput,
  CreatePageInput,
  ItemDetail,
  Page,
  Workspace,
} from '@notebarn/core';
import { type GuideKey, TOUR_EXAMPLE, type TourStepDef } from '@notebarn/guide-content';
import { getCitationSettings, setCitationStyle } from '../citationStyle';
import { t } from '../i18n';
import { ipc } from '../ipc';
import { writeNewPageDocument } from '../pageDocument';
import { createSampleWorkspace } from '../sampleWorkspace';
import { bold, citation, doc, paperLink, paragraph, text } from '../templates/docBuilder';
import { makeSamplePdf } from './samplePdf';
import { emitTourSignal, watchTourWorkspace, withoutTourSignals } from './signals';

/** Whether a workspace is the one the tour made. Its name starts with the fixed prefix. */
export const isTourWorkspace = (workspace: Pick<Workspace, 'slug'>): boolean =>
  workspace.slug.startsWith(TOUR_EXAMPLE.workspaceSlug);

export const findTourWorkspace = (workspaces: Workspace[]): Workspace | undefined =>
  workspaces.find(isTourWorkspace);

const say = (key: GuideKey) => t(key);

/**
 * Every change the tour makes goes through here, and each one refuses a workspace that is not the
 * tour's own. The tour has no other way to write, so a person's own library cannot be reached.
 */
function guarded(sampleId: string) {
  const only = (workspaceId: string) => {
    if (workspaceId !== sampleId) throw new Error(t('tour.refused_not_sample'));
  };
  return {
    createItem: async (input: CreateItemInput) => {
      only(input.workspaceId);
      return ipc.createItem(input);
    },
    importPdf: async (input: Parameters<typeof ipc.importPdf>[0]) => {
      only(input.workspaceId);
      return ipc.importPdf(input);
    },
    createPage: async (input: CreatePageInput) => {
      only(input.workspaceId);
      return ipc.createPage(input);
    },
    createCanvas: async (input: CreateCanvasInput) => {
      only(input.workspaceId);
      return ipc.createCanvas(input);
    },
    createCanvasItems: async (input: CreateCanvasItemsInput) => {
      only(input.workspaceId);
      return ipc.createCanvasItems(input);
    },
    createCanvasConnectors: async (input: CreateCanvasConnectorsInput) => {
      only(input.workspaceId);
      return ipc.createCanvasConnectors(input);
    },
    createAnnotation: async (input: Parameters<typeof ipc.createAnnotation>[0]) => {
      only(input.workspaceId);
      return ipc.createAnnotation(input);
    },
    writePage: async (
      workspaceId: string,
      pageId: string,
      content: Parameters<typeof writeNewPageDocument>[2],
    ) => {
      only(workspaceId);
      return writeNewPageDocument(workspaceId, pageId, content);
    },
    startVerification: async (workspaceId: string, referenceIds: string[]) => {
      only(workspaceId);
      return ipc.startVerification(workspaceId, referenceIds);
    },
  };
}

export type TourWrites = ReturnType<typeof guarded>;

/** The tour's way to write. `sampleId` is the only workspace it will touch. */
export const tourWrites = (sampleId: string): TourWrites => guarded(sampleId);

const creator = (): AddCreatorInput => ({
  creatorType: 'author',
  firstName: say(TOUR_EXAMPLE.paper.firstNameKey),
  lastName: say(TOUR_EXAMPLE.paper.lastNameKey),
  literalName: null,
  orcid: null,
  position: 0,
});

/** Makes the tour's workspace with its sample library and the example paper with its PDF. */
export async function createTourWorkspace(): Promise<Workspace> {
  const suffix = Math.random().toString(36).slice(2, 8);
  const workspace = await ipc.createWorkspace({
    name: say('guide.sample.name'),
    slug: `${TOUR_EXAMPLE.workspaceSlug}-${suffix}`,
    icon: TOUR_EXAMPLE.workspaceIcon,
    description: say('guide.sample.description'),
  });
  try {
    await withoutTourSignals(async () => {
      await createSampleWorkspace(workspace.id);
      const writes = tourWrites(workspace.id);
      const pdf = await makeSamplePdf({
        notice: say('guide.example.pdf_notice'),
        heading: say('guide.example.pdf_heading'),
        first: say('guide.example.pdf_p1'),
        second: say('guide.example.pdf_p2'),
        quote: say('guide.example.highlight_quote'),
      });
      const added = await writes.importPdf({
        workspaceId: workspace.id,
        title: say(TOUR_EXAMPLE.paper.titleKey),
        filename: 'sleep-and-memory-example.pdf',
        bytes: pdf.bytes,
      });
      const id = added.reference.id;
      await ipc.updateItem(id, {
        itemType: 'journalArticle',
        publicationTitle: say(TOUR_EXAMPLE.paper.venueKey),
        date: say(TOUR_EXAMPLE.paper.yearKey),
        status: 'to_read',
      });
      await ipc.addCreator(id, creator());
      await ipc.markSampleRecords(workspace.id, [{ entityType: 'reference', entityId: id }]);
    });
  } catch (error) {
    // Do not leave half a workspace behind.
    await ipc.deleteWorkspace(workspace.id).catch(() => undefined);
    throw error;
  }
  return workspace;
}

export interface ExamplePaper {
  referenceId: string;
  attachmentId: string | null;
  title: string;
}

/** The made-up paper with its PDF, found again by its title. */
export async function findExamplePaper(workspaceId: string): Promise<ExamplePaper | null> {
  const title = say(TOUR_EXAMPLE.paper.titleKey);
  const items = await ipc.listItems(workspaceId);
  const found = items.find((item) => item.title === title);
  if (!found) return null;
  const detail: ItemDetail = await ipc.getItem(found.id);
  const pdf = detail.attachments.find((a) => a.mimeType === 'application/pdf' && !a.deletedAt);
  return { referenceId: found.id, attachmentId: pdf?.id ?? null, title };
}

/** What the app shows to take the person to the right place; implemented by the main screen. */
export interface TourBridge {
  showLibrary(): void;
  openPaperPdf(paper: ExamplePaper): void;
  openPage(page: Page): Promise<void>;
  openCanvas(canvas: Canvas): void;
  openSettings(tab: 'library' | 'backups' | 'ai' | 'import'): void;
  closeSettings(): void;
  openCheckReferences(): void;
}

/** Moves to the screen a step is about, in the sample workspace. */
export async function goToStepScreen(
  step: TourStepDef,
  workspaceId: string,
  bridge: TourBridge,
): Promise<void> {
  switch (step.screen) {
    case 'library':
      bridge.closeSettings();
      bridge.showLibrary();
      break;
    case 'reader': {
      const paper = await findExamplePaper(workspaceId);
      if (paper?.attachmentId) {
        bridge.closeSettings();
        bridge.openPaperPdf(paper);
      }
      break;
    }
    default:
      // A page, a canvas, Backups and AI are the person's to open: the step points at the
      // button for each, and "Show me" opens them. Arriving must not finish a step by itself.
      bridge.closeSettings();
      break;
  }
}

async function makePage(
  writes: TourWrites,
  workspaceId: string,
  title: string,
  content: Parameters<TourWrites['writePage']>[2],
): Promise<Page> {
  const page = await writes.createPage({
    workspaceId,
    parentPageId: null,
    title,
    icon: null,
    coverUrl: null,
    position: null,
  });
  await writes.writePage(workspaceId, page.id, content);
  return page;
}

/** Whether a check of these references would ask a public service anything. */
async function checkWouldAskTheNetwork(referenceIds: string[]): Promise<boolean> {
  const plan = await ipc.planVerification(referenceIds);
  return plan.loads.some((load) => !load.switchedOff && load.requests > 0);
}

/**
 * "Show me": does what the step asks, in the sample workspace only. The check step is the one
 * exception to doing it all: when it would ask a public service, the person presses Check.
 */
export async function showMe(
  step: TourStepDef,
  workspaceId: string,
  bridge: TourBridge,
): Promise<void> {
  const writes = tourWrites(workspaceId);
  const paper = await findExamplePaper(workspaceId);
  let finished = true;
  switch (step.id) {
    case 'library': {
      bridge.showLibrary();
      await writes.createItem({
        workspaceId,
        itemType: 'journalArticle',
        title: say(TOUR_EXAMPLE.addedPaperTitleKey),
        abstractText: null,
        publicationTitle: say(TOUR_EXAMPLE.paper.venueKey),
        date: say(TOUR_EXAMPLE.paper.yearKey),
        volume: null,
        issue: null,
        pages: null,
        publisher: null,
        language: 'en',
        doi: null,
        isbn: null,
        arxivId: null,
        pmid: null,
        url: null,
        citationKey: null,
        extraFields: null,
        status: 'to_read',
        creators: [creator()],
        collectionIds: null,
        tags: null,
      });
      break;
    }
    case 'reader': {
      if (!paper?.attachmentId) break;
      const pdf = await makeSamplePdf({
        notice: say('guide.example.pdf_notice'),
        heading: say('guide.example.pdf_heading'),
        first: say('guide.example.pdf_p1'),
        second: say('guide.example.pdf_p2'),
        quote: say('guide.example.highlight_quote'),
      });
      const quote = say(TOUR_EXAMPLE.highlightQuoteKey);
      await writes.createAnnotation({
        workspaceId,
        attachmentId: paper.attachmentId,
        pageNumber: 1,
        annotationType: 'highlight',
        text: quote,
        comment: say(TOUR_EXAMPLE.highlightNoteKey),
        color: 'yellow',
        positionData: JSON.stringify({
          normalizedRects: pdf.quoteRects,
          textAnchor: { exact: quote, prefix: pdf.prefix, suffix: pdf.suffix },
        }),
      });
      // The paper may already be open: tell the reader to read its highlights again.
      window.dispatchEvent(
        new CustomEvent('notebarn:annotations-changed', { detail: paper.attachmentId }),
      );
      bridge.openPaperPdf(paper);
      break;
    }
    case 'write': {
      if (!paper) break;
      const page = await makePage(
        writes,
        workspaceId,
        say(TOUR_EXAMPLE.pageTitleKey),
        doc(
          paragraph(text(say(TOUR_EXAMPLE.pageTextKey))),
          paragraph(bold('→ '), paperLink(paper.referenceId, paper.title, null)),
        ),
      );
      await bridge.openPage(page);
      break;
    }
    case 'canvas': {
      const canvas = await writes.createCanvas({
        workspaceId,
        name: say(TOUR_EXAMPLE.canvasNameKey),
      });
      const card = (x: number, key: GuideKey) => ({
        itemType: 'card',
        x,
        y: 120,
        width: 220,
        height: 100,
        textPreview: say(key),
      });
      const made = await writes.createCanvasItems({
        workspaceId,
        canvasId: canvas.id,
        items: [
          card(60, TOUR_EXAMPLE.cardQuestionKey),
          card(380, TOUR_EXAMPLE.cardEvidenceKey),
          ...(paper
            ? [
                {
                  itemType: 'reference',
                  sourceType: 'reference',
                  sourceId: paper.referenceId,
                  x: 220,
                  y: 320,
                  width: 260,
                  height: 110,
                },
              ]
            : []),
        ],
      });
      const [from, to] = made;
      if (from && to) {
        await writes.createCanvasConnectors({
          workspaceId,
          canvasId: canvas.id,
          connectors: [{ fromItemId: from.id, toItemId: to.id }],
        });
      }
      bridge.openCanvas(canvas);
      break;
    }
    case 'cite': {
      if (!paper) break;
      const page = await makePage(
        writes,
        workspaceId,
        say(TOUR_EXAMPLE.pageTitleKey),
        doc(
          paragraph(text(say(TOUR_EXAMPLE.pageTextKey)), text(' '), citation(paper.referenceId)),
          { type: 'bibliographyBlock' },
        ),
      );
      await bridge.openPage(page);
      emitTourSignal('bibliography-shown', workspaceId);
      switchStyleForTour();
      break;
    }
    case 'check': {
      const items = await ipc.listItems(workspaceId);
      const ids = items.map((item) => item.id);
      if (await checkWouldAskTheNetwork(ids)) {
        // The Check dialog tells the person what will be sent; nothing goes before they press it.
        bridge.showLibrary();
        bridge.openCheckReferences();
        finished = false;
      } else {
        await writes.startVerification(workspaceId, ids);
        bridge.showLibrary();
        bridge.openCheckReferences();
        emitTourSignal('result-read', workspaceId);
      }
      break;
    }
    case 'backups':
      bridge.openSettings('backups');
      await ipc.backupNow();
      break;
    case 'ai':
      bridge.openSettings('ai');
      emitTourSignal('ai-settings-opened', workspaceId);
      break;
    default:
      break;
  }
  if (finished) {
    for (const goal of step.goals) emitTourSignal(goal.signal, workspaceId);
  }
}

let previousStyle: string | null = null;

/** Show me for the citation style picks a different style and remembers the person's own. */
function switchStyleForTour(): void {
  const current = getCitationSettings().styleId;
  previousStyle ??= current;
  setCitationStyle(current === 'ieee' ? 'apa' : 'ieee');
}

/** Puts the person's own citation style back, if the tour changed it. */
export function restoreCitationStyle(): void {
  if (previousStyle !== null) setCitationStyle(previousStyle);
  previousStyle = null;
}

/** Starts watching a workspace for the tour, and stops when given nothing. */
export function watchTour(workspaceId: string | null): void {
  watchTourWorkspace(workspaceId);
}
