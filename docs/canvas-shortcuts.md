# Canvas shortcuts and interaction limits

Everything on a canvas has a keyboard path, and every command is also in the command palette
(`Ctrl+K`, then type "Canvas"). On macOS, read **Ctrl** as **Cmd**. Shortcuts work while the canvas
has focus (click it or Tab to it). While a card's text editor has focus, the editor's own keys win:
`Ctrl+Z` there undoes the text of that card only.

## Shortcut table

| Do this | Keys | Also |
|---|---|---|
| **Select** | | |
| Select one item | Click, or arrow keys to walk to it | Items list (`List` button) |
| Add or remove from the selection | `Shift` or `Ctrl` + click | |
| Marquee select | Drag on empty space (`Shift` adds) | |
| Lasso select | `L`, then drag a shape; or hold `Alt` and drag on empty space | Palette: "Lasso select tool" |
| Select all | `Ctrl+A` | Palette |
| Clear the selection | `Esc` | |
| Pick one item of a group | Double-click it | |
| **Create** | | |
| Card, sticky note, text, shape, section | `N`, `S`, `T`, `R`, `E`, then click the canvas | Toolbar; palette; shapes menu has all four shapes |
| Card where the pointer is | Double-click empty space | |
| Image | `I` (file picker), or paste an image | Toolbar |
| Connector | `C`, then drag from one item to another; or `K` ("Connect to…") | Toolbar |
| **Move and resize** | | |
| Move | Drag; or `Ctrl+Arrow` (4 units), `Ctrl+Shift+Arrow` (40), `Ctrl+Alt+Arrow` (1) | |
| Move without snapping | Hold `Alt` while dragging | Snap button toggles snapping |
| Resize | Drag one of the eight handles (`Shift` keeps the shape) | |
| Resize by keys | `Alt+Shift+Arrow` (4 units), `Ctrl+Alt+Shift+Arrow` (40) | Grows or shrinks from the bottom-right corner |
| Cancel a gesture | `Esc` while the button is down, or lose focus | Nothing is written |
| **Arrange** | | |
| Duplicate | `Ctrl+D` | |
| Group, ungroup | `Ctrl+G`, `Ctrl+Shift+G` | |
| Lock, unlock | `Ctrl+Shift+L` | |
| Bring forward, send backward | `]`, `[` | Arrange menu |
| Bring to front, send to back | `Shift+]`, `Shift+[` | Arrange menu |
| Align left, centre, right, top, middle, bottom | Arrange menu | Palette |
| Distribute horizontally, vertically | Arrange menu (three or more items) | Palette |
| **Sections** | | |
| Rename a section | `Enter` on the selected section, or double-click its title | `Rename section` button; palette |
| Collapse or expand a section | `Shift+E` with the section selected, or the arrow in its title | `Collapse section` button; palette |
| Section colour | `Section colour` button (menu of the nine colours) | Palette: "section colour green" and so on, "remove the section colour" |
| Arrange a section as a grid, list, row or mind map | `Arrange section` button (appears with a section, or a card in one, selected) | Palette: "arrange the section as a grid" and so on |
| Put a card in a section | Drop or move it so its centre is inside the section; move it out to take it out | |
| Layout suggestions | `Suggestions` button in the top toolbar; **Accept**, **Reject**, **Accept all**, **Reject all**, **Offer again** inside the panel | Palette: "show or hide layout suggestions" |
| **Views** | | |
| Open the selection as a table, or as a graph | `Open selection as table` and `Open selection as graph` buttons in the selection bar | Palette: "open the selection as a table", "open the selection as a graph". A table row's **Open** button, or a graph node, shows the item on its canvas |
| **Export** | | |
| Export as PNG, PDF, SVG or Markdown | `Export…` button in the top toolbar | Palette: "export as PNG, PDF, SVG or Markdown". The dialog's options are radio groups; `Esc` closes it |
| **Clipboard** | | |
| Copy, cut, paste | `Ctrl+C`, `Ctrl+X`, `Ctrl+V` | Palette |
| **Connectors** | | |
| Connect the selected item to another | `K`, then search, `Enter` | |
| Edit a selected connector's label | `Enter`, or double-click it | `Label` button in its options bar |
| Change route, arrow ends, line style, colour | The connector's options bar | |
| Reroute an end | Drag the dot at that end onto another item | With a connector selected: `K` moves its end, `Shift+K` its start, then search and `Enter` |
| **Delete** | | |
| Delete the selection (or the selected connector) | `Delete` or `Backspace` | Toast has **Undo**; Trash keeps it |
| **Undo** | | |
| Undo, redo | `Ctrl+Z`, `Ctrl+Shift+Z` (also `Ctrl+Y`) | Toolbar; palette |
| **View** | | |
| Zoom in, out, to 100 % | `+`, `-`, `0` | |
| Fit all, fit selection | `Shift+1`, `Shift+2` | |
| Pan | Wheel, `Space`+drag, middle-drag | |
| Edit a card's text | `Enter` on a selected card, or double-click | |

Plain arrow keys walk from the selected item to its nearest neighbour in that direction (the way a
keyboard or screen-reader user finds a card that is not on screen). Moving the selection is
`Ctrl+Arrow` for that reason. This differs from the first draft of prompt 4.3, which gave the
plain arrow keys to both.

Messages for moves, group changes, deletes, copies and undo are announced through the canvas's live
region, so a screen reader hears what happened.

## What undo covers (founder decision P-4)

- **Per canvas and per session.** Each canvas has its own history. It survives switching tabs and
  is dropped when the app quits. Undo in one canvas never changes another.
