// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { IconButton } from '@notebarn/ui';
import {
  BookOpenText,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crop,
  Download,
  Highlighter,
  LibraryBig,
  MessageSquare,
  MessageSquareText,
  Moon,
  MousePointer,
  PanelLeft,
  PanelRight,
  PenTool,
  RotateCw,
  Search,
  Sun,
  Underline as UnderlineIcon,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as React from 'react';
import { t } from '../../lib/i18n';
import {
  ANNOTATION_COLORS,
  type AnnotationColor,
  type ReaderTheme,
  type ReaderTool,
} from './types';

interface ReaderToolbarProps {
  currentPage: number;
  numPages: number;
  scale: number;
  rotation: number;
  theme: ReaderTheme;
  activeTool: ReaderTool;
  activeColor: AnnotationColor;
  sidebarOpen: boolean;
  annotationSidebarOpen: boolean;
  searchOpen: boolean;
  searchQuery: string;
  totalSearchMatches: number;
  currentMatchIndex: number;
  totalAnnotations: number;
  onPageChange: (page: number) => void;
  onZoomChange: (scale: number) => void;
  onRotate: () => void;
  onThemeChange: (theme: ReaderTheme) => void;
  onToolChange: (tool: ReaderTool) => void;
  onColorChange: (color: AnnotationColor) => void;
  onToggleSidebar: () => void;
  onToggleAnnotationSidebar: () => void;
  onToggleSearch: () => void;
  /** Opens "Ask your sources" about this paper. Absent when the file has no paper. */
  onAskSources?: () => void;
  onReadingHelp?: () => void;
  onCitedReferences?: () => void;
  onSearchQueryChange: (query: string) => void;
  onNextSearchMatch: () => void;
  onPrevSearchMatch: () => void;
  onExportMarkdown: () => void;
  onExportBurnedPdf: () => void;
}

export const ReaderToolbar: React.FC<ReaderToolbarProps> = ({
  currentPage,
  numPages,
  scale,
  rotation: _rotation,
  theme,
  activeTool,
  activeColor,
  sidebarOpen,
  annotationSidebarOpen,
  searchOpen,
  searchQuery,
  totalSearchMatches,
  currentMatchIndex,
  totalAnnotations,
  onPageChange,
  onZoomChange,
  onRotate,
  onThemeChange,
  onToolChange,
  onColorChange,
  onToggleSidebar,
  onToggleAnnotationSidebar,
  onToggleSearch,
  onAskSources,
  onReadingHelp,
  onCitedReferences,
  onSearchQueryChange,
  onNextSearchMatch,
  onPrevSearchMatch,
  onExportMarkdown,
  onExportBurnedPdf,
}) => {
  const [pageInput, setPageInput] = React.useState(String(currentPage));
  const [exportMenuOpen, setExportMenuOpen] = React.useState(false);
  React.useEffect(() => {
    if (!exportMenuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportMenuOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [exportMenuOpen]);

  React.useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const handlePageInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseInt(pageInput, 10);
    if (!Number.isNaN(val) && val >= 1 && val <= numPages) {
      onPageChange(val);
    } else {
      setPageInput(String(currentPage));
    }
  };

  return (
    <div className="flex flex-col border-b border-border bg-surface select-none shrink-0 z-20">
      <div className="flex h-11 items-center justify-between px-3 gap-2">
        {/* Left Section: Sidebar & Page Navigation */}
        <div className="flex items-center gap-1.5">
          <IconButton
            size="sm"
            variant={sidebarOpen ? 'secondary' : 'ghost'}
            onClick={onToggleSidebar}
            title={
              sidebarOpen
                ? t('readerToolbar.hide_outline_thumbnails')
                : t('readerToolbar.show_outline_thumbnails')
            }
            aria-label={t('readerToolbar.toggle_navigation_sidebar')}
          >
            <PanelLeft className="h-4 w-4" />
          </IconButton>

          <div className="h-4 w-px bg-border mx-1" />

          <IconButton
            size="sm"
            variant="ghost"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            title={t('readerToolbar.previous_page_left_arrow')}
            aria-label={t('readerToolbar.previous_page')}
          >
            <ChevronLeft className="h-4 w-4" />
          </IconButton>

          <form onSubmit={handlePageInputSubmit} className="flex items-center gap-1 text-xs">
            <input
              type="text"
              className="w-10 rounded border border-border bg-page px-1.5 py-0.5 text-center text-text-primary text-xs focus:border-accent focus:outline-none"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={() => setPageInput(String(currentPage))}
              aria-label={t('readerToolbar.current_page_number')}
            />
            <span className="text-text-tertiary">/ {numPages || 1}</span>
          </form>

          <IconButton
            size="sm"
            variant="ghost"
            disabled={currentPage >= numPages}
            onClick={() => onPageChange(currentPage + 1)}
            title={t('readerToolbar.next_page_right_arrow')}
            aria-label={t('readerToolbar.next_page')}
          >
            <ChevronRight className="h-4 w-4" />
          </IconButton>
        </div>

        {/* Center Section: Tools & Colors */}
        <div className="flex items-center gap-1">
          <IconButton
            size="sm"
            variant={activeTool === 'select' ? 'secondary' : 'ghost'}
            onClick={() => onToolChange('select')}
            title={t('readerToolbar.select_text_tool')}
            aria-label={t('readerToolbar.select_tool')}
          >
            <MousePointer className="h-4 w-4" />
          </IconButton>

          <IconButton
            size="sm"
            variant={activeTool === 'highlight' ? 'secondary' : 'ghost'}
            onClick={() => onToolChange('highlight')}
            title={t('readerToolbar.highlight_tool_keys_1_5')}
            aria-label={t('readerToolbar.highlight_tool')}
            data-tour="reader-highlight"
          >
            <Highlighter className="h-4 w-4" />
          </IconButton>

          <IconButton
            size="sm"
            variant={activeTool === 'underline' ? 'secondary' : 'ghost'}
            onClick={() => onToolChange('underline')}
            title={t('readerToolbar.underline_tool')}
            aria-label={t('readerToolbar.underline_tool_2')}
          >
            <UnderlineIcon className="h-4 w-4" />
          </IconButton>

          <IconButton
            size="sm"
            variant={activeTool === 'note' ? 'secondary' : 'ghost'}
            onClick={() => onToolChange('note')}
            title={t('readerToolbar.sticky_note_tool_key_n')}
            aria-label={t('readerToolbar.note_tool')}
          >
            <MessageSquare className="h-4 w-4" />
          </IconButton>

          <IconButton
            size="sm"
            variant={activeTool === 'area' ? 'secondary' : 'ghost'}
            onClick={() => onToolChange('area')}
            title={t('readerToolbar.area_figure_capture_tool')}
            aria-label={t('readerToolbar.area_capture_tool')}
          >
            <Crop className="h-4 w-4" />
          </IconButton>

          <IconButton
            size="sm"
            variant={activeTool === 'ink' ? 'secondary' : 'ghost'}
            onClick={() => onToolChange('ink')}
            title={t('readerToolbar.freehand_ink_pen')}
            aria-label={t('readerToolbar.ink_pen_tool')}
          >
            <PenTool className="h-4 w-4" />
          </IconButton>

          {/* Color Palettes (5 token colors: 1=yellow, 2=green, 3=blue, 4=purple, 5=red) */}
          <div className="h-4 w-px bg-border mx-1" />
          <div className="flex items-center gap-1">
            {(['yellow', 'green', 'blue', 'purple', 'red'] as AnnotationColor[]).map((c, idx) => {
              const themeColor = ANNOTATION_COLORS[c];
              const isSelected = activeColor === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => onColorChange(c)}
                  className={`h-4.5 w-4.5 rounded-full transition-transform flex items-center justify-center text-[10px] font-bold ${
                    isSelected ? 'ring-2 ring-accent ring-offset-1 scale-110' : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: themeColor.hex, color: '#fff' }}
                  title={t('readerToolbar.key', { name: themeColor.name, value: idx + 1 })}
                  aria-label={t('readerToolbar.color', { name: themeColor.name })}
                >
                  <span className="sr-only">{themeColor.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Section: Zoom, Rotate, Search, Theme, Annotations & Export */}
        <div className="flex items-center gap-1">
          <IconButton
            size="sm"
            variant="ghost"
            onClick={() => onZoomChange(Math.max(0.4, scale - 0.15))}
            title={t('readerToolbar.zoom_out')}
            aria-label={t('readerToolbar.zoom_out')}
          >
            <ZoomOut className="h-4 w-4" />
          </IconButton>

          <select
            value={Math.round(scale * 100)}
            onChange={(e) => onZoomChange(Number(e.target.value) / 100)}
            className="rounded border border-border bg-page px-1.5 py-0.5 text-xs text-text-primary focus:outline-none"
            aria-label={t('readerToolbar.zoom_level')}
          >
            <option value="50">50%</option>
            <option value="75">75%</option>
            <option value="100">100%</option>
            <option value="125">125%</option>
            <option value="150">150%</option>
            <option value="200">200%</option>
          </select>

          <IconButton
            size="sm"
            variant="ghost"
            onClick={() => onZoomChange(Math.min(3.0, scale + 0.15))}
            title={t('readerToolbar.zoom_in')}
            aria-label={t('readerToolbar.zoom_in')}
          >
            <ZoomIn className="h-4 w-4" />
          </IconButton>

          <IconButton
            size="sm"
            variant="ghost"
            onClick={onRotate}
            title={t('readerToolbar.rotate_90_clockwise')}
            aria-label={t('readerToolbar.rotate_clockwise')}
          >
            <RotateCw className="h-4 w-4" />
          </IconButton>

          <div className="h-4 w-px bg-border mx-1" />

          {/* Reading Theme Toggle */}
          <IconButton
            size="sm"
            variant={theme !== 'default' ? 'secondary' : 'ghost'}
            onClick={() => {
              const next: ReaderTheme =
                theme === 'default' ? 'dark' : theme === 'dark' ? 'sepia' : 'default';
              onThemeChange(next);
            }}
            title={t('readerToolbar.reading_theme_click_to_toggle', { theme: theme.toUpperCase() })}
            aria-label={t('readerToolbar.toggle_reader_theme')}
          >
            {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </IconButton>

          {/* Search Toggle */}
          <IconButton
            size="sm"
            variant={searchOpen ? 'secondary' : 'ghost'}
            onClick={onToggleSearch}
            title={t('readerToolbar.search_in_pdf_ctrl_cmd_f')}
            aria-label={t('readerToolbar.search_document')}
          >
            <Search className="h-4 w-4" />
          </IconButton>

          {/* Ask your sources about this paper */}
          {onAskSources ? (
            <IconButton
              size="sm"
              variant="ghost"
              onClick={onAskSources}
              title={t('chat.open_paper')}
              aria-label={t('chat.open_paper')}
              data-testid="reader-ask-sources"
            >
              <MessageSquareText className="h-4 w-4" />
            </IconButton>
          ) : null}

          {onReadingHelp ? (
            <IconButton
              size="sm"
              variant="ghost"
              onClick={onReadingHelp}
              title={t('reading.open_paper')}
              aria-label={t('reading.open_paper')}
              data-testid="reader-reading-help"
            >
              <BookOpenText className="h-4 w-4" />
            </IconButton>
          ) : null}
          {onCitedReferences ? (
            <IconButton
              size="sm"
              variant="ghost"
              onClick={onCitedReferences}
              title={t('cites.title')}
              aria-label={t('cites.title')}
              data-testid="reader-cited-references"
            >
              <LibraryBig className="h-4 w-4" />
            </IconButton>
          ) : null}

          {/* Annotation Sidebar Toggle */}
          <IconButton
            size="sm"
            variant={annotationSidebarOpen ? 'secondary' : 'ghost'}
            onClick={onToggleAnnotationSidebar}
            title={
              annotationSidebarOpen
                ? t('readerToolbar.hide_annotations')
                : t('readerToolbar.show_annotations')
            }
            aria-label={t('readerToolbar.toggle_annotations_sidebar')}
            className="relative"
          >
            <PanelRight className="h-4 w-4" />
            {totalAnnotations > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold text-[var(--text-on-accent)]">
                {totalAnnotations}
              </span>
            )}
          </IconButton>

          {/* Export Dropdown Menu */}
          <div className="relative">
            <IconButton
              size="sm"
              variant="ghost"
              onClick={() => setExportMenuOpen(!exportMenuOpen)}
              title={t('readerToolbar.export_annotations')}
              aria-label={t('readerToolbar.export_annotations_2')}
            >
              <Download className="h-4 w-4" />
            </IconButton>

            {exportMenuOpen && (
              <>
                <div
                  aria-hidden="true"
                  className="fixed inset-0 z-30"
                  onClick={() => setExportMenuOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1 w-56 rounded-md border border-border bg-surface shadow-md py-1 z-40 text-xs">
                  <button
                    type="button"
                    className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center justify-between"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportMarkdown();
                    }}
                  >
                    <span>{t('readerToolbar.export_to_markdown')}</span>
                    <span className="text-[10px] text-text-tertiary">{t('readerToolbar.md')}</span>
                  </button>
                  <button
                    type="button"
                    className="w-full text-left px-3 py-1.5 hover:bg-hover flex items-center justify-between"
                    onClick={() => {
                      setExportMenuOpen(false);
                      onExportBurnedPdf();
                    }}
                  >
                    <span>{t('readerToolbar.pdf_with_annotations')}</span>
                    <span className="text-[10px] text-text-tertiary">
                      {t('readerToolbar.copy_pdf')}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Expandable In-Document Search Bar */}
      {searchOpen && (
        <div className="flex h-9 items-center justify-between border-t border-border px-3 bg-background">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <Search className="h-3.5 w-3.5 text-text-tertiary" />
            <input
              type="text"
              placeholder={t('readerToolbar.find_in_document')}
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              className="w-full bg-transparent text-xs text-text placeholder:text-text-tertiary focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs text-text-secondary">
            {searchQuery && (
              <span className="text-[11px] text-text-tertiary mr-1">
                {totalSearchMatches > 0
                  ? `${currentMatchIndex + 1} of ${totalSearchMatches}`
                  : t('readerToolbar.0_matches')}
              </span>
            )}

            <IconButton
              size="sm"
              variant="ghost"
              disabled={totalSearchMatches === 0}
              onClick={onPrevSearchMatch}
              title={t('readerToolbar.previous_match_shift_enter')}
              aria-label={t('readerToolbar.previous_match')}
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </IconButton>

            <IconButton
              size="sm"
              variant="ghost"
              disabled={totalSearchMatches === 0}
              onClick={onNextSearchMatch}
              title={t('readerToolbar.next_match_enter')}
              aria-label={t('readerToolbar.next_match')}
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </IconButton>

            <div className="h-3.5 w-px bg-border mx-0.5" />

            <IconButton
              size="sm"
              variant="ghost"
              onClick={onToggleSearch}
              title={t('readerToolbar.close_search_esc')}
              aria-label={t('readerToolbar.close_search')}
            >
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  );
};
