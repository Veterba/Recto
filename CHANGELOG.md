# Changelog

Entries up to v0.47.1 were reconstructed on 2026-10-15 from git commit messages (the original log was
lost). They say only what the commit messages say. Versions with internal changes only (refactors,
merges, tooling, README and CLAUDE.md edits) are left out.

## v0.87.0 — 2026-11-30
### Added
- A picture in a note is resized by dragging its bottom-right corner, its width shown while you drag. The width is written into the link the way Obsidian writes it (`![[photo.png|420]]`, `![alt|420](photo.png)`), so the size travels with the note; a double-click on the corner puts the picture back at its own size.

### Changed
- Pictures keep their room before they load, once seen, so a note no longer jumps as they arrive, and they are decoded off the main thread.

### Fixed
- A note open when Recto starts no longer shows "Image not found" for its pictures while the vault's files are still being read.
- A picture added to the vault while its note is open now appears in it.

## v0.86.1 — 2026-11-30
### Added
- Typing `[[` in a table cell lists your notes, as it does in the text: ↑ ↓ to choose, Enter or Tab puts the link in, Escape closes the list.

### Fixed
- With the formatting bar turned off in Settings, selecting, deleting or typing no longer scrolls the note away, often to its end.
- With the formatting bar off, `+` beside a line opens the block menu on screen again, instead of leaving a lone `/` with the menu scrolled out of sight.

## v0.86.0 — 2026-11-30
### Added
- Holding ⌘ on its own for a moment shows the shortcut of every button on screen that has one, as a small key beside it with a pointer to the button; letting go hides them. Buttons with no shortcut show nothing, and the open tab's × shows ⌘W. A shortcut (⌘S, ⌘Z), a ⌘-click or a scroll never brings them up, and while a menu or dialog is open only its buttons show theirs.

### Changed
- A tooltip shows its button's shortcut beside the name, and more buttons show theirs: New note (⌘N), New folder (⇧⌘N), Settings (⌘,), and the close buttons of the history (⇧⌘Y) and graph (⌘G) windows. Hover with ⌘ still shows one tooltip in full, at once: a property's warning, a tab's folder, the longer explanations.

## v0.85.0 — 2026-11-30
### Added
- A file or folder can be given its own icon and colour from its right-click menu in the sidebar ("Icon and colour…"). The colour is picked on a small version of the sidebar's colour pad (across is the hue, down is how light), with the sidebar's slider under it for how much colour, from black and white to fully saturated, and tints the icon only; the icon is one of about 140 of the app's own line icons, found by its name or by a word for it. Reset puts back the usual icon. The same works on a canvas in the Canvas list and a board in the Tasks list.
- The picks are kept in the vault (`.recto/icons.json`) and follow a file or folder when it is renamed or moved in Recto, and also when it is renamed or moved in the Finder or Obsidian, whether Recto is open or closed.

## v0.84.3 — 2026-11-29
### Changed
- The properties are laid out on one grid: every value starts on one line, the value's own button (write, open, the warning) and a new ⋯ end on another, and the drag handle sits in the margin beside the row, as the text's block handles do.
- The type menu, an option list, the calendar and the new ⋯ menus float over the note as glass, like Find in note, and come in with a short scale and fade instead of pushing the rows under them down. Scrolling the note closes them, as a system menu closes. The type menu and the ⋯ menus are walked with the arrow keys.
- The properties stay open or closed in each note as they were left there, when it is opened again and after a restart; a note they were never opened in has them closed.
- Under the pointer only the value lights, the size of what a click changes - a field, the chips, a date, a checkbox's box - not a band across the whole row. A field being typed in shows a quiet fill and a thin line instead of a coloured ring.
- A date reads as one (`Nov 28, 2026`); a click opens a calendar of the app's own, with the month stepped by arrows, Today and Clear, and the date can still be typed. The time a date has is kept.
- A Checkbox is a checkbox, not a switch.
- Hiding a property in every note and removing it are in its ⋯ menu, with Rename; "Hide empty properties" is in the ⋯ at the foot, and "N hidden" opens and closes the hidden ones.
- Option colours are the sidebar's palette made into chips, at one weight in both themes: brown is Sand, orange Amber, yellow Citrus, green Mint, blue Sky, purple Plum, pink Rose, red Ember. A colour picked fades the chip to it; a value just picked, made or renamed arrives with a small pop. An option's ⋯ unfolds its name, its colours as round swatches, and Remove.
- A link in a property is the accent colour without an underline until the pointer is over it.
- The rows come in one after another as the properties open.

## v0.84.2 — 2026-11-29
### Added
- An option of a Select, Multi-select or Status can be renamed: its ⋯ (or its colour dot) opens its name, with the caret at the end and nothing selected, and its colours. The new name is written in every note that has the option, after a question that says how many notes change; the open note's change can be undone. Renamed to the name of another option, the two merge into one, and the question says so. Once renamed, the options close.

## v0.84.1 — 2026-11-28
### Changed
- The warning on a property value that does not fit its type says, under the pointer with ⌘, exactly what is wrong: `kg` after a number, a comma instead of a point, a date written day first, a day the month does not have, text after a date, an email with no @ or no domain ending, a web address with a space.
- An option's colour (Select, Multi-select, Status) is picked from all nine colours, shown under it, instead of stepping to the next one each time its dot is clicked. A new option starts gray until a colour is picked for it.
- A property is made as soon as its type is picked, named by it (`Checkbox`, then `Checkbox 2`), with nothing focused or selected. Its name is changed by clicking it, no longer by a double-click, with the caret at the end and nothing selected.
- All the properties show, however many there are, instead of in a box of their own that scrolled inside the note.

### Fixed
- A property added while "Hide empty" is on no longer disappears as soon as it is named. It stays on show, as does a value just cleared, until the properties are closed.
- A value that does not fit its property's type (words in a Number, `yes` in a Checkbox, `next week` in a Date, an Email or URL that is not an address) is shown as written with a warning mark, instead of as an empty field or with no sign that it is wrong. The note keeps it as it is.
- A Number keeps what is typed: `12 kg` is no longer cut to 12, and typing `-` or `1e` no longer empties the property.
- An Email or URL that is not an address no longer offers a button to write to or open it. A URL with its own scheme (`zotero://…`) opens that address, not `https://zotero://…`.
- Changing a Date in its picker keeps the time it had.
- Changing a property's type no longer empties a value it cannot convert, drops a date's time, or keeps only the first of several values made a Select or Status. The value is left as it was, and marked if it does not fit.
- Text with a comma in a Text property (`Hello, world`) shows with its space, so editing it no longer writes `Hello,world`.
- Renaming a property keeps its type and options: a Status renamed Stage no longer turns into text.
- The first property added to a note with none no longer closes the properties as it is made: they stay open, to rename it, fill it in or close them.

### Removed
- The List property type. A list is a Multi-select now: its values show as chips, picked from its options or made as you type, and a list of links still shows as links to open. A property set as a List, or as a List, Aliases or Tags in Obsidian, reads as a Multi-select; the notes are not changed.

## v0.84.0 — 2026-11-27
### Added
- Equations (`$…$` and `$$…$$`) export as real equations. In the PDF they are typeset; in Word they are Word's own editable equations, not pictures. Fractions, roots, powers and indices, sums and integrals with limits, matrices, cases, brackets that stretch, accents, bars, limits, upright function names and text are kept.
- `![[Note]]` alone on a line puts that note's text into the export; `![[Note#Heading]]` puts in that heading's section and `![[Note#^id]]` that block. A note that embeds itself, or a missing one, shows its name instead.
- Footnotes (`[^id]` with a `[^id]: …` definition, its indented lines included, paragraphs, lists and code alike) export as real footnotes in Word. In the PDF they are numbered marks, with the chapter's notes listed under "Notes" at its end, since the PDF engine cannot set notes at the foot of a page.
- SVG pictures export as vector drawings in the PDF, and in Word as the SVG with a PNG of it beside it for Word versions that cannot draw SVG. An SVG with no width and height is drawn at its viewBox size.
- A calendar block exports as it looks. A month is a table captioned with the month, each day listing its events (all-day first, then timed ones by start) and dated notes. A week lists each day that has something on, with its events (with times) and notes. Events come from the Mac's calendars at the moment of export, for the calendars the block names (all of them when it names none); dated notes come from the block's property.

### Changed
- Tables of five or more columns are set smaller, with long words wrapped, in the PDF and in Word, so they stay on the page.
- A block id at the end of a paragraph (` ^id`) is no longer printed in the export.

### Fixed
- A calendar block was left out of the export; it is now drawn.
- In a narrow pane (split view) the Export tool bar stays one row: style and paper become a button with a menu each, the title page, details and chapters show only their icons, and the word count (and below about 440 px the page count) is left out. The Details and Chapters pop-overs stay inside the pane.

## v0.83.0 — 2026-11-27
### Added
- The Export tab has one floating glass tool bar over the pages instead of a side column, built like the formatting bar: style, paper, title page, a Details pop-over (title, author, chapter headings for a folder), a Chapters pop-over for a folder, the page and word count, and Word and PDF. The pages fill the pane on the editor's background and fade out under the bar.
- A folder's Chapters pop-over: drag to reorder, tick to include. The order is saved in `.recto/export.json`, follows notes renamed or moved in Recto, and finds a note renamed outside Recto again by its text.

### Changed
- The title page is off by default: the document starts at the note's first line.
- A chapter heading is not added when the note already starts with its own name as a heading, so the title no longer appears twice.
- The export preview is faster: it opens in about 0.4 s instead of 1 s, and a change of style or paper shows in about 0.15 s instead of 0.5 s (measured on a five-page note). Only pages near the screen are drawn, and the spinner shows only for a print that takes a while.
- Details shows the title and author as rows like a note's properties, edited in place.

### Fixed
- To-do boxes in the PDF are on the same line as their text, not on a line of their own.
- Empty table cells in the PDF keep their size instead of collapsing.
- A calendar block in a note was exported as its settings text; it is left out until calendars export properly.
- Scrolling up past a calendar in a note no longer jumps back down again and again: the calendar is drawn at once, keeps its data, and its height is remembered and estimated.

## v0.82.1 — 2026-11-27
### Fixed
- Word's lock files (`~$Name.docx`, which Word makes beside a document while it is open) no longer show in the tree, in search or in the index.
- The Export tab has no Chats panel, floating bot or Quick ask beside it, which squeezed and covered the pages; the panel comes back when you leave the tab, and ⌘⇧C does nothing there.
- Export preview pages shrink to fit a narrow pane, such as a split view, instead of being cut off.
- The canvas tool bar is centred beside the side peek instead of half under it.
- A note named in a chat, Quick ask, an answer's sources or a canvas card shows the page icon the tree uses, not an outlined box that looked like an empty task checkbox.
- Typing near the bottom of a note, or moving the caret there, keeps it above the floating formatting bar.
- Find in note no longer lands on top of the formatting bar: the bar steps aside while find is open.

## v0.82.0 — 2026-11-25
### Added
- Export has a Style switch: "Manuscript" as before, or "Recto look" - Helvetica Neue 11 pt in the PDF (Arial in Word), spaced paragraphs with no indent, left-aligned headings, the page number alone at the foot, no "Surname / Title" header and no word count on the title page. Callouts are a tinted box with a blue bar, code and inline code are shaded, a table's header row is shaded, and a `---` rule is a thin line instead of "#". The style you pick is remembered.
- Export to Word or PDF… is in a note tab's right-click menu too, so the open note is exported without finding it in the tree.

### Changed
- Paper now starts as the one your Mac's region uses (US Letter in the US, Canada, Mexico, the Philippines, Chile, Colombia, Venezuela and Puerto Rico, A4 elsewhere), instead of always US Letter. The preview waits for it, so the pages are laid out once.

## v0.81.0 — 2026-11-24
### Added
- Export a note, or every note in a folder, to Word or PDF: "Export to Word or PDF…" in the tree's right-click menu, or from the command palette for the open note. It opens as a manuscript - Times New Roman 12 pt, double-spaced, a title page with the word count, "Surname / Title / page" at the top - previewed page by page, with the title, author and paper (US Letter or A4) to choose.
- The Word file has Word's own headings, lists and page numbers, the note's tables with their alignment, links to the web, highlights and pictures; callouts keep their title. Properties and `%%` comments are left out, and a link to a note keeps its words.

## v0.80.1 — 2026-11-24
### Changed
- The formatting bar formats text only: headings, bold, italic, strikethrough, highlight, inline code, maths, links, lists and quotes. A table, code block, picture or divider is put in from `/` or `+` beside a line; `/` Table asks for the table's size first.

### Fixed
- `+` beside a line no longer leaves a lone `/` behind when its menu is closed without choosing a block.

## v0.80.0 — 2026-11-22
### Added
- A canvas's text card opens in the side peek, as a note does: double-click it, or "Open in side peek" in its menu (Enter on a selected card still writes in it on the canvas). It is written in at a page's width there, and made a note from the peek's "Make it a note"; the peek then shows that note.
- The side peek says what it shows, "Note" or "Card on this canvas", and the card or note it shows is outlined on the canvas and moved out from under the peek.

