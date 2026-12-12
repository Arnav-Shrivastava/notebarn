// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * The words of the user guide, in English: one article per page of the website guide and of the
 * Help window. Written for a first-year student or a researcher who has never used a reference
 * manager: short sentences, no jargon, and the names of buttons exactly as they appear in the
 * app. `messages.ts` spreads this into the message catalogue. See docs/guide-content.md.
 *
 * Every named button, tab and menu here was checked against the app (docs/guide-review.md lists
 * where). Keep it that way: if a label changes in the app, change it here.
 */
export const articleMessages = {
  // ---- Getting started ------------------------------------------------------------------------
  'guide.article.start.title': 'Getting started',
  'guide.article.start.what.heading': 'What Notebarn is',
  'guide.article.start.what.p1':
    'Notebarn is a free place to collect papers, read them, write notes and cite your sources. It works fully offline, and there is no account to make.',
  'guide.article.start.what.p2':
    'Everything you add is kept in one library on your computer. Nothing is sent anywhere unless you turn on a feature that needs the internet.',
  'guide.article.start.install.heading': 'Install it',
  'guide.article.start.install.p1':
    'Notebarn is a desktop app for Windows and macOS. Download it from the releases page of the project, or build it yourself from the source code, which is the safest route.',
  'guide.article.start.install.p2':
    'Release builds are not code-signed, because the project cannot afford the certificates. Windows or macOS will warn you the first time you open one. The install page on the website lists the steps and the checksum to compare before you open the file.',
  'guide.article.start.first.heading': 'First launch',
  'guide.article.start.first.p1':
    'The first time you open Notebarn a short welcome says that your work stays on this computer, that backups happen by themselves and that AI is your choice. Choose Start empty for a blank library, or Try with sample data to look around first.',
  'guide.article.start.first.p2':
    'Then add a paper by dropping a PDF onto the Library. Open it, highlight a passage, and write a page that cites it.',
  'guide.article.start.tour.heading': 'The tour',
  'guide.article.start.tour.p1':
    'After the welcome, Notebarn asks if you would like a 3 minute tour. It runs in a separate sample workspace, so your own work is never touched, and each step waits for you to try the thing it describes.',
  'guide.article.start.tour.p2':
    'You can choose Skip, or Remind me later, and start it any time from Help, Take the tour. Pressing Esc closes it at once. The sample workspace can be deleted when you are done.',
  'guide.article.start.help.heading': 'Finding help',
  'guide.article.start.help.p1':
    'Open Help from the top bar, or press Ctrl or Cmd and / to see the keyboard shortcuts. The guide is built into the app, so it works with the network off.',

  // ---- Your library ---------------------------------------------------------------------------
  'guide.article.library.title': 'Your library',
  'guide.article.library.add.heading': 'Add papers',
  'guide.article.library.add.p1':
    'Choose Add item. The Add to library window has three tabs: Identifier, PDF File and Manual. On Identifier you paste a DOI, an arXiv ID, a PubMed ID, an ISBN or a web address. On PDF File you choose a file, and on Manual you type the details yourself.',
  'guide.article.library.add.p2':
    'You can also drop a PDF onto the Library and Notebarn reads its details for you. Looking up an identifier asks a public service, so it needs online lookups turned on in Settings; without them, use PDF File or Manual.',
  'guide.article.library.zotero.heading': 'Bring your library from Zotero',
  'guide.article.library.zotero.p1':
    'Choose Import in the Library toolbar. The import window reads a Zotero data folder (the one that holds zotero.sqlite and a storage folder), BibTeX or BibLaTeX, RIS, CSL-JSON, EndNote XML, or a plain list of DOIs.',
  'guide.article.library.zotero.s1':
    'Choose the format, then choose the file or folder, or paste the text.',
  'guide.article.library.zotero.s2':
    'Read the inspection summary: how many references, authors, collections and tags were found, and a few sample items.',
  'guide.article.library.zotero.s3':
    'Choose Import Into Library. Notebarn keeps items, authors, tags, collections and notes, and skips what is already there, so importing the same file twice does not make duplicates.',
  'guide.article.library.organise.heading': 'Keep it tidy',
  'guide.article.library.organise.p1':
    'Put papers in collections, add tags, and mark each paper as to read, reading or done. The Reading queue lists what is left, and the tabs above the table, such as To read and Reading, show the same papers in different views.',
  'guide.article.library.organise.p2':
    'The Duplicates page finds the same paper added twice and lets you merge them without losing notes.',
  'guide.article.library.find.heading': 'Find things',
  'guide.article.library.find.p1':
    'The box above the table searches titles, authors and tags. Filter, Sort and Group narrow and order the table, and Clear all filters brings everything back.',
  'guide.article.library.trash.heading': 'Deleting and the Trash',
  'guide.article.library.trash.p1':
    'Deleting a paper moves it to the Trash, which is at the bottom of the sidebar, so a slip can be undone. Open Trash, choose the References tab and restore it, or delete it for good.',

  // ---- Reading --------------------------------------------------------------------------------
  'guide.article.reading.title': 'Reading and highlighting',
  'guide.article.reading.open.heading': 'Open a PDF',
  'guide.article.reading.open.p1':
    'Select a paper in the Library and choose Open PDF. It opens in a tab, so you can keep reading while you write in another.',
  'guide.article.reading.highlight.heading': 'Highlight and add notes',
  'guide.article.reading.highlight.p1':
    'Select some words in the PDF and choose Highlight. Type a note to keep your thought beside the passage.',
  'guide.article.reading.highlight.p2':
    'Every highlight is listed under Highlights, and you can quote one in a page or put it on a canvas.',
  'guide.article.reading.scanned.heading': 'Scanned papers',
  'guide.article.reading.scanned.p1':
    'A scanned PDF has pictures of pages but no text to select. Notebarn can read such pages on your computer, with no network, so that you can search them and highlight them.',

  // ---- Notes and databases --------------------------------------------------------------------
  'guide.article.writing.title': 'Notes, pages and databases',
  'guide.article.writing.pages.heading': 'Pages and blocks',
  'guide.article.writing.pages.p1':
    'Choose New page and start typing. Type / to add headings, lists, tables, quotes, maths and more.',
  'guide.article.writing.links.heading': 'Link your notes',
  'guide.article.writing.links.p1':
    'Type @ to link a paper, another page or a highlight. Type [[ to link a page by its title. Linked pages show each other under Backlinks at the bottom of a page.',
  'guide.article.writing.today.heading': "Today's note",
  'guide.article.writing.today.p1':
    "Choose Today's note for a page that is made for the day, handy for ideas and to-do items.",
  'guide.article.writing.databases.heading': 'Databases',
  'guide.article.writing.databases.p1':
    'Choose New database in the sidebar to keep rows of anything, such as projects or tasks, in a table. Choose the + beside the view names to add another view of the same rows, and use Filter, Sort and Group to shape each one.',
  'guide.article.writing.out.heading': 'Take your notes with you',
  'guide.article.writing.out.p1':
    'Every page has Copy Markdown, Download .md and Download .html at the top, so your writing is never locked in. Settings, Import & export can save a whole workspace as a zip of Markdown or web pages.',

  // ---- The canvas -----------------------------------------------------------------------------
  'guide.article.canvas.title': 'The canvas',
  'guide.article.canvas.board.heading': 'Arrange your thinking',
  'guide.article.canvas.board.p1':
    'Choose New canvas for an open board. Add cards with the tools at the top, then drag papers, pages and highlights onto it.',
  'guide.article.canvas.connect.heading': 'Connect ideas',
  'guide.article.canvas.connect.p1':
    'Choose the connector tool and drag from one card to another to draw a line between them. Moving cards never changes the papers or pages they show.',
  'guide.article.canvas.select.heading': 'Select and tidy',
  'guide.article.canvas.select.p1':
    'The select tool moves one item. The lasso tool selects several: drag around the items you want. Press Esc to put a tool down.',

  // ---- Citations and manuscripts --------------------------------------------------------------
  'guide.article.cite.title': 'Citations and manuscripts',
  'guide.article.cite.insert.heading': 'Insert a citation',
  'guide.article.cite.insert.p1':
    'In a page, type / and choose Citation, then pick a paper from your library. The citation is written in your chosen style.',
  'guide.article.cite.list.heading': 'The bibliography',
  'guide.article.cite.list.p1':
    'Type / and choose Bibliography to list everything you cited on the page. It updates as you cite more.',
  'guide.article.cite.style.heading': 'Change the style',
  'guide.article.cite.style.p1':
    'In Settings, Library & Storage, choose Citation style to switch between APA, MLA, Chicago, IEEE and others. They are built in, so this works offline, and the citations and the list change together.',
  'guide.article.cite.manuscript.heading': 'Build a manuscript',
  'guide.article.cite.manuscript.p1':
    'Open the page menu (the three dots) and choose Manuscript. There you set the title, authors and affiliation, choose which sections to include and in what order, start from a template such as Journal article or Thesis, and set a word goal. The panel counts your citations and your different sources.',
  'guide.article.cite.export.heading': 'Export to Word, PDF or Markdown',
  'guide.article.cite.export.p1':
    'Export to Word, Export to PDF and Export to Markdown write a file with a correct bibliography to your Downloads folder. Nothing is sent anywhere. Afterwards Notebarn lists anything to check in the file, so open it and look before you send it on.',
  'guide.article.cite.submit.heading': 'Check before submitting',
  'guide.article.cite.submit.p1':
    'The same page menu has Check before submitting, a checklist for a finished document. It flags things for you to look at, such as references that need attention. It does not certify anything.',

  // ---- Checking references --------------------------------------------------------------------
  'guide.article.check.title': 'Checking your references',
  'guide.article.check.what.heading': 'What the check does',
  'guide.article.check.what.p1':
    'Check references compares each paper in your library with public records and with itself. It flags details that look wrong, such as a title that does not match its record or a paper that has been retracted.',
  'guide.article.check.what.p2':
    'A flag is a prompt for you to look, not a verdict. The check is in beta and can be wrong in both directions, so always read the reason.',
  'guide.article.check.run.heading': 'Run a check',
  'guide.article.check.run.p1':
    'In the Library choose Check references and pick which references: the ones you selected, a collection, or the whole library. Before it starts, Notebarn says how many references it will check and exactly which services will be sent their titles, first authors and DOIs. Choose Stop at any time and the results so far are kept.',
  'guide.article.check.statuses.heading': 'What the statuses mean',
  'guide.article.check.statuses.p1':
    'Verified means a public record matches the reference. Details differ means a record was found but some details, such as the year, are not the same as yours; the result shows the two side by side.',
  'guide.article.check.statuses.p2':
    'Not found means no matching record was found. Possibly hallucinated is the strongest flag: the services answered and nothing matches, for example the DOI is not registered, though the reference names a journal and a year. It is still a flag, not a verdict. Could not check means a service was off or could not be reached, so nothing was concluded.',
  'guide.article.check.read.heading': 'Read a result',
  'guide.article.check.read.p1':
    'Under Verification results the references that need a look are listed worst first. Each says why, which services were asked and what they answered. You can accept a service’s value for one field, and undo it, or choose Dismiss with a reason. A dismissed flag stays hidden until the reference changes.',
  'guide.article.check.retractions.heading': 'Retractions',
  'guide.article.check.retractions.p1':
    'A retraction notice appears as a label on the paper: Retraction notice, Expression of concern or Correction notice. Open the reference to read it. Notebarn compares your library with a public list of notices that you download in Settings, Online lookups, and can also ask Crossref and OpenAlex about one paper. A notice is information to weigh, not a verdict.',
  'guide.article.check.lookups.heading': 'Online lookups are your choice',
  'guide.article.check.lookups.p1':
    'With online lookups off, the check uses only what is on your computer. Turn them on in Settings, Online lookups and each service is listed with what it is sent.',

  // ---- Discovery and follows ------------------------------------------------------------------
  'guide.article.discover.title': 'Discovery and follows',
  'guide.article.discover.explore.heading': 'Explore a paper',
  'guide.article.discover.explore.p1':
    'Open a paper and choose its Explore tab. Cites, Cited by and Related list other works, and Graph draws the neighbourhood around the paper. Choose Add to library on any work you want. Titles come from a public service, OpenAlex, and are shown as plain text.',
  'guide.article.discover.explore.p2':
    'Notebarn tells you before it asks, and it keeps the answer so that the lists open again without the network. Refresh asks again.',
  'guide.article.discover.follow.heading': 'Follow authors, topics and papers',
  'guide.article.discover.follow.p1':
    'In the Explore tab choose Follow author, or Follow new papers that cite this. New papers found by what you follow appear in the Feed in the sidebar.',
  'guide.article.discover.feed.heading': 'The Feed',
  'guide.article.discover.feed.p1':
    'Choose Check now to look for new papers. In the Feed, J and K move, A adds a paper to your library and D dismisses it. You can also Save for later, Mute this follow, or choose Mark all seen.',
  'guide.article.discover.schedule.heading': 'Automatic checks are off until you turn them on',
  'guide.article.discover.schedule.p1':
    'Settings, Online lookups has a switch, Check my follows while Notebarn is open. It is off until you turn it on, checks each follow at most once a day, and only while Notebarn is open. Notebarn sends no email: an email digest would need a copy of what you follow on a server, and there is none.',

  // ---- Backups, export and import -------------------------------------------------------------
  'guide.article.backups.title': 'Backups, export and import',
  'guide.article.backups.make.heading': 'Back up your library',
  'guide.article.backups.make.p1':
    'Notebarn saves a backup once a day and before changes that are hard to undo. Choose Back up now in Settings, Backups to make one yourself. The list shows each backup as a Daily backup, one Saved by you or before a change, or one Saved before a restore.',
  'guide.article.backups.copy.heading': 'Keep a copy somewhere else',
  'guide.article.backups.copy.p1':
    'A backup on the same disk does not help if the disk fails. Copy your backups to a USB drive or a second disk from time to time.',
  'guide.article.backups.restore.heading': 'Restore a backup',
  'guide.article.backups.restore.p1':
    'In Settings, Backups choose Restore the backup from the date you want. Notebarn says your library will go back to how it was on that date, and that what is there now is saved as a backup first. Choose Restore and restart, and a bad restore can itself be undone.',
  'guide.article.backups.export.heading': 'Export your work',
  'guide.article.backups.export.p1':
    'In the Library, Export writes references or the whole library to BibTeX, RIS, CSL-JSON, Markdown notes or a spreadsheet overview, so you are never locked in. Settings, Import & export can also save a whole workspace as a zip.',
  'guide.article.backups.import.heading': 'Import',
  'guide.article.backups.import.p1':
    'Import in the Library reads Zotero folders, BibTeX, RIS, CSL-JSON, EndNote XML and lists of DOIs. Settings, Import & export imports a whole Notebarn library that was exported before, after showing you what it holds.',

  // ---- AI --------------------------------------------------------------------------------------
  'guide.article.ai.title': 'Using AI with your own key',
  'guide.article.ai.own.heading': 'Your own key, your own choice',
  'guide.article.ai.own.p1':
    'Notebarn does not run any AI for you, and nothing in it costs money. If you want AI help, add your own OpenAI key in Settings, AI. It is stored in your computer’s keychain.',
  'guide.article.ai.sent.heading': 'What is sent',
  'guide.article.ai.sent.p1':
    'Before an AI action runs, you see a preview of exactly what will be sent. Nothing leaves your computer until you confirm, unless you chose Do not ask again for that workspace. It goes from your computer straight to OpenAI, with your key, and nowhere else.',
  'guide.article.ai.cost.heading': 'Who pays',
  'guide.article.ai.cost.p1':
    'OpenAI charges your own account for what you use, under their terms. Use a key made for Notebarn alone, with a monthly spending limit, and revoke it at OpenAI if you think someone else has it. AI answers can be wrong, so Notebarn shows where each statement came from.',
  'guide.article.ai.off.heading': 'Turning it off',
  'guide.article.ai.off.p1':
    'Switch AI off for a whole workspace in Settings, AI, or mark one document No AI to keep it out of every request. With no key, AI is off and the rest of Notebarn works the same.',

  // ---- Shortcuts -------------------------------------------------------------------------------
  'guide.article.shortcuts.title': 'Keyboard shortcuts',
  'guide.article.shortcuts.main.heading': 'The ones to learn first',
  'guide.article.shortcuts.main.p1':
    'Ctrl or Cmd and K opens search and commands. Ctrl or Cmd and N makes a new page. Ctrl or Cmd and comma opens Settings. Ctrl or Cmd and / shows every shortcut.',
  'guide.article.shortcuts.keys.heading': 'Everything by keyboard',
  'guide.article.shortcuts.keys.p1':
    'Tab moves between controls, Enter chooses, Esc closes whatever is open, and arrow keys move inside lists and menus.',
  'guide.article.shortcuts.sheet.heading': 'The full list',
  'guide.article.shortcuts.sheet.p1':
    'The shortcuts sheet groups them under General, Navigation, Pages and View. Settings, Shortcuts lists them too. In the Feed, J and K move between papers.',

  // ---- Troubleshooting -------------------------------------------------------------------------
  'guide.article.troubleshooting.title': 'Troubleshooting',
  'guide.article.troubleshooting.warning.heading': 'Windows or macOS warns me about the download',
  'guide.article.troubleshooting.warning.p1':
    'Release builds are not code-signed, so the warning is expected. Compare the checksum first, then follow the install steps on the install page. If Windows offers no Run anyway option, Smart App Control or a work or school policy is blocking unsigned programs: build Notebarn from source or use another computer instead of turning protection off.',
  'guide.article.troubleshooting.recovery.heading': 'Notebarn says it could not open my library',
  'guide.article.troubleshooting.recovery.p1':
    'A recovery screen appears with your backups listed. Nothing is deleted: a restore first moves the current database into the backups folder. Choose a backup and restore it, or choose Start a new library to open an empty one while your backups stay.',
  'guide.article.troubleshooting.recovery.p2':
    'If it says the library was opened with a newer version, install the newest version of Notebarn, or restore an older backup. Do not go back to an older version on a library a newer one has opened.',
  'guide.article.troubleshooting.deleted.heading': 'I deleted something',
  'guide.article.troubleshooting.deleted.p1':
    'Look in the Trash at the bottom of the sidebar first. It has a tab each for Pages, References, Database rows, Databases, Canvases and Canvas items, and a deleted item waits there for 30 days unless you change that. Choose Restore to bring it back. If it is gone for good, restore a backup from Settings, Backups.',
  'guide.article.troubleshooting.offline.heading':
    'Lookups and checks say they could not be reached',
  'guide.article.troubleshooting.offline.p1':
    'Online features need the network and the service switched on in Settings, Online lookups. A service that is off is skipped, one that cannot be reached is reported, and one whose free allowance is used up carries on the next day. Nothing is changed in your library when a lookup fails.',
  'guide.article.troubleshooting.pdf.heading': 'A PDF will not open or has no text',
  'guide.article.troubleshooting.pdf.p1':
    'A damaged PDF is marked as unreadable and the rest of the app carries on. A scanned PDF has no text until it is read on your computer; see Reading and highlighting.',
  'guide.article.troubleshooting.ai.heading': 'AI is not available',
  'guide.article.troubleshooting.ai.p1':
    'AI is off until you add your own key in Settings, AI, turn it on for the workspace, and the document is not marked No AI. Without a key, everything else works as usual.',
  'guide.article.troubleshooting.report.heading': 'Still stuck',
  'guide.article.troubleshooting.report.p1':
    'Open an issue on the project’s GitHub page, and say your version (Settings, About) and your operating system. Do not attach your library or your key. A security problem should be reported privately, as the security policy says.',

  // ---- Installing and updating -----------------------------------------------------------------
  'guide.article.install.title': 'Installing and updating',
  'guide.article.install.unsigned.heading': 'Installers are not code-signed',
  'guide.article.install.unsigned.p1':
    'Notebarn is free and the project cannot afford code-signing certificates, so Windows or macOS may warn you the first time you open it. The install page lists the exact steps and the checksum to compare.',
  'guide.article.install.updates.heading': 'Updates',
  'guide.article.install.updates.p1':
    'Notebarn does not update itself. Update checks are off until you turn them on, and even then Notebarn only tells you that a newer version exists. Download it from the release page and install it like the first time. Your library is backed up before a newer version changes it. The project is not actively developed, so look at the release page now and then.',

  // ---- Questions and answers -------------------------------------------------------------------
  'guide.article.faq.title': 'Questions and answers',
  'guide.article.faq.free.heading': 'Is it free?',
  'guide.article.faq.free.p1':
    'Yes, fully. There is no price, no plan and nothing to unlock. Notebarn is open source under the GPL, and AI is optional and uses your own key.',
  'guide.article.faq.data.heading': 'Where is my data?',
  'guide.article.faq.data.p1':
    'In one library folder on your computer. Settings, Library & Storage shows where, and Settings, Backups lists your saved copies. Nothing is kept on a server, because Notebarn has none.',
  'guide.article.faq.ai.heading': 'What does AI send?',
  'guide.article.faq.ai.p1':
    'Nothing, unless you add your own OpenAI key and run an AI action. Then it sends the question and the passages you approved in a preview, from your computer straight to OpenAI. You can switch AI off for a workspace or mark a document No AI.',
  'guide.article.faq.account.heading': 'Do I need an account?',
  'guide.article.faq.account.p1':
    'No. You never make an account, and nothing in Notebarn costs money. Notebarn runs no server for the app.',
  'guide.article.faq.offline.heading': 'Can I use it offline?',
  'guide.article.faq.offline.p1':
    'Yes. Everything except the features that look things up online or use your own AI key works with the network off.',
  'guide.article.faq.out.heading': 'How do I get my data out?',
  'guide.article.faq.out.p1':
    'Export from the Library to BibTeX, RIS, CSL-JSON, Markdown or a spreadsheet, export a whole workspace as Markdown or web pages, and keep backups. Your library is an ordinary folder on your disk.',
  'guide.article.faq.fork.heading': 'Can I fork it?',
  'guide.article.faq.fork.p1':
    'Yes. The code is under the GNU General Public License, version 3 or later, so you can change it and share it, and your version must stay open under the same license. The name and logo are not part of that license: the trademark policy says what is allowed.',
  'guide.article.faq.sample.heading': 'How do I get rid of the sample workspace?',
  'guide.article.faq.sample.p1':
    'Open Help and choose Delete the sample workspace. You can bring it back from Help, Restore the sample workspace.',

  // ---- Worked example 1: import your Zotero library -------------------------------------------
  'guide.article.example_zotero.title': 'Example: import your Zotero library',
  'guide.article.example_zotero.intro.heading': 'Before you start',
  'guide.article.example_zotero.intro.p1':
    'This takes about ten minutes. You will import a made-up library of eight papers, so you can follow along without risking your own work. Download sample-library.bib from this page on the website; it is a BibTeX file of the kind Zotero writes, and every paper in it is invented.',
  'guide.article.example_zotero.intro.p2':
    'With your own Zotero library, do the same steps but choose Zotero Data Directory and your Zotero data folder in step 3. Notebarn only reads it. It never changes Zotero’s files.',
  'guide.article.example_zotero.one.heading': 'Step 1: Open the Library',
  'guide.article.example_zotero.one.p1':
    'Choose Library in the sidebar. The toolbar above the table has Import and Export.',
  'guide.article.example_zotero.two.heading': 'Step 2: Choose Import',
  'guide.article.example_zotero.two.p1':
    'The import window opens and asks for the format of what you are bringing in.',
  'guide.article.example_zotero.three.heading': 'Step 3: Choose the format',
  'guide.article.example_zotero.three.p1':
    'Choose BibTeX / BibLaTeX for the sample file. Then choose Paste Text and paste the contents of sample-library.bib, or choose File and Choose file….',
  'guide.article.example_zotero.four.heading': 'Step 4: Read the summary',
  'guide.article.example_zotero.four.p1':
    'Nothing is added yet. The Inspection Summary says how many references were found, and lists a few of them so you can see that they were read correctly. Any warnings are shown here too.',
  'guide.article.example_zotero.five.heading': 'Step 5: Import',
  'guide.article.example_zotero.five.p1':
    'Choose Import Into Library. When it finishes, it says how many references were added and how many duplicates were skipped.',
  'guide.article.example_zotero.six.heading': 'Step 6: Look at your library',
  'guide.article.example_zotero.six.p1':
    'The papers are in All Items. Try importing the same file again: nothing new is added, and the duplicates are skipped. You are ready for the next example, writing with these papers.',

  // ---- Worked example 2: a short literature review --------------------------------------------
  'guide.article.example_review.title': 'Example: write a short literature review',
  'guide.article.example_review.intro.heading': 'Before you start',
  'guide.article.example_review.intro.p1':
    'You will write three sentences that cite papers, add a bibliography, change the citation style and export the result. It uses the made-up papers from the Zotero example, so import sample-library.bib first, or follow the tour’s sample workspace. None of these papers is real, so do not cite them in real work.',
  'guide.article.example_review.one.heading': 'Step 1: Make a page',
  'guide.article.example_review.one.p1':
    'Choose New page in the sidebar. Give it a title such as Sleep and memory: a short review, and press Enter to start writing.',
  'guide.article.example_review.two.heading': 'Step 2: Start a citation',
  'guide.article.example_review.two.p1':
    'Write a first sentence. Where the citation goes, type / and choose Citation from the menu.',
  'guide.article.example_review.three.heading': 'Step 3: Pick the paper',
  'guide.article.example_review.three.p1':
    'Search your library by title or author and choose a paper. The citation appears in the sentence, in your current style.',
  'guide.article.example_review.four.heading': 'Step 4: Add the bibliography',
  'guide.article.example_review.four.p1':
    'Cite two more papers in the same way. Then type / and choose Bibliography. The list of everything you cited appears, and it grows as you cite more.',
  'guide.article.example_review.five.heading': 'Step 5: Change the style',
  'guide.article.example_review.five.p1':
    'Open Settings, choose Library & Storage and pick another Citation style. The citations in the text and the bibliography change together. Nothing needs retyping.',
  'guide.article.example_review.six.heading': 'Step 6: Export',
  'guide.article.example_review.six.p1':
    'Open the page menu and choose Manuscript. Check the title and sections, then choose Export to Word or Export to PDF. The file is saved to your Downloads folder, and Notebarn lists anything to check in it. Open the file and read it before you send it on.',
  'guide.article.example_review.seven.heading': 'Step 7: Check your references',
  'guide.article.example_review.seven.p1':
    'Before you submit real work, choose Check references in the Library, or Check before submitting in the page menu. Read the Checking your references page to see what each result means.',

  // ---- Worked example 3: recover from a bad day -----------------------------------------------
  'guide.article.example_recover.title': 'Example: recover from a bad day using a backup',
  'guide.article.example_recover.intro.heading': 'Before you start',
  'guide.article.example_recover.intro.p1':
    'This shows what to do when something goes wrong, so you know it can be undone. You can follow along in the tour’s sample workspace or with the sample library from the Zotero example. Nothing in it is real work.',
  'guide.article.example_recover.one.heading': 'Step 1: Make a backup',
  'guide.article.example_recover.one.p1':
    'Open Settings and choose Backups. Choose Back up now, and a new line appears in the list, saved by you. It is a good habit before a big import, a clean-up or a merge of duplicates. Notebarn also saves a Daily backup while it is open, and the list says how much space the backups take.',
  'guide.article.example_recover.two.heading': 'Step 2: The bad day, and the Trash',
  'guide.article.example_recover.two.p1':
    'Imagine you deleted a page, a database or some papers by mistake. Look in the Trash in the sidebar first. Most slips end here: restore the item from the Trash and carry on.',
  'guide.article.example_recover.three.heading': 'Step 3: Restore a backup',
  'guide.article.example_recover.three.p1':
    'When the Trash is not enough, go back to Settings, Backups and choose Restore the backup from the date you want. Notebarn tells you the library will go back to how it was on that date, and that what is there now is saved as a backup first.',
  'guide.article.example_recover.three.p2':
    'Choose Restore and restart. Notebarn restarts with the library as it was. The state you replaced is in the list as Saved before a restore, so if the restore was a mistake you can restore that one.',
  'guide.article.example_recover.four.heading': 'If Notebarn will not open at all',
  'guide.article.example_recover.four.p1':
    'A recovery screen replaces the app and lists your backups, so you can restore one from there. Nothing is deleted. Copy your backups to another disk from time to time, because a backup on the same disk cannot help if the disk fails.',
} as const;