- **Geometry, structure and connectors** are one history: a move, a resize, a paste, a duplicate, a
  group, a lock, a delete, an align, a connector made, rerouted, relabelled or deleted. Each is one
  step; a drag, a multi-item move, a paste and a delete are one step however many items they touch.
  A run of keyboard nudges within a second is one step.
- **Text in a card** is on that card's own history. While the card's editor has focus, `Ctrl+Z` is
  the card's undo. Leave the editor and it is the canvas's. To undo typing after leaving a card,
  open the card again: its history is kept for the session.
- Every undo and redo is a real write with a new clock. If the write fails, you see a message, the
  screen goes back to what is stored, and the step stays where it was.
- Undoing a **creation** (a new card, a paste) hides the rows without putting them in the Trash.
  Undoing a **delete** brings the rows back where they were.

## Trash for canvas items

Deleting is a soft delete. One delete is one entry in the Trash's **Canvas items** tab, naming the
canvas and how many items and connectors it took. **Restore** puts them back at their stored
positions in one transaction. **Delete for good** asks first, takes a backup, and only works from
the Trash. Entries are removed with the rest of the Trash after the number of days chosen in
Settings.

## Locked items

A locked item shows a lock icon. It can still be selected and connected. It cannot be moved,
resized, edited, deleted, aligned, distributed, grouped or reordered by any gesture, key or menu
item, and these commands report how many locked items they left as they were.

## Limits

- Selecting more than 1,500 items draws one box round the selection instead of an outline on each
  item, to keep the frame rate.
- Cards copied with their stored text (rich formatting): up to 300 at a time. A copy of more keeps
  each card's plain-text preview only.
- Images: PNG, JPEG, GIF and WebP up to 5 MB, stored once in the blob store (SVG is refused because
  it can carry script).
- Pasting a nested canvas into a canvas it already contains is refused (a canvas cannot contain
  itself).
- Dragging uses pointer events, not the browser's drag and drop, so it does not depend on the
  desktop webview's drag setting.
- Sections: one level only. Membership follows where an item's centre is when it is moved, dropped
  or created; align, distribute and resize never change it. A locked card stays where it is when
  its section moves and leaves the section. The collapse arrow in a section's title is 28 screen
  pixels at 100 % zoom and smaller when zoomed out; the toolbar button and `Shift+E` stay full size.
- Layout suggestions are a heuristic (shared tags, links, connectors), not a finding. Groups of
  fewer than 3 or more than 40 cards are not suggested.

## Test matrix

Every interaction, by mouse and by keyboard. Tests are in `apps/desktop/e2e/canvas-interactions.spec.ts`
(`I`) and `canvas-undo.spec.ts` (`U`); rules in `packages/core/src/canvas/*.test.ts` (`C`) and Rust in
`apps/desktop/src-tauri/tests/canvas_changes_tests.rs` (`R`).

| Interaction | By mouse | By keyboard | Reload checked |
|---|---|---|---|
| Create items | I: toolbar and double-click | I: `S T R E`, `N`; palette | I |
| Add an image | I: file picker | I: paste (`C` clipboard rules) | I |
| Select, marquee, select all | I | I: `Ctrl+A`, arrows | n/a |
| Lasso | I: tool and `Alt`-drag | I: `L` | n/a |
| Move, multi-move | I | I: `Ctrl+Arrow` | I |
| Resize | I: eight handles | I: `Alt+Shift+Arrow` | I |
| Snap and guides | I (4.2 specs) | `Alt` off | n/a |
| Copy, paste, cut, duplicate | I | I: `Ctrl+C V X D` | I |
| Group, ungroup | I | I: `Ctrl+G`, `Ctrl+Shift+G` | I |
| Lock, unlock | I | I: `Ctrl+Shift+L` | I |
| Align, distribute | I: Arrange menu | palette | I |
| Order | I: Arrange menu | I: `[ ] Shift+[ ]` | I |
| Connect | I: edge handle, tool | I: `K` | I |
| Reroute | I: end handle | I: `K`, `Shift+K` on a selected connector | I |
| Connector options and label | I | I: `Enter` | I |
| Delete, Undo toast, Trash restore | I | I: `Delete` | I, R |
| Undo and redo | U | U: `Ctrl+Z`, `Ctrl+Shift+Z`, `Ctrl+Y` | U (20 steps) |
| Sections: title, colour, collapse | S: double-click, menus, arrow | S: `Enter`, `Shift+E`, palette | S |
| Section membership and moving a section | S: drag | S: `Ctrl+Arrow` | S |
| Delete a section (keep or delete the cards) | S: dialog | S: `Delete`, `Enter` | S, undo |
| Arrange a section | S: menu | S: palette | S, undo, locked |
| Layout suggestions | S: panel buttons | S: palette opens the panel (its buttons are ordinary buttons, reached with `Tab`; not driven by keyboard in a test) | S (reject kept after reload) |
| Selection as table, selection as graph | V: bar buttons | V: palette | n/a (tabs are not saved) |
| Present section by section | P: `Present` button, `Shift+P` | P: palette, arrows, Space, Page keys, Home, End, `Esc` | n/a |
| Export | X: toolbar button, dialog | X: palette, radio groups | n/a |

`P` is `apps/desktop/e2e/canvas-presentation.spec.ts`; `X` is `apps/desktop/e2e/canvas-export.spec.ts`; `V` is `apps/desktop/e2e/canvas-views.spec.ts`; `S` is `apps/desktop/e2e/canvas-sections.spec.ts`; the pure rules are tested in
`packages/core/src/canvas/sections.test.ts`.