## v0.79.1 — 2026-11-22
### Fixed
- Canvases in a vault kept inside your vault (its own `Recto/Canvas`) are no longer listed as outside `Recto/Canvas`.
- A canvas whose name `Recto/Canvas` already has is no longer offered "Move it there", which always failed and left the offer up for good.

## v0.79.0 — 2026-11-22
### Added
- Type `/` at the start of a line, or after a space, for a list of blocks to put in: text, headings, lists, a to-do, quote, callout, code, table, calendar, maths, divider, image. Typing after the `/` filters it; Enter puts the block in as plain Markdown.
- Beside the block under the pointer, as in Notion: **+** adds an empty line below with the `/` list open, and **⋮⋮** drags the block (a list item with what is under it, a table, code or calendar whole) to another place in the note. Clicked, **⋮⋮** opens a menu to delete or duplicate the block, or turn it into text, a heading, a list, a to-do or a quote.
- A calendar's height can be dragged from its bottom edge; the note keeps it as a `height:` line in the block.

## v0.78.1 — 2026-11-22
### Fixed
- The properties panel closes from its head again after **Add property**, and from any step in it: a type menu, a property's name being typed, an option list. Closing drops a property still being made and keeps a value being typed.

## v0.78.0 — 2026-11-22
### Added
- A calendar in a note: a ```calendar block shows the events of the calendars on this Mac (iCloud, Google, Exchange - any account in the Calendar app) and the notes dated in the month or week, side by side, as Notion's calendar does. In Obsidian it stays a code block.
- Events are made, moved and changed there and kept in your calendar: click a day (month) or an hour (week) to add one, drag it to another day or time, drag its foot to make it longer, and rename it, change its times or calendar, or delete it from its panel. A repeating event changes only the one time, unless asked for every later one.
- **Open notes** on an event makes a note for it beside the calendar (or opens the one already made), linked by its `event` property.
- The block's settings are its lines: `view: month` or `week`, `calendars: Personal, Work`, `date:` the property that dates notes (default `date`), `notes:` the folder they come from and new ones go to. The gear shows them as text.
- macOS asks once for the calendars; if it was said no to, the block says where to turn it on.

## v0.77.0 — 2026-11-21
### Added
- Properties can be put in order by dragging a row by its handle (⋮⋮); the note's frontmatter follows, every line as it was written.
- A property can be hidden from the panel in every note (the crossed eye on its row), and empty properties all at once (**Hide empty**). They stay in the notes; **N hidden** shows them again, to bring one back.

## v0.76.0 — 2026-11-21
### Added
- Select, multi-select and status properties, as in Notion: values are coloured chips, picked from the property's options - searched as you type, a new one made from what you type, its colour changed from its dot. The options are kept for the whole vault; the note holds only the names, so Obsidian reads them as plain text and lists.
- A status starts with Not started, In progress and Done, grouped as To do, In progress and Complete.

### Changed
- A property made a select, multi-select or status keeps what it held, as coloured options.

### Fixed
- Settings → Editor says the formatting toolbar floats at the foot of the note, where it is now.

## v0.75.0 — 2026-11-21
### Added
- A description under a note's title, as in Notion: "Add a description…" shows when you point at the title, and it is kept as the note's `description` property, so Obsidian and search see it too.
- Property types you choose, kept for the whole vault (`.recto/properties.json`; Obsidian's own types are read too): click a property's icon to change its type, and "+ Add a property" asks for the type first, then the name.
- URL and email properties: an address with a button that opens it, or writes the email.

### Changed
- An empty property says "Empty", and its row lights up under the pointer; the ✕ that removes a property keeps clear of the value's own buttons.
- The formatting bar floats at the foot of the note while you edit, above Linked mentions, instead of over the title; its menus open upwards when there is no room below.

## v0.74.3 — 2026-11-21
### Fixed
- A bare web address in a note - on its own line, after other words, or in `<...>` - no longer disappears in Live Preview: it shows as a link that can be clicked, selected and copied, as in Obsidian.

## v0.74.2 — 2026-11-17
### Fixed
- The graph no longer opens empty, showing its counts over a blank panel, when it is opened before its layout has its first numbers (just after Recto starts, say).
- Turning a graph filter on or off (Tasks, boards, canvases, chats, unlinked notes, local only, link range) frames the whole graph again once it settles, instead of leaving the new nodes out of view.

## v0.74.1 — 2026-11-17
### Changed
- Recto is licensed under the GNU General Public License, version 3 or any later version (GPL-3.0-or-later), instead of MIT.

## v0.74.0 — 2026-11-17
### Added
- A note, picture or other file on a canvas opens in a side peek beside the canvas, as in Notion: no new tab, the canvas staying where it was. Links in it open in it; ↗ opens it as a page in the canvas's tab (← comes back), » closes it.

### Changed
- On a canvas, one click selects a card and a double-click opens it: a note or a file in the side peek, a video in the player, a web link as its page, a PDF in the PDF panel. A note is written in on the canvas by selecting it and pressing Enter.
- Opening a file or a PDF from a canvas folds the sidebar away.
- The "Open beside the canvas" button on a note card is gone.

### Fixed
- Linked mentions, opened under a long list, take at most 40% of the note again, instead of all of it and leaving the text no room.

## v0.73.6 — 2026-11-17
### Fixed
- ⌘G on a canvas with cards selected groups them and no longer opens the graph as well; with nothing selected it opens the graph as before.
- Note cards on a canvas show `==highlighted==` text highlighted, without the `==` marks; chat answers do too.
- A canvas opened from the file tree opens in Data with the tree beside it, so notes can be dragged from the tree onto it as note cards. It used to jump to the Canvas section, where there is no tree, when no tab was open.

## v0.73.4 — 2026-11-17
### Fixed
- Pictures embedded with `![[name]]` show the same file a click on the link opens: the one near the note first, and a partial path such as `![[sub/pic.png]]` is found. A chat shows the picture that is sent to the AI.
- Renaming a note updates Markdown links to it written with spaces, `<angle brackets>` or a title, such as `[see](<Old note.md>)`, which were counted as links but left pointing at nothing.
- A link in a table, `[[Note\|alias]]`, links to Note: it no longer shows as broken, counts in backlinks and the graph, and is updated when Note is renamed, its `\|` kept.
- A board card that starts with a Markdown link, `[text](note.md)`, is a card for that note, as a `[[note]]` card is, and keeps pointing at it when its board is merged into another.
- The AI finds a note you can see when an excluded note has the same name, instead of saying there is no such note; a link it writes that would open the excluded one is refused with the link to write instead.

## v0.73.3 — 2026-11-17
### Fixed
- A damaged search index (.recto/index.db, after a crash or a sync conflict) no longer leaves search, backlinks, boards, the graph and topics empty on every launch: Recto moves it aside as index.db.corrupt-<time> and builds a new one from your notes. Version history from before stays only in that copy.

## v0.73.2 — 2026-11-17
### Fixed
- Deleting a board that fails partway (a card the Trash will not take) no longer leaves it half done with no way back: it says so, and Undo puts back what was done. A board that could not go to the Trash leaves the board it was to merge into as it was.
- Board files are written as notes are, one write at a time and never left cut short by a crash mid-write.
- A damaged archive list (.recto/archive.json) is no longer read as empty and written over, which lost where every archived note came from: the archive refuses until it is mended, and keeps a copy of it.
- Two quick strokes on one drawing both stay: the second no longer saves over the first.
- Topics are no longer written into a note that changed since Recto read it (typing, a sync); they wait for the next run.
- Two notes or folders made at the same moment with the same name each get their own, instead of an error or one folder for both.

## v0.73.1 — 2026-11-17
### Fixed
- Retry after an answer that stopped before its end replaces it, instead of leaving the cut answer above the new one in the chat.
- The chat panel says "No edit was created" when an answer claims an edit waits but made none, as Quick ask does.
- Accept all and Reject all in Suggested edits show they are working and cannot be clicked twice.
- Opening another vault while a suggestion is being applied no longer writes the rest of it into the new vault; Suggested edits shows the new vault's suggestions at once.
- Search by meaning from cloud chats and connected apps includes notes changed since the background last read them.
- A note that could not be read for a moment (syncing, locked) no longer loses its topics.
- Finished answers no longer pile up in memory while Recto runs.

## v0.73.0 — 2026-11-16
### Added
- AI can list the notes with a tag - nested tags too - or with a property or one of its values, without words to search for; the other files in a folder (PDFs, pictures); recent notes in one folder.
### Fixed
- AI can tick a task in a note reliably: listing tasks now gives each one's line, and each card's name to change it by.
- AI is told when an argument it gave is not one the tool takes, instead of the argument being quietly ignored.
- AI's errors and instructions no longer send it to tools it does not have here (Quick ask), and it is no longer told to fetch the AI guide it was already given.
- A note read through read_file is no longer cut at 24,000 characters with no way to read on.
- A long AI answer that uses many tools ends with an answer instead of "Stopped after too many steps", and calls still queued when you press Stop are no longer made.
- Lists of tags and recent notes say when there are more; AI may no longer name a note or a canvas with a leading dot (a hidden file).

## v0.72.0 — 2026-11-16
### Fixed
- Codex and Claude Code no longer run with API keys from your environment, which could make them bill an API key instead of your plan.
- Stop ends a Codex or Claude Code answer completely, Recto's tool server with it.
- Codex runs with its features off but for what an answer needs - image generation, multi-agent, apps, browsers, plugins, skills and others were on - and a feature a new Codex adds is off too.
- A Codex or Claude Code too old for Recto says to update it, instead of an "unexpected argument" error.
- Settings → AI → Providers no longer hangs on "Looking for providers…" when one provider fails, and no longer starts every CLI each time it opens; Check again asks them anew.
- A revoked Anthropic key shows as refused instead of ready.
- Signing out of ChatGPT while a token refresh was on its way no longer signs you back in.
- OpenAI answers no longer fail on tool definitions under strict mode, nor lose an event at the end of a stream.
- Connecting an AI app names a "recto" server of your own before replacing it, removes every old Recto entry from Codex's settings, and finds the settings where CLAUDE_CONFIG_DIR and CODEX_HOME put them.
- A slow tool call from a connected app is no longer reported as "Recto isn't answering" while it still finishes.

## v0.71.0 — 2026-11-16
### Changed
- The local AI chat reads notes, files and searches with the same tools as the cloud chats and connected apps: the same exclusions, a note found by its exact name (asking "Unit 4" no longer opens "Unit 5"), long notes read on from where they were cut, and a search that says why it found nothing. What it reads shows in the answer's steps and sources.
### Fixed
- The local chat is told when it has used its last lookup, instead of the tools quietly disappearing; its own views of the vault say when they cut a list and check the dates they are given.
- A local model that can see pictures now gets the pictures a tool returns (a canvas, a picture file); one that cannot is told they were not sent, instead of being asked to look at them.
- Note cards are built on qwen3.5:9b: Ollama's "structured output is unavailable" no longer stops them, and a card that cannot be built is logged.
- An answer saying "I created a table below" is no longer replaced by "I can't change notes".
- The bots' default model can only be a model on this Mac, as the background jobs it runs need.

## v0.70.0 — 2026-11-16
### Added
- AI can rename a board card, replace what its note says, and delete it, as suggestions you accept: a card that is a note is renamed as a note is, its links following; a deleted card's note goes to the archive, and Undo on the suggestion brings back the card and its note.

## v0.69.0 — 2026-11-16
### Added
- AI can search the web and read pages, one switch per provider in Settings → AI → Providers (Claude Code, Codex, ChatGPT plan, OpenAI and Anthropic keys), off until turned on, and only while cloud providers are on. Answers say which pages they used, with links.
### Fixed
- Codex no longer searches the web on its own: by default it searched a cached copy of the web in every answer; now it searches only when its web switch is on.

## v0.68.0 — 2026-11-16
### Added
- Pictures and videos in AI chats and Quick ask: paste one into the message box or drop one anywhere on the chat (from Finder or a browser), it waits above the text (✕ takes it off), and goes with the message. It is kept in the vault's attachments folder and the chat's note shows it, in Recto and in Obsidian; a video plays in the chat. Claude, ChatGPT, OpenAI, Codex and Claude Code look at pictures; a local model does when Ollama says it can see them, and one that cannot says so instead of answering without them. No provider takes a video, so a video goes as its frames, four a second (up to 40, spread over a longer one), in order and with their times, so the model sees what moves.

## v0.67.0 — 2026-11-16
### Added
- A web link on a canvas opens in Recto's own window - back, forward, reload and "Open in browser" above the page - on a double-click, or from the buttons that show on hover or its menu; or in the browser. One click selects the card and it drags like any other. Sites you sign in to there stay signed in, apart from the app and your browser. Sites that turn apps away (japan.travel) open there as in a browser.
- Every web link on a canvas gets a preview - its title and a sharp picture of the page, which fills the card at its usual size; resized, the card keeps its proportions - including pages that showed only their address before (sites that build themselves with scripts, or turn away anything but a browser): Recto reads them as a browser shows them. A page's own picture is used when it is a real one; when it is only the site's logo, or there is none, the picture is the top of the page itself, without cookie banners and sign-up boxes over it. Links already on a canvas get theirs again once; a link opened in Recto's window gets its preview read again, and "Refresh preview" in its menu does it any time.
- Vimeo links are videos on the canvas, with ▶ in the player, as YouTube links are.
### Changed
- YouTube videos play under Recto's own controls - the title and channel on top; play, time, sound, full screen and YouTube's logo, which opens the video on YouTube in the browser where you are, below - that fade a second after the mouse stops. YouTube's own title and "More videos" no longer show, paused or playing, and pausing or playing takes no extra wait. Its settings menu has speed, subtitles in the video's languages or auto-translated into any other, subtitle size and loop.
### Fixed
- A canvas card's right-click menu no longer stays open after the card is deleted with a key.

## v0.66.0 — 2026-11-15
### Added
- AI sees a canvas as a picture: reading one gives it a drawing of the canvas - every card where it is, with its first lines, groups and labelled arrows - as well as each node's place and size, so it can tell crowded, overlapping or tangled from tidy. It can also look at its own canvas suggestion as it would be before you do, and tidy it. Notes AI may not see are blank boxes in the picture. Local models that cannot see pictures get the places and sizes.
- AI sees its own canvas suggestions: each answers with a picture of the canvas as it will be once accepted, what it adds or moves dashed green, and the AI can take back its suggestion and suggest a better one.
- AI can put a whole canvas in order: as a mind map from the card everything hangs off - branches left and right, each level a column, arrows straight from side to side so none crosses a card - or in columns by topic, each optionally framed. Frames move with everything in them.
- AI can suggest removing cards, frames and arrows from a canvas (a note's card only - the note stays), and moving a card into a frame, which grows to fit.
### Changed
- AI suggestions are no longer drawn on the canvas itself: the canvas stays as it is until you accept, and Preview shows it as it would be. A chat's or Quick ask's suggestions show only there, once the answer is written; an outside app's are said in a small bar over the canvas.
### Fixed
- AI moves on a canvas left cards where they were: a suggested move now puts the card beside the one asked for, and moving a frame takes everything in it along.
- OpenAI models are told which tool a picture came from (it always said read_file).

## v0.65.0 — 2026-11-15
### Added
- Preview on every AI suggestion: the screen as it will look once accepted, in the view Recto draws it in - a note rendered with its added and changed lines marked, a canvas as the canvas, a new card on its board - what is new outlined and brought into sight, with Accept all and Reject all right there. Nothing is written until accepted.
- In a chat, a suggestion under its answer is one line - what it does and to which note, "2 changes · 3 lines added, 1 line removed", "1 card, 1 arrow" - with Show, Preview, Reject and Accept; Show opens the whole suggestion in the chat, change by change.

## v0.64.0 — 2026-11-15
### Added
- AI can suggest renaming, moving or deleting a note (to Recto's archive). Each is a suggestion like any other - "“Soil” → “Garden soil”", "“Basil”: Garden → Kitchen", "“Ideas” → the archive" - and once accepted, Undo on the card takes it back. A rename or move updates links as Obsidian does, and keeps the note's history and its places on canvases. Boards and their cards are left to the board tools.

## v0.63.0 — 2026-11-15
### Added
- AI suggestions are reviewed change by change: each change has ✓ and ✕, with Accept all and Reject all, and the card says what became of each and of the whole ("Partly applied: 2 of 3", "Out of date"). The same card in the chat, Quick ask and Suggested edits, in light and dark.
- Suggestions for a canvas are accepted or rejected from the chat (or Suggested edits) too, each edit named in words - "Card “Compost”", "Arrow “Soil” → “Compost”"; the canvas shows them as ghosts until then.
### Changed
- A suggestion is applied to the note as it is now: an edit elsewhere in the note, or another suggestion applied first, no longer makes it out of date - only a change whose own lines were edited is, and the rest still go in.
- The canvas's ghosts are a preview: their bar says where to review them, and they no longer take clicks meant for the canvas under them.
- Suggested edits' buttons are Accept all and Reject all, as on each card.
### Fixed
- Two suggestions for one canvas accepted together both go in; before, the second could write over the first.
- A canvas suggestion whose canvas was deleted is out of date instead of waiting forever; one where nothing could go in says "Out of date", not "Discarded".
- "Make it a link" on a canvas keeps a Windows note's line ends.

## v0.62.0 — 2026-11-15
### Added
- A board on a canvas works like the board: every card in its lane (it scrolls), cards renamed in place with a double-click, the board's right-click menu on a card (open, rename, move to a lane, remove from the board, move its note to the archive), lanes renamed in place, "+ Column" to add one, and each card's checklist progress. Changes show at once in the board's tab and the card's note, and changes from the board or another app show on the canvas.
### Changed
- Arrows the AI adds to a canvas are straight, drawn the way the Arrow tool draws them, instead of curving from side to side.

## v0.61.2 — 2026-11-15
### Fixed
- ChatGPT plan: when OpenAI refuses an account even with a fresh token, or cannot confirm its plan, Recto no longer calls the sign-in expired and sends you round to sign in again; it says the account's plan may not be open to other apps.
- ChatGPT plan errors end with OpenAI's own code and request id, and Settings shows OpenAI's reason as soon as it refuses to list the account's models - before any question is asked.
- ChatGPT plan: a refused answer right after signing in no longer signs you out. Recto no longer asks for a new token while the one it has is fresh, which OpenAI refused, and that refusal was taken for an expired sign-in.
- The page the browser shows at the end of a ChatGPT sign-in is a small card in the middle - what happened and that the tab may close - in light and dark, not a line of text across the top.
- ChatGPT plan sign-in: an older sign-in page finishing in another tab no longer ends the current sign-in and leaves its page unable to reach Recto.
- ChatGPT plan sign-in: when OpenAI refuses the sign-in code, Recto no longer says the sign-in "expired". It says that using a ChatGPT plan in other apps needs Plus or Pro on a personal account (OpenAI refuses Free, Go and work accounts this way), keeps the registration OpenAI issued, and the next try uses it instead of registering again.
- What ChatGPT and OpenAI answered - status, code, request id, sign-in and refresh outcomes, never tokens or text - is kept in a small log in Recto's app data (logs/providers.log), so a failure can be traced.

## v0.61.1 — 2026-11-15
### Fixed
- An AI answer that shows no sign of life for three minutes is stopped with a reason - before its first word too, and in Quick ask - while one still working through tool calls is no longer cut off after a minute.
- ChatGPT plan: a token refresh that comes back without a new refresh token no longer signs you out at the next one; every reason OpenAI gives for an unusable sign-in now asks you to sign in again, and only those do.
- ChatGPT plan and OpenAI key: an answer whose connection drops is said to be cut off, not saved as if it were complete.
- Settings says why a signed-in ChatGPT account cannot be used, and when OpenAI lists no models for it; a rejected OpenAI key shows as rejected, not ready; a CLI that is slow to say whether it is signed in no longer shows "Not signed in".
- Claude API answers that reach the length limit say they were cut short; a refusal (such as a retired model) reads as a sentence, not raw JSON.
- A local (Ollama) answer that stops halfway is marked as failed for Retry instead of saved as complete; an unreadable reply is said plainly.
- A Codex answer that recovered from a dropped connection is no longer shown as failed.
- Quick ask uses your AI guide; a note it could not read is no longer called excluded, and a failed read never goes to the AI as the note; sending again while an answer starts keeps Stop working; answers go to the window that asked.
- AI tools: a task carried across daily notes is listed once, as its latest copy says; search with a folder, tag or date finds notes beyond the vault's top hits; a note can be read while the index rebuilds; a long canvas card is marked as cut.
- AI apps connected to Recto are told when a request is too large, when Recto is slow, or when the connection dropped, instead of "Recto isn't running"; an outdated Claude Desktop extension shows as needing a reinstall.

## v0.61.0 — 2026-11-13
### Changed
- Cloud off now also pauses apps connected to Recto (Claude Code, Codex, Cursor, Claude Desktop): their calls are refused with a note saying why. They stay connected, keep their suggestions, and work again the moment Cloud is on.
- "Summarize with Claude" in a note's preview follows Cloud off and the excluded folders: it is refused instead of sending the note.
- AI no longer learns the names of excluded folders: the vault profile says only how many there are, and leaves out topics only excluded notes have.
- Excluding a folder removes what Recto kept of its notes for AI: settled suggestions about them and the copies Write directly made.
- One AI app can have at most 30 suggestions waiting; past that it is asked to stop.
- A development build of Recto no longer connects or disconnects your AI apps.
### Fixed
- A bot's own excluded folders are honoured in cloud chats, not only in local answers.
- The bots match excluded folders the same way as every other AI tool (accented names, a note given without .md).
- A malformed sign-in token sent to Recto's AI socket can no longer crash Recto; a connection that never sends one is closed after 5 seconds.
- Errors an AI reads no longer contain file paths on your Mac.
- Text read with read_file is marked as note content for the AI, and a note can no longer fake the end of that marking.
- A folder that is a symlink into an excluded folder no longer lets AI create notes there.
- Disconnecting Codex no longer removes blank lines elsewhere in its config; Repair in Claude Code no longer leaves no entry when the new one fails; a config file that is a symlink stays one, with its permissions.
- Link previews no longer reach this Mac or the local network through an IPv6-written address.
- "Open with app" no longer runs apps, scripts or installers from the vault.
- Web pages and embedded content can no longer ask for the camera, microphone, location or notifications; the vault file scheme no longer bypasses the app's content policy.
- A packaged Recto ignores provider addresses set in the environment.

## v0.60.5 — 2026-11-13
### Changed
- Suggested edits made in a chat or Quick ask are no longer counted in the status bar; they wait under the answer that made them. The status bar keeps the ones from outside apps and the canvas.
- A board on the canvas no longer has a tick circle on each card: a card is marked done by dragging it into Done.
### Fixed
- Cards in a board on the canvas can be dragged to another lane or to another place in their lane, as on the board; dragged into Done they are ticked.

## v0.60.4 — 2026-11-12
### Fixed
- Text typed just before quitting Recto or closing its window is saved. A note saves half a second after the last key, and ⌘Q in that moment lost the last words.
- A table row with a single `$` or backtick (a price, say) keeps all its cells when another row is edited. Before, the cells after it were merged or deleted.
- A property written over several lines (`description: |` and the lines under it) is kept as it is, and editing or removing another property no longer breaks it.
- Property values such as `C# notes`, `#idea`, `- item` or text in quotes are written so Obsidian reads them the same, and backslashes and quotes inside a value survive a save.
- Saving a note keeps its creation date, Finder tags and permissions, and a note that is a symlink stays one.
- Renaming or moving a folder keeps the version history of every note in it, and a canvas in that folder keeps the notes on it. Undoing the move puts the canvas back as it was. Changing only the case of a board's name keeps its cards' history too.
- A board that another app has moved or locked is no longer written again from the screen; Recto says it couldn't read the board.
- A canvas changed in Obsidian while you edit it in Recto keeps the other app's changes through your next edits, and shows them.
- Applying an AI suggestion twice at once (a double click, or Apply next to Apply all) writes it once and shows it as applied, not out of date. A suggestion that changes two files writes both or neither.
- Accepting AI ghosts on a canvas that could not be saved leaves them waiting instead of marking them applied.
- An archive list edited by hand can no longer make Recto move files outside the archive to the Trash.
- Plan limits and usage shown for AI providers are no longer erased when the installed app and a test build run on the same Mac, and Codex's meter no longer disappears for a minute after one failed reading.

