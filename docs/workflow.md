# Workflow: Projects, Tasks, Quick Capture, Daily Notes, Templates

How the research workflow features work, and where their limits are. The tables are in `docs/db-schema.md` (v14).

## Projects and Tasks

Two built-in databases per workspace, in the sidebar under Databases. They are ordinary databases: you can add properties, statuses and views.

- **Tasks**: Task name, Status (To do, Doing, Done), Due date, Priority, Reference, Project. The Today view shows tasks due today or overdue that are not done. This week shows tasks due Monday to Sunday of the current week. There is also a Kanban board by status and a Timeline.
- **Projects**: Name, Status (Planning, Active, Paused, Completed), Priority, Target date, Related reference, Notes, Tasks. A project lists its tasks, and a task names its project; both sides stay in step.
- **Reference and Related reference hold one library entry each.** The relation engine links rows of databases; the library is a window onto the reference tables, so its entries are not rows and cannot be related. A citation property links to a reference instead, one per cell. A task about three papers needs three tasks, or a note.
- The browser preview (used for tests) has no relation properties, so it shows Tasks and Projects without the Project and Tasks columns.

### Reminders

A due date can carry a reminder (minutes before). Notebarn checks every 15 seconds and shows a system notification when the time comes.

- The time is the due time minus the reminder. A date with no time counts as 09:00.
- Each reminder is shown once. Changing the due date or the reminder makes a new one.
- Finished tasks (any status in the "done" group) and deleted tasks are skipped.
- A reminder that came due while the app was closed is shown when it opens, if it was less than a day ago. Older ones are dropped.
- Notifications need permission from the operating system. Settings, Reminders & capture, has an Allow button and a test notification. If notifications are denied, reminders are still recorded as sent; they are not retried.
- Everything runs on your computer. Nothing is sent over the network.

## Quick capture and the Inbox

**Ctrl+Shift+Space** (Cmd+Shift+Space on a Mac) opens a small floating window from any application. Type a thought, a task, a link or a DOI and press Enter: it goes to the Inbox and the window hides. Shift+Enter adds a line; Esc closes without saving (the text is kept for next time). The type is guessed (a whole DOI or link is recognised; a sentence containing one is a note) and can be changed with the chips.

- If another program already owns the shortcut, Notebarn still starts. Settings, Reminders & capture, says the shortcut is not working and why.
- The window is created hidden at start-up, so showing it is instant. It only runs the small capture screen, not the whole app.
- The Inbox (sidebar) lists captures: To file, Filed, Set aside. Each can become a task, a page, or a library entry (a link, or a DOI which is looked up with the same resolvers as Add by identifier), be edited, or be set aside and put back. Nothing is deleted. A DOI lookup uses the network only when you choose Add to library, as the rest of the library does.
- The capture goes to the workspace that was open in the main window.

## Daily notes

"Today's note" in the sidebar opens the note of the current day, creating it the first time. The calendar button next to it opens any day and marks days that have a note. Notes are kept together under a "Daily notes" page.

A new note starts with the Tasks "Today" view and the Library "To read" view as live views, then room for notes. The two views are the built-in views, so changing a filter there changes it everywhere.

## Templates

Sidebar, Templates (or the command palette): Literature note, Experiment log, Meeting note, Thesis chapter tracker, Reviewer response tracker, Journal club discussion. The text is guidance to replace, written for the task, not filler. The two trackers create a database and put it in the page; the thesis tracker starts with six common chapters and word targets you can change.

The Meeting note's action items are a to-do list on the page. They are not tasks in the Tasks database.

## Sample workspace

On a brand-new install the first screen offers sample data or an empty start. The sample data is six well-known papers (bibliographic details only), a project with four tasks, and three linked notes including a walkthrough. Everything is recorded, and Clear sample data (the banner, or Settings) removes exactly those records, for good, after asking. Anything you added yourself stays, including a page you made inside a sample page (it becomes a top-level page). Changes you made to the sample items themselves go with them.

Someone who already has pages or papers is never offered it.
