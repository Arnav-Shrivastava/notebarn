// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

export const UI_PACKAGE_NAME = '@notebarn/ui';

export function getUiVersion(): string {
  return '0.1.0';
}

export * from './components/avatar';
export * from './components/badge';
export * from './components/brand-mark';
export * from './components/breadcrumbs';
// Form and button primitives
export * from './components/button';
export * from './components/checkbox';
export * from './components/command-palette';
export * from './components/context-menu';
export * from './components/dialog';
export * from './components/divider';
export * from './components/dropdown-menu';
export * from './components/empty-state';
export * from './components/icon-button';
export * from './components/input';
export * from './components/kbd';
export * from './components/popover';
export * from './components/property-row';
export * from './components/radio-group';
export * from './components/resizable';
export * from './components/scroll-area';
export * from './components/select';
export * from './components/sheet';
// Composed components
export * from './components/sidebar-item';
export * from './components/skeleton';
export * from './components/switch';
// Layout primitives
export * from './components/tabs';
export * from './components/textarea';
export * from './components/toast';
export * from './components/toaster';
// Overlay primitives
export * from './components/tooltip';
export * from './components/use-toast';
// Curated icons
export * from './icons';
// Utility
export * from './lib/cn';
export * from './lib/strings';