## v0.60.3 — 2026-11-11
### Fixed
- When Obsidian or a sync app writes a note while you are typing in it, both changes are kept if they touch different lines. If they touch the same line, your typing stays, the note says so, and the other version is in History. Before, the other app's version replaced what you had typed.
- Text typed in a canvas card is saved when its tab is closed while you are still editing it.
- With a Japanese, Chinese or other input method, Enter and Escape while composing no longer send, close or jump; they finish the composition.
- Checkboxes, links, highlights and maths are no longer drawn inside code; code shows as written.
- Links and tags inside inline code, and in a code block whose fence is longer than three backticks, are no longer counted as links and tags. The index is rebuilt once to drop the old ones.
- A note starting with a byte order mark (from some Windows apps) has its frontmatter read; boards and cards saved that way work.
- Undoing a rename keeps the note's version history, authorship and canvas layout.
- A note archived while another was being restored or purged no longer disappears from the archive list.

## v0.60.2 — 2026-11-10
### Changed
- An edit AI suggests in a chat shows right under the answer that made it, in the chat panel and in Quick ask, with Apply and Discard there - and, once settled, whether it was applied, discarded or went out of date.
- Suggested edits looks like the rest of Recto: a glass panel like Settings, without a backdrop, each suggestion with its note's name, what kind of change it is, who suggested it and how long ago, and the change in the note's own font with added and removed lines marked. Apply all and Discard all when several wait; a suggestion settled there stays with what became of it until the panel is closed.
- "What do I have on Friday?", "tomorrow" and "next week" look ahead; a past question still means the day before.

### Fixed
- While a next question is typed during an answer, Stop stays beside Send, and Esc stops the answer.
- An error from one chat topic no longer shows under another.
- AI settings can no longer be saved before they have loaded, which could reset the excluded folders.
- A Claude Code or Codex that stops early no longer crashes Recto. Quitting Recto also stops Quick ask's answers.
- Claude Code gets Recto's instructions and your AI guide from a file, not the command line, and runs without your own Claude Code hooks and plugins.
- AI edits keep a note's Windows line endings, and an edit copied without them still finds its place.
- The AI activity log no longer keeps the text of canvas cards, headings or searches. Write directly's backups are kept 30 days.
- "Late" no longer matches "template"; a task topic nothing mentions is said so; «в среду с Колей» is one day, not a range.
- The eval's checks: "not in the vault" no longer passes on «Интернет» or on a "not found, but…" that answers anyway, and a small number must be in the notes to count as grounded.

