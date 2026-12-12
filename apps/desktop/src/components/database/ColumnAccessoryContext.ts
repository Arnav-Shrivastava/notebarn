// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from 'react';

/**
 * Something a view shows beside a column's name, such as the "Beta" marker on a check's column.
 * A view that wants one provides a function from the property id to what to show.
 */
export const ColumnAccessoryContext = React.createContext<
  ((propertyId: string) => React.ReactNode) | null
>(null);
