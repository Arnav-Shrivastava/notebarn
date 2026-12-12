# Database views

How a database is shown and edited in the desktop app. The engine behind it (properties, rows, queries, formulas) is described in `docs/database-engine.md`.

## Views

A database has one or more **views**. Each view has a name, a layout, and its own filters, sorts, grouping and settings, all saved with the view. A new database starts with one Table view, and a database always keeps at least one view.

| Layout | Shows | Needs |
|---|---|---|
| Table | One row per line, one property per column | |
| Board | Cards in columns | A status, select or checkbox property to group by (chosen automatically) |
| List | One line per row with its properties | |
| Gallery | A grid of cards, optionally with a cover | |
| Calendar | Rows on the days of a date property, month or week | A date property |
| Timeline | Bars between a start and an end date | A date property (and optionally a second one for the end) |

Switch the layout of the current view from **View actions**, or add another view with **+**. Changing the layout keeps the filters, sorts and every row.

## Filters, sorts, grouping and properties

- **Filter** builds a tree of conditions. Choose a property, an operator that fits its type, and a value; **Add group** nests conditions under all of / any of. The operators per property type are listed in `docs/database-engine.md`.
- **Sort** takes several properties in order. Empty values always come last.
- **Group** splits a table into collapsible groups with counts. A board is always grouped.
- **Properties** shows or hides properties in this view, adds properties, renames them, edits the options of select, multi-select and status properties, and deletes them. Deleting a property keeps the values stored in rows.
- **Options** holds settings per layout: how rows open, row height, card size, cover, calendar and timeline dates and zoom, and which properties appear on cards.

Changes apply immediately and are saved to the view. If a saved filter refers to a property that was deleted, the view says so and offers **Reset filter, sorts and grouping**.

## Table

- Only the rows on screen are drawn, and rows load in pages of 200, so a table of 10,000 rows scrolls smoothly.
- The title column stays in place while you scroll sideways.
- Drag a column's edge to resize it, or its grip to move it; both are saved to the view.
- The footer calculates each column over the filtered rows: count, count empty, count not empty, count unique, and sum, average, min and max for numbers, earliest and latest for dates, percent checked for checkboxes.
- Select rows with the checkboxes (Shift extends the selection) and use the bar that appears to set a property on all of them or delete them. Deleting asks first.

### Keyboard

| Keys | Action |
|---|---|
| Arrow keys | Move between cells |
| Enter or F2 | Edit the cell (toggles a checkbox) |
| Shift + Enter | Open the row |
| Any character | Start editing with that character |
| Space | Toggle a checkbox |
| Delete or Backspace | Clear the cell |
| Escape | Cancel editing |
| Ctrl or Cmd + C | Copy the cell |
| Ctrl or Cmd + V | Paste a block of cells |
| Ctrl or Cmd + Z, Ctrl or Cmd + Shift + Z | Undo, redo |

### Pasting from a spreadsheet

Paste tab-separated text (as copied from Excel or Google Sheets) with a cell selected: the block fills cells from there down and to the right. Select and status cells match option names, multi-select cells take a comma-separated list, checkboxes accept yes, no, true, false, 1 and 0, and dates take `2026-12-01`. If any value does not fit its column nothing is pasted and the message says which one. One undo reverses the whole paste.

## Board

Drag a card to another column, or focus it and press Space, move with the arrow keys and press Space again. The card's property changes right away. Columns collapse, and cards show the properties chosen in Options.

## Calendar and timeline

- Drag an event to another day to move its date, keeping its time and range. On the timeline, drag a bar to move it and drag its right edge to change its end. With a bar focused, the arrow keys move it by a day and Shift with an arrow moves only its end.
- Rows without a date are counted, not drawn.
- Dates calculated by the engine (created time, last edited time) can be shown but not moved.

## Rows are pages

Every row has a page: its properties at the top and a full block editor below. The page is created the first time the row is opened. Open it as a **side peek**, a **centred modal** or a **full page** in a new tab (Options, Open rows in). The row's title and its page's title are always the same, whichever one you rename. Row pages do not appear in the sidebar page tree.

## Databases inside pages

In any page, type `/database` for a new database that lives in the page (it also appears in the sidebar), or `/linked` for a **linked view** of a database you already have. A linked view gets its own filters, sorts and layout without changing the original's views. Removing the block never deletes the database.

## Limits and notes

- Boards, lists, galleries, calendars and timelines load up to 5,000 rows and say when more match; narrow them with a filter.
- Gallery covers load only images stored on your device. Web addresses are never fetched, so nothing leaves the app.
- Formula, relation and rollup properties are created and shown in the desktop app. The browser preview used for development does not support creating them.