## v0.60.1 — 2026-11-10
### Fixed
- Plan limits no longer show an old reading as current: a window that has reset since is left out, and a reading more than an hour old says when it was taken. Claude Code reports its limits only with an answer, so "27% of 5 hours · resets 02:10" could stay for days after that window had reset.
- The installed app and a development build show the same plan limits and the same tokens: both keep them in one file.
- "Recto used … this week" counts since Monday, as the overview does, not the last seven days.
- A busy or slow moment at OpenAI no longer signs you out of ChatGPT. Only a sign-in OpenAI has ended asks you to sign in again. Settings and the model picker no longer wait forever on a request that hangs.
- A greeting with a question in Russian or Norwegian («Привет, что нового?», «Takk, når er løpet?») is answered from your notes, not as small talk.
- "What is today's plan?" or "What's the date of the race?" are answered from your notes; only a question about today's date itself gets the date.
- An answer stops when you switch vaults or turn cloud providers off while it runs, and nothing it finds after that is sent anywhere.
- AI can no longer make a note or a canvas in a folder excluded from AI, or learn from the refusal what that folder holds. Recto's own folders and excluded folders are matched in any case and any Unicode form, as the Mac matches names.
- A malformed message to Recto's MCP server is passed over instead of stopping the app.
- Quick ask evals use the cases' own date, and their report lists each note once.

## v0.60.0 — 2026-11-10
### Added
- Each answer from a cloud provider - in Quick ask and in the chat - keeps a record of what it really did: the notes it read in full, the ones it only skimmed, and the edits it suggested. The model gets it back with every later question, so it no longer takes back a read or an edit that happened, and does not suggest an applied edit again.
- Quick ask says when an answer claims an edit waits for Apply and none was made: "No edit was created".
- An eval for Quick ask (`npm run bots:eval -- --quick-ask --model claude-code`): conversations about one note, turn by turn, with suggestions applied between turns as a person would.

### Changed
- "Looked through N notes" counts the notes the answer read in full, each once; with none, "Skimmed N notes". A note cut short, a summary, a search hit or a PDF page range is skimmed, not read.
- An answer's sources are the notes it read in full, not every search hit it saw.
- "Review the suggested edit" in Quick ask shows while one of the conversation's suggestions waits for Apply, and goes when it is applied or discarded.
- A stopped Quick ask answer is marked "Stopped", is left out of the next question, and is saved as interrupted.
- Eval results, fixture runs too, are written only to the vault set by `RECTO_EVALS_VAULT`, never to the repo.

### Fixed
- Quick ask no longer sends an earlier answer that used a note excluded since to a cloud provider.
- The AI guide is no longer given to AI when its folder is excluded.
- A Quick ask question that could not be sent ends with a message instead of answering forever.

## v0.59.4 — 2026-11-09
### Fixed
- A `tasks` folder no longer appears in the root of the vault. When the boards migration ran again in a vault already in today's layout - its record lost, or an old boards.json synced back - it made its board in `tasks/` and left it there. Boards it makes now go straight into `Recto/Boards/<Board>/`.
- A migration's record that iCloud renamed to "… 2.json" still counts, so the migration does not run again and strip `board:` keys from notes.
- A file Recto makes itself - a card, a chat, a note brought back by Undo - shows in the file tree at once.

## v0.59.3 — 2026-11-09
### Changed
- Words written in the overview are how far the vault's words moved: everything that is in the vault counts, whoever wrote it - you, an AI, a paste - and deleting or archiving takes words off, so a day can show "−120 today".
- The overview's Words total counts every note, boards and their cards and chats included. Obsidian's `%%comments%%` are left out, a board's settings among them. The index is rebuilt once to recount.
- Time in Recto is counted per vault and kept in the vault: the installed app and a development build add to the same figure, and other vaults' time no longer shows. It starts again from today.

### Fixed
- The vault's word count for a day kept starting over with each count, so a day's change was always zero.

## v0.59.2 — 2026-11-08
### Changed
- In a table cell, ⌥← ⌥→ move by word and ⌥⇧← ⌥⇧→ select by word, as in any Mac text. Moving a column is now ⌃⌥← ⌃⌥→ (⌥↑ ⌥↓ still move the row).
- The overview says its time figures are per day: "a day in Recto this week · 39 min a day last week".
- Settings opens taller, so the whole list of sections shows without scrolling.

### Fixed
- Quick ask (⌘J) opens with its field focused. The question used to be typed into the note.
- Typing in a property keeps every key and space: the value is written when you press Enter or leave the field, and Esc drops it. Home and End move within the field instead of scrolling the note away.
- A card changed on a board shows at once in its open note, and that note's next save no longer puts the old value back.
- Accept all with several AI suggestions on one canvas keeps them all, as one change ⌘Z takes back. It used to keep only the last.
- ⌘Z right after a paste on a canvas takes the pasted node away. It used to do nothing, and the next ⌘Z took back the change before it.
- With a drawing open to edit, keys typed in the chat box or another field stay there. ⌘A and Backspace in the chat used to delete the drawing.
- Tags in a note's properties (tags: [garden, herbs]) count as tags, as in Obsidian: the overview, Settings → Vault and the graph showed none. The index is rebuilt once to pick them up.
- A note embedded in a numbered list (2. ![[Note]]) keeps its label inside its card, clear of the number.
- Tidy's preview takes focus when it opens, so Esc closes it.
- A task shows only its checkbox, without a bullet beside it, as in Obsidian.
- A formula alone on its line ($$…$$) is centred, as in Obsidian.
- A board column no longer stays outlined in blue after a file is dragged over it, or a card is dragged over it and away: only a card lights a column, and only while it is over it.
- A card's "soon" mark and the Due soon widget count the same three days ahead. The mark used to stop at two, so a card in the widget could be unmarked.
- A file whose name contains ".tmp-" (notes.tmp-ideas.md) shows in the tree and the index. It used to be taken for one of Recto's temporary files and skipped.
- Words written no longer grow when you undo a deletion or paste back text you cut a moment before. Each used to count as newly written.
- A table starts at the text column, in line with the text above and below and with a selection. It sat a little out to the left.
- A board or canvas with a long name keeps its icon in the sidebar list, and the name ends in "…". The icon used to shrink to a dot or vanish, worst on hover.

