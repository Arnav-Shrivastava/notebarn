// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type {
  Canvas,
  ChatPassage,
  ChatScope,
  CollectionWithCount,
  CreateWorkspaceInput,
  Database as DatabaseRecord,
  Page,
  SearchResultItem,
  TagWithCount,
  Workspace,
} from '@notebarn/core';
import {
  type BreadcrumbItem,
  Button,
  EmptyState,
  LayoutGrid,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Toaster,
  useToast,
} from '@notebarn/ui';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import {
  BookOpen,
  BookOpenText,
  CalendarDays,
  CopyCheck,
  FileText,
  GraduationCap,
  HelpCircle,
  Highlighter,
  Inbox,
  LayoutTemplate,
  Library,
  ListOrdered,
  MessageSquareText,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Plus,
  Rss,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import * as React from 'react';
import { onAskSources, type ScopeChoice, scopeKey } from './components/ai/chat/askEvents';
import {
  onReadingHelp,
  type ReadingRequest,
  requestReadingHelp,
} from './components/ai/reading/readingEvents';
import { AddToCanvasDialog } from './components/canvas/AddToCanvasDialog';
import {
  CanvasFromCollectionDialog,
  type CanvasFromCollectionOptions,
} from './components/canvas/CanvasFromCollectionDialog';
import type { OpenPdfTarget } from './components/canvas/CanvasSurface';
import { CanvasView } from './components/canvas/CanvasView';
import { CANVAS_COMMANDS, canvasCommandKey } from './components/canvas/canvasCommands';
import { PickerDialog, type PickerOption } from './components/canvas/PickerDialog';
import { DatabaseView } from './components/database/DatabaseView';
import { FeedView } from './components/feed/FeedView';
import { GraphView } from './components/graph/GraphView';
import { ChecklistPanel } from './components/integrity/ChecklistPanel';
import { PeekPanel } from './components/layout/PeekPanel';
import { SidebarContainer } from './components/layout/SidebarContainer';
import { TopBar } from './components/layout/TopBar';
import { ManuscriptPanel } from './components/manuscript/ManuscriptPanel';
import { SAMPLE_CLEARED_EVENT, SampleDataBanner } from './components/onboarding/SampleDataBanner';
import { WelcomeDialog } from './components/onboarding/WelcomeDialog';
import { PageView } from './components/page/PageView';
import { CommandPalette, type PaletteCommand } from './components/palette/CommandPalette';
import { PdfViewer } from './components/reader/PdfViewer';
import { SettingsModal } from './components/settings/SettingsModal';
import { Sidebar } from './components/sidebar/Sidebar';
import { StudyView } from './components/study/StudyView';
import { TabBar, type TabData } from './components/tabs/TabBar';
import { TemplateGallery } from './components/templates/TemplateGallery';
import { SampleWorkspaceBanner } from './components/tour/SampleWorkspaceBanner';
import { TourHost, type TourHostBridge } from './components/tour/TourHost';
import { TrashModal } from './components/trash/TrashModal';
import { DuplicatesView } from './components/views/DuplicatesView';
import { HighlightsView } from './components/views/HighlightsView';
import { InboxView } from './components/views/InboxView';
import { LibraryView } from './components/views/LibraryView';
import { ReadingQueueView } from './components/views/ReadingQueueView';
import { SearchView } from './components/views/SearchView';
import { rememberActiveWorkspace } from './lib/activeWorkspace';
import { refreshCanvasDirectory, useCanvasDirectory } from './lib/canvasDirectory';
import {
  registerSelectionTable,
  requestRevealItem,
  unregisterSelectionTable,
} from './lib/canvasSelectionViews';
import { CHECKLIST_EVENT } from './lib/checklist';
import { openDailyNote } from './lib/dailyNotes';
import { todayDay } from './lib/database/dates';
import { setPageDirectory } from './lib/entityDirectory';
import { onFeedChanged } from './lib/feedEvents';
import { t } from './lib/i18n';
import { onInboxChanged } from './lib/inbox';
import { ipc } from './lib/ipc';
import { MANUSCRIPT_EVENT } from './lib/manuscript';
import { isFirstRun, markOnboardingDone, showSampleBanner } from './lib/onboarding';
import { revealCitation } from './lib/revealCitation';
import { createSampleWorkspace } from './lib/sampleWorkspace';
import { formatShortcut, ShortcutRegistry } from './lib/shortcuts';
import { createPageFromTemplate } from './lib/templates/createFromTemplate';
import type { PageTemplate } from './lib/templates/templates';
import { tourController } from './lib/tour/controller';
import { isTourWorkspace } from './lib/tour/sampleTour';
import { useTourProgress } from './lib/tour/store';
import { startAutomaticUpdateChecks } from './lib/updates';

// The chat panel is only needed once someone asks a question, so it is loaded then, not at start-up.
const ReadingHelpPanel = React.lazy(() =>
  import('./components/ai/reading/ReadingHelpPanel').then((m) => ({
    default: m.ReadingHelpPanel,
  })),
);
const AskSourcesPanel = React.lazy(() =>
  import('./components/ai/chat/AskSourcesPanel').then((m) => ({ default: m.AskSourcesPanel })),
);

interface TabHistoryItem {
  type:
    | 'page'
    | 'library'
    | 'reading-queue'
    | 'pdf'
    | 'highlights'
    | 'duplicates'
    | 'search'
    | 'graph'
    | 'study'
    | 'inbox'
    | 'feed'
    | 'database'
    | 'canvas';
  pageId?: string;
  databaseId?: string;
  canvasId?: string;
  attachmentId?: string;
  referenceId?: string;
  initialPage?: number;
  initialAnnotationId?: string;
  /** Words to mark on the page the reader opens at (a passage an answer pointed to). */
  initialQuote?: string;
  searchQuery?: string;
  canvasSelection?: { canvasId: string; canvasName: string; itemIds: string[] };
  title: string;
  icon?: string | null;
}

interface FullTab extends TabData {
  history: TabHistoryItem[];
  historyIndex: number;
}

const STORAGE_KEY_THEME = 'notebarn_theme';
const STORAGE_KEY_FONT = 'notebarn_font';
const STORAGE_KEY_SIZE = 'notebarn_text_size';
const STORAGE_KEY_SIDEBAR_WIDTH = 'notebarn_sidebar_width';
const STORAGE_KEY_SIDEBAR_COLLAPSED = 'notebarn_sidebar_collapsed';

export function App() {
  const { toast } = useToast();

  // The first time the background worker has PDFs to read, say so once. It starts a few seconds
  // after launch, so look a little later. Saying so is all this does: no request, no new region.
  React.useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        const status = await ipc.getBackgroundWorkStatus();
        if (status.noticeSeen || status.queued + status.running === 0) return;
        toast({
          title: t('background.notice_title'),
          description: t('background.notice_body'),
        });
        await ipc.dismissBackgroundWorkNotice();
      } catch {
        // The notice is a courtesy; the work goes on without it.
      }
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // A restore happens before the library opens, so its outcome is told here.
  React.useEffect(() => {
    ipc
      .takeRestoreNotice()
      .then((notice) => {
        if (!notice) return;
        const done = notice.imported ? 'backups.imported' : 'backups.restored';
        const failed = notice.imported
          ? ({ title: 'backups.import_failed', help: 'backups.import_failed_help' } as const)
          : ({ title: 'backups.restore_failed', help: 'backups.restore_failed_help' } as const);
        toast(
          notice.restored
            ? { title: t(done) }
            : { title: t(failed.title), description: t(failed.help), variant: 'danger' },
        );
      })
      .catch(console.error);
  }, [toast]);

  // Updates (stage O7): say what happened to the last one, and look for a newer version if the
  // person turned that on.
  React.useEffect(() => {
    ipc
      .takeUpdateNotice()
      .then((notice) => {
        if (!notice) return;
        const key = notice.kind === 'rolledBack' ? 'rolled_back' : 'not_installed';
        toast({
          title: t(`updates.${key}_title`),
          description: t(`updates.${key}_body`, { from: notice.from, to: notice.to }),
          variant: 'danger',
        });
      })
      .catch(console.error);
    return startAutomaticUpdateChecks((offer) => {
      toast({
        title: t('updates.toast_title', { version: offer.version }),
        description: t('updates.toast_body'),
      });
    });
  }, [toast]);

  const [platform, setPlatform] = React.useState<'macos' | 'windows' | 'linux'>('windows');

  // Workspaces and Pages
  const [workspaces, setWorkspaces] = React.useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = React.useState<Workspace | null>(null);
  const [pages, setPages] = React.useState<Page[]>([]);
  // Pages that belong to database rows. They open in tabs but stay out of the sidebar tree.
  const [rowPages, setRowPages] = React.useState<Page[]>([]);
  const [databases, setDatabases] = React.useState<DatabaseRecord[]>([]);
  const [isLoadingPages, setIsLoadingPages] = React.useState(false);
  const [workspaceCollections, setWorkspaceCollections] = React.useState<CollectionWithCount[]>([]);
  const [workspaceTags, setWorkspaceTags] = React.useState<TagWithCount[]>([]);

  const canvasDirectory = useCanvasDirectory();

  // The Quick Capture window is a separate window; it files into the workspace open here.
  React.useEffect(() => {
    if (activeWorkspace) rememberActiveWorkspace(activeWorkspace.id);
  }, [activeWorkspace]);

  // How many papers in the Feed nobody has looked at. Read from this computer: no request. The
  // timer can add some while the app is open, so it is read again once a minute.
  const [feedCount, setFeedCount] = React.useState(0);
  React.useEffect(() => {
    if (!activeWorkspace) return;
    const workspaceId = activeWorkspace.id;
    const load = () => ipc.feedNewCount(workspaceId).then(setFeedCount).catch(console.error);
    void load();
    const timer = window.setInterval(load, 60_000);
    const stop = onFeedChanged(load);
    return () => {
      window.clearInterval(timer);
      stop();
    };
  }, [activeWorkspace]);

  // How many captures are waiting in the Inbox.
  const [inboxCount, setInboxCount] = React.useState(0);
  React.useEffect(() => {
    if (!activeWorkspace) return;
    const workspaceId = activeWorkspace.id;
    const load = () => ipc.countInboxItems(workspaceId).then(setInboxCount).catch(console.error);
    void load();
    return onInboxChanged(load);
  }, [activeWorkspace]);

  React.useEffect(() => {
    if (!activeWorkspace) return;
    const load = () =>
      ipc.listDatabases(activeWorkspace.id).then(setDatabases).catch(console.error);
    void load();
    window.addEventListener('notebarn:database-changed', load);
    return () => window.removeEventListener('notebarn:database-changed', load);
  }, [activeWorkspace]);

  // Canvases of the active workspace, kept in a directory the sidebar and wikilinks read.
  React.useEffect(() => {
    if (!activeWorkspace) return;
    const workspaceId = activeWorkspace.id;
    const load = () => {
      refreshCanvasDirectory(workspaceId).catch(console.error);
    };
    load();
    window.addEventListener('notebarn:canvases-changed', load);
    return () => window.removeEventListener('notebarn:canvases-changed', load);
  }, [activeWorkspace]);

  React.useEffect(() => {
    if (activeWorkspace) {
      ipc.listCollections(activeWorkspace.id).then(setWorkspaceCollections).catch(console.error);
      ipc.listTags(activeWorkspace.id).then(setWorkspaceTags).catch(console.error);
    }
  }, [activeWorkspace]);

  // Appearance & Preferences
  const [theme, setTheme] = React.useState<'light' | 'dark' | 'system'>(() => {
    return (localStorage.getItem(STORAGE_KEY_THEME) as 'light' | 'dark' | 'system') || 'system';
  });
  const [pageFont, setPageFont] = React.useState<'sans' | 'serif' | 'mono'>(() => {
    return (localStorage.getItem(STORAGE_KEY_FONT) as 'sans' | 'serif' | 'mono') || 'sans';
  });
  const [textSize, setTextSize] = React.useState<'small' | 'normal' | 'large'>(() => {
    return (localStorage.getItem(STORAGE_KEY_SIZE) as 'small' | 'normal' | 'large') || 'normal';
  });

  // Layout State
  const [sidebarWidth, setSidebarWidth] = React.useState<number>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_SIDEBAR_WIDTH);
    return saved ? Number(saved) : 240;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState<boolean>(() => {
    return localStorage.getItem(STORAGE_KEY_SIDEBAR_COLLAPSED) === 'true';
  });
  const [peekOpen, setPeekOpen] = React.useState<boolean>(false);
  const [peekItemId, setPeekItemId] = React.useState<string | null>(null);
  // The page whose pre-submission checklist is open beside the main view.
  const [checklistPage, setChecklistPage] = React.useState<Page | null>(null);
  // The page whose manuscript view is open there. One of the two is shown at a time.
  const [manuscriptPage, setManuscriptPage] = React.useState<Page | null>(null);
  React.useEffect(() => {
    const show = (page: Page | null, checklist: boolean) => {
      setChecklistPage(checklist ? page : null);
      setManuscriptPage(checklist ? null : page);
      setPeekOpen(false);
      setPeekItemId(null);
    };
    const check = (event: Event) => show((event as CustomEvent<Page>).detail, true);
    const write = (event: Event) => show((event as CustomEvent<Page>).detail, false);
    window.addEventListener(CHECKLIST_EVENT, check);
    window.addEventListener(MANUSCRIPT_EVENT, write);
    return () => {
      window.removeEventListener(CHECKLIST_EVENT, check);
      window.removeEventListener(MANUSCRIPT_EVENT, write);
    };
  }, []);

  // Modals & Palettes
  const [commandPaletteOpen, setCommandPaletteOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  // The tour opens Settings at a tab; the number tells a repeated request from the last one.
  const [settingsRequest, setSettingsRequest] = React.useState<{
    tab: string;
    nonce: number;
  } | null>(null);
  const [trashOpen, setTrashOpen] = React.useState(false);
  const tourProgress = useTourProgress();

  // Tabs and History
  const [tabs, setTabs] = React.useState<FullTab[]>([
    {
      id: 'initial-tab',
      type: 'page',
      title: t('app.welcome_to_notebarn'),
      icon: '📖',
      history: [
        {
          type: 'page',
          title: t('app.welcome_to_notebarn'),
          icon: '📖',
        },
      ],
      historyIndex: 0,
    },
  ]);
  const [activeTabId, setActiveTabId] = React.useState<string>('initial-tab');

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  // --- Open beside: a second tab to the right of the active one (not saved across restarts) ---
  const [besideTabId, setBesideTabId] = React.useState<string | null>(null);
  const [besideChooserOpen, setBesideChooserOpen] = React.useState(false);
  const besideTab =
    besideTabId && besideTabId !== activeTabId
      ? (tabs.find((tb) => tb.id === besideTabId) ?? null)
      : null;
  // A pane whose tab was closed goes away, so the layout returns to one pane.
  React.useEffect(() => {
    if (besideTabId && !tabs.some((tb) => tb.id === besideTabId)) setBesideTabId(null);
  }, [tabs, besideTabId]);

  // A renamed canvas shows its new name on every tab that has it open.
  React.useEffect(() => {
    setTabs((prev) => {
      let changed = false;
      const next = prev.map((tab) => {
        if (tab.type !== 'canvas' || !tab.canvasId) return tab;
        const live = canvasDirectory.find((c) => c.id === tab.canvasId);
        if (!live || (live.name === tab.title && live.icon === (tab.icon ?? null))) return tab;
        changed = true;
        return { ...tab, title: live.name, icon: live.icon };
      });
      return changed ? next : prev;
    });
  }, [canvasDirectory]);

  const activePage =
    pages.find((p) => p.id === activeTab?.pageId) ||
    rowPages.find((p) => p.id === activeTab?.pageId) ||
    null;

  // Wikilinks resolve titles through this list, so renames show up everywhere immediately.
  React.useEffect(() => {
    setPageDirectory(pages);
  }, [pages]);

  // A previewed reference belongs to the page it was opened from.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the visible page changes
  React.useEffect(() => {
    setPeekItemId(null);
  }, [activeTab?.id, activeTab?.pageId]);

  // Sync theme, font, and text size to DOM
  React.useEffect(() => {
    const root = document.documentElement;
    const isDark =
      theme === 'dark' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

    root.setAttribute('data-theme', isDark ? 'dark' : 'light');
    localStorage.setItem(STORAGE_KEY_THEME, theme);
  }, [theme]);

  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-font', pageFont);
    localStorage.setItem(STORAGE_KEY_FONT, pageFont);
  }, [pageFont]);

  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-size', textSize);
    localStorage.setItem(STORAGE_KEY_SIZE, textSize);
  }, [textSize]);

  // Persist sidebar state
  const handleSidebarWidthChange = (w: number) => {
    setSidebarWidth(w);
    localStorage.setItem(STORAGE_KEY_SIDEBAR_WIDTH, String(w));
  };

  const handleToggleSidebar = React.useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY_SIDEBAR_COLLAPSED, String(next));
      return next;
    });
  }, []);

  // Detect platform
  React.useEffect(() => {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('mac')) setPlatform('macos');
    else if (ua.includes('win')) setPlatform('windows');
    else setPlatform('linux');
  }, []);

  const [welcomeOpen, setWelcomeOpen] = React.useState(false);

  // Fetch workspaces & initial pages
  const isInitializedRef = React.useRef(false);
  const fetchWorkspacesAndPages = React.useCallback(async () => {
    if (isInitializedRef.current) return;
    isInitializedRef.current = true;

    try {
      let wsList = await ipc.listWorkspaces();
      if (wsList.length === 0) {
        // Create initial default workspace if empty
        const initialWs = await ipc.createWorkspace({
          name: t('app.my_workspace'),
          slug: 'my-workspace',
          icon: '🌿',
          description: null,
        });
        wsList = [initialWs];
      }
      setWorkspaces(wsList);
      const currentWs = wsList[0] || null;
      setActiveWorkspace(currentWs);

      if (currentWs) {
        setIsLoadingPages(true);
        let pageList = await ipc.listPages(currentWs.id);
        if (pageList.length === 0 && (await isFirstRun(currentWs.id))) {
          // A brand-new workspace: offer sample data instead of an empty page.
          setWelcomeOpen(true);
        } else if (pageList.length === 0) {
          // Create welcome page
          const welcome = await ipc.createPage({
            workspaceId: currentWs.id,
            parentPageId: null,
            title: t('app.welcome_to_notebarn'),
            icon: '📖',
            coverUrl: null,
            position: 1.0,
          });
          pageList = [welcome];
        }
        setPages(pageList);

        // Update initial tab with the first page if still unassigned
        const firstPage = pageList[0];
        if (firstPage) {
          setTabs((prevTabs) => {
            const first = prevTabs[0];
            if (
              prevTabs.length === 1 &&
              first &&
              first.id === 'initial-tab' &&
              first.type === 'page' &&
              !first.pageId
            ) {
              return [
                {
                  id: 'initial-tab',
                  type: 'page',
                  pageId: firstPage.id,
                  title: firstPage.title,
                  icon: firstPage.icon,
                  history: [
                    {
                      type: 'page',
                      pageId: firstPage.id,
                      title: firstPage.title,
                      icon: firstPage.icon,
                    },
                  ],
                  historyIndex: 0,
                },
              ];
            }
            return prevTabs;
          });
        }
      }
      // The library opened and the window is up, so a newly installed version has started.
      ipc.confirmAppStarted().catch(console.error);
    } catch (err) {
      console.error('Failed to load workspaces and pages:', err);
    } finally {
      setIsLoadingPages(false);
    }
  }, []);

  React.useEffect(() => {
    fetchWorkspacesAndPages();
  }, [fetchWorkspacesAndPages]);

  // Navigation & Tab Management
  const navigateTo = React.useCallback(
    (item: TabHistoryItem, inNewTab = false) => {
      if (inNewTab) {
        const newTabId = `tab-${Date.now()}`;
        const newTab: FullTab = {
          id: newTabId,
          type: item.type,
          pageId: item.pageId,
          databaseId: item.databaseId,
          canvasId: item.canvasId,
          attachmentId: item.attachmentId,
          referenceId: item.referenceId,
          initialPage: item.initialPage,
          initialAnnotationId: item.initialAnnotationId,
          initialQuote: item.initialQuote,
          canvasSelection: item.canvasSelection,
          searchQuery: item.searchQuery,
          title: item.title,
          icon: item.icon,
          history: [item],
          historyIndex: 0,
        };
        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(newTabId);
        return;
      }

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeTabId) return t;
          const nextHistory = t.history.slice(0, t.historyIndex + 1);
          nextHistory.push(item);
          return {
            ...t,
            type: item.type,
            pageId: item.pageId,
            databaseId: item.databaseId,
            canvasId: item.canvasId,
            attachmentId: item.attachmentId,
            referenceId: item.referenceId,
            initialPage: item.initialPage,
            initialAnnotationId: item.initialAnnotationId,
            initialQuote: item.initialQuote,
            canvasSelection: item.canvasSelection,
            searchQuery: item.searchQuery,
            title: item.title,
            icon: item.icon,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
          };
        }),
      );
    },
    [activeTabId],
  );

  // Listen to deep links
  const handleDeepLinkUrl = React.useCallback(
    async (rawUrl: string) => {
      try {
        const clean = rawUrl.replace(/^notebarn:\/\//, 'https://notebarn.local/');
        const parsed = new URL(clean);
        const parts = parsed.pathname.split('/').filter(Boolean);
        const targetType = parts[0];
        const targetId = parts[1];
        const pageParam = parsed.searchParams.get('page');
        const annotationParam = parsed.searchParams.get('annotation');
        const targetPage = pageParam ? parseInt(pageParam, 10) : undefined;

        if (targetType === 'item' && targetId) {
          try {
            const detail = await ipc.getItem(targetId);
            const pdfAttachment = detail?.attachments.find(
              (a) =>
                a.attachmentType === 'pdf' ||
                a.mimeType === 'application/pdf' ||
                a.filename.endsWith('.pdf'),
            );
            if (pdfAttachment) {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: pdfAttachment.id,
                  referenceId: targetId,
                  initialPage: targetPage,
                  initialAnnotationId: annotationParam || undefined,
                  title: detail.reference.title || pdfAttachment.filename,
                },
                true,
              );
            }
          } catch (e) {
            console.error('Failed to resolve deep link item:', e);
          }
        } else if (targetType === 'attachment' && targetId) {
          navigateTo(
            {
              type: 'pdf',
              attachmentId: targetId,
              initialPage: targetPage,
              initialAnnotationId: annotationParam || undefined,
              title: t('app.pdf_reader'),
            },
            true,
          );
        }
      } catch (err) {
        // The address is not logged: a link can carry an identifier or a code.
        console.error('Invalid deep link URL', err);
      }
    },
    [navigateTo],
  );

  React.useEffect(() => {
    let unlisten: (() => void) | undefined;
    onOpenUrl((urls) => {
      for (const url of urls) {
        handleDeepLinkUrl(url);
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch((e) => console.debug('Deep link listener unsupported in web:', e));

    const handleCustomUrl = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (customEvent.detail) {
        handleDeepLinkUrl(customEvent.detail);
      }
    };
    window.addEventListener('notebarn:open-url', handleCustomUrl);
    (window as unknown as { handleDeepLinkUrl?: (url: string) => void }).handleDeepLinkUrl =
      handleDeepLinkUrl;

    return () => {
      if (unlisten) unlisten();
      window.removeEventListener('notebarn:open-url', handleCustomUrl);
      delete (window as unknown as { handleDeepLinkUrl?: (url: string) => void }).handleDeepLinkUrl;
    };
  }, [handleDeepLinkUrl]);

  const handleSelectPage = React.useCallback(
    (page: Page, inNewTab = false) => {
      navigateTo(
        {
          type: 'page',
          pageId: page.id,
          title: page.title || t('page.untitled'),
          icon: page.icon,
        },
        inNewTab,
      );
    },
    [navigateTo],
  );

  const handleSelectView = React.useCallback(
    (
      view:
        | 'library'
        | 'reading-queue'
        | 'highlights'
        | 'duplicates'
        | 'search'
        | 'graph'
        | 'study'
        | 'inbox'
        | 'feed',
      searchQuery?: string,
    ) => {
      let title = t('sidebar.library');
      if (view === 'reading-queue') title = t('sidebar.reading_queue');
      else if (view === 'highlights') title = t('sidebar.highlights');
      else if (view === 'duplicates') title = t('sidebar.duplicates');
      else if (view === 'graph') title = t('sidebar.graph');
      else if (view === 'study') title = t('study.title');
      else if (view === 'inbox') title = t('sidebar.inbox');
      else if (view === 'feed') title = t('sidebar.feed');
      else if (view === 'search')
        title = searchQuery ? t('app.search', { searchQuery }) : t('sidebar.search');
      navigateTo({
        type: view,
        title,
        icon: null,
        searchQuery,
      });
    },
    [navigateTo],
  );

  const handleOpenDatabase = React.useCallback(
    (database: DatabaseRecord, inNewTab = false) => {
      navigateTo(
        {
          type: 'database',
          databaseId: database.id,
          title: database.name || t('sidebar.untitled_database'),
          icon: database.icon,
        },
        inNewTab,
      );
    },
    [navigateTo],
  );

  const handleCreateDatabase = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const created = await ipc.createDatabase({
        workspaceId: activeWorkspace.id,
        name: t('sidebar.untitled_database'),
      });
      // The change event reloads the sidebar list, so the new database is not added by hand.
      handleOpenDatabase(created);
    } catch (err) {
      console.error('Failed to create database:', err);
    }
  }, [activeWorkspace, handleOpenDatabase]);

  const handleOpenCanvas = React.useCallback(
    (canvas: Canvas, inNewTab = false) => {
      navigateTo(
        {
          type: 'canvas',
          canvasId: canvas.id,
          title: canvas.name || t('canvas.untitled'),
          icon: canvas.icon,
        },
        inNewTab,
      );
    },
    [navigateTo],
  );

  // "Open selection as table" and "as graph" on a canvas make a tab of their own.
  React.useEffect(() => {
    const open = (event: Event) => {
      const request = (
        event as CustomEvent<{
          kind: 'table' | 'graph';
          canvasId: string;
          canvasName: string;
          itemIds: string[];
        }>
      ).detail;
      if (!request || !activeWorkspace) return;
      const selection = {
        canvasId: request.canvasId,
        canvasName: request.canvasName,
        itemIds: request.itemIds,
      };
      if (request.kind === 'graph') {
        navigateTo(
          {
            type: 'graph',
            title: t('canvas.selection_graph_title', { name: request.canvasName }),
            icon: null,
            canvasSelection: selection,
          },
          true,
        );
        return;
      }
      ipc
        .openCanvasSelectionTable(activeWorkspace.id, request.canvasId, request.itemIds)
        .then((database) => {
          registerSelectionTable(database.id);
          navigateTo(
            {
              type: 'database',
              databaseId: database.id,
              title: database.name,
              icon: database.icon,
              canvasSelection: selection,
            },
            true,
          );
        })
        .catch((err) => {
          console.error('Failed to open the selection as a table:', err);
          toast({ title: t('canvas.selection_view_failed'), variant: 'danger' });
        });
    };
    window.addEventListener('notebarn:open-selection-view', open);
    return () => window.removeEventListener('notebarn:open-selection-view', open);
  }, [activeWorkspace, navigateTo, toast]);

  // A click on a row or node of a selection view shows the item on its canvas: in the tab that
  // already has the canvas, or in a new one.
  React.useEffect(() => {
    const reveal = (event: Event) => {
      const canvasId = (event as CustomEvent<{ canvasId: string }>).detail?.canvasId;
      if (!canvasId) return;
      const open = tabs.find((t) => t.type === 'canvas' && t.canvasId === canvasId);
      if (open) {
        setActiveTabId(open.id);
        return;
      }
      const canvas = canvasDirectory.find((c) => c.id === canvasId);
      if (canvas) handleOpenCanvas(canvas, true);
    };
    window.addEventListener('notebarn:reveal-canvas-item', reveal);
    return () => window.removeEventListener('notebarn:reveal-canvas-item', reveal);
  }, [tabs, canvasDirectory, handleOpenCanvas]);

  // The tables of canvas selections read their sources again when those change.
  React.useEffect(() => {
    const again = () => {
      for (const tab of tabs) {
        if (tab.canvasSelection && tab.type === 'database' && tab.databaseId) {
          window.dispatchEvent(
            new CustomEvent('notebarn:database-changed', {
              detail: { databaseId: tab.databaseId },
            }),
          );
        }
      }
    };
    const events = ['notebarn:references-changed', 'notebarn:canvases-changed'];
    for (const e of events) window.addEventListener(e, again);
    return () => {
      for (const e of events) window.removeEventListener(e, again);
    };
  }, [tabs]);

  // Ask your sources: a panel beside the work. It opens in the scope it was asked from.
  const [askOpen, setAskOpen] = React.useState(false);
  const [askLoaded, setAskLoaded] = React.useState(false);
  const [askScope, setAskScope] = React.useState<ChatScope>({
    scopeType: 'library',
    scopeId: null,
  });
  const openAskSources = React.useCallback(
    (scope?: ChatScope) => {
      const fromHere = (): ChatScope => {
        if (activeTab?.type === 'pdf' && activeTab.referenceId) {
          return { scopeType: 'paper', scopeId: activeTab.referenceId };
        }
        if (activeTab?.type === 'page' && activeTab.pageId) {
          return { scopeType: 'page', scopeId: activeTab.pageId };
        }
        if (activeTab?.type === 'canvas' && activeTab.canvasId) {
          return { scopeType: 'canvas', scopeId: activeTab.canvasId };
        }
        return { scopeType: 'library', scopeId: null };
      };
      if (activeWorkspace) {
        // Read the list again, so a collection made a moment ago can be chosen.
        void ipc
          .listCollections(activeWorkspace.id)
          .then(setWorkspaceCollections)
          .catch(() => undefined);
      }
      setAskScope(scope ?? fromHere());
      setAskLoaded(true);
      setAskOpen(true);
    },
    [activeTab, activeWorkspace],
  );
  React.useEffect(() => onAskSources((scope) => openAskSources(scope)), [openAskSources]);

  // Reading help: summary, explain, and what a paper cites. A panel beside the paper, loaded the
  // first time it is opened.
  const [readingOpen, setReadingOpen] = React.useState(false);
  const [readingLoaded, setReadingLoaded] = React.useState(false);
  const [readingRequest, setReadingRequest] = React.useState<ReadingRequest | null>(null);
  React.useEffect(
    () =>
      onReadingHelp((request) => {
        setReadingRequest(request);
        setReadingLoaded(true);
        setReadingOpen(true);
      }),
    [],
  );
  /** The paper in the open reader tab, if a paper is open. */
  const readingTarget = React.useMemo(
    () =>
      activeTab?.type === 'pdf' && activeTab.referenceId && activeTab.attachmentId
        ? {
            referenceId: activeTab.referenceId,
            attachmentId: activeTab.attachmentId,
            title: activeTab.title,
          }
        : null,
    [activeTab],
  );

  const askChoices: ScopeChoice[] = React.useMemo(() => {
    const choices: ScopeChoice[] = [];
    const add = (label: string, scope: ChatScope) =>
      choices.push({ key: scopeKey(scope), label, scope });
    if (activeTab?.type === 'pdf' && activeTab.referenceId) {
      add(`${t('chat.scope_paper')}: ${activeTab.title}`, {
        scopeType: 'paper',
        scopeId: activeTab.referenceId,
      });
    }
    if (activeTab?.type === 'page' && activeTab.pageId) {
      add(`${t('chat.scope_page')}: ${activeTab.title}`, {
        scopeType: 'page',
        scopeId: activeTab.pageId,
      });
    }
    if (activeTab?.type === 'canvas' && activeTab.canvasId) {
      add(`${t('chat.scope_canvas')}: ${activeTab.title}`, {
        scopeType: 'canvas',
        scopeId: activeTab.canvasId,
      });
    }
    for (const collection of workspaceCollections) {
      add(`${t('chat.scope_collection')}: ${collection.name}`, {
        scopeType: 'collection',
        scopeId: collection.id,
      });
    }
    add(t('chat.scope_library'), { scopeType: 'library', scopeId: null });
    // Opened from somewhere the tab list does not name (a context menu on another item): keep it.
    if (!choices.some((c) => c.key === scopeKey(askScope))) {
      const label = {
        paper: t('chat.scope_paper'),
        page: t('chat.scope_page'),
        canvas: t('chat.scope_canvas'),
        collection: t('chat.scope_collection'),
        library: t('chat.scope_library'),
      }[askScope.scopeType];
      choices.unshift({ key: scopeKey(askScope), label, scope: askScope });
    }
    return choices;
  }, [activeTab, workspaceCollections, askScope]);

  /** Opens what an answer pointed to: the paper at the page, with the passage marked. */
  const openPassage = React.useCallback(
    (passage: ChatPassage) => {
      if (
        passage.attachmentId &&
        (passage.sourceType === 'pdf_pages' || passage.sourceType === 'highlight')
      ) {
        const target = {
          type: 'pdf' as const,
          attachmentId: passage.attachmentId,
          referenceId: passage.referenceId ?? undefined,
          title: passage.item,
          initialPage: passage.pageNumber ?? undefined,
          initialAnnotationId: passage.highlight ?? undefined,
          initialQuote: passage.quote,
        };
        const open = tabs.find(
          (tb) => tb.type === 'pdf' && tb.attachmentId === passage.attachmentId,
        );
        if (open) {
          setTabs((prev) =>
            prev.map((tb) =>
              tb.id === open.id
                ? {
                    ...tb,
                    initialPage: target.initialPage,
                    initialAnnotationId: target.initialAnnotationId,
                    initialQuote: target.initialQuote,
                  }
                : tb,
            ),
          );
          setActiveTabId(open.id);
        } else {
          navigateTo(target, true);
        }
        return;
      }
      if (passage.sourceType === 'page') {
        navigateTo({ type: 'page', pageId: passage.sourceId, title: passage.item }, true);
        return;
      }
      toast({ title: t('chat.open_elsewhere', { item: passage.item }) });
    },
    [tabs, navigateTo, toast],
  );

  /** Opens a page the reading-help panel just saved, which the page list does not have yet. */
  const openSavedPage = React.useCallback(
    async (pageId: string) => {
      if (!activeWorkspace) return;
      const fresh = await ipc.listPages(activeWorkspace.id);
      setPages(fresh);
      const target = fresh.find((p) => p.id === pageId);
      if (target) handleSelectPage(target);
    },
    [activeWorkspace, handleSelectPage],
  );

  /** A chip in reading help opens the paper at the page, without marking any text. */
  const openCitedPage = React.useCallback(
    (passage: ChatPassage) => openPassage({ ...passage, quote: '', highlight: null }),
    [openPassage],
  );

  // Canvas from collection: choose a collection (from the palette), choose options, make it.
  const [collectionCanvas, setCollectionCanvas] = React.useState<{
    id: string;
    name: string;
  } | null>(null);
  const [collectionPickerOpen, setCollectionPickerOpen] = React.useState(false);
  const [collectionCanvasBusy, setCollectionCanvasBusy] = React.useState(false);
  const handleCreateCanvasFromCollection = React.useCallback(
    async (collectionId: string, options: CanvasFromCollectionOptions) => {
      if (!activeWorkspace) return;
      setCollectionCanvasBusy(true);
      try {
        const made = await ipc.createCanvasFromCollection({
          workspaceId: activeWorkspace.id,
          collectionId,
          ...options,
        });
        setCollectionCanvas(null);
        handleOpenCanvas(made.canvas, true);
        toast({
          title: options.includeHighlights
            ? t('canvas.from_collection_done_highlights', {
                name: made.canvas.name,
                papers: made.paperCount,
                highlights: made.highlightCount,
              })
            : t('canvas.from_collection_done', {
                name: made.canvas.name,
                papers: made.paperCount,
              }),
        });
      } catch (err) {
        console.error('Failed to make a canvas from a collection:', err);
        toast({ title: t('canvas.from_collection_failed'), variant: 'danger' });
      } finally {
        setCollectionCanvasBusy(false);
      }
    },
    [activeWorkspace, handleOpenCanvas, toast],
  );

  // Canvas links inside pages ask for their canvas through an event.
  React.useEffect(() => {
    const open = (event: Event) => {
      const canvasId = (event as CustomEvent<{ canvasId: string }>).detail?.canvasId;
      const canvas = canvasDirectory.find((c) => c.id === canvasId);
      if (canvas) handleOpenCanvas(canvas);
    };
    window.addEventListener('notebarn:open-canvas', open);
    return () => window.removeEventListener('notebarn:open-canvas', open);
  }, [canvasDirectory, handleOpenCanvas]);

  const handleCreateCanvas = React.useCallback(async () => {
    if (!activeWorkspace) return;
    try {
      const created = await ipc.createCanvas({
        workspaceId: activeWorkspace.id,
        name: t('canvas.untitled'),
      });
      await refreshCanvasDirectory(activeWorkspace.id);
      handleOpenCanvas(created);
    } catch (err) {
      console.error('Failed to create canvas:', err);
      toast({ title: t('app.the_canvas_could_not_be_created') });
    }
  }, [activeWorkspace, handleOpenCanvas, toast]);

  const handleDeleteCanvas = React.useCallback(
    async (canvas: Canvas) => {
      try {
        await ipc.deleteCanvas(canvas.id);
        toast({
          title: t('canvas.deleted').replace('{name}', canvas.name),
          action: (
            <button
              type="button"
              onClick={() => {
                ipc.restoreCanvas(canvas.id).catch(console.error);
              }}
              className="rounded px-2 py-1 text-xs font-semibold text-accent hover:bg-hover transition-colors"
            >
              {t('action.undo')}
            </button>
          ),
        });
      } catch (err) {
        console.error('Failed to delete canvas:', err);
        toast({ title: t('app.the_canvas_could_not_be_moved') });
      }
    },
    [toast],
  );

  const handleOpenRowPage = React.useCallback(
    (page: Page, title: string) => {
      setRowPages((prev) => (prev.some((p) => p.id === page.id) ? prev : [...prev, page]));
      navigateTo({ type: 'page', pageId: page.id, title, icon: page.icon }, true);
    },
    [navigateTo],
  );

  const handleNavigateToSearchResult = React.useCallback(
    (result: SearchResultItem) => {
      if (result.entityType === 'pdf_text') {
        navigateTo(
          {
            type: 'pdf',
            attachmentId: result.attachmentId || undefined,
            referenceId: result.referenceId || undefined,
            title: result.title || t('app.pdf_reader'),
            initialPage: result.pageNumber || 1,
          },
          true,
        );
      } else if (result.entityType === 'highlight') {
        navigateTo(
          {
            type: 'pdf',
            attachmentId: result.attachmentId || undefined,
            referenceId: result.referenceId || undefined,
            title: result.title || t('app.pdf_reader'),
            initialPage: result.pageNumber || 1,
            initialAnnotationId: result.annotationId || undefined,
          },
          true,
        );
      } else if (result.entityType === 'page') {
        const targetPage = pages.find((p) => p.id === result.id);
        if (targetPage) {
          handleSelectPage(targetPage);
        }
      } else {
        // Library or Note
        navigateTo({
          type: 'library',
          title: t('sidebar.library'),
        });
      }
    },
    [navigateTo, pages, handleSelectPage],
  );

  const handleGoBack = React.useCallback(() => {
    if (!activeTab || activeTab.historyIndex <= 0) return;
    const newIdx = activeTab.historyIndex - 1;
    const prevItem = activeTab.history[newIdx];
    if (!prevItem) return;

    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTabId) return t;
        return {
          ...t,
          type: prevItem.type,
          pageId: prevItem.pageId,
          canvasId: prevItem.canvasId,
          title: prevItem.title,
          icon: prevItem.icon,
          historyIndex: newIdx,
        };
      }),
    );
  }, [activeTab, activeTabId]);

  const handleGoForward = React.useCallback(() => {
    if (!activeTab || activeTab.historyIndex >= activeTab.history.length - 1) return;
    const newIdx = activeTab.historyIndex + 1;
    const nextItem = activeTab.history[newIdx];
    if (!nextItem) return;

    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTabId) return t;
        return {
          ...t,
          type: nextItem.type,
          pageId: nextItem.pageId,
          canvasId: nextItem.canvasId,
          title: nextItem.title,
          icon: nextItem.icon,
          historyIndex: newIdx,
        };
      }),
    );
  }, [activeTab, activeTabId]);

  const handleCloseTab = React.useCallback(
    (tabId: string) => {
      if (tabs.length <= 1) return;
      const idx = tabs.findIndex((t) => t.id === tabId);
      const closing = tabs[idx];
      // A table of a canvas selection is discarded with its tab.
      if (closing?.canvasSelection && closing.type === 'database' && closing.databaseId) {
        unregisterSelectionTable(closing.databaseId);
        void ipc.closeCanvasSelectionTable(closing.databaseId).catch(console.error);
      }
      const newTabs = tabs.filter((t) => t.id !== tabId);
      setTabs(newTabs);

      if (activeTabId === tabId) {
        const nextActive = newTabs[Math.max(0, idx - 1)] || newTabs[0];
        if (nextActive) setActiveTabId(nextActive.id);
      }
    },
    [tabs, activeTabId],
  );

  const handleNewTab = React.useCallback(() => {
    if (pages.length > 0 && pages[0]) {
      handleSelectPage(pages[0], true);
    } else {
      navigateTo(
        {
          type: 'library',
          title: t('sidebar.library'),
          icon: null,
        },
        true,
      );
    }
  }, [pages, handleSelectPage, navigateTo]);

  const handleReorderTabs = (sourceIdx: number, targetIdx: number) => {
    setTabs((prev) => {
      const next = [...prev];
      const [removed] = next.splice(sourceIdx, 1);
      if (removed) {
        next.splice(targetIdx, 0, removed);
      }
      return next;
    });
  };

  // Page CRUD Actions
  const handleCreatePage = React.useCallback(
    async (parentPageId?: string | null) => {
      if (!activeWorkspace) return;
      try {
        const newPage = await ipc.createPage({
          workspaceId: activeWorkspace.id,
          parentPageId: parentPageId || null,
          title: '',
          icon: '📄',
          coverUrl: null,
          position: null,
        });
        setPages((prev) => [...prev, newPage]);
        handleSelectPage(newPage);
        toast({ title: t('toast.page_created') });
      } catch (err) {
        console.error('Failed to create page:', err);
      }
    },
    [activeWorkspace, handleSelectPage, toast],
  );

  const handleWelcomeSample = React.useCallback(async () => {
    if (!activeWorkspace) return;
    showSampleBanner();
    try {
      const { welcomePageId } = await createSampleWorkspace(activeWorkspace.id);
      markOnboardingDone();
      const fresh = await ipc.listPages(activeWorkspace.id);
      setPages(fresh);
      setWelcomeOpen(false);
      tourController.offerTour();
      window.dispatchEvent(new CustomEvent('notebarn:sample-added'));
      const welcome = fresh.find((p) => p.id === welcomePageId);
      if (welcome) handleSelectPage(welcome);
    } catch (err) {
      console.error('Failed to add the sample workspace:', err);
      // Take back whatever was made, so a failed attempt leaves nothing behind.
      await ipc.clearSampleData(activeWorkspace.id).catch(() => undefined);
      throw new Error(t('app.could_not_add_the_sample_data'));
    }
  }, [activeWorkspace, handleSelectPage]);

  const handleAllowUpdateChecks = React.useCallback(
    () => ipc.setUpdateSettings({ checkAutomatically: true, channel: 'stable' }),
    [],
  );

  const handleWelcomeEmpty = React.useCallback(async () => {
    if (!activeWorkspace) return;
    const welcome = await ipc.createPage({
      workspaceId: activeWorkspace.id,
      parentPageId: null,
      title: t('app.welcome_to_notebarn'),
      icon: '📖',
      coverUrl: null,
      position: 1.0,
    });
    markOnboardingDone();
    setPages([welcome]);
    setWelcomeOpen(false);
    tourController.offerTour();
    handleSelectPage(welcome);
  }, [activeWorkspace, handleSelectPage]);

  // After sample data is cleared: refresh the page list and move any tab off a page that is gone.
  React.useEffect(() => {
    if (!activeWorkspace) return;
    const workspaceId = activeWorkspace.id;
    const refresh = async () => {
      setPages(await ipc.listPages(workspaceId));
      const stale = new Set<string>();
      for (const tab of tabs) {
        if (tab.type !== 'page' || !tab.pageId) continue;
        try {
          await ipc.getPage(tab.pageId);
        } catch {
          stale.add(tab.id);
        }
      }
      if (stale.size === 0) return;
      setTabs((prev) =>
        prev.map((tab) =>
          stale.has(tab.id)
            ? {
                ...tab,
                type: 'library',
                pageId: undefined,
                title: t('sidebar.library'),
                icon: null,
                history: [{ type: 'library', title: t('sidebar.library'), icon: null }],
                historyIndex: 0,
              }
            : tab,
        ),
      );
    };
    const handler = () => void refresh();
    window.addEventListener(SAMPLE_CLEARED_EVENT, handler);
    return () => window.removeEventListener(SAMPLE_CLEARED_EVENT, handler);
  }, [activeWorkspace, tabs]);

  const [templatesOpen, setTemplatesOpen] = React.useState(false);
  const handleUseTemplate = React.useCallback(
    async (template: PageTemplate) => {
      if (!activeWorkspace) return;
      const page = await createPageFromTemplate(activeWorkspace.id, template);
      setPages(await ipc.listPages(activeWorkspace.id));
      handleSelectPage(page);
    },
    [activeWorkspace, handleSelectPage],
  );

  const handleOpenDailyNote = React.useCallback(
    async (day: string) => {
      if (!activeWorkspace) return;
      try {
        const page = await openDailyNote(activeWorkspace.id, day);
        setPages(await ipc.listPages(activeWorkspace.id));
        handleSelectPage(page);
      } catch (err) {
        console.error('Failed to open the daily note:', err);
        toast({
          title: t('app.could_not_open_that_days_note'),
          description: t('app.try_again_if_it_keeps_happening'),
        });
      }
    },
    [activeWorkspace, handleSelectPage, toast],
  );

  const handleRenamePage = React.useCallback(
    async (pageId: string, newTitle: string) => {
      try {
        const updated = await ipc.updatePage(pageId, {
          title: newTitle,
          parentPageId: null,
          icon: null,
          coverUrl: null,
          isFavorite: null,
          position: null,
        });
        setPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));
        setTabs((prev) =>
          prev.map((t) => (t.pageId === pageId ? { ...t, title: updated.title } : t)),
        );
        toast({ title: t('toast.page_renamed') });
      } catch (err) {
        console.error('Failed to rename page:', err);
      }
    },
    [toast],
  );

  const handleRestorePage = React.useCallback(
    async (page: Page) => {
      try {
        const restored = await ipc.restorePage(page.id);
        setPages((prev) => [...prev, restored]);
        toast({ title: t('toast.page_restored') });
      } catch (err) {
        console.error('Failed to restore page:', err);
      }
    },
    [toast],
  );

  const handleDeletePage = React.useCallback(
    async (page: Page) => {
      try {
        await ipc.deletePage(page.id);
        setPages((prev) => prev.filter((p) => p.id !== page.id));

        // Show undoable toast
        toast({
          title: t('toast.page_deleted'),
          action: (
            <button
              type="button"
              onClick={async () => {
                await handleRestorePage(page);
              }}
              className="rounded px-2 py-1 text-xs font-semibold text-accent hover:bg-hover transition-colors"
            >
              {t('action.undo')}
            </button>
          ),
        });

        // If active page was deleted, switch tab to next available page
        if (activeTab?.pageId === page.id) {
          const remaining = pages.filter((p) => p.id !== page.id);
          if (remaining.length > 0 && remaining[0]) {
            handleSelectPage(remaining[0]);
          } else {
            handleSelectView('library');
          }
        }
      } catch (err) {
        console.error('Failed to delete page:', err);
      }
    },
    [activeTab, pages, handleSelectPage, handleSelectView, handleRestorePage, toast],
  );

  const handleDeleteDatabase = React.useCallback(
    async (database: DatabaseRecord) => {
      try {
        // The sidebar list reloads itself on the change this raises.
        await ipc.deleteDatabase(database.id);
        toast({
          title: t('toast.database_deleted'),
          action: (
            <button
              type="button"
              onClick={() => {
                ipc
                  .restoreDatabase(database.id)
                  .then(() => toast({ title: t('toast.database_restored') }))
                  .catch(console.error);
              }}
              className="rounded px-2 py-1 text-xs font-semibold text-accent hover:bg-hover transition-colors"
            >
              {t('action.undo')}
            </button>
          ),
        });
        if (activeTab?.databaseId === database.id) handleSelectView('library');
      } catch (err) {
        console.error('Failed to delete database:', err);
        toast({ title: t('toast.database_not_deleted'), variant: 'danger' });
      }
    },
    [activeTab, handleSelectView, toast],
  );

  const handleToggleFavorite = React.useCallback(async (page: Page) => {
    try {
      const updated = await ipc.updatePage(page.id, {
        title: null,
        parentPageId: null,
        icon: null,
        coverUrl: null,
        isFavorite: !page.isFavorite,
        position: null,
      });
      setPages((prev) => prev.map((p) => (p.id === page.id ? updated : p)));
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
    }
  }, []);

  const handleUpdatePageHierarchy = React.useCallback(
    async (pageId: string, parentPageId: string | null, position: number) => {
      try {
        const updated = await ipc.updatePage(pageId, {
          title: null,
          parentPageId: parentPageId ?? '',
          icon: null,
          coverUrl: null,
          isFavorite: null,
          position,
        });
        setPages((prev) => prev.map((p) => (p.id === pageId ? updated : p)));
      } catch (err) {
        console.error('Failed to update page hierarchy:', err);
      }
    },
    [],
  );

  const handleUpdatePageIcon = React.useCallback(
    async (icon: string | null) => {
      if (!activePage) return;
      try {
        const updated = await ipc.updatePage(activePage.id, {
          title: null,
          parentPageId: null,
          icon: icon ?? '',
          coverUrl: null,
          isFavorite: null,
          position: null,
        });
        setPages((prev) => prev.map((p) => (p.id === activePage.id ? updated : p)));
        setTabs((prev) =>
          prev.map((t) => (t.pageId === activePage.id ? { ...t, icon: updated.icon } : t)),
        );
      } catch (err) {
        console.error('Failed to update page icon:', err);
      }
    },
    [activePage],
  );

  const handleUpdatePageCover = React.useCallback(
    async (coverUrl: string | null) => {
      if (!activePage) return;
      try {
        const updated = await ipc.updatePage(activePage.id, {
          title: null,
          parentPageId: null,
          icon: null,
          coverUrl: coverUrl ?? '',
          isFavorite: null,
          position: null,
        });
        setPages((prev) => prev.map((p) => (p.id === activePage.id ? updated : p)));
      } catch (err) {
        console.error('Failed to update page cover:', err);
      }
    },
    [activePage],
  );

  const handleCreateWorkspace = React.useCallback(
    async (input: CreateWorkspaceInput) => {
      try {
        const ws = await ipc.createWorkspace(input);
        setWorkspaces((prev) => [...prev, ws]);
        setActiveWorkspace(ws);
        setPages([]);
        handleCreatePage(null);
        toast({ title: t('toast.workspace_created') });
      } catch (err) {
        console.error('Failed to create workspace:', err);
      }
    },
    [handleCreatePage, toast],
  );

  /** Opens a workspace and its first page. */
  const handleSelectWorkspace = React.useCallback(
    async (workspace: Workspace) => {
      setActiveWorkspace(workspace);
      const pageList = await ipc.listPages(workspace.id);
      setPages(pageList);
      if (pageList[0]) handleSelectPage(pageList[0]);
    },
    [handleSelectPage],
  );

  // What the first-run tour needs from this screen to take a person where a step is about.
  const tourBridge = React.useMemo<TourHostBridge>(
    () => ({
      showLibrary: () => handleSelectView('library'),
      openPaperPdf: (paper) =>
        navigateTo({
          type: 'pdf',
          attachmentId: paper.attachmentId ?? undefined,
          referenceId: paper.referenceId,
          title: paper.title,
          initialPage: 1,
        }),
      openPage: async (page) => {
        setPages(await ipc.listPages(page.workspaceId));
        handleSelectPage(page);
      },
      openCanvas: (canvas) => handleOpenCanvas(canvas),
      openSettings: (tab) => {
        setSettingsRequest({ tab, nonce: Date.now() });
        setSettingsOpen(true);
      },
      closeSettings: () => setSettingsOpen(false),
      openCheckReferences: () => window.dispatchEvent(new CustomEvent('notebarn:tour-open-check')),
      switchWorkspace: handleSelectWorkspace,
      workspaceAdded: (workspace) =>
        setWorkspaces((prev) =>
          prev.some((w) => w.id === workspace.id) ? prev : [...prev, workspace],
        ),
      workspaceRemoved: (workspaceId) =>
        setWorkspaces((prev) => prev.filter((w) => w.id !== workspaceId)),
    }),
    [handleSelectView, navigateTo, handleSelectPage, handleOpenCanvas, handleSelectWorkspace],
  );

  // Keyboard shortcut registry setup
  const shortcutRegistry = React.useMemo(() => {
    const reg = new ShortcutRegistry();

    reg.register({
      id: 'command_palette',
      keys: ['Mod', 'k'],
      description: t('app.search_pages_and_commands'),
      category: 'General',
      action: () => setCommandPaletteOpen((prev) => !prev),
      allowInInput: true,
    });

    reg.register({
      id: 'tour_focus_card',
      keys: ['Mod', 'Alt', 't'],
      description: t('help.shortcut_tour_card'),
      category: 'General',
      action: () => tourController.focusCard(),
      allowInInput: true,
    });

    reg.register({
      id: 'help_shortcuts',
      keys: ['Mod', '/'],
      description: t('help.shortcut_help'),
      category: 'General',
      action: () => tourController.openShortcuts(),
      allowInInput: true,
    });

    reg.register({
      id: 'toggle_sidebar',
      keys: ['Mod', '\\'],
      description: t('app.toggle_sidebar'),
      category: 'View',
      action: handleToggleSidebar,
      allowInInput: true,
    });

    reg.register({
      id: 'new_page',
      keys: ['Mod', 'n'],
      description: t('app.create_new_page'),
      category: 'Pages',
      action: () => handleCreatePage(null),
      // The next page is usually wanted while writing this one.
      allowInInput: true,
    });

    reg.register({
      id: 'open_settings',
      keys: ['Mod', ','],
      description: t('app.open_settings'),
      category: 'General',
      action: () => setSettingsOpen((prev) => !prev),
      allowInInput: true,
    });

    reg.register({
      id: 'new_tab',
      keys: ['Mod', 't'],
      description: t('app.new_tab'),
      category: 'Navigation',
      action: handleNewTab,
    });

    reg.register({
      id: 'close_tab',
      keys: ['Mod', 'w'],
      description: t('app.close_active_tab'),
      category: 'Navigation',
      action: () => handleCloseTab(activeTabId),
    });

    reg.register({
      id: 'nav_back',
      keys: ['Mod', '['],
      description: t('app.navigate_back'),
      category: 'Navigation',
      action: handleGoBack,
    });

    reg.register({
      id: 'nav_forward',
      keys: ['Mod', ']'],
      description: t('app.navigate_forward'),
      category: 'Navigation',
      action: handleGoForward,
    });

    reg.register({
      id: 'toggle_peek',
      keys: ['Mod', 'Shift', 'p'],
      description: t('app.toggle_right_details_panel'),
      category: 'View',
      action: () => setPeekOpen((prev) => !prev),
    });

    return reg;
  }, [
    handleCreatePage,
    handleCloseTab,
    activeTabId,
    handleToggleSidebar,
    handleGoForward,
    handleNewTab,
    handleGoBack,
  ]);

  // Global keydown listener for shortcuts
  React.useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      shortcutRegistry.handleKeyDown(e, platform);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [shortcutRegistry, platform]);

  // Command palette commands
  const paletteCommands: PaletteCommand[] = React.useMemo(() => {
    return [
      {
        id: 'new_page',
        title: t('palette.cmd_new_page'),
        icon: <Plus className="h-4 w-4" />,
        shortcut: formatShortcut(['Mod', 'n'], platform),
        run: () => handleCreatePage(null),
      },
      {
        id: 'new_database',
        title: t('sidebar.new_database'),
        icon: <Plus className="h-4 w-4" />,
        run: handleCreateDatabase,
      },
      {
        id: 'new_canvas',
        title: t('palette.new_canvas'),
        icon: <LayoutGrid className="h-4 w-4" />,
        run: () => void handleCreateCanvas(),
      },
      {
        id: 'canvas_from_collection',
        title: t('palette.canvas_from_collection'),
        icon: <LayoutGrid className="h-4 w-4" />,
        run: () => {
          // Read the list again, so a collection made a moment ago is offered.
          if (!activeWorkspace) return;
          void ipc.listCollections(activeWorkspace.id).then((list) => {
            setWorkspaceCollections(list);
            setCollectionPickerOpen(true);
          });
        },
      },
      ...(activeTab?.type === 'canvas'
        ? CANVAS_COMMANDS.map((command) => ({
            id: `canvas_${command}`,
            title: t(canvasCommandKey(command)),
            icon: <LayoutGrid className="h-4 w-4" />,
            run: () =>
              window.dispatchEvent(
                new CustomEvent('notebarn:canvas-command', { detail: { command } }),
              ),
          }))
        : []),
      {
        id: 'open_beside',
        title: t('palette.open_beside'),
        icon: <PanelRight className="h-4 w-4" />,
        run: () => setBesideChooserOpen(true),
      },
      ...(besideTab
        ? [
            {
              id: 'close_beside',
              title: t('palette.close_beside'),
              icon: <PanelRight className="h-4 w-4" />,
              run: () => setBesideTabId(null),
            },
          ]
        : []),
      ...canvasDirectory.map((canvas) => ({
        id: `open_canvas_${canvas.id}`,
        title: t('palette.open_canvas').replace('{name}', canvas.name),
        icon: <LayoutGrid className="h-4 w-4" />,
        run: () => handleOpenCanvas(canvas),
      })),
      {
        id: 'toggle_theme',
        title: t('palette.cmd_toggle_theme'),
        icon: <Moon className="h-4 w-4" />,
        run: () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark')),
      },
      {
        id: 'toggle_sidebar',
        title: t('palette.cmd_toggle_sidebar'),
        icon: <PanelLeft className="h-4 w-4" />,
        shortcut: formatShortcut(['Mod', '\\'], platform),
        run: handleToggleSidebar,
      },
      {
        id: 'open_settings',
        title: t('palette.cmd_open_settings'),
        icon: <Settings className="h-4 w-4" />,
        shortcut: formatShortcut(['Mod', ','], platform),
        run: () => setSettingsOpen(true),
      },
      {
        id: 'help_take_tour',
        title: t('help.palette_take_tour'),
        icon: <HelpCircle className="h-4 w-4" />,
        keywords: ['tour', 'guide', 'help', 'start', 'learn'],
        run: () => tourController.startTour(),
      },
      ...(tourProgress.run === 'paused'
        ? [
            {
              id: 'help_resume_tour',
              title: t('help.palette_resume_tour'),
              icon: <HelpCircle className="h-4 w-4" />,
              keywords: ['tour', 'continue', 'resume'],
              run: () => tourController.resumeTour(),
            },
          ]
        : []),
      {
        id: 'help_guide',
        title: t('help.palette_guide'),
        icon: <BookOpen className="h-4 w-4" />,
        keywords: ['guide', 'help', 'manual', 'how to'],
        run: () => tourController.openGuide(),
      },
      {
        id: 'help_shortcuts',
        title: t('help.palette_shortcuts'),
        icon: <HelpCircle className="h-4 w-4" />,
        shortcut: formatShortcut(['Mod', '/'], platform),
        keywords: ['keys', 'keyboard', 'shortcuts', 'help'],
        run: () => tourController.openShortcuts(),
      },
      {
        id: 'open_library',
        title: t('palette.cmd_open_library'),
        icon: <BookOpen className="h-4 w-4" />,
        run: () => handleSelectView('library'),
      },
      {
        id: 'new_from_template',
        title: t('palette.cmd_new_from_template'),
        icon: <LayoutTemplate className="h-4 w-4" />,
        run: () => setTemplatesOpen(true),
      },
      {
        id: 'open_today',
        title: t('palette.cmd_open_today'),
        icon: <CalendarDays className="h-4 w-4" />,
        run: () => void handleOpenDailyNote(todayDay()),
      },
      {
        id: 'open_inbox',
        title: t('palette.cmd_open_inbox'),
        icon: <Inbox className="h-4 w-4" />,
        run: () => handleSelectView('inbox'),
      },
      {
        id: 'open_feed',
        title: t('palette.cmd_open_feed'),
        icon: <Rss className="h-4 w-4" />,
        run: () => handleSelectView('feed'),
      },
      {
        id: 'open_reading_queue',
        title: t('palette.cmd_open_reading_queue'),
        icon: <ListOrdered className="h-4 w-4" />,
        run: () => handleSelectView('reading-queue'),
      },
      {
        id: 'open_highlights',
        title: t('palette.cmd_open_highlights'),
        icon: <Highlighter className="h-4 w-4" />,
        run: () => handleSelectView('highlights'),
      },
      {
        id: 'open_duplicates',
        title: t('palette.cmd_open_duplicates'),
        icon: <CopyCheck className="h-4 w-4" />,
        run: () => handleSelectView('duplicates'),
      },
      {
        id: 'open_study',
        title: t('study.palette'),
        icon: <GraduationCap className="h-4 w-4" />,
        run: () => handleSelectView('study'),
      },
      {
        id: 'open_graph',
        title: t('palette.cmd_open_graph'),
        icon: <Network className="h-4 w-4" />,
        run: () => handleSelectView('graph'),
      },
      {
        id: 'open_trash',
        title: t('palette.cmd_open_trash'),
        icon: <Trash2 className="h-4 w-4" />,
        run: () => setTrashOpen(true),
      },
      {
        id: 'ask_sources',
        title: t('chat.palette'),
        icon: <MessageSquareText className="h-4 w-4" />,
        keywords: ['ask', 'chat', 'question', 'sources', 'ai', 'answer'],
        run: () => openAskSources(),
      },
      ...(readingTarget
        ? [
            {
              id: 'reading_help',
              title: t('reading.palette'),
              icon: <BookOpenText className="h-4 w-4" />,
              keywords: ['summary', 'key claims', 'methods', 'glossary', 'ai', 'read'],
              run: () => requestReadingHelp({ mode: 'help', ...readingTarget }),
            },
            {
              id: 'cited_references',
              title: t('cites.title'),
              icon: <Library className="h-4 w-4" />,
              keywords: ['cites', 'references', 'bibliography', 'missing', 'openalex'],
              run: () => requestReadingHelp({ mode: 'cites', ...readingTarget }),
            },
          ]
        : []),
      {
        id: 'toggle_peek',
        title: t('palette.cmd_toggle_peek'),
        icon: <PanelRight className="h-4 w-4" />,
        shortcut: formatShortcut(['Mod', 'Shift', 'p'], platform),
        run: () => setPeekOpen((prev) => !prev),
      },
    ];
  }, [
    platform,
    tourProgress.run,
    handleCreatePage,
    handleSelectView,
    handleToggleSidebar,
    handleCreateDatabase,
    handleOpenDailyNote,
    handleCreateCanvas,
    handleOpenCanvas,
    canvasDirectory,
    activeTab?.type,
    besideTab,
    activeWorkspace,
    openAskSources,
    readingTarget,
  ]);

  // Construct Breadcrumbs
  const breadcrumbItems: BreadcrumbItem[] = React.useMemo(() => {
    const items: BreadcrumbItem[] = [
      {
        label: activeWorkspace?.name || t('topbar.breadcrumbs_root'),
        icon: <span>{activeWorkspace?.icon || '📁'}</span>,
      },
    ];

    if (activeTab?.type === 'library') {
      items.push({
        label: t('sidebar.library'),
        icon: <BookOpen className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'reading-queue') {
      items.push({
        label: t('sidebar.reading_queue'),
        icon: <ListOrdered className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'highlights') {
      items.push({
        label: t('sidebar.highlights'),
        icon: <Highlighter className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'duplicates') {
      items.push({
        label: t('sidebar.duplicates'),
        icon: <CopyCheck className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'graph') {
      items.push({
        label: t('sidebar.graph'),
        icon: <Network className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'study') {
      items.push({
        label: t('study.title'),
        icon: <GraduationCap className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'inbox') {
      items.push({
        label: t('sidebar.inbox'),
        icon: <Inbox className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'feed') {
      items.push({
        label: t('sidebar.feed'),
        icon: <Rss className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'canvas') {
      items.push({
        label: activeTab.title || t('canvas.untitled'),
        icon: <LayoutGrid className="h-3.5 w-3.5" />,
      });
    } else if (activeTab?.type === 'pdf') {
      items.push({
        label: activeTab.title || t('app.pdf_reader'),
        icon: <FileText className="h-3.5 w-3.5 text-accent" />,
      });
    } else if (activePage) {
      // Build parent chain if nested
      const chain: Page[] = [];
      let curParentId = activePage.parentPageId;
      while (curParentId) {
        const parent = pages.find((p) => p.id === curParentId);
        if (parent) {
          chain.unshift(parent);
          curParentId = parent.parentPageId;
        } else {
          break;
        }
      }

      for (const parent of chain) {
        items.push({
          label: parent.title || t('page.untitled'),
          onClick: () => handleSelectPage(parent),
        });
      }

      items.push({
        label: activePage.title || t('page.untitled'),
        icon: activePage.icon ? <span>{activePage.icon}</span> : undefined,
      });
    }

    return items;
  }, [activeWorkspace, activeTab, activePage, pages, handleSelectPage]);

  const besideOptions = React.useMemo<PickerOption[]>(() => {
    const open = tabs
      .filter((tb) => tb.id !== activeTabId)
      .map((tb) => ({
        id: `tab:${tb.id}`,
        label: tb.title || t('page.untitled'),
        detail: t('beside.tab_kind'),
      }));
    const shown = new Set(tabs.filter((tb) => tb.type === 'canvas').map((tb) => tb.canvasId));
    const canvases = canvasDirectory
      .filter((c) => !shown.has(c.id))
      .map((c) => ({
        id: `canvas:${c.id}`,
        label: c.name || t('canvas.untitled'),
        detail: t('beside.canvas_kind'),
      }));
    return [...open, ...canvases];
  }, [tabs, activeTabId, canvasDirectory]);

  const chooseBeside = (option: PickerOption) => {
    setBesideChooserOpen(false);
    const [kind, id] = [
      option.id.slice(0, option.id.indexOf(':')),
      option.id.slice(option.id.indexOf(':') + 1),
    ];
    if (kind === 'tab') {
      setBesideTabId(id);
    } else {
      const canvas = canvasDirectory.find((c) => c.id === id);
      if (!canvas) return;
      const item: TabHistoryItem = {
        type: 'canvas',
        canvasId: canvas.id,
        title: canvas.name || t('canvas.untitled'),
        icon: canvas.icon,
      };
      const newTab: FullTab = {
        id: `tab-${Date.now()}`,
        type: 'canvas',
        canvasId: canvas.id,
        title: item.title,
        icon: canvas.icon,
        history: [item],
        historyIndex: 0,
      };
      setTabs((prev) => [...prev, newTab]);
      setBesideTabId(newTab.id);
    }
    toast({
      title: t('beside.opened', {
        title: option.label,
        current: activeTab?.title || t('page.untitled'),
      }),
    });
  };

  const handleSelectTab = (tabId: string) => {
    // Choosing the tab in the second pane swaps the two.
    if (tabId === besideTabId) setBesideTabId(activeTabId);
    setActiveTabId(tabId);
  };

  /** Opens a tab in the pane that is not `pane`, or in a new tab when there is one pane. */
  const openPdfFromPane = (target: OpenPdfTarget, pane: 'main' | 'beside') => {
    const data: TabHistoryItem = {
      type: 'pdf',
      attachmentId: target.attachmentId,
      referenceId: target.referenceId,
      title: target.title || t('app.pdf_reader'),
      initialPage: target.pageNumber,
      initialAnnotationId: target.annotationId,
    };
    if (!besideTab) {
      navigateTo(data, true);
      return;
    }
    if (pane === 'main') {
      // The second pane shows the PDF: its tab, or a new one if it is not already a PDF tab.
      const existing = tabs.find(
        (tb) => tb.type === 'pdf' && tb.attachmentId === target.attachmentId,
      );
      if (existing) {
        setTabs((prev) =>
          prev.map((tb) =>
            tb.id === existing.id
              ? {
                  ...tb,
                  initialPage: data.initialPage,
                  initialAnnotationId: data.initialAnnotationId,
                }
              : tb,
          ),
        );
        setBesideTabId(existing.id);
      } else {
        const newTab: FullTab = {
          id: `tab-${Date.now()}`,
          type: 'pdf',
          attachmentId: data.attachmentId,
          referenceId: data.referenceId,
          initialPage: data.initialPage,
          initialAnnotationId: data.initialAnnotationId,
          title: data.title,
          history: [data],
          historyIndex: 0,
        };
        setTabs((prev) => [...prev, newTab]);
        setBesideTabId(newTab.id);
      }
    } else {
      // The canvas is in the second pane, so the PDF goes in the main one.
      navigateTo(data, false);
    }
  };

  // The Trash opens from a canvas card that says its source is in the Trash.
  React.useEffect(() => {
    const open = () => setTrashOpen(true);
    window.addEventListener('notebarn:open-trash', open);
    return () => window.removeEventListener('notebarn:open-trash', open);
  }, []);

  /** What one pane shows: the tab's own view. Both panes use it, so they behave the same. */
  const renderTab = (tab: FullTab | undefined, pane: 'main' | 'beside'): React.ReactNode => {
    // Every view works inside a workspace; until one is loaded there is nothing to show.
    if (!activeWorkspace) return null;
    const tabPage =
      pages.find((p) => p.id === tab?.pageId) || rowPages.find((p) => p.id === tab?.pageId) || null;
    return (
      <>
        {tab?.type === 'library' ? (
          <LibraryView
            workspaceId={activeWorkspace.id}
            onNavigateToDuplicates={() => handleSelectView('duplicates')}
            onOpenDatabase={(database) => handleOpenDatabase(database)}
            onCreateCanvasFromCollection={(id, name) => setCollectionCanvas({ id, name })}
            onOpenPdf={(attId, refId, title) => {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: attId,
                  referenceId: refId,
                  title: title || t('app.pdf_reader'),
                },
                true,
              );
            }}
          />
        ) : tab?.type === 'study' && activeWorkspace ? (
          <StudyView workspaceId={activeWorkspace.id} />
        ) : tab?.type === 'inbox' && activeWorkspace ? (
          <InboxView
            workspaceId={activeWorkspace.id}
            onPageCreated={() => {
              ipc.listPages(activeWorkspace.id).then(setPages).catch(console.error);
            }}
          />
        ) : tab?.type === 'feed' && activeWorkspace ? (
          <FeedView workspaceId={activeWorkspace.id} />
        ) : tab?.type === 'reading-queue' ? (
          <ReadingQueueView />
        ) : tab?.type === 'highlights' ? (
          <HighlightsView
            onOpenPdf={(attId, refId, title, pageNumber, annotationId) => {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: attId,
                  referenceId: refId,
                  title: title || t('app.pdf_reader'),
                  initialPage: pageNumber,
                  initialAnnotationId: annotationId,
                },
                true,
              );
            }}
            onOpenItem={(_refId) => {
              navigateTo({
                type: 'library',
                title: t('sidebar.library'),
              });
              setPeekOpen(true);
            }}
          />
        ) : tab?.type === 'canvas' && tab.canvasId ? (
          <CanvasView
            key={tab.canvasId}
            canvasId={tab.canvasId}
            onOpenPdf={(target) => openPdfFromPane(target, pane)}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenPage={(pageId) => {
              const target = pages.find((p) => p.id === pageId);
              if (target) handleSelectPage(target);
            }}
            onOpenDatabase={(databaseId) => {
              const target = databases.find((d) => d.id === databaseId);
              if (target) handleOpenDatabase(target);
            }}
            onOpenReference={(refId) => {
              setPeekItemId(refId);
              setPeekOpen(true);
            }}
          />
        ) : tab?.type === 'database' && tab.databaseId ? (
          <DatabaseView
            key={tab.databaseId}
            databaseId={tab.databaseId}
            workspaceId={activeWorkspace.id}
            readOnly={Boolean(tab.canvasSelection)}
            onOpenRow={
              tab.canvasSelection
                ? (row) => {
                    const target = tab.canvasSelection as NonNullable<typeof tab.canvasSelection>;
                    requestRevealItem(target.canvasId, row.id);
                  }
                : undefined
            }
            onOpenRowPage={handleOpenRowPage}
            onOpenPassage={openPassage}
            onOpenPdf={(attId, refId, title) => {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: attId,
                  referenceId: refId,
                  title: title || t('app.pdf_reader'),
                },
                true,
              );
            }}
            onOpenItem={(refId) => {
              setPeekItemId(refId);
              setPeekOpen(true);
            }}
            onOpenPage={(pageId) => {
              const target = pages.find((p) => p.id === pageId);
              if (target) handleSelectPage(target);
            }}
          />
        ) : tab?.type === 'graph' ? (
          <GraphView
            workspaceId={activeWorkspace.id}
            selection={
              tab.canvasSelection
                ? {
                    ...tab.canvasSelection,
                    onReveal: (itemId) =>
                      requestRevealItem(
                        (tab.canvasSelection as NonNullable<typeof tab.canvasSelection>).canvasId,
                        itemId,
                      ),
                  }
                : undefined
            }
            onOpenPage={(pageId) => {
              const target = pages.find((p) => p.id === pageId);
              if (target) handleSelectPage(target);
            }}
            onOpenItem={(refId) => {
              setPeekItemId(refId);
              setPeekOpen(true);
            }}
            onOpenPdf={(attId, refId, title, pageNumber, annotationId) => {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: attId,
                  referenceId: refId,
                  title: title || t('app.pdf_reader'),
                  initialPage: pageNumber,
                  initialAnnotationId: annotationId,
                },
                true,
              );
            }}
          />
        ) : tab?.type === 'duplicates' ? (
          <DuplicatesView
            workspaceId={activeWorkspace.id}
            onOpenItem={(_refId) => {
              navigateTo({
                type: 'library',
                title: t('sidebar.library'),
              });
              setPeekOpen(true);
            }}
          />
        ) : tab?.type === 'search' ? (
          <SearchView
            // A new search from the palette starts the view again with those words.
            key={`${tab.id}:${tab.searchQuery ?? ''}`}
            activeWorkspace={activeWorkspace}
            collections={workspaceCollections}
            tags={workspaceTags}
            initialQuery={tab.searchQuery || ''}
            onNavigateToResult={handleNavigateToSearchResult}
          />
        ) : tab?.type === 'pdf' && tab.attachmentId ? (
          <PdfViewer
            key={`${tab.id}:${tab.initialPage ?? 0}:${tab.initialAnnotationId ?? ''}:${(tab.initialQuote ?? '').slice(0, 24)}`}
            attachmentId={tab.attachmentId}
            referenceId={tab.referenceId}
            title={tab.title}
            initialPage={tab.initialPage}
            initialAnnotationId={tab.initialAnnotationId}
            initialQuote={tab.initialQuote}
            onAskSources={() => openAskSources()}
            onReadingHelp={() =>
              tab.referenceId &&
              requestReadingHelp({
                mode: 'help',
                referenceId: tab.referenceId,
                attachmentId: tab.attachmentId ?? '',
                title: tab.title,
              })
            }
            onCitedReferences={() =>
              tab.referenceId &&
              requestReadingHelp({
                mode: 'cites',
                referenceId: tab.referenceId,
                attachmentId: tab.attachmentId ?? null,
                title: tab.title,
              })
            }
            onExplain={(selection, pageNumber) =>
              requestReadingHelp({
                mode: 'explain',
                source: { kind: 'reader', attachmentId: tab.attachmentId ?? '', pageNumber },
                selection,
                referenceId: tab.referenceId ?? null,
                title: tab.title,
              })
            }
            onClose={() => handleCloseTab(tab.id)}
          />
        ) : tabPage ? (
          <PageView
            page={tabPage}
            isLoading={isLoadingPages}
            onUpdateTitle={(title) => handleRenamePage(tabPage.id, title)}
            onUpdateIcon={handleUpdatePageIcon}
            onUpdateCover={handleUpdatePageCover}
            onUpdatePage={(updated) => {
              setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
            onOpenPdf={(attId, refId, title, pageNumber, annotationId) => {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: attId,
                  referenceId: refId,
                  title: title || t('app.pdf_reader'),
                  initialPage: pageNumber,
                  initialAnnotationId: annotationId,
                },
                true,
              );
            }}
            onOpenItem={(refId) => {
              setPeekItemId(refId);
              setPeekOpen(true);
            }}
            onOpenPage={(pageId) => {
              const target = pages.find((p) => p.id === pageId);
              if (target) handleSelectPage(target);
            }}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-8">
            <EmptyState
              icon={<FileText className="h-10 w-10 text-text-tertiary" />}
              title={t('empty.no_pages')}
              description={t('empty.no_pages_desc')}
              action={
                <Button variant="secondary" onClick={() => handleCreatePage(null)}>
                  {t('empty.create_first_page')}
                </Button>
              }
            />
          </div>
        )}
      </>
    );
  };

  return (
    <div className="flex h-screen w-screen flex-col bg-page text-text-primary select-none font-sans overflow-hidden">
      {/* 1. Tabs bar above top bar */}
      <TabBar
        tabs={tabs}
        activeTabId={activeTabId}
        onSelectTab={handleSelectTab}
        onOpenBeside={(tabId) => {
          if (tabId !== activeTabId) handleSelectTab(tabId);
          setBesideChooserOpen(true);
        }}
        onCloseTab={handleCloseTab}
        onNewTab={handleNewTab}
        onReorderTabs={handleReorderTabs}
        platform={platform}
      />

      {/* 2. Top bar with breadcrumbs and actions */}
      <TopBar
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={handleToggleSidebar}
        canGoBack={Boolean(activeTab && activeTab.historyIndex > 0)}
        canGoForward={Boolean(activeTab && activeTab.historyIndex < activeTab.history.length - 1)}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        breadcrumbItems={breadcrumbItems}
        onOpenSearch={() => setCommandPaletteOpen(true)}
        isFavorite={activePage?.isFavorite}
        onToggleFavorite={activePage ? () => handleToggleFavorite(activePage) : undefined}
        peekOpen={peekOpen}
        onTogglePeek={() => setPeekOpen((prev) => !prev)}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenHelp={() => tourController.openHelp()}
        workspaceId={activeWorkspace?.id}
        onOpenReference={(referenceId) => {
          setPeekItemId(referenceId);
          setPeekOpen(true);
        }}
        onOpenPage={(pageId, referenceId) => {
          const target = pages.find((p) => p.id === pageId);
          if (!target) return;
          handleSelectPage(target);
          if (referenceId) revealCitation(referenceId);
        }}
      />

      {/* 3. Main Workspace Shell Layout */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Left Resizable Sidebar */}
        <SidebarContainer
          width={sidebarWidth}
          isCollapsed={sidebarCollapsed}
          onWidthChange={handleSidebarWidthChange}
        >
          <Sidebar
            workspaces={workspaces}
            activeWorkspace={activeWorkspace}
            onSelectWorkspace={(ws) => void handleSelectWorkspace(ws)}
            onCreateWorkspace={handleCreateWorkspace}
            pages={pages}
            activePageId={activePage?.id || null}
            activeView={
              activeTab?.type === 'library'
                ? 'library'
                : activeTab?.type === 'reading-queue'
                  ? 'reading-queue'
                  : activeTab?.type === 'highlights'
                    ? 'highlights'
                    : activeTab?.type === 'duplicates'
                      ? 'duplicates'
                      : activeTab?.type === 'search'
                        ? 'search'
                        : activeTab?.type === 'graph'
                          ? 'graph'
                          : activeTab?.type === 'study'
                            ? 'study'
                            : activeTab?.type === 'inbox'
                              ? 'inbox'
                              : activeTab?.type === 'feed'
                                ? 'feed'
                                : activeTab?.type === 'database'
                                  ? 'database'
                                  : 'page'
            }
            inboxCount={inboxCount}
            feedCount={feedCount}
            onOpenDailyNote={handleOpenDailyNote}
            onOpenTemplates={() => setTemplatesOpen(true)}
            databases={databases}
            activeDatabaseId={
              activeTab?.type === 'database' ? (activeTab.databaseId ?? null) : null
            }
            onOpenDatabase={(database) => handleOpenDatabase(database)}
            onCreateDatabase={handleCreateDatabase}
            activeCanvasId={activeTab?.type === 'canvas' ? (activeTab.canvasId ?? null) : null}
            onOpenCanvas={(canvas) => handleOpenCanvas(canvas)}
            onCreateCanvas={() => void handleCreateCanvas()}
            onDeleteCanvas={(canvas) => void handleDeleteCanvas(canvas)}
            onCanvasError={(message) => toast({ title: message })}
            onSelectPage={handleSelectPage}
            onSelectView={handleSelectView}
            onOpenInNewTab={(p) => handleSelectPage(p, true)}
            onCreatePage={handleCreatePage}
            onRenamePage={handleRenamePage}
            onDeletePage={handleDeletePage}
            onDeleteDatabase={handleDeleteDatabase}
            onToggleFavorite={handleToggleFavorite}
            onUpdatePageHierarchy={handleUpdatePageHierarchy}
            onOpenSearch={() => setCommandPaletteOpen(true)}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </SidebarContainer>

        {/* Central View Area */}
        <main className="relative flex flex-1 flex-col overflow-hidden bg-page">
          {activeWorkspace && isTourWorkspace(activeWorkspace) ? (
            <SampleWorkspaceBanner
              canReturn={workspaces.some((w) => !isTourWorkspace(w))}
              onReturn={() => {
                const own = workspaces.find((w) => !isTourWorkspace(w));
                if (own) void handleSelectWorkspace(own);
              }}
            />
          ) : activeWorkspace ? (
            <SampleDataBanner workspaceId={activeWorkspace.id} />
          ) : null}
          {besideTab ? (
            <ResizablePanelGroup
              direction="horizontal"
              className="min-h-0 flex-1"
              data-testid="split-view"
            >
              <ResizablePanel
                id="main-pane"
                defaultSize="50"
                minSize="25"
                className="flex flex-col overflow-hidden"
              >
                <section
                  aria-label={t('beside.pane_label', {
                    title: activeTab?.title || t('page.untitled'),
                  })}
                  data-testid="pane-main"
                  className="relative flex h-full min-w-0 flex-col overflow-hidden"
                >
                  {renderTab(activeTab, 'main')}
                </section>
              </ResizablePanel>
              <ResizableHandle
                withHandle
                aria-label={t('beside.divider')}
                data-testid="split-divider"
              />
              <ResizablePanel
                id="beside-pane"
                defaultSize="50"
                minSize="25"
                className="flex flex-col overflow-hidden"
              >
                <section
                  aria-label={t('beside.pane_label', {
                    title: besideTab.title || t('page.untitled'),
                  })}
                  data-testid="pane-beside"
                  className="relative flex h-full min-w-0 flex-col overflow-hidden"
                >
                  <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border bg-sidebar px-2 text-xs">
                    <label className="flex min-w-0 items-center gap-1.5 text-text-secondary">
                      <span className="sr-only">{t('beside.switch')}</span>
                      <select
                        value={besideTab.id}
                        data-testid="pane-beside-tab"
                        onChange={(e) => setBesideTabId(e.target.value)}
                        className="max-w-[260px] truncate rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        {tabs
                          .filter((tb) => tb.id === besideTab.id || tb.id !== activeTabId)
                          .map((tb) => (
                            <option key={tb.id} value={tb.id}>
                              {tb.title || t('page.untitled')}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setBesideTabId(null);
                        toast({ title: t('beside.closed') });
                      }}
                      data-testid="pane-beside-close"
                      className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-text-secondary hover:bg-hover hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                      aria-label={t('beside.close')}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('beside.close')}
                    </button>
                  </div>
                  <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
                    {renderTab(besideTab, 'beside')}
                  </div>
                </section>
              </ResizablePanel>
            </ResizablePanelGroup>
          ) : (
            renderTab(activeTab, 'main')
          )}
        </main>

        {checklistPage && checklistPage.workspaceId === activeWorkspace?.id ? (
          <ChecklistPanel
            key={checklistPage.id}
            page={pages.find((x) => x.id === checklistPage.id) ?? checklistPage}
            onClose={() => setChecklistPage(null)}
            onShowPage={(pageId) => {
              const target = pages.find((x) => x.id === pageId);
              if (target) handleSelectPage(target);
            }}
            onOpenPdf={(attachmentId, referenceId, title) =>
              navigateTo(
                { type: 'pdf', attachmentId, referenceId, title: title || t('app.pdf_reader') },
                true,
              )
            }
          />
        ) : null}

        {manuscriptPage && manuscriptPage.workspaceId === activeWorkspace?.id ? (
          <ManuscriptPanel
            key={manuscriptPage.id}
            page={pages.find((x) => x.id === manuscriptPage.id) ?? manuscriptPage}
            pages={pages}
            onClose={() => setManuscriptPage(null)}
            onShowPage={(pageId) => {
              const target = pages.find((x) => x.id === pageId);
              if (target) handleSelectPage(target);
            }}
            onPagesChanged={async () => setPages(await ipc.listPages(manuscriptPage.workspaceId))}
          />
        ) : null}

        {/* Optional Right Peek Panel */}
        {peekOpen && (
          <PeekPanel
            page={activePage}
            referenceId={peekItemId}
            onClose={() => {
              setPeekOpen(false);
              setPeekItemId(null);
            }}
            onOpenPdf={(attId, refId, title) => {
              navigateTo(
                {
                  type: 'pdf',
                  attachmentId: attId,
                  referenceId: refId,
                  title: title || t('app.pdf_reader'),
                },
                true,
              );
            }}
            onOpenPage={(pageId) => {
              const target = pages.find((p) => p.id === pageId);
              if (target) handleSelectPage(target);
            }}
            wordCount={0}
            charCount={activePage?.title.length || 0}
          />
        )}
      </div>

      {/* Overlays: Command Palette, Settings Modal, Trash Modal, Toaster */}
      <CommandPalette
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        pages={pages}
        onSelectPage={handleSelectPage}
        commands={paletteCommands}
        workspaceId={activeWorkspace?.id}
        onNavigateToResult={handleNavigateToSearchResult}
        onOpenFullSearch={(q) => handleSelectView('search', q)}
      />

      {activeWorkspace && askLoaded ? (
        <React.Suspense fallback={null}>
          <AskSourcesPanel
            open={askOpen}
            onOpenChange={setAskOpen}
            workspaceId={activeWorkspace.id}
            initialScope={askScope}
            choices={askChoices}
            onOpenPassage={openPassage}
          />
        </React.Suspense>
      ) : null}

      {activeWorkspace && readingLoaded ? (
        <React.Suspense fallback={null}>
          <ReadingHelpPanel
            open={readingOpen}
            onOpenChange={setReadingOpen}
            workspaceId={activeWorkspace.id}
            request={readingRequest}
            onOpenPassage={openCitedPage}
            onOpenPage={(pageId) => void openSavedPage(pageId)}
          />
        </React.Suspense>
      ) : null}

      <PickerDialog
        open={collectionPickerOpen}
        title={t('canvas.from_collection_pick')}
        description={t('canvas.from_collection_pick_desc')}
        searchLabel={t('canvas.from_collection_pick_search')}
        emptyText={t('canvas.from_collection_pick_empty')}
        options={workspaceCollections.map((c) => ({ id: c.id, label: c.name }))}
        onPick={(option) => {
          setCollectionPickerOpen(false);
          setCollectionCanvas({ id: option.id, name: option.label });
        }}
        onClose={() => setCollectionPickerOpen(false)}
        testId="collection-picker"
      />
      <CanvasFromCollectionDialog
        collection={collectionCanvas}
        busy={collectionCanvasBusy}
        onCreate={(id, options) => void handleCreateCanvasFromCollection(id, options)}
        onClose={() => setCollectionCanvas(null)}
      />

      {activeWorkspace && (
        <SettingsModal
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          openTab={settingsRequest}
          nonModal={tourProgress.run === 'running'}
          theme={theme}
          onThemeChange={setTheme}
          pageFont={pageFont}
          onPageFontChange={setPageFont}
          textSize={textSize}
          onTextSizeChange={setTextSize}
          shortcuts={shortcutRegistry.getAll()}
          platform={platform}
          workspaceId={activeWorkspace.id}
          onOpenPage={(pageId) => {
            if (!activeWorkspace) return;
            setSettingsOpen(false);
            ipc
              .listPages(activeWorkspace.id)
              .then((list) => {
                setPages(list);
                const target = list.find((p) => p.id === pageId);
                if (target) handleSelectPage(target);
              })
              .catch(console.error);
          }}
        />
      )}

      <PickerDialog
        open={besideChooserOpen}
        title={t('beside.title')}
        description={t('beside.desc', { title: activeTab?.title || t('page.untitled') })}
        searchLabel={t('beside.search')}
        emptyText={t('beside.empty')}
        options={besideOptions}
        onPick={chooseBeside}
        onClose={() => setBesideChooserOpen(false)}
        testId="open-beside-dialog"
      />

      <AddToCanvasDialog workspaceId={activeWorkspace?.id} />

      <TourHost
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        bridge={tourBridge}
        blocked={welcomeOpen}
        platform={platform}
        shortcuts={shortcutRegistry.getAll()}
      />

      <WelcomeDialog
        isOpen={welcomeOpen}
        onChooseSample={handleWelcomeSample}
        onChooseEmpty={handleWelcomeEmpty}
        onAllowUpdateChecks={handleAllowUpdateChecks}
      />

      <TemplateGallery
        isOpen={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onUseTemplate={handleUseTemplate}
      />

      {activeWorkspace && (
        <TrashModal
          isOpen={trashOpen}
          onClose={() => setTrashOpen(false)}
          workspaceId={activeWorkspace.id}
          onPageRestored={(restored) => {
            // A restored page brings its sub-pages back too, so reload the whole list.
            ipc.listPages(activeWorkspace.id).then(setPages).catch(console.error);
            handleSelectPage(restored);
          }}
        />
      )}

      <Toaster />
    </div>
  );
}
