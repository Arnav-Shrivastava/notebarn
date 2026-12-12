// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

interface BlockDropIndicatorProps {
  top: number | null;
  left: number | null;
  width: number | null;
}

export function BlockDropIndicator({ top, left, width }: BlockDropIndicatorProps) {
  if (top === null || left === null) return null;

  return (
    <div
      className="pointer-events-none fixed z-40 h-[3px] rounded-full bg-accent shadow-[0_0_8px_rgba(59,130,246,0.6)] transition-all duration-75"
      style={{
        top: `${top}px`,
        left: `${left}px`,
        width: width ? `${width}px` : '100%',
      }}
    />
  );
}