## v0.59.1 — 2026-11-07
### Added
- Links to canvases work as in Obsidian: the [[ list offers your canvases beside your notes, with a canvas icon, and picking one writes [[Name.canvas]] in your link format. In the editor the link shows the canvas's name without ".canvas"; the text keeps it.

### Fixed
- A link with an alias, such as [[Japan moodboard.canvas|Japan moodboard]] or [[Kyoto|the city]], opens what it points at. A click, ⌘-click or drag used to follow the alias and find nothing.
- Quick ask no longer says that a linked note is missing when it exists. It is told which of the note's links point at a note and which at nothing, also for notes it may not read from there.
- Hovering a link to a canvas or another file that is not a note shows no preview card, instead of the file's raw text.

## v0.59.0 — 2026-11-06
### Added
- AI on the canvas, as suggestions you see in place: an AI's changes to a canvas - new cards, notes, files and links, arrows, groups, moves - appear as translucent ghosts with ✓ and ✕ each, and Accept all / Reject all at the top. Nothing is written until accepted; an accepted change goes in as an edit ⌘Z undoes, onto the canvas as it is then (a change whose node you deleted since is skipped). Suggested edits lists a canvas's changes as one line, with "Open to review".
- Canvas tools for AI apps and Recto's chats: canvas_list, canvas_read (nodes by short ids, n1, n2…), canvas_propose_nodes, canvas_propose_edges, canvas_propose_group, canvas_propose_layout and canvas_propose_new. The AI says what goes together; Recto works out where, never over what is there (a group whose frame would take in other nodes gathers its own first).
- Quick ask on a canvas can now suggest changes to it, shown as ghosts.
- Canvas commands, from a node's or a selection's right-click menu: Group these, Brainstorm around this, Map this note and Arrange as moodboard ask Quick ask, their changes coming back as ghosts; Turn into a board makes a group a board (its cards and notes in order) and puts it beside the group; Show board as canvas lays a board out as a new canvas, a group per lane.
- The AI sees pictures: read_file sends a picture itself (made smaller when large) to a provider that can see - Claude and OpenAI through their APIs, Claude Code and Codex through Recto's AI tools. Recto's local model gets its name and size, as before.
- A pen panel over the tool bar while Draw is on: pen or highlighter, four sizes and six colours (or any colour) each, kept for next time. A highlighter is flat, wide and see-through, and sits under what it marks - in the SVG too, so Obsidian shows it the same.
- Draw and hold: draw a line, an arrow, a triangle, a rectangle or an ellipse and hold the pen still for a moment - it snaps to the clean shape. Let go at once and the stroke stays as drawn.
- Double-click a drawing to edit its strokes: click one or drag round several, then move them, resize them from a corner (⇧ keeps proportions), recolour or delete them; ⌘Z and ⇧⌘Z within the edit; "Draw here" adds strokes to it; Esc finishes.
- An eraser panel while Erase is on: Cut (the default) takes out only what the eraser passes over, leaving the rest of the stroke as pieces; Whole strokes takes every stroke it touches.

### Changed
- Strokes feel like a pen: every point the system reports is kept (fast strokes keep their shape), a pen with pressure draws with it, a mouse or trackpad gets tldraw's simulated pressure, and strokes are never tidied behind the hand.

## v0.58.0 — 2026-11-06
### Added
- The AI reads every file in the vault it may see, not only notes: a new read_file tool for Quick ask, the chats (cloud and local) and AI tools (MCP) reads a PDF's text page by page, text and code files in parts, canvases (cards, notes, files, groups, arrows) and a picture's name and pixel size. A file in a folder AI may not see is "no file"; a name several files share is asked about; what it cannot read yet (.xlsx, .docx) is said.
- Quick ask works on a canvas: what is selected there - a group with everything in it - or the whole canvas goes with the question, with the start of each note on it; a note in a folder AI may not see is there only as a place, never its name or text. Files on it are read with read_file. It reads; it does not change the canvas yet.

### Changed
- The floating bot shows on boards too, on a frosted disc that blurs the cards behind it.

### Fixed
- Every stroke is a drawing of its own, however soon it follows the last one; double-click a drawing to draw more on it. Strokes no longer merge into a drawing they are drawn over.
- The eraser finds a stroke wherever it crosses it - line against line - and is the same size on screen at any zoom; zoomed out it used to slip between a stroke's points.
- A card name being typed with a space at the end no longer warns that it won't work on Windows: names are saved trimmed.
- The choice for a card name several notes have is a list of full-width rows, no longer squeezed into narrow columns.

## v0.57.0 — 2026-11-05
### Added
- Notes in different folders may share a name, as in Obsidian; a folder holds one file of a name (in any case).
- A warning under the name field, before anything is made, for names with `# ^ [ ] |` (links will not find them), names Windows cannot hold (`* " < > ? |`, or ending in a dot or space) and names starting with a dot. The name is never changed. It shows in the tree's rename and new dialogs, the note title, new card and card title, new and renamed boards and canvases, Make it a note, the canvas Note picker and New tab.
- Links resolve as Obsidian resolves them, read from the note they are in: `/path` from the vault's top, `./` and `../` relative to the note, an exact vault path first, else a same-named file in the note's own folder or below, then the shorter path, then the file made first. Checked against Obsidian 1.15.0 on a test vault: all 92 links from 5 folders open the same file in Recto (e2e test).
- Links to pictures and other files that are not notes resolve too; they used to count as broken.
- Links are written as Obsidian writes them, following the vault's Files and links settings in `.obsidian/app.json` (new link format shortest, relative or absolute; `[[Wikilinks]]` or Markdown links): the name alone when no other note has it, else the path. This covers the `[[` suggestions, links in properties, the chat composer, dropped and pasted pictures (embedded as Obsidian embeds them, `![[image.png]]` by default), board cards, Copy link in the tab menu, the week, month and year links of periodic notes, and AI (MCP) edits.
- The `[[` suggestions list each same-named note as its own row with its folder; the one you pick is linked by its path.
- A Files and links tab in Settings, under Vault, shows Obsidian's three settings for this vault. It is read-only; change them in Obsidian.
- Overview, Needs attention: a "Links that depend on file dates" row lists links whose note was chosen only because one same-named file was made first (equally near, equally long paths). Creation dates change on copy, git clone or some syncs, so another Mac can open the other note (Obsidian too). Each row says which folder it opens on this Mac.
- Linked mentions shows the folder next to linking notes that share a name.
- Board "+ card" with a name another folder has asks instead of guessing: "Create a new “X” on this board" (the default, Enter) or "Use the one in <folder>" for each existing note. The existing file never moves. If the board's own folder has the name: "Add it to this board" or "Choose another name". The same on a board drawn on a canvas.
- Canvas "Make it a note" with a taken name offers "Use that note" (puts the existing note on the canvas; the file stays where it is) or "Create a new “X” here", and "Choose another name" when the target folder has it. The canvas Note picker puts an exact name match first, so Enter picks it.
- AI tools (MCP): a note given by a name several notes share is answered with the list, so you give it by path; a new `[[link]]` with such a name is refused with the exact links to write; the rule text the AI reads now describes Obsidian's rules.

### Changed
- Only `\ / :` are refused in a name, with Obsidian's message.
- Renaming or moving a note, folder, board or card writes again every link that pointed at it, for its new place and in the vault's format, keeping alias, `#heading` and `!`. A moved note's own relative links still point where they did, and links in code blocks are left alone.
- When the vault's "Automatically update internal links" is off (Obsidian's default), a rename or move asks Obsidian's "Update links" question: Always update (turns the setting on in `.obsidian/app.json`, or in `.recto/link-settings.json` for a vault Obsidian never opened), Just once, or Do not update. A board rename asks once for all its cards; Recto's own tidying moves never ask.
- A card line on a board resolves from the board's own folder first, so a new card is never silently linked to another board's card of the same name.
- New boards may share a name with a note elsewhere.
- Today's note, and the week, month and year notes, are made in their own folder even when another folder has a note of that name.
- A new note's name through the AI tools only has to be free in its folder.

### Fixed
- The Suggested edits dialog sometimes did not open after a proposal; it opened and shut at once.

### Removed
- The rule that note names are unique in the whole vault, and its refusals.
- The "Recto README" fallback name: Recto/README.md is made whatever README exists elsewhere (an existing Recto README.md still counts).

## v0.56.0 — 2026-11-04
### Added
- Canvases: a `.canvas` file (JSON Canvas) opens as a plane you pan and zoom, and Obsidian opens the same files. Keys Recto doesn't know and plugin nodes are kept as they are, and a change rewrites only that node's own line, in the layout Obsidian writes.
- The Canvas section lists every canvas in the vault, the one changed last first, filtered by the sidebar's search box. "New canvas" makes one in Recto/Canvas, where Recto keeps canvases (out of the Data tree, as boards are), and refuses a name that is already taken. Canvases found anywhere else are listed with an offer to move them there - nothing is moved unasked - and links to them follow the move. A note made from a canvas goes to the vault's top level unless you choose a folder, never into Recto/.
- Text nodes are edited with the note editor (double-click) and shown as rendered Markdown. Double-click on empty space makes a new one; dragging from a node's side into empty space makes a new one joined to it.
- A note on a canvas shows its text and can be edited right there; the change is saved to the note with its properties left alone. Double-click the title to open the note.
- Cards and boards on a canvas: a card shows its status, priority and dates, and its right-click menu has Mark done, Move to a lane, priority and due date, written the way the board writes them. A board on a canvas is a preview of its lanes - side by side when the node is wide, stacked when narrow - with its cards as chips (priority, dates, "+N more"); a chip's circle marks the card done, a click opens it beside the canvas, and a lane's + adds a task to it, named in place (a name a note already has says where that note is and offers to add it). Its name bar switches it to its Markdown (editable like any note, Obsidian's `%%` comments hidden) and back, remembered per canvas, and opens the board.
- Images and audio show or play on the canvas, and a video shows its first frame with a ▶ button (see below). A file that is gone says so, and its node stays.
- A PDF on a canvas is a preview of its pages and highlights, scrolled inside its node; a double-click opens it in the PDF panel, docked on the window's right as the AI panel is (beside it when both are open) - closed with ✕, its left edge dragged to make it wider, the width kept - in Recto's own PDF reader (also used for any PDF opened in a tab): pages drawn as they come into view, zoom (− / % / +) and the page count in a bar, and text to select. Select text and press Highlight to mark it; a click on a highlight in the reader removes it, and the canvas's preview shows the same highlights. Highlights are kept in `.recto/` by the PDF's path (the PDF is never changed) and follow it when it is renamed or moved. The page count is shown, and the node opens at its `#page=N`.
- A text file (.txt, .csv, .json, code) on a canvas shows its first lines; double-click puts the code editor in the node, which saves as you type and takes changes made elsewhere, and Escape or a click elsewhere ends it. Any other format is a card with its name, Open (in the app the Mac has for it) and Reveal in Finder.
- Link nodes show the page's title, description, picture and icon. The page is fetched once and kept, so the canvas never asks again, and only from the public web (never this Mac or the local network); offline, the link is shown without a preview.
- Groups hold the nodes inside their frame, move them when dragged, and fold to their label with a count. ⌘G draws a group round the selection. Notes fold to their name. Folds are remembered in `.recto/`, not in the canvas file.
- Arrows are drawn as in tldraw: each end is pinned inside its node and the arrow is cut at the node's border; drag the middle to bend it (double-click the handle to straighten it); drag an end onto another node or out into empty space, where it stays free. Arrows have a label, a colour and a head at neither end, the end or both. An arrow Obsidian made keeps its curve, and Obsidian still draws the ones made here, between the sides that face each other. An edge between two notes shows a link mark when the first note already links to the second.
- "Make it a note" on a text node makes a note from it, named from its first line (a heading line becomes the name and is not repeated in the text), in a folder you choose from a searchable list on a glass card (beside the canvas to start with), and puts it in the node's place with its size and colour kept. A name a note already has offers that note instead.
- "Make it a link" on an edge between two notes adds `[[the second note]]` to the first as a Suggested edit with a diff; nothing is written until you Apply.
- Editing: trackpad scroll pans one to one, pinch or ⌘-scroll zooms (without animation), Space or the middle button drags, and there are no background dots; click, ⇧-click and a dragged box select; nodes snap only to the edges and centres of other nodes, with guides (hold ⌘ while dragging for no snapping), and there is no grid; align, distribute, bring to front and send to back; copy and paste between canvases (new ids, edges between the nodes kept) and duplicate; ⌘F searches the canvas; right-click menus on nodes, edges and empty space, with colour swatches.
- A tool bar at the bottom of a canvas: Select (V), Hand (H), Arrow (A), Text card (T), Note (N: find a note or make one by typing its name), Board (B), Image, video or file (a dialog; the files are copied into attachments), Square (R) and Frame (F). A tool that puts something down works once, then it is Select again.
- Squares: a text node drawn as a square, its text inside, stored the way the Advanced Canvas plugin stores shapes. Shapes that plugin makes in Obsidian (circle, diamond, pill, parallelogram and others) are drawn too, their text under them (or above, from the style bar).
- A style bar floats above what is selected: colour (presets, none, or any hex), and for cards and shapes fill, border, text size and alignment; for arrows line style, thickness, arrowheads and Straighten. Border, alignment and line style are kept as the Advanced Canvas plugin keeps them; fill, text size and thickness are Recto's.
- A card grows with its text while you type in it, up to a limit, and the new height is saved with the text as one Undo step.
- "Open beside the canvas" on a note node opens the note in the pane next to the canvas, splitting the tab when there is no other pane.
- Pictures and videos keep their proportions when resized and are put down in their own proportions; a caption can be added under either.
- A task opened from a canvas (a card node, or a `[[task]]` link in a note or board on it) shows its card on the right of the canvas, the same panel as on its board, without leaving the canvas.
- Pictures and videos from Finder play from the vault as they should: a movie whose index is at its end (a screen recording) plays, and one that can't be shown says so, with Reveal in Finder, instead of saying it is not in the vault.
- Draw on a canvas with the pen (P): the pen stays on until Esc; strokes near each other make one drawing, and a stroke is a little tidied when it ends - a nearly straight line straightened, a nearly round shape rounded, handwriting smoothed, never by the whole way. A drawing is an SVG file beside the canvas ("<canvas> drawings"), so Obsidian shows it as a picture; Recto keeps its strokes in it, so a double-click draws on it again and the eraser (E) takes strokes away.
- Text (T) puts words on the canvas with no card round them; the text card moved to C.
- Zoomed far out, a PDF shows only its first page and a board only its lanes with their counts, so big canvases stay light; notes and text keep their text.
- Paste a web address on a canvas, or drag a link in from the browser: it becomes a link card with the page's preview, and a YouTube address becomes a video preview.
- A YouTube link is a video: its picture and title with a ▶ button, and nothing is loaded from YouTube until you press ▶.
- ▶ on a YouTube link or a video file opens a small mini-player window, always on top at the bottom right of the screen, that you can move and resize; one window is reused for the next video. Nothing plays inside the canvas, and a video node is dragged like any other node.
- The mouse wheel over anything that scrolls on a canvas - a note's or card's text, a PDF, a board - scrolls only that, even at its end; over anything else it moves the canvas. Pinch always zooms. Zoomed out below 45%, a card keeps its look and shows its text as plain lines without Markdown formatting, instead of a blank box.
- Resizing is easier: the grab area on a node's borders is 12 px wide, and corners are larger.
- The Canvas list in the sidebar has a right-click menu (Open, Rename, Copy relative path, Copy full path, Reveal in Finder, Move to archive, which asks first) and an × on hover; a new canvas shows in the list at once.
- Undo and redo (⌘Z, ⇧⌘Z) on a canvas, up to 200 steps, putting back only what that step changed. Deleting a note's node says "Remove from canvas" and never deletes the note.
- Drag a note, image or file from the tree onto a canvas. Files dropped from Finder, and images pasted, are copied into attachments and placed where you dropped them.
- A note's Linked mentions list "On canvas <name>" for each canvas it is on.
- Renaming or moving a note, or a folder, follows it on every canvas that has it, in the same Undo as the links that were rewritten.
- A note that is deleted keeps its place on the canvas, marked as gone, and the vault overview lists it under "Needs attention" as "Missing notes on canvases".
- The graph shows canvases as diamonds, tied to the notes on them by dashed lines, with a Canvases switch (on by default); two notes joined by an edge on a canvas are tied by a dashed line too.
- The vault overview has a Canvases total, shown once the vault has one.
- A change made in Obsidian or by sync while a canvas is open shows up, and a save made after it is applied to the file as it now is instead of writing over it. A save that fails is undone on screen with a notice.
- Big canvases stay light: only the nodes on screen are drawn, and zoomed out far enough cards show plain lines instead of formatted text, and the text of notes is kept per vault revision so panning back doesn't read them again. A generated 500-node canvas opened in 270–300 ms and panned at 45 fps (worst frame 50 ms) in the end-to-end performance test.

## v0.55.1 — 2026-11-03
### Changed
- The Chats panel opens straight on Recto's chat: the list of bots above it is gone, and other bots, when there are any, are in the chat's ⋯ menu.
- The AI guide (Settings → AI) is picked by typing a note's name, from your notes only, instead of a menu of every file in the vault.
- The floating bot is not shown on boards, where the lanes and the card panel leave no corner free; ⌘J still opens Quick ask there.

### Fixed
- The floating bot moves at once when you switch between a note and a page without Linked mentions, such as a new tab, instead of a moment later.
- "Ollama not running · ollama serve · Check again" stays on one tidy line instead of breaking mid-word.
- Two blue lines no longer appear at the sides of the active tab after a key press.
- "Show the floating bot" in the chat's menu and "Show board" over a board's Markdown stay on one line.

### Removed
- The "Comments — later" placeholder in a card's panel.

## v0.55.0 — 2026-11-02
### Added
- Recto's chat and Quick ask can answer with another provider than the model on your Mac, picked in the composer's model menu: Ollama on this Mac (the default), Codex CLI, ChatGPT plan (Preview), Claude Code (Experimental), or an OpenAI or Anthropic API key. The menu groups the cloud by maker - Anthropic, OpenAI - each with its own page of ways in and models. Settings → AI → Providers shows each one's state and signs in; the keys are under "Advanced · API keys".
- Plan limits where the provider reports them: Codex's windows (read without spending anything) and Claude Code's 5-hour and weekly windows (after its first answer), with when they reset, in the model menu and in Settings. For every provider, the tokens Recto used today and this week. Every answer remembers which model wrote it, the composer says "cloud" or "on this Mac", and switching provider mid-chat shows "Switched to …".
- Cloud is off for each vault until you turn it on in Settings → AI → Providers. Background work (note cards, tasks, topic titles) and the other bots always stay on your Mac.
- Codex CLI and Claude Code are found automatically (shell PATH, Homebrew, npm, bun, volta, pnpm, nvm, and the Codex CLI inside ChatGPT.app). They run with their own tools turned off and see your vault only through Recto, so Recto's rules, excluded folders and Suggested edits apply. Claude Code shows a one-line warning that Anthropic does not bless using a subscription through other apps; an API key is the supported way.
- Sign in with ChatGPT inside Recto (browser sign-in; tokens kept in the macOS keychain, sign-out revokes them). Plan limits, a plan that does not include it and a service outage each get their own message, with "Manage usage" for limits.
- Clear states for a missing CLI (with an Install link), not signed in, an expired sign-in, a plan limit, a provider that is down and cloud being off (with "Turn on"). Cancelling stops the answer mid-way.
- Chats panel on the right (⌘⇧C, or the button in the top-right of the tab bar, which steps aside while the panel is open): your bots, then the chat of the one you pick. It can be resized (never so narrow that a model's name is cut off) and remembers its width. The panel and the graph take turns on the right.
- A + after the last tab opens a new tab: one field to open something in it or name a new one ("Create “…”", ⌘↵) - notes in Data ("New note" and the notes edited lately below), boards in Tasks. What you pick takes the new tab's place, and ← comes back to it.
- Floating bot (the bot button in the status bar, ⌘⇧B, or the chat's ⋯ menu): Recto's bot floating over the page, no button around it; drag it and it snaps to the nearest edge and remembers its place, never onto a note's Linked mentions. ⌘⇧H hides and shows all floating windows and the bot.
- Quick ask (click the floating bot or press ⌘J): a bubble out of the bot to ask about the note you have open, showing which note goes with the question, with Copy and Save as chat; follow-up questions go in the same bubble. Each question carries that note and the notes it links to; answers use only those, and edits to that note arrive as Suggested edits. The thread is forgotten when closed and never saved in History; "Save as chat" moves it into the Chats panel.
- Canvas in the top switcher, next to Data and Tasks, as a "Coming soon" placeholder.
### Changed
- A note's text keeps a margin that grows with its pane, so beside the Chats panel it no longer runs to the pane's edge.
- Linked mentions, closed, is as tall as the sidebar's footer, so the two read as one row along the bottom.
- Chats are no longer an "AI" section in the top switcher; they live in the Chats panel.
- Excluded folders now also apply to Recto's own local chat (they already did for AI clients), and answers whose sources are in an excluded folder are never sent to a cloud provider.
- Anthropic models are now Opus 5.5, Sonnet 5.5 and Haiku 5.5; chats using the older ones carry over.

## v0.54.0 — 2026-11-01
### Added
- Recto is an MCP server: Claude Code, Codex, Claude Desktop, Cursor and other AI clients can work with your vault through Recto, with 19 tools: search by words and by meaning, read a note, a note with short summaries of the notes it links to and that link to it, list a folder, recent notes, tags, daily and other periodic notes, boards and tasks, and propose changes. Recto must be open; when it is not, the client gets a clear "Open Recto" message.
- AI clients never write straight into your notes by default: their changes arrive as Suggested edits, each with a diff and Apply or Discard. A count shows in the status bar, and a notification appears when Recto is not in front. A proposal made against an older version of a note writes nothing.
- Settings → AI → Write mode: Read only (the AI sees the vault and writes nothing), Propose (the default) or Write directly, which backs up every changed file in `.recto/backup/ai/` first.
- Recto's rules apply to what the AI writes: note names stay unique, links must resolve and use the vault's link form, periodic notes are made from their template in the folder Settings point to, boards change only through the board tools, and excluded folders and notes are never returned or changed.
- Formatting profile with 8 rules for notes the AI writes. "Detect from my notes" imports Obsidian Linter's matching settings when the plugin is on, then fills the other rules from what at least 80% of your notes do (mixed habits stay "Leave as written"), with a before/after preview. The rules apply only to the lines the AI writes, never to the rest of a note.
- AI guide: choose any note as the guide AI clients read first, or let Recto draft one from a template for you to edit. A vault profile (folders, templates, periodic notes, link style, properties, tags, boards, topics when on, the formatting rules) is available to the client too.
- Activity log of what AI clients did (tool, note paths, outcome), without any note text.
- Connect a client with one click in Settings → AI: Recto shows the exact lines it will add, copies the client's file to a backup first and leaves every other entry untouched. Each client shows its status and a "Test connection" button. Claude Desktop is connected with a `.mcpb` extension built on demand, or through its config file.
- The command AI clients run is refreshed on every start, so updating or moving Recto does not break a connected client.

## v0.53.1 — 2026-10-31
### Added
- Recto keeps the notes its features make in one `Recto/` folder: boards in `Recto/Boards/<Board>/` with their cards beside them, cards on no board in `Recto/Unsorted/`, chats in `Recto/Chats/`, and a `Recto/README.md` saying what the folder is. They are ordinary Markdown notes: indexed, searchable, linkable by name and synced. Chats and `Recto/README.md` stay out of the overview's counts and lists and out of the graph (chats can be shown in it).
- On first open, an existing vault's `tasks/` and `chats/` are moved into that layout once, with a copy of everything it touches in `.recto/backup/layout-<date>/`, a notice afterwards saying what moved, and nothing written if a target is already taken. History follows each moved note. Links keep working as they are; only a link that would otherwise point at another note or at a path that no longer exists (such as `[[tasks/X]]` when another X exists) is rewritten, to the shortest path that names the note alone (`[[Launch/Choose a name]]`, not the full path); Markdown-style links get the full vault path.
- Deleting a board asks where its cards go: Unsorted, another board (lines merged, never twice), or the macOS Trash. The board note itself goes to the Trash too (not the archive). A card another board still lists is never trashed. Every delete has an Undo that puts back the board, the trashed cards, the moved cards and the lines added to the other board, as long as they have not changed since.
- New boards set Obsidian Kanban's `new-note-folder` to their own folder (nothing else in the settings block changes), and new cards are made there.
- Settings → Vault → "Show the Recto folder" shows the folder in the Data tree.
### Changed
- Renaming a board renames its folder and file, moves its cards one by one (history and links follow) and updates `new-note-folder`.
- After you take a card off a board, delete a board or add an existing note to one, a card file in `Recto/Boards` or `Recto/Unsorted` is filed again: on no board it goes to Unsorted, on exactly one board to that board's folder, on several it stays. Notes outside `Recto/` that sit on a board are never moved or trashed.
- The Data tree hides `Recto/` with one rule, replacing the separate rules for `tasks/` and `chats/`.
### Fixed
- A name is never changed silently. A name with "/" (or another character a file name cannot hold: \ : * ? " < > |, or a leading ".") is refused with "“/” can't be used in a name" for new notes, tree renames, cards, boards and their renames; cards and boards also refuse # ^ [ ] | because they break links. Before, "Basil/Soil" became "Basil Soil". The [[ "Create" row is not offered for such a name.
- A tab showing a note made a moment ago (a new board opened at once, say) was closed again because the file tree had not caught up. Tabs are now closed only after the disk confirms the file is gone.
- Creating a board or card with a name that was already taken gave one of two different messages, and the first check could be stale. There is now one check, against the files on disk. The "+" popover says "A note “X” already exists in <folder>. Add it to this board?" and offers "Add it to this board" (adds `[[X]]` in the shortest form that names it, the file is not moved or copied) or "Choose another name"; a new board with a taken name says the same, with "Open that board" when that note is a board.

## v0.53.0 — 2026-10-30
### Added
- Each tab keeps its own history - the note, where it was scrolled and where the caret was - up to 100 steps, kept when Recto restarts. ← and → at the top left of a note, board, file or the overview say how many steps they hold; ⌘ over one names where it goes. Right-click (or a long press) lists the steps, and picking one jumps there; ⌘ on a click opens that step in a new tab. ⌘[ and ⌘] and the mouse's back and forward buttons do the same. Renamed notes are followed and deleted ones skipped.
- A card opened on a board is a step in the tab's history (← closes it again), and so is each list opened in the overview.
- "Open overview in a tab" in the command palette: the overview as a tab, whose lists and the notes opened from them are steps in its history. A note opened from the ⌃⌘H overlay has the overview as its step back.
- Pin a tab from its right-click menu: it becomes a narrow icon at the left of the row, stays there, and survives "Close others" and "Close to the right". Pins are kept when Recto restarts.
- A tab's right-click menu: Close, Close others, Close to the right, Pin or Unpin, Copy link (`[[Note name]]`) and Reveal in tree, which opens the sidebar on the Data tree with the note's folders expanded. "Reveal in tree" is also in the command palette.
- When the tabs no longer fit, the row scrolls sideways (with a mouse wheel too) and an "All tabs" button at the right lists every tab in the pane, with a search field.
- Drag a tab along the row to reorder it; a line shows where it will go.
- Hold ⌘ over a tab to see the note's path. Two open tabs with the same name show their folder in smaller text beside the name.
- Tooltips and hover info (button names, shortcuts, Tidy's explanation) show only while ⌘ is held, everywhere in the app, so moving the pointer around shows nothing. Reaching a button with the keyboard still shows its tooltip.
- A board's right-click menu has "Copy relative path" and "Copy full path".
- A note with no properties has a faint "+ Add property" above its first line, shown when the pointer is over it; "Add properties to note" in the command palette does the same.
### Changed
- A note, board or card opens in the tab you are in, so ← takes you back; ⌘-click opens it in a new tab. A pinned tab is never replaced - what you open from it gets a tab of its own - and neither is a chat or the graph. A board reached from a note opens in that same tab.
- Properties are inside the note, at the top of the text where the frontmatter is: one line, `› status active · due 2026-11-03`, that opens into the editable table in place. They scroll with the note, and a note without properties shows nothing. The file is unchanged: still plain YAML frontmatter. In Source mode the YAML shows as before.
- The note's path is no longer shown at the top left of a note, code file or image; hold ⌘ over its tab instead.
- The formatting toolbar floats over the top of the note as a glass bar while you are editing it, and fades out when you are not, instead of taking a row of its own.
- Tabs: the tab open in a pane is a card of the page's own colour joined to the page, on a clearly darker bar, so which tab is open is plain to see in both themes; the others are quiet text. A short dark bar under the name marks the note you are in. Tabs shrink to 120px before the row scrolls.
- Neutral colours in both themes: the light theme's beige chrome (tab bar, toolbars, borders, grey text) is plain grey on white, and the last tints are gone from the glass, the sidebar and the tab marking in both themes.
### Fixed
- A tooltip with a long explanation (Tidy's) no longer runs out past the edge of its bubble over whatever is behind it.

## v0.52.2 — 2026-10-29
### Fixed
- A note that can't be saved (disk full, no permission) keeps your text in the editor, says why next to "Unsaved", and tries again on the next keystroke, ⌘S or closing the tab; before, the editor was replaced by an error and the unsaved text was lost. Renaming such a note is refused instead of moving the old file.
- Notes and files with Windows line endings (CRLF) stay that way: opening and closing one, editing a property or a card field, the boards migration and a rename's link updates no longer rewrite every line to LF.
- A file whose invalid UTF-8 starts after its first 8 KB is no longer opened and saved back with those characters lost; it's refused like any other non-UTF-8 file.
- Two saves to the same note at once (an autosave and a board or card edit) no longer collide on one temporary file.
- A rename's link updates are written safely, like any save, and undoing the rename leaves alone a note you edited since, instead of putting its old text back over your changes.
- Renaming or deleting a topic while topics were running no longer gets undone when the run ends, which could also strip the renamed topic from every note.
- A bot's answer that can't be written to its topic ends with an error instead of "done" with nothing saved, and a question that can't be written is refused.
- Naming or renaming a chat topic no longer writes an older copy over a question just sent, and waits while an answer is being written.
- A board change after one that failed no longer brings the failed change back or writes over an edit made in Obsidian meanwhile; edits to one card's note made close together (notes and a field, or a move into Done) no longer drop one another.
- The boards migration runs once per vault: a note with a `board:` key of its own no longer loses its `board`, `status` and `order` keys on every open, and opening a vault no longer reads every note to check.
- Pressing Enter with Cancel focused in a delete confirmation cancels; before, it deleted.
- Pressing Escape while renaming a note from its title, or in a folder field in Settings, puts the old name back instead of renaming to what was typed.
- Closing a tab to the left of the one you're on keeps showing that tab; before, the pane jumped to its neighbour while ⌘W and the breadcrumb still acted on the hidden one.
- "Close other tabs" closes only the tabs in that pane, not every pane's.
- Closing a vault right after typing no longer loses the last keystrokes.
- Renaming a note or folder when only the case changes (`ideas` to `Ideas`) works; before, it said the name already existed.
- Pasting a sentence with a comma ("Oslo, Norway") into a table cell pastes it into that cell, instead of splitting it across the next cell too.
- Backlinks show the line the link is on in notes with frontmatter; before, they showed a line further down or nothing.
- Sentence focus no longer stops working at the start of an indented line.
- A local bot model that keeps asking for tools after its last allowed call no longer keeps the answer running until stopped.
- Purging from the archive only ever trashes items the archive holds.
- Tidy no longer files notes into the tasks, templates or other reserved folders by making a new folder of the same name; a move that fails is listed in the dialog instead of the dialog closing as if it all went, and an error no longer leaves it stuck.
- Deleting a column moves every card out, lines of text included, in their order; before, some text cards were skipped and the column couldn't be deleted.
- Dragging a card from a board onto the file tree no longer moves its note out of tasks/.
- Writing the word "constructor" no longer breaks the words-written count.
- Switching Live Preview off shows hidden frontmatter, code fences, tables and maths at once, not after the caret moves; a sentence that starts with three backticks is no longer hidden as a code fence.
- The graph no longer restarts its layout every time you open another note (unless it shows only the open note's neighbours).
- Topics no longer search the whole vault for new topics on every run when nothing changed since the last search, and asking a bot what to change in a large vault no longer freezes the app comparing every note title with every other.

## v0.52.1 — 2026-10-19
### Changed
- "Words written" is the words you added and kept, not the change in the vault's total: each save in the editor or a card's panel counts the words it brought in, and a word you typed and deleted again comes off. Deleting text that was there before that day takes nothing off, so it never goes below zero; moving text changes nothing; Recto's own writes (migrations, link updates on rename, `completed` stamps, board moves) and other apps' changes never count. It shows the week's words with today's beside them.
- The days before this were read in once from version history, on the days you edited each note, so this week isn't blank.
- Board notes add no words to the vault's total: their lines are links to cards. A day counted under the old rule starts again under the new one instead of showing the difference.
- A board's preview shows its columns with their card counts and how many cards are done, instead of its frontmatter and headings.
### Fixed
- The overview opened while the vault was first being read showed zero notes until it was opened again; it now fills in by itself.
- The overview showed "−1,338 words written" after notes were archived: a drop in the vault's total was taken for words you wrote.
- A note's preview no longer turns up after you've moved on. Clicking a link before the preview delay is over, a hotkey that changes the view, opening the overview, settings or the palette, a scroll, or the link or tree row disappearing now stops it or puts it away at once; before, it could appear a few seconds later over the board or note you'd gone to, or stay where it was. One preview, with the same rules, for links in notes, floating notes and the file tree.

## v0.52.0 — 2026-10-18
### Added
- A board is a note in the Obsidian Kanban format: the same board opens in Recto and in Obsidian with the Kanban plugin. Its columns are the note's headings and its cards the lines under them, in order; a card is either a link to a note in tasks/ or a line of plain text.
- Moving a card rewrites only its own line in the board note, nothing else in it: lines Recto doesn't understand and the plugin's settings block stay as they are. Into the done column the line is ticked and the card's note gets `completed`; out of it both are undone. If the board changed meanwhile (Obsidian, sync), the same move is made to what is there now.
- "Make it a note" in a plain-text card's panel: the note is made in tasks/ (its first line the name, the rest the body) and the line becomes a link to it.
- "Markdown" on a board shows the note itself, with a word that Obsidian removes text outside the columns when it saves the board.
- Links to a board show a board icon, and links to a card show where it stands: an open circle in its first column, half filled in any column between, a check when done, a dashed circle when its boards disagree. Inside the link in the editor and in the [[ list, updated when the card moves.
- The graph has Boards (on) and Tasks (off): a board is a rounded square, a card a small dot in its status colour, tied to its board by a thin dashed line. Hovering a card shows its column and due date; clicking it opens it beside its board.
- "Cards here are done" in a column's menu marks the done column, as the plugin's "Mark cards in this list as complete" does.
- Deleting a board asks whether to keep its card notes (the default) or archive them too.
- A card's panel edits the note's text in place, under its fields: the same editor as a note's tab, so Markdown shows as it is typed, a `- [ ]` is a box to tick and [[ offers the vault's notes. Comments sit below it.
### Changed
- A [[link]] to a card opens it beside its board in Tasks, not as Markdown in Data. The card panel's separate description and checklist are part of the editable text now.
- Boards live in tasks/ beside their cards, and are made, renamed, deleted and opened from the Tasks list; the Data tree shows neither boards nor cards, wherever they are. A [[link]] to a board opens it in Tasks.
- Card notes no longer carry `board`, `status` or `order`; the board note says where each card is. A note can be on several boards; its panel shows its column on the board you're looking at.
- A column's WIP limit is written in its heading, `Doing (3)`, as the plugin writes it; its colour and dates, the board's widgets and sort sit in the note's settings block under `recto`.
- On first open, the boards of `.recto/boards.json` become board notes in tasks/, with the cards in their order, Done ticked, and the plugin set to show each card's priority and due date. Cards whose status named no column go to an "Unknown status" column at the end. Every file it changes is copied to `.recto/backup/<date>/` first, and a notice says what changed and where the copy is; a board whose name a note already has asks for another name before anything is written. Running it again changes nothing.
- Notes are read again once after updating, to find the boards.
### Removed
- `.recto/boards.json`: after the move it is only in the backup.

## v0.51.0 — 2026-10-18
### Added
- The vault overview's figures (⌃⌘H, then →) are a page that scrolls as a whole, wherever the pointer is: the vault's name large on the moving field, then a solid card with every figure, white in the light theme and the page's dark in the dark one. No figure sits on the field any more, so nothing is lost on a light patch. Back and the shortcut stay in the top corners.
- ⌃⌘H reopens on the pane, page and scroll you left it on, after a restart too. Pressed again it goes back to the note or board you were on, at the same scroll.
- New figures: words in the vault, words written this week (counted from now on, each day's change in the total), the writing streak and the longest one, and time in Recto (an average per day this week, last week's, this month and in all; counted only while the window has focus and you were active in the last 2 minutes).
- "Notes touched" and "words written" show today's change beside the number ("+4 today", "−120 today"). Nothing changed today, nothing shown. Fewer words is shown in grey, not red.
- Writing activity: the last 26 weeks across the card, one square a day shaded by the notes you edited. Hover shows the date and the count; a click lists that day's notes.
- Needs attention: notes with no links either way, broken links and overdue cards, each opening a list.
- Topics (when Topics is on) and Rediscover: a note written a month or a year ago today, and the most linked note you haven't opened for 60 days.
- One line under the card's heading says since when the figures are counted ("Stats counted from today"); no figure shows a dash.
- When no note has the name you typed after [[, the list's last row is "Create “name”": it writes the link and makes the note.
### Changed
- "Notes touched" and the streak count only edits you made (editor saves, card edits and moves), not Recto's own writes or changes from other apps or sync. The last month of version history is read in once, so the first weeks are not blank.
- Sections with nothing in them are not shown; with only one of Most written in and Most linked, it takes the card's width. A week's line appears once it has three days to draw, and one note then two is a gentle rise rather than a spike.
- The [[ link list is a glass layer like the find bar, in both themes: the app's font, no type icon, the note's name with its folder after it (a long folder is shortened in the middle), at most eight rows before it scrolls, and a soft accent on the chosen row instead of solid blue. The == highlight list looks the same.
- Notes are read again once after updating, to count their words.
### Fixed
- Settings blurs what is behind it everywhere, also where it lies over the sidebar: there the sidebar's names showed through almost sharp. The panel is the page's colour at 70% with a 24 px blur, its cards at 85%. Translucency off still gives a solid panel.

## v0.50.1 — 2026-10-16
### Fixed
- A file name is unique in the whole vault again, ignoring case: a second note called "Plan" in any folder is refused, and so is a second Plan.pdf. A note and a file may share a base name (Plan.md and Plan.pdf). This holds for new notes and files, New file…, renames (including changing the type), moves between folders, new cards and periodic notes. The error names the file that already has the name, and New file… stays open to show it.
- "Untitled", the sidebar's "New task" and dropped or pasted files get a number that is free in the whole vault, not just in their folder.
- Rename opened with a double-click on a note in the tree now keeps the cursor in the name field; the note that opened behind it took the focus, so typing went into the note.

## v0.50.0 — 2026-10-16
### Added
- New widgets: Today (cards today falls inside, or due today), By priority (open cards per priority; click a row to filter the board, again to clear), Overdue (late cards, the oldest first) and Recently done (the last five cards to enter Done). "+ Widget" lists every widget, ticked when shown, so it always has something to offer.
- Drag a widget by its header to move it in the strip.
- The calendar shows a week, two weeks or a month. Arrows step a whole view, a sideways scroll or a drag on the grid moves a day at a time, and Today comes back. A bar that runs past the visible days ends in an arrow with its end date ("→ 25 Oct"), and hovering any bar shows its full range.
- "New card" in the command palette opens the new-card field with the column to choose.
### Changed
- Cards are added one way: "+" in a column's header opens a title field over the column. Enter adds the card and closes it, ⌘Enter adds it and stays open for the next one, Esc or a click outside closes it. A name that is already a note is shown under the field and nothing is made. The "New card" field at the bottom of each column is gone.
- Every change on the board shows at once and is written to the note after: new cards, status, priority, dates, tag, checklist ticks and renames. If the write fails, the change is undone and a notice says so.
- A card's title is its file name, like every note in Recto. New cards are made without an H1. Renaming the title in the card panel renames the note, and links follow. Older cards keep their H1; one that repeats the name is not shown as the description.
- Headings in the editor use the heading font, sans by default, like the note's name above them. They used to follow the editor's mono font. A heading font you picked in Settings → Editor is kept.
- The board's background is the plain page in both themes, with no colour wash. Widgets sit on it without a floating shadow.
- The filter field, High only, Widgets and Sort share one height, radius and border; a tool that is on is tinted with the accent.
- Due soon lists today and the next three days; late cards are under Overdue.
- A column's date range reads like the cards' ("16–22 Sep"), and a column with a WIP limit shows its count once, in the limit.
- Empty columns say that "+" adds a card.
- Settings is frosted glass in both themes: what is behind it is blurred (24 px) and saturated under a tinted fill.
- Switches are a size smaller, with the knob 2 px inside the track as on macOS, everywhere in the app. An off switch's track is easier to see in the dark theme.
### Fixed
- Pressing Enter twice while a card was being made could make it twice.
- A selected card's outline is drawn inside the card, so the column's scrolling no longer clips its left edge or date.
- The calendar's today line runs under the bars instead of across their text.
- The Settings panel's bottom-right corner can be grabbed right up to its edge to resize it.

## v0.49.0 — 2026-10-16
### Added
- Task cards show a priority label (High, Medium, Low, No priority), their date or date range (red when late, amber when due within two days), two lines of description, checklist progress, the link count and a tag. All of it is plain frontmatter and text in the card's note: `priority`, `start`, `due`, `tags`.
- Clicking a card opens it in a panel beside the board. Status, priority, dates and tag can be edited there, checklist items ticked, and "Open as note" opens the note. A start date after the due date is not saved. Esc or ✕ closes the panel.
- Each column's menu holds rename, colour, a WIP limit (the count turns amber when reached) and a date range. "+" in the header jumps to the column's "New card" field.
- Widgets above the board: a week calendar (cards and column date ranges as bars, a line on today, click a bar to open the card), Done this week (cards per day) and Due soon (late and the next three days). Add and remove them with "+ Widget" and ✕, or hide the strip with the Widgets button. Each board remembers its choice.
- A card moved into the Done column gets `completed: <date>`, which is removed when it moves out. Done this week counts these dates, so it starts counting from this version.
- Toolbar: filter cards by text, show High only, sort by priority, due date or title.
### Changed
- Columns are glass panels that run the full height of the board, with their cards scrolling inside, over a soft wash instead of a flat background.
- "Add column" is a slim strip at the end of the row that no longer looks like it runs off the window. A new column gets a unique name and opens for renaming.
- "New card" is always at the bottom of each column. Enter creates the card and keeps the cursor there for the next one.
- Dragging a card fades it and shows a line where it will land; the target column is highlighted.
- A card whose status names no column now shows in an "Unknown status" column at the end, instead of passing for a card in the first column.
- Deleting a column that has cards asks which column they move to. Their notes are never deleted.
- Editing a card from the board changes only the key being edited, keeps key order and comments, and keeps `tags` in the form it was written (`tags: ui`, `[ui]` or a list). Dates are written as `YYYY-MM-DD`; a date with a time is shown as its date and left as it is unless you edit it.

## v0.48.0 — 2026-10-16
### Changed
- Settings is a floating glass panel over the app instead of a modal: no dimmed backdrop, and the app stays usable behind it, so changes show as you make them. It is solid with Translucency off.
- Drag the panel by its title bar, double-click the title bar to centre it, and resize it from the left, right and bottom edges or the corner (460×300 at least). Its place and size are kept between launches, and it stays inside the window when the window shrinks.
- ⌘, while Settings is open brings focus back to it. Esc closes it, except in a field that uses Esc. Focus goes back to where it was when it closes.
- Sections are in a sidebar grouped as App, Vault and Connections, replacing the tab row that ran off the edge. Each section has a title and a one-line description, and its settings sit in labelled cards.
- Long explanations sit behind an ⓘ next to the setting they explain.
- Settings that depend on another one stay visible but dim and disabled while it is off, for example a period's template and folder under Periodic notes.
### Added
- Search in Settings: shows the matching settings from every section with the words marked, and you can change them right there. A section's heading opens that section.

## v0.47.2 — 2026-10-16
### Fixed
- "Today's note" (the command, ⌘⇧D and the status bar button) opens the note of the shortest period that is on: with daily notes off and weekly on, it opens this week's note. It no longer makes a daily note and its folders when daily notes are off.
- With no periodic notes on, "Today's note" makes nothing and says so, with a button to Settings → Periodic notes.

## v0.47.1 — 2026-10-11
### Added
- Memory use shown in Settings.
### Changed
- The model unloads after N minutes without bot use (Settings → Bots, default 5) and loads when a chat opens or you type to a bot.
- Background vectors and note cards run only on the charger and when idle, and typing stops them.

## v0.47.0 — 2026-10-11
### Added
- Hotkeys for every command: grouped, searchable, rebindable with conflict checks.
- ⌘/ cheat sheet of hotkeys.
- Obsidian highlight colours, with a ⌘⌥H picker and a ⌘⇧H toggle.
### Changed
- Editor keys yield to commands.

## v0.46.1 — 2026-10-11
### Added
- New file… command.
### Changed
- Renaming a file can change its type: the full name is editable, and Recto asks when a file stops or starts being a note.
- Tabs follow renames.

## v0.46.0 — 2026-10-11
### Added
- Periodic notes.
- The formatting toolbar can be hidden.

## v0.45.4 — 2026-10-11
### Added
- `link_status` tool for bots.
- Evals for edit requests.
### Fixed
- Bots never claim to change notes.

## v0.45.3 — 2026-10-10
### Added
- '+' add-row bar and add-column strip on the visible table box; row handles in their own gutter, scrollbar aligned.
- Separate row, column and table menus with previews, icons, segmented alignment, ⌥-arrow moves and keyboard navigation.
### Changed
- Tables sit in the text column and scroll as one piece.
- One lit handle while dragging.
- The 'Quiet' table look everywhere.
### Fixed
- Typing next to a table never lands in it (a blank line is added with the first key, one undo step).
- Tables never flip to raw source in Live Preview.

## v0.45.2 — 2026-10-10
### Changed
- Bots are experimental, with a per-vault switch (off in new vaults); nothing bot-related runs when it is off.
- Model warm-up moved to vault open.

## v0.45.1 — 2026-10-10
### Changed
- Tables stay in the text column: they scroll inside their box, the first column is held, columns are content-sized, one-link cells stay on one line.
- A blank line is kept under every table Recto writes; leaving or clicking below a table lands in a paragraph after it.

## v0.45.0 — 2026-10-10
### Added
- Tables edited like a spreadsheet in Live Preview: toolbar size picker and 'Insert table'.
- Cells edited in place (Tab, Enter, arrows, Esc; Shift+Enter for `<br>`).
- Row and column handles with a menu (insert, duplicate, move, align, numeric-aware sort, delete), drag to reorder, '+' to add.
- Rectangle selection with TSV/markdown copy and clear.
- TSV/CSV paste into cells, and 'Paste as table' outside tables.
### Changed
- Tidy GFM written back, one undo step per action.
- PDF previews limited to vault paths.

## v0.44.0 — 2026-10-10
### Added
- Code and data files open in a code editor: syntax by type, line numbers, folding, jsonl records, json Format, ⌘F, saved like notes, read-only over 5 MB, never indexed.
- Image and PDF previews, and a Show in Finder card for other files.
- File-type icons in the tree.
- Sanitised HTML in notes (tables, details, br, sup/sub, kbd) and 'Convert HTML table to Markdown'.
### Fixed
- Editor commands work from the command palette again.

## v0.43.5 — 2026-10-10
### Changed
- Symlinks out of the vault are refused everywhere (open, vault://, write, index, watcher, bots), with a one-line notice listing skipped links.
### Fixed
- Root and target paths are resolved with realpath, handling missing parents and dangling links; `..notes.md` is allowed.

## v0.43.3 — 2026-10-10
### Added
- Part C: project tasks by topics, project, folder and links, with guesses kept apart.
- Grounding check for numbers and note descriptions.
- Status text and steps card built from step events, in the question's language.
- Evals: frozen private eval snapshot, fixture runs in `docs/evals`, rescore command; final evals for qwen3.5:9b and gemma4:e4b.
### Changed
- Runtime facts (date, model, note count, question language) come after the stable prompt.
- SYSTEM.md v3 with bilingual examples.
- Dates are written by the harness.

## v0.43.2 — 2026-10-10
### Added
- Queued · 2nd label with Cancel.
- Notification when an answer finishes out of sight (setting).
- Power-save blocker while answering.
- Steps saved with each answer.
### Changed
- Answers belong to the main process: a job registry and one queue across topics; the chat, History and sidebar only watch.
- Answers are written to the topic as they stream, and saved as interrupted on quit, with Retry.
- Clear all and delete cancel first.
### Fixed
- Leaving the chat, switching topics or reloading never loses an answer.
- The busy flag is freed on every ending (done, error, stop, delete, 60 s stall).

## v0.43.1 — 2026-10-09
### Added
- `npm run vault:tidy` plans and applies a vault cleanup, with before/after link checks.
### Changed
- Tables wider than the column grow to the pane and scroll in their own box; they wrap only at spaces, short values never wrap, numeric columns are right-aligned.
- Each eval run is one uniquely named note (`Eval <time> — <label>`), raw data in `.recto/evals`, a `Recto evals.md` index, links by name.
- Bots skip eval reports.
### Fixed
- `[[path|alias]]` is safe in table cells and clickable.

## v0.43.0 — 2026-10-03
### Added
- Part A: router (rules plus one short model call, periods computed in code).
- Part A: task index with carried-over and loose tasks; tasks and recent-notes questions answered by the harness.
- Part B: hybrid retrieval (chunk vectors + FTS, RRF); named notes and scopes resolved in code.
- Part B: embedding classifier before the model router.
- Part B: review and advice kinds with scope tools (vault map, read scope, note outline, structure patterns) and background note cards.
- Part B: grouped open-task lists and sticky context.
- Part B: model tool calls behind a setting (off by default).
- Evals: items, router accuracy, ungrounded claims; private cases with rubrics; evals folder left out of the vault copy; model reloaded before the speed check.
### Changed
- SYSTEM.md lets Recto give advice, with its suggestions kept apart.

## v0.42.4 — 2026-10-03
### Changed
- One animation brain per bot, so every face moves, blinks and riffles in sync; seamless riffle and reading loops.
### Fixed
- Focus mode from a split pane uses the centred single-pane column and restores each pane's scroll by text position.

## v0.42.3 — 2026-10-03
### Added
- Bot evals: fixture vault, 33 cases, headless runner, Recto Eval Report v1, baseline and qwen3.5:9b vs gemma4:12b vs gemma4:e4b.

## v0.42.2 — 2026-10-03
### Changed
- A new topic is a clean page, like a new chat.
- History closes on a click elsewhere.

## v0.42.1 — 2026-10-03
### Changed
- Recto chat as a messenger: glass composer, model picker with downloads, bubbles and groups, steps card, message meta, riffle/found animation.
### Fixed
- Readable glass in the light theme.

## v0.42.0 — 2026-10-02
### Added
- Recto becomes the main chat: bots as contacts, conversations in chat topics (one file each; the model sees only the current one).
- History with rename, delete and undo.
- Local or API model picker.
### Changed
- Old chats moved once into Recto's topics.

## v0.41.1 — 2026-10-02
### Fixed
- One answer per question.
- No sources on small talk.
- The bot never talks about its context.
- HTML comments are not indexed.
- The indexer waits for a busy database.

## v0.41.0 — 2026-10-02
### Added
- Bots in the AI sidebar on a local model: Recto answers from the vault via Ollama, with sources under answers.
- Bot definitions and Settings → Bots.

## v0.40.0 — 2026-10-01
### Added
- Recto bot: a page character with eyes-only behaviours, presets and a dev design page.

## v0.39.1 — 2026-10-01
### Added
- Double-click a split divider for 50/50; arrow keys move it.
### Fixed
- Split dividers resize properly: absolute pointer position, 280px minimum, pointer capture, no lag.

## v0.39.0 — 2026-09-28
### Added
- Floating read-only note windows: pin from link and tree previews, move, resize, stack, ⌘Esc, ⌥-drag into a pane; saved in workspace.json.

## v0.38.0 — 2026-09-28
### Changed
- The home page follows the theme: dark palette for both pages (violet glow, light ink), colours as theme tokens, 400ms crossfade.

## v0.37.0 — 2026-09-28
### Added
- Splits by dragging tabs, tree notes, links and search results onto pane edges or centre, with a zone preview.

## v0.36.0 — 2026-09-28
### Added
- Find and replace in the note: a glass card on ⌘F / ⌘⌥F.
### Fixed
- Vim panels and split-pane commands.

## v0.35.1 — 2026-09-27
### Fixed
- Renaming a note keeps `.md`.

## v0.34.6 — 2026-09-26
### Fixed
- Double scrollbar when the rename notice is shown.

## v0.34.3 — 2026-09-26
### Changed
- Lines added to the folder tree.

## v0.34.2 — 2026-09-26
### Fixed
- A small bug with old vaults.

## v0.34.1 — 2026-09-25
### Fixed
- A small graph bug.

## v0.34.0 — 2026-09-25
### Fixed
- Last-stage fixes for the topics feature.

## v0.33.2 — 2026-09-25
### Fixed
- Numbers for the embedder.

## v0.33.1 — 2026-09-24
### Added
- Auto-links use the embedder for context notes.

## v0.33.0 — 2026-09-24
### Added
- Auto-links: a local embedding model suggests and adds related links.

## v0.32.1 — 2026-09-24
### Fixed
- Text disappeared from the first home page.

## v0.32.0 — 2026-09-24
### Added
- Home page and a second page for stats.

## v0.31.2 — 2026-09-19
### Changed
- Improved graph behaviour.

## v0.31.1 — 2026-09-19
### Changed
- Graph behaviour improved.
### Fixed
- Many small UX fixes, especially hotkeys.
- Links written as `[]()` didn't open.

## v0.31.0 — 2026-09-19
### Changed
- Graph node size scales with the number of incoming links, as in Obsidian.
- 'Organic' layout: default values added to 'forces'.

## v0.30.5 — 2026-09-19
### Fixed
- Padding for Settings and Archive in the sidebar.

## v0.30.4 — 2026-09-19
### Changed
- Sidebar corners look better when closed; a few other UI changes.

## v0.30.3 — 2026-09-19
### Added
- New app icon.
- Button to open the current daily note.
### Fixed
- Many note-structure bugs; vertical lines from the Tab key.

## v0.30.2 — 2026-09-19
### Fixed
- More cases of vertical lines disappearing in bullet lists.

## v0.30.1 — 2026-09-18
### Fixed
- Vertical lines disappeared in bullet lists.

## v0.30.0 — 2026-09-18
### Changed
- New logic for vertical lines in notes; small UI changes.

## v0.29.0 — 2026-09-17
### Added
- The app can be built as a regular app.
### Fixed
- Structure of sub-lists in notes.

## v0.28.3 — 2026-09-17
### Fixed
- Error saving files with Cyrillic, emoji, etc.

## v0.28.0 — 2026-09-15
### Added
- Focus writing and text styling.

## v0.27.1 — 2026-09-15
### Changed
- Graph layout algorithms changed again; graph settings UI improved.

## v0.27.0 — 2026-09-14
### Changed
- Graph reworked: settings and layout algorithms changed.
### Fixed
- Many graph bugs.

## v0.26.0 — 2026-09-14
### Added
- Obsidian sync; Obsidian vault support and Obsidian-like styling.

## v0.25.0 — 2026-09-14
### Added
- Links in properties.
### Fixed
- A few bugs.

## v0.24.0 — 2026-09-14
### Added
- Templates in Settings and automatic daily-note templates.

## v0.23.0 — 2026-09-14
### Added
- Arc-like sidebar settings.

## v0.22.0 — 2026-09-13
### Added
- Basic AI via API.

## v0.21.0 — 2026-09-13
### Changed
- Blurred sidebar changed for both themes.
### Removed
- Settings for sidebar transparency and blur.

## v0.20.0 — 2026-09-13
### Added
- Blurred sidebar in the light theme.

## v0.19.0 — 2026-09-13
### Added
- Vim mode in Settings.
### Fixed
- Ghost notes in the graph.

## v0.18.0 — 2026-09-13
### Changed
- UX extended; some bugs fixed.

## v0.17.2 — 2026-09-13
### Fixed
- The graph forgot its state.

## v0.17.1 — 2026-09-13
### Removed
- Tasks folder.
### Fixed
- Context menu didn't work.

## v0.17.0 — 2026-09-13
### Added
- Text alignment; current note marked in the graph; more tooltips; sidebar extended.
### Fixed
- Highlight bug; quotes and code blocks look different.

## v0.16.0 — 2026-09-13
### Added
- Tasks section.

## v0.15.0 — 2026-09-12
### Added
- Full graph logic.

## v0.14.0 — 2026-09-12
### Added
- Properties in the editor.

## v0.13.0 — 2026-09-12
### Added
- More styling options; more settings.

## v0.12.0 — 2026-09-12
### Added
- Version history, with snapshots in SQLite.

## v0.11.0 — 2026-09-12
### Added
- Quick search.

## v0.10.0 — 2026-09-12
### Added
- Quick switcher.

## v0.9.0 — 2026-09-12
### Added
- Link logic.
### Fixed
- A big graph bug.

## v0.8.0 — 2026-09-12
### Added
- CodeMirror editor with styling.

## v0.7.0 — 2026-09-12
### Added
- Delete, archive and a Trash section.
### Changed
- The graph is a floating window.

## v0.6.0 — 2026-09-12
### Added
- Index: numbered migrations with a schema_version table; tables for notes, links, tags, properties, headings, events and full-text search; parser for frontmatter, headings, wikilinks and tags.

## v0.5.0 — 2026-09-12
### Changed
- Sidebar sections reorganised; graph moved to the right.

## v0.4.0 — 2026-09-12
### Added
- Read, write, create, rename, move and trash files, with atomic write-then-rename.

## v0.3.0 — 2026-09-12
### Added
- Left sidebar with Workspace, Home, Data, AI, Tasks and Graph sections.

## v0.2.0 — 2026-09-12
### Added
- Workspace tree, tabs, split, home, hotkeys and command palette.

## v0.1.0 — 2026-09-12
### Added
- First version: stack and architecture chosen.
