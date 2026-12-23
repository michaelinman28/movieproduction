# Movie Production Platform: Project and Architecture

## What it is

A web platform for running movie productions. A production company signs up,
creates its film projects, brings its people on board, and runs each project
day to day.

### Features

| Area | What people can do | Status |
|---|---|---|
| Accounts | Create an account (name, email, phone, password), confirm the email, sign in, reset a forgotten password from the sign-in page, and edit their profile (including the password) | Done |
| Companies | Create a production company. The creator becomes its first admin | Done |
| People | Company admins add people who already have an account, by email. They can give people a title, admin rights and company roles | Done |
| Projects | Admins create several projects per company, each with a status (development to released), dates and a logline | Done |
| Project teams | Admins assign company members to projects and give them project roles | Done |
| Roles | 32 standard film roles (Producer, Director, DP, Gaffer…) are shared by every company. Company admins add, rename and delete their own custom roles on the Roles page; a custom role can't reuse a standard role's name | Done |
| Tasks | A tree of tasks and sub-tasks (any depth) on each project's Tasks page. See [Tasks](#tasks) below | Done |
| Task categories and tags | Each company has its own task categories (12 starter ones) that admins add, rename, reorder and delete, and its own tags, which anyone in the company can add and admins can rename or delete | Done |
| Locations | Each project's locations, with a status (Considering, Confirmed, Not using; Not using ones are hidden unless you ask, and aren't offered for tasks), a description, an address (the Map column, the panel and the task panel open it in the device's own maps app: Apple Maps on iPhone, iPad and Mac, the default maps app on Android, Google Maps in the browser elsewhere; `src/lib/maps.ts`) an on-site contact name, email and phone, and parking and the nearest hospital for call sheets. Anyone on the project adds and edits them; whoever added one or an admin deletes it. A task can be assigned to a location | Done |
| Scenes and shot lists | Each project's scenes on its Scenes page, in script order (drag to reorder): number, set, INT/EXT, day or night, pages in eighths, synopsis, characters, elements, other needs, location and status (Not scheduled, Scheduled, Shot). Each scene has a shot list in its form: shots in shooting order with size, angle, movement, lens, equipment, estimated minutes and notes, ticked Done on set with one tap. Anyone on the project adds, edits and reorders them; whoever added a scene, or an admin, deletes it (with its shots). See [Scenes](#scenes-and-shot-lists) below | Done |
| Elements | Each project's breakdown elements on its Elements page: props, wardrobe, vehicles, animals, effects and the rest, each stored once and linked to the scenes that use it (edited from the scene too), with a category (12 starter ones per company, admins manage them), status (Needed, Sourced, Ready), owner, quantity, description, notes, and optionally the one character it belongs to and the one location it stays at. Call sheets list the day's elements. See [Elements](#elements) below | Done |
| Shoot days and call sheets | Each project's shoot days on its Shoot days page: date, title, a note under the title, one or more locations in order, crew call, shooting call, lunch, wrap, weather (looked up from the main location's address), sunrise and sunset, notes, an ordered schedule of scenes, meal breaks, company moves and notes, and who is called (each person's call time; cast with character, pickup and makeup). Each day's call sheet is built from all that, sent as a new version (by email from your own app, or copied), and confirmed by each person; it prints cleanly. See [Shoot days](#shoot-days-and-call-sheets) below | Done |
| Scene notes | Any number of notes on a scene, in their own Notes section of the scene form (apart from Details and the Shot list, so those can be folded away). Like task notes: anyone on the project adds them, the author edits their own, and the author or an admin deletes one | Done |
| Project notes | The Project notes page lists every note on a project, newest first: task notes, scene notes, shot notes, the note under a shoot day's title, shoot day call sheet notes, notes in a day's schedule and notes on people's calls. Each links back to where it was taken (opening that item's form), where it's edited, and shows who wrote it: notes kept in a field (shot, shoot day, schedule, call) record who last set or changed them and when (`note_by`, `note_at`, or `title_note_by`, `title_note_at` for the note under a day's title, stamped by a database trigger). Separate from the journal | Done |
| Journal | The Journal page: a free, dated log with formatted text (TipTap editor), tags from the company's tag list, and @ mentions of scenes, shoot days, locations, tasks, characters, elements and people. Entries are **private** (only the author, or shared with chosen people from the team) or **public** (the team and company admins). See [Journal](#journal) below | Done |
| Budget | Phase 1 of budgeting: a company switch and a project switch (both needed), access levels, templates (Feature, Indie A to O, Commercial AICP, Blank), the top sheet, a budget tree (Simple and Detailed), versions (copy, lock, baseline, status), globals, markups, sections, quick actuals and CSV import/export. See [Budget](#budget) below | Done (phase 1) |
| Spending | Phase 2 of budgeting, part 1: expenses coded to budget accounts (Submitted, Approved, Paid, Rejected), approvals with alerts, Submitters adding their own from a phone, and the company's vendors. Approved and paid expenses add to each account's Actual. Part 2: the company Vendors page, budget lines that pay a vendor, and purchase orders whose open amount shows as Committed (with Remaining) on the budget. Part 3: petty cash floats (cash given to one person, top-ups and returns, receipts as expenses on the float, On hand). Part 4: the cost report on the Budget page (budget vs actual + committed + estimate to complete, projected over/under). See [Spending](#spending) below | Done (phase 2, parts 1 to 4) |

### Tasks

- **Where:** a project's Tasks page (`/projects/:id/tasks`). A inman-grid tree shows each task
  with its category, status, priority, person assigned, due date and time, tags and
  sub-task progress. Quick filter, column filters and expand/collapse are in the grid.
- **Who:** everyone on the project, plus admins of its company.
- **Views:** a "Show" menu switches between the sub-task tree, a calendar, an Overdue
  list (only tasks that aren't done and are past their due time, oldest first, with the
  count in the menu), flat lists grouped by person, category, location, status,
  priority or due date (more columns can be dragged into the grouping bar), and My
  tasks (only tasks assigned to you, soonest due first; tasks added there are assigned
  to you). Switching views closes the open task form. The choice is remembered on the
  device.
- **Calendar** (`src/components/TaskCalendar.tsx`): a month of tasks by due date, in
  order of the day. Click a day to list its tasks below the month (phones show a count
  per day instead of names); click a task to open its panel (choosing another day closes it, unless the task is due that day). Tasks added while the
  calendar shows are due on the chosen day. On a computer, drag a task to another day
  to move its due date (saved at once, like a table cell). Tasks without a due date are
  counted under the month.
- **Gantt chart** (`src/components/TaskGantt.tsx`): the Calendar view's Month / Gantt
  chart switch (remembered on the device, `mp-calendar-mode`). Months and days run
  across the top and task names down the left, in sub-task tree order (sub-tasks
  indented, foldable). Each task's row has a bar from its start to its due date (its
  name inside), or a diamond on its one day; done tasks are grey and overdue ones red,
  and a line marks today. It scrolls sideways and opens at today. Names stay in view
  from `sm:` up; on phones they scroll with the chart like table columns, and each
  marker carries its name. Click a task to open its form, click a day to add tasks on
  it, and on a computer drag a bar to move the task by whole days (saved at once).
- **Editing in the grid:** every task field. Person, category, status, priority, time
  and "Sub-task of" cells look like dropdowns and open their list with one click.
  Double-click the task name, due date, description or tags to type a change (tags are
  comma-separated, and new names become company tags).
- **The task panel** (select a task; changes wait for Save): title, description, status, priority, person
  assigned, due date with a time of day
  (Any time, Morning, Afternoon, Evening) or an exact time, category, tags, notes,
  the list of sub-tasks (tick to mark done, click to open), adding a sub-task, moving
  the task under another one, and deleting it with its sub-tasks.
- **Overdue:** a task that isn't done turns red once its due time passes (noon for
  Morning, 5 PM for Afternoon, midnight for Evening or no time).
- **Notes:** any number per task, oldest first, signed with the author and time.
  Only the author edits a note; the author or a company admin deletes it.
- **Tags:** start typing in the panel's tag box to pick an existing company tag, or
  press Enter on a new name to create it.

### Scenes and shot lists

- **Where:** a project's Scenes page (`/projects/:id/scenes`, `src/pages/project/ProjectScenes.tsx`).
  Scenes are typed in for now; script import can fill them in later. They are the shared
  piece that shoot days and call sheets will be built from.
- **Scenes table:** every field is editable in place (I/E, D/N, location and status are
  dropdowns). Pages are typed as whole pages and eighths (`1 3/8`, `3/8`, `2`) and stored
  as eighths (`scenes.pages_eighths`; `pagesLabel`/`parsePages` in `src/lib/format.ts`).
  Drag the handle at the left of a row to change the order (inman-grid `rowReorder`,
  saved with `PUT /projects/{id}/scene-order`; paused while a sort or filter is on).
  Shots done and total shot time come from the shot list.
- **Scene form** (select a scene; changes wait for **Save scene**): the same fields, then
  the **Shot list**.
- **Shot list:** a grid of the scene's shots in shooting order (drag to reorder, `PUT
  /scenes/{id}/shot-order`). Size, angle and movement are pick-lists (`SHOT_SIZES`,
  `SHOT_ANGLES`, `SHOT_MOVEMENTS`), stored as text so a company can add its own later.
  The Done box ticks a shot done with one tap (saved at once). Select a shot to edit it
  in its form under the grid (**Save shot**).
- **Rules:** a scene number is unique in its project (any case); a location must be on
  the same project; a shot stays in its scene and takes its project. New scenes and
  shots go to the end of their list. Migration `20261125000000_scenes_shots.sql`.

### Characters

- **Where:** a project's Characters page (`/projects/:id/characters`,
  `src/pages/project/ProjectCharacters.tsx`).
- **Fields:** basics (name, cast number, type: lead / supporting / day player /
  background, age range, gender, description, traits and arc), casting (status: open /
  auditioning / offered / cast; actor, stand-in and stunt double picked from the
  project's team), look and continuity (continuity; their wardrobe, hair and makeup and
  props are elements that belong to them, listed here and in the table's Elements column).
  No photos. Every field is editable in the table and in the form (**Save character**).
- **Scenes:** one link (`scene_characters`) that both pages edit: the character form's
  Scenes section and the scene form's Characters picker. Each link has a look note
  (how they look in that scene). `scenes.characters` (text) is kept in step with the
  links by the database, so call sheets keep reading it; writing names there (the
  Scenes table's Characters cell) links those characters and adds any new ones.
- **Notes and History:** character notes (same rules as scene notes) show on Project
  notes; admins see the character's History.
- **Who plays whom** is stored once, as each character's actor. Three places show and
  change that same link: the Characters page (Actor), a shoot day's calls (Characters,
  pick one or more) and the Team page (Plays, pick one or more). Picking a character
  that someone else plays moves it to this person (`setCharactersPlayed` in
  `src/lib/casting.ts`). In tables it's a `pickMany` column (InmanGrid's dropdown of
  tick boxes, `src/components/PickManyMenu.tsx`); in forms, `TagPicker`.
- **Call sheets:** each person's line shows the characters they play (e.g.
  "Ellie (#1)"). `shoot_day_calls.character_name` is an older typed-in name, shown only
  if nobody linked them yet; migration `20261126040000` linked the existing ones, and
  picking characters on the call clears it.
- **Rules:** names are unique per project (any case) and have no commas; cast numbers
  are unique per project. The actor, stand-in and double must be on the team; taking
  someone off the team clears them. Picking an actor marks the character cast.
  Migration `20261126020000_characters.sql`.

### Elements

- **Where:** a project's Elements page (`/projects/:id/elements`,
  `src/pages/project/ProjectElements.tsx`); admins also manage the company's element
  categories there (12 starter ones: Props, Wardrobe, Hair & makeup, Set dressing,
  Vehicles, Animals, SFX, VFX, Stunts, Extras, Sound/music, Special equipment).
- **Fields:** name, category, status (needed / sourced / ready), quantity, owner (from the
  team), character (one, optional), location (one, optional), description, notes. Every
  field is editable in the table and in the form (**Save element**).
- **Scenes:** one link (`scene_elements`) that both pages edit: the element's Scenes
  (table `pickMany` column and form section, with a note per scene) and the scene's
  Elements (table `pickMany` column, and the scene form's picker, which can add a new
  element by name). A scene's `needs` is now **Other needs**, a free note for anything
  that isn't an element.
- **Characters:** an element's character is stored on the element only; the Characters
  page lists each character's elements (read-only, linked). The old Wardrobe, Hair and
  makeup and Props text on characters became elements of that character (in all their
  scenes) and those columns were dropped (migration `20261126050000_elements.sql`).
- **Call sheets:** the project's sheet, personal links and the shared link list the
  elements of the day's scenes by category (`shoot_day_elements_json`; the project page
  calls `call_sheet_elements`), with each scene row naming its elements. On a personal
  link the reader's own character's elements come first, marked Yours.
- **Rules:** the category must be the company's, and the owner, character and location
  the project's; taking the owner off the team clears it; deleting a category, character
  or location keeps the element. Whoever added an element, or an admin, deletes it.
  Built to be filled in later by the AI script import.

### Dietary needs and team member notes

- **Dietary needs** are per project, on each person's line on the Team page
  (`project_members.dietary`, `dietary_allergy`), set by company admins or the person
  themselves (`set_dietary`). The project's call sheet has a Dietary needs box for
  catering (allergies first, in red); a personal link shows only that person's own;
  the public shared link never shows them.
- **Team member notes** (`team_notes`): dated notes about a person on a project, each with
  a type from the company's list (`team_note_types`, managed by admins in the Team
  page's Team note types section; seven starter types). Only company admins and the
  person a note is about can see them; they show on Project notes for those people.
  Migration `20261126030000_team_notes.sql`.

### Shoot days and call sheets

- **Where:** a project's Shoot days page (`/projects/:id/shoot-days`,
  `src/pages/project/ProjectShootDays.tsx`) and each day's call sheet
  (`/projects/:id/shoot-days/:dayId`, `src/pages/project/CallSheetPage.tsx`).
- **Days table:** one row per date, numbered by date ("Day 1 of 12"). Date, title,
  the title note, locations (a dropdown of tick boxes; newly ticked ones go at the end) and the four
  times are editable in place; scenes, pages, sent version and
  confirmations are read from the day. Add a day by picking its date.
- **Day form** (select a day; under the table) has three parts:
  - **Details** (held until **Save day**): date, title, the title note across the full width under them,
    locations, crew call, shooting
    call, lunch, estimated wrap, weather, sunrise, sunset and notes for the call sheet. **Locations** is an
    ordered list (add from a dropdown, move up, take off); the first is the main one,
    where the crew call is and whose address the weather uses. **Look up weather,
    sunrise and sunset** asks Open-Meteo (free, no key) for the main location's address, for
    dates up to about 16 days ahead, and fills the form (Save day stores it).
  - **Schedule:** the day's run in order (drag to reorder, `PUT /shoot-days/{id}/item-order`):
    scenes from the Scenes page, meal breaks, company moves and notes, each with an
    optional time. A scene can be on a day once; putting it on a day marks it Scheduled.
    If that scene has a location the day doesn't already list, the location is added
    at the end (the first stays the main one). Giving a scene that's already on a day
    a location adds it the same way. Taking a location off the day leaves it off.
  - **Who's called:** people on the project's team. Call, pickup, makeup, character and
    note are edited in place or in the call's form. A blank call means the crew call; a
    character makes someone cast. **Call everyone** adds the whole team.
- **Call sheet:** header (project, day N of M, date, the day's title, and the note under that title), times, each of the day's
  locations in order (numbered when there's more than one) with address (opens maps),
  parking and on-site contact, the nearest hospital of each (one line per distinct
  hospital, saying which locations it's near), weather, key contacts
  (producer, director, ADs, location manager and others found by role), scenes with
  their location, breaks and page total, each scene's cast in cast-number order (1, then 3, then 11), the Cast list in that same order, crew grouped by department, notes, and
  the next day's advance schedule (that day's locations, and each scene with its
  location). On the project's own sheet a location name links to the Locations page;
  personal and shared links stay plain text. People called see their own call at the top and **Confirm I got it**; opening
  the sheet marks it viewed. The sheet itself is one designed, read-only component
  (`src/components/CallSheetDocument.tsx`, styles under `.cs` in `src/styles.css`):
  a green header band with the day's title, the note under it and the crew call, the reader's own call, time tiles, location,
  weather, hospital and key-contact cards, then schedule, cast in cast-number order, crew, notes and the next
  day. **Print or save as PDF** lays the same design out on US Letter paper (light
  colors always; the printer's own "your call" box is left out). Each project picks its
  printed layout (`projects.call_sheet_layout`: `modern`, `one_page` or `both`, on its
  details): the one-page sheet (`src/components/CallSheetOnePage.tsx`, styles under
  `.cs1`) is a compact, print-only US Letter page built from the same worked-out data.
  The printed modern layout uses the screen sheet's header band, times and cards, then the
  same tables at a larger size, over as many pages as needed (`CallSheetOnePage` with
  `variant="modern"`; a table's repeating header and footer rows keep each page's top and
  bottom space). Both printed sheets render through a portal straight under `<body>`
  (`.cs-print`); printing hides `#root`, sets `@page { margin: 0 }` (so the browser adds
  no header or footer) and shows the chosen sheet at exactly Letter width. The footer is
  fixed to the bottom of every page. The one-page sheet sits off screen so `PrintButtons` (`src/components/PrintButtons.tsx`) can measure it
  and shrink a long day to fit (CSS `zoom`, down to 60%); `html[data-print]` picks which
  layout goes to paper, and with both there's a print button for each. Safari's engine
  (every browser on an iPad or iPhone, and Safari on a Mac) pins a fixed footer to the
  screen rather than each page and won't split a table cell across pages, so there
  (`html[data-print-engine='webkit']`) the page keeps a 0.35in/0.4in margin, the sheet fills
  the paper's width, the modern layout's page frame is a plain block and the footer ends the
  sheet (the one-page sheet fills its page so its footer stays at the bottom).
  Netlify's free plan injects a "Powered by Netlify" badge (`#nl-badge-frame`, outside
  `#root`) on every page; a print rule in `styles.css` hides it, so it never reaches paper or
  a PDF (call sheets, top sheet, cost report, POs or any other printout).
- **Personal links:** everyone called has a private, unguessable link
  (`shoot_day_calls.link_token`, made by the database and never changed) to their own
  view-only page at `/sheet/{token}` (`src/pages/SheetLinkPage.tsx`). It needs no
  sign-in, sits outside the app (its own top bar with a link back to the site, Print
  and the theme switch), shows the sent sheet with their call at the top, and lets them
  confirm but change nothing else. It works only once the sheet is sent, stops working when the person
  is taken off the day. Opening it counts as viewed, and its **Confirm I got it** button
  confirms the sent version for that person (`confirm_call_sheet_link`, `POST /call-sheet-links/{token}/confirm`); that's the
  only thing the page can change. It shows names, roles, calls
  and phones but no emails. The data comes from `call_sheet_for_link(token)` (security
  definer, callable without signing in) through the public `GET /call-sheet-links/{token}`.
  The call sheet page's **Personal links** list opens, copies, emails (from the app, or mailto) or texts
  (sms:) each person their own link.
- **Shared link:** one private, unguessable link per day to a view-only page of the
  whole call sheet, for anyone (`shoot_days.share_token`), at `/call-sheet/{token}`
  (`src/pages/SharedSheetPage.tsx`, same design and Print as the personal page, no
  "your call" and no Confirm). It's off until someone on the project's crew turns it on in the
  call sheet page's **Shared link** section (`share_call_sheet`, `POST /shoot-days/{id}/share`),
  which also copies, emails or texts it, makes a new link (the old one stops working)
  or turns it off. It works only once the sheet is sent and always shows the latest
  version. No emails ever; phones (people's and the on-site contact's) only when
  **Show phone numbers** is ticked (`share_phones`). Both columns change only through
  `share_call_sheet` (trigger `keep_shoot_day_share`). Data: `call_sheet_for_share(token)`
  through the public `GET /shared-call-sheets/{token}`; opening it is logged as a view
  ("shared link") but doesn't count as anyone viewing or confirming.
- **Sending:** there's no mail server yet, so **Send version N** stamps the next version
  (`publish_call_sheet`), then **Email everyone** opens the sender's email app with
  everyone called in Bcc and the sheet as text (`src/lib/callSheet.ts`), or **Copy
  message** copies it. Each call shows Waiting, Viewed, Confirmed or "Confirmed an old
  version".
- **Rules:** a day's locations and scenes must be on the same project; only people on
  the project can be called, and leaving the project takes them off its days. Versions
  change only through `publish_call_sheet()`, and viewed/confirmed only through
  `mark_call_sheet()` for the signed-in person, so neither can be faked with a direct
  update. Migration `20261125010000_shoot_days.sql`.
- **Locations of a day:** `shoot_day_locations` (day, location, `sort_order`; one row
  per location per day) replaced `shoot_days.location_id` in migration
  `20261127000000_shoot_day_locations.sql`. The API returns them as `location_ids` on
  each day (in order) and takes `location_ids` to replace the list; the call sheet and
  both link functions return `locations` (an array, main first). A scene's location is
  added to that list when the scene is scheduled, or when crew change the scene's location,
  if the day doesn't already have it (`20261128000000_scene_location_crew_only.sql`: a
  cast member's change to a scene doesn't touch the days). Crew change them;
  everyone on the project sees them. Deleting a location takes it off its days; each
  change is logged on the day's History.
- **Cast and crew:** on each project a person is crew (a company admin, or a role
  outside the Cast department), cast (plays a character or has a Cast role; people
  with no roles count as cast) or both (`project_view_of`, `my_project_view`; the API
  returns it as `ProjectDetail.view`, and a personal link as `view`). Cast only see just
  their own call: the database returns only their own `shoot_day_calls` row, so the
  in-app call sheet and their personal link show "My call" (their call, their dietary
  needs, the schedule, location, weather and hospital; no key contacts, cast or crew
  lists; each scene they're in is highlighted, with their character marked in its cast). They read the Shoot days list but can't add, change or delete days,
  schedules or calls, send the sheet or share it (`is_project_crew` in the rules), and
  can't read `shoot_days.share_token` (column privileges, `hide_share_token()`; crew get
  it from `shoot_day_share_tokens`). Crew see the full sheet, which is the same for everyone: no "Your call" box or "You"
  markers (Confirm sits above it). People who are both get a
  **My call / Full sheet** switch (`src/components/SheetViewSwitch.tsx`), starting on My
  call and remembered on the device. Migration `20261126060000_call_sheet_cast_view.sql`.
  A column added to `shoot_days` later needs `select public.hide_share_token();` again.

### Pages added with the Material design

- **Breakdown sheets** (`/projects/:id/breakdown`, `ProjectBreakdown.tsx`): one scene's sheet on screen at a time (`?scene=`), from `readBreakdownData` in `BreakdownSheets.tsx`; it belongs to the Script page in the nav (`also`).
- **Shoot day page** (`/projects/:id/shoot-day/:dayId`, `ShootDayPage` in `ProjectShootDays.tsx`, `itemPath.shootDayPage`): the day's form parts on their own page; Edit day links go there. The call sheet stays at `/shoot-days/:dayId`.
- **Script reader** (`ScriptReader.tsx`): a chip bar (`barStart` from the page: drafts and compare), a scene list column, the paper and a sticky side column (`sideTop`, Suggestions, the scene's breakdown, `sideBottom`); columns follow the reader's own width (ResizeObserver). `ScriptCompare.tsx` draws the redline of two drafts (word-level LCS) in place of the paper.
- **Budget pages**: the version chip and Version actions sit in the page heading (portal into `PageHead.actionsSlot`); the version's form opens only from the chip's menu. The cost report adds KPI tiles and per-section bars from `costReport()`'s subtotal rows.

### Stripboard, phases and the map

- **Stripboard** (`ProjectStripboard.tsx`, Shoot area): every shoot day's scenes as coloured strips (INT/EXT and day/night colours, `StripLegend` in `DayVisuals.tsx`) under a banner per day, plus a Not scheduled pile (not omitted or shot). Drag a strip, or use its ⋮ menu (Move up/down, Move to Day N, Take off the schedule); it writes the same `shoot_day_items` as a day's Schedule (`GET /projects/{id}/shoot-day-items` loads them all at once). The Call sheet tab (`CallSheetLatest.tsx`) opens the next (or last) day's call sheet.
- **Project phases** (`project_phases`, audited) draw the Overview's phase timeline; **call reminders** feed the Up next card's confirmations (`OverviewTop.tsx`).
- **Location map**: `location_places` caches each location's address as latitude and longitude (looked up by the API from OpenStreetMap Nominatim, Open-Meteo as fallback, at most 4 per call; `GET /projects/{id}/location-places`); `LocationMap.tsx` draws the pins on a drawn map, no outside map tiles. Not audited (a cache).
- **Alert choices**: `profiles.alert_mutes` lists the alert groups a person turned off on Your profile; a trigger skips those alerts.
- Every database and API change made for the redesign is listed in `docs/changes-for-other-uis.md`.

### Journal

- **Page:** `/projects/:id/journal` (`src/pages/project/ProjectJournal.tsx`). A inman-grid table (Date, Title, Who sees it, Shared with, Written by, Tags, Mentions, Text) with **All / Mine / Shared with me / Everyone on the project** buttons, and the entry's form under it. The author gets the editable form (held until Save); anyone else gets a read-only view. The Overview shows the latest 5.
- **Who sees it:** the form offers *Only me* (private, no shares), *Me and people I choose* (private, shared with team members) and *Everyone on the project* (public). Going public removes the shares (database trigger). Shares can only be with project members and never with the author.
- **Text:** HTML from a TipTap editor (`src/components/JournalEditor.tsx`, loaded only when an author opens their entry): paragraphs, headings, bold, italic, underline, lists, quotes, links. It's shown by `JournalText.tsx`, which rebuilds the HTML element by element from an allow-list (never `innerHTML`).
- **Mentions:** `@` opens a list of the project's scenes, shoot days, locations, tasks, characters, elements and team (`useMentionables` in `src/lib/journal.ts`). A mention is stored only in the text, as `<span data-type="mention" data-id="<kind>:<id>" data-label="…">`, so nothing else has to be kept in step. The Mentions list, the Mentions column, and each item's **Journal** section (`src/components/ItemJournal.tsx`, on scene, shoot day, location, task, character, element and team member forms) read it from there; the API finds entries mentioning an item with a text search, filtered by the caller's own rules, so a private entry never shows up for anyone else. **Add journal entry** on an item links to `/journal?new=<kind>:<id>`, which starts an entry that mentions it. Mentions show today's names; one whose item is gone reads "(deleted)". Mentioning a person never shares an entry by itself; saving a private entry that newly mentions someone who can't see it asks whether to share it with them too (Michael's choice).
- **Tags:** the company's `task_tags`, linked through `journal_entry_tags`.
- **Audit:** entries, shares and tags are logged; anything on a private entry goes to `audit_private`.

### Budget

- **Switches:** `companies.budgeting_enabled` and `projects.budgeting_enabled` (both default off). `budget_on(pid)` needs both. Turning either off hides the budget and keeps it.
- **Who sees it:** `budget_level(pid)` is `manager` for company admins, else the person's row in `project_budget_access` (manager, viewer or submitter; references `project_members`). `can_read_budget` = manager or viewer; `can_edit_budget` = manager. Every budget table's RLS uses them, so people without access see no money at all. `GET /projects/{id}` returns `budget_level`; the Budget nav item shows only for managers and viewers.
- **Chart (shared by every version):** `budget_sections` (top sheet groups) → `budget_accounts`. A category has `section_id` and no parent; an account has `parent_id` (its category). Numbers are unique per project (trigger `check_budget_account` tidies them and says which number is taken). `quick_actual` on an account is phase 1's actual.
- **Versions:** `budgets` (status draft/bid/approved/revised, one `is_baseline` per project, `locked`, `currency`). Each has `budget_lines` (detail: amount × x × rate, or a global's value × x × rate; group: sum of its child lines; note: no money; optional `phase`), `budget_globals` (`manual` value or `shoot_days`, the count of the project's shoot days) and `budget_markups` (percent of `section_ids`, or of every section when empty). `check_budget_part` blocks changes to a locked version's parts. `copy_budget(src, name)` copies a version.
- **Templates:** `supabase/functions/api/budgetTemplates.ts`; `POST /projects/{id}/budget/start` builds sections, categories, accounts, the first version, globals and markups (only while the project has none).
- **Sums:** worked out in the browser (`src/lib/budgetMath.ts`); nothing is stored twice. CSV in and out: `src/lib/budgetCsv.ts` (reads this app's export or a lettered A-to-O sheet).
- **Table first (Michael, 2026-11-30):** the Budget detail table is where a budget is typed, so it differs from other tables on purpose: tapping a row only selects it; each row's **Details** button opens its form (with **Close** back to the row), and a **+** menu adds an account, line, group or note there and starts typing its name in the table (adding from a form still opens the new item's form). inman-grid lets tree parents that are rows of their own (categories, accounts) use `render` and `cellClass`.
- **Roles on lines:** `budget_lines.role_id` (a standard or company role; trigger `budget_role_check`). Who fills it is never stored: the page reads it from the project team's roles (Filled by). Migration `20261130020000_budget_line_roles.sql`. Deleting a category or account is refused by the database while it (or, for a category, any of its accounts) has lines in any version or an actual (`guard_budget_account_delete`; deleting the project still clears everything); the project budget returns each account's `line_count` across versions (`budget_line_counts`) so the page greys out Delete with the reason (migration `20261130040000`). Full screen (`full` in `BudgetTree.tsx`) puts the toolbar and grid in a fixed overlay sized to the visual viewport, with no Details buttons or forms; the + menu adds and deletes rows. In Simple, an account with several lines shows a "N lines ›" chip that switches to Detailed with it revealed. When more than one person holds the role, `budget_lines.person_id` (optional; FK to `project_members`, cleared when they leave the project) names who the line pays, picked in Filled by; blank means anyone in the role, and a pick who no longer holds the role is flagged, not removed (migration `20261130030000_budget_line_person.sql`).
- **Page:** `src/pages/project/ProjectBudget.tsx` with `src/components/budget/` (TopSheet, Tree, Setup: globals, markups, sections, access). Simple/Detailed is kept per device (`mp-budget-mode`), the chosen version per project (`mp-budget-version-<id>`).
- **Later phases** (see the planning doc): expenses and receipts, payments, fringes, department heads, PO/approvals, compare versions, print/PDF.
- Migration `20261130010000_budgeting.sql`.

### Spending

- **Tables:** `vendors` (per company: name, contact, phone and email tidied by `format_phone`/`check_email`, `w9_collected`; never a tax ID) and `expenses` (per project: `account_id` → `budget_accounts`, so a new version never orphans spending; `spent_on`, `description`, `amount` with tax included and negative for refunds, `tax`, `vendor_id` or `person_id` (never both), `method`, `status` submitted/approved/paid/rejected, `notes`, `submitted_by`, `reviewed_by`/`reviewed_at`).
- **Who does what (RLS):** read = `can_read_budget` or your own expense as a Submitter; add/change = `can_edit_budget` or your own as a Submitter; delete = manager, or your own while Submitted. Trigger `expense_rules` (security invoker, so it can tell a person saving from a profile claim) stops non-managers setting any status but Submitted or changing a reviewed expense, and stamps the reviewer. Vendors: read and add with any budget level anywhere in the company (`company_budget_level`), change and delete as a manager. Submitters pick accounts by name only (`expense_accounts(pid)`, security definer).
- **Into the budget:** `budget_spent(pid)` sums approved and paid expenses per account; `GET /projects/{id}/budget` returns each account's `spent` and `expense_count`, and `budgetMath` adds `spent` to `quick_actual`. An account with spent money can't be typed into in the table. `guard_budget_account_delete` also refuses accounts with expenses; `guard_vendor_delete` refuses vendors on expenses.
- **Budget lines:** an expense may also name a detail line in its account by `line_key` (migration `20261201030000_expense_lines.sql`). Each `budget_lines` row has a `line_key` that `copy_budget` keeps, so the tag follows copies of the line across versions; lines are never matched by name. `check_expense` requires the account and a detail line in it. `expense_lines(pid)` (definer, names only) gives the picks: the baseline (or newest) version's lines, plus any line an expense already names. `budget_line_spent(pid)` sums approved and paid expenses per key; `GET /budgets/{id}` returns each line's `spent`, shown as the line's Actual in Detailed (groups add up their lines). The account's Actual still counts every expense; its form says how much isn't on a line.
- **Alerts:** `expense_submitted` (to every manager with an account when a non-manager submits; removed once it's reviewed or deleted) and `expense_reviewed` (to the submitter when someone else approves, rejects or marks it paid). Mentions in `expenses.notes` alert `budget_readers` plus the submitter (source `expense`), and expense notes are in Project notes.
- **Page:** `src/pages/project/ProjectSpending.tsx` (`/projects/:id/spending`, nav item for any budget level; titled "My expenses" for Submitters). API `routes/spending.ts`. Migration `20261201020000_spending.sql`.
- **Vendors page** (migration `20261201050000_vendors_and_pos.sql`): `/companies/:id/vendors` (`src/pages/VendorsPage.tsx`, `src/components/budget/Vendors.tsx`), for anyone with budget access on one of the company's projects (`company_budget_level`, returned as `budget_level` by `GET /companies/{id}`). Vendors gained `supplies` and `address`. `budget_lines.vendor_id` names the vendor a detail line pays (never with `person_id`; `budget_line_vendor` checks the company and clears the other); `copy_budget` keeps it; Add expense from the line fills Paid to with it.
- **Purchase orders:** `purchase_orders` (per project: `number` set by trigger as the next in the project and never changed, shown PO-001; `vendor_id`, `account_id`, `line_key`, `amount`, `issued_on`, `status` draft (shown "Requested")/approved/closed/cancelled, `notes`, `created_by`, `approved_by`/`approved_at`). RLS like expenses: managers do everything; Submitters create and change their own drafts (`purchase_order_rules`); approval needs a vendor and an account. `expenses.po_id` (on delete restrict) links a bill to its PO. `purchase_order_billed(pid)` sums approved and paid expenses per PO; `budget_committed(pid)` gives each account and line key the open amount of approved POs (amount less billed, never below 0). `GET /projects/{id}/budget` returns each account's `committed` and `po_count`, `GET /budgets/{id}` each line's `committed`; BudgetTree and the top sheet show Committed and Remaining (estimate less actual and committed) once any PO exists. UI `src/components/budget/PurchaseOrders.tsx` (Spending page, `?po=<id>` opens one; `itemPath.purchaseOrder`). Mentions in PO notes alert budget readers (source `purchase_order`).
- **Petty cash:** `petty_cash_floats` (per project: `number` shown PC-01, `holder_id` who must have budget access (`petty_cash_float_rules`, via `person_budget_level`), `purpose`, `status` open/closed, `notes`, `closed_at`) and `petty_cash_moves` (`kind` given/returned, `amount` > 0, `moved_on`, `description`). `expenses.float_id` (on delete restrict) puts a receipt on a float; `check_expense_float` sets `method` to petty_cash and refuses a closed float, `expense_float_rules` lets only managers or the holder (`holds_float`) use one. On hand = given − returned − receipts (not rejected), from `float_on_hand`/`petty_cash_totals(pid)`; a float closes only at zero, and a closed float takes no receipts or cash. Managers do everything; viewers read; the holder reads their floats, their moves and every receipt on them (an extra `expenses_select` branch). `budget_people(pid)` lists who has budget access (managers only) for the holder picker. API `POST /projects/{id}/petty-cash`, `PATCH`/`DELETE /petty-cash/{id}`, `POST /petty-cash/{id}/moves`, `PATCH`/`DELETE /petty-cash-moves/{id}`; `GET /projects/{id}/spending` returns `floats` (with totals and moves) and `budget_people`. UI `src/components/budget/PettyCash.tsx` (`?float=<id>` opens one; `itemPath.pettyCash`; `itemPath.newExpense({ float })` starts a receipt). Mentions in float notes alert budget readers and the holder (source `petty_cash`).
- **Cost report** (migration `20261202000000_cost_report.sql`): a section on the Budget page (`src/components/budget/CostReport.tsx`, maths in `src/lib/costReport.ts`). Per category and account: Budget (the baseline version's estimate, loaded with `GET /budgets/{id}` when another version is showing; the shown version if there's no baseline), Actual and Committed (as in the budget), To complete, Projected = Actual + Committed + To complete, Over/under = Budget − Projected, % used. The only stored figure is `budget_accounts.to_complete` (≥ 0, null = automatic: budget less actual and committed, at least 0), typed by managers in the report or the account's form; it's on the account, not a version, like `quick_actual`. A category with accounts adds them up (only a category with no accounts takes its own). Markups project as their percent of the projected sections. The table lists accounts and markups grouped by section and category (inman groups with sum aggregates; drag headers to regroup), with column filters and a Total row; print (CostReportDocument) is landscape, leads with the grand total, and leaves off accounts with nothing budgeted or spent; full screen key `mp-cost-report-full`.
- **Money in** (migration `20261203000000_money_in.sql`, budgeting phase 3): its own project page `/projects/:id/money-in` (`src/pages/project/ProjectMoneyIn.tsx`, maths in `src/lib/moneyIn.ts`, chart `src/components/budget/CashChart.tsx`), in the nav for budget managers and viewers (`showBudget`). `funding_sources` (per project: `kind` investor/loan/grant/sponsor/tax_credit/presale/crowdfunding/own_money/other, `name`, `status` in_talks/pledged/signed/declined, `pledged`, contact name/email/phone through `check_email`/`format_phone`, `notes` = terms, with mentions alerting `budget_managers` only, source `funding`) and `funding_payments` (`amount` > 0, `expected_on`, `received_on`: received when set, `description`). Funding is tighter than the budget (Michael, 2026-12-02): RLS lets only managers (`can_edit_budget`) read or write either table; viewers get `money_in_flow(pid)` (security definer, `can_read_budget`), which returns money in and out by date and kind and never names a source: received, expected (unreceived payments of pledged/signed sources), unscheduled (pledged less every payment, no date), paid (paid expenses not on a float), float_given/float_returned (petty cash moves), earlier (`quick_actual`), bills (approved, unpaid, not on a float), committed (`budget_committed`). Cash on hand = received − paid − earlier − (given − returned); free = on hand − bills − committed; `cashWeeks` buckets by Monday, overdue expected money counts this week, bills and committed are due this week, and undated money in is a last row. A source with received payments can't be deleted (`guard_funding_source_delete`). API `GET /projects/{id}/money-in` (sources only for managers), `POST /projects/{id}/funding-sources`, `PATCH`/`DELETE /funding-sources/{id}`, `POST /funding-sources/{id}/payments`, `PATCH`/`DELETE /funding-payments/{id}`. Links `itemPath.funding` (`?source=<id>`). **All payments** (`AllPayments`, stateId `project.money.payments`, full screen `mp-allpayments-full`) flattens every source's payments into one table with a derived When column (Received, Overdue, Next 30 days, Later, No date, Not counted) and shares `savePaymentCell` with a source's Payments table; its Add picks the source with `PickManyMenu`. Not built yet: recoupment order, loan repayments, commercial client invoices.

### Script import

- **Optional, twice:** `companies.script_enabled` then `projects.script_enabled` (both off by default, set by company admins). `script_on(project)` needs both; off hides the Script page but keeps every row. The nav entry shows for admins and crew only (`showScript` in `ProjectLayout.tsx`).
- **Who:** `can_read_script` = on and (company admin or project crew); `can_import_script` = on and company admin. Cast never read it.
- **The file never leaves the device:** `src/lib/script/` parses it in the browser (Final Draft XML, Fountain, Word .docx unzipped with `DecompressionStream`, PDF text with `pdfjs-dist` loaded only when needed, plain text classified by indent) into lines with a kind (heading, action, character, dialogue, parenthetical, transition…), page and `page_y`. PDFs keep their pages and margin scene numbers; other formats are laid out at 55 lines a page (`layOutPages`) for eighths. Tests: `npm run test:script` against `tests/fixtures/scripts/` (made by `tests/fixtures/make-scripts.ts`).
- **Tables:** `script_versions` (a draft: label, format, file name, pages, `import_step` scenes → characters → done, `is_current`) and `script_lines` (seq, kind, text, page, `page_y`, `scene_number`, `scene_id`, `character_id`). Only headings link to scenes and only cues to characters (trigger).
- **Import wizard** (`src/components/script/ScriptImport.tsx`): Upload posts the lines (`POST /projects/{id}/script-versions`); Check scenes (`POST /script-versions/{id}/scenes`) matches scenes by number or adds them; Confirm characters (`POST /script-versions/{id}/characters`) matches or adds characters, links cues and adds `scene_characters`, then `make_script_current`. The step is stored, so the wizard resumes.
- **Reader** (`ScriptReader.tsx`, `ScriptText.tsx`): scene list, the script, and the current scene's breakdown (a side card from 1180px, a bar pinned to the bottom below that). Read only.
- **Highlights** (`script_tags`, migration `20261203030000_script_tags.sql`): words in a draft (start/end line and offset, the quote) marked as a character, location or element, in the scene they're in. A before-insert trigger links the item to the scene through the existing links (`scene_characters`, `scene_elements`, `scenes.location_id`) and records `made_link`; removing the last highlight that made a link removes it (another highlight of the same item in the scene takes the link over); deleting a draft keeps every link. Highlights can't be edited, only removed and made again. Admins and crew highlight (`can_read_script`); the UI only offers it from 640px up (phones read). Client: `src/lib/script/tags.ts` (segments per line, word snapping, other mentions; tested in `test:script`), `ScriptTagger.tsx` (the card: kind, pick or add, info, remove) and `ScriptReader.tsx` (selection to line offsets, the Show key, the breakdown card).
- **New drafts** (`src/lib/script/carry.ts`, tested in `test:script`): when a draft finishes importing, `ProjectScript` carries the previous draft's highlights over with `carryHighlights` (same words, whole words, in the same scene, the same occurrence; same case first) and posts them per item; it reports the ones it couldn't place. Migration `20261203040000_script_tags_drafts.sql` makes a carried highlight take over `made_link` from the old draft's highlight of the same item in the scene, and only highlights in the same draft keep a link alive when one is removed, so the draft that's showing owns the links. `draftChanges` compares two drafts scene by scene (added, cut, changed text); `ScriptChanges.tsx` shows it under Drafts.
- **Breakdown sheets** (`src/components/BreakdownSheets.tsx`): `BreakdownPrintButton` prints one Letter page per scene (details, location, shoot days, cast with look notes, elements by category with scene notes, other needs, synopsis, notes space) through a portal off screen, like a purchase order (`html[data-print='breakdown']`). It reads the project's data when shown and again after any change (one shared read per project, cleared on `DATA_CHANGED`), so a tap prints at once (iPads only print straight from a tap). On the Scenes page (all, and in a scene's form) and the Script page (Breakdown progress, and the breakdown card). Category colors only while script import is on. The print action is a link-style button, like every Print or save as PDF action. The breakdown card's notes can pop out into a window floating over the script (`FloatingWindow` in `src/components/script/FloatingNotes.tsx`): dragged by its bar and resized from its bottom right corner with pointer events (touch-action none, so a finger drags on an iPad), kept on screen, its place, size and whether it's out kept per device (`mp-script-notes-pos`, `mp-script-notes-size`, `mp-script-notes-out`), and it follows the scene you're reading. Character, element and location forms have **In the script** (`ScriptAppearances.tsx`): the current draft's highlights of that item by scene with page and a snippet, each a link to `itemPath.scriptLine` (`/script?line=<id>`), which opens the Script section, scrolls to the line and flashes it. On iPad and computer the highlight card (`Popover floating`) is the same `FloatingWindow` (store 'card': `mp-script-card-pos`/`-size`), opening beside the tapped words until moved; its **📌 Pin** forgets the place and size and shows the card anchored under the words again (`mp-script-card-pinned`), and **Unpin ↗** floats it again. A linked character's name above their lines (`ScriptText cueCards`, `data-cue`) opens a character card (`CueInfo`) instead of linking away. Tapping a character's highlight edits that scene's look note (`api.setLookNote`, the same field as the Characters page).
- **Department passes** (`script_passes`, migration `20261203050000_script_passes.sql`): one row per scene a department has checked; the department is `kind` (character = Cast, location) or `element` with an element `category_id` (cascade). Unique per scene and department; project set from the scene by trigger; RLS select/insert/delete through `can_read_script`; audited ("Props pass: scene 5"). API `GET /projects/{id}/script-passes`, `POST /script-passes`, `DELETE /script-passes/{id}`. Client `src/lib/script/passes.ts` (departments keyed like the Show key groups); `ScriptReader` has the Department pass picker (kept per device, `mp-script-pass`: shows only that group's highlights, ticks in the scene list, Mark checked and Next to check in the breakdown card); `ScriptProgress` lists started passes. Importing a new draft clears the passes of scenes it changed.
- **Colors:** characters red and locations teal (`src/lib/script/colors.ts`); `element_categories.color` starts at the standard breakdown color for its name (`standard_element_color`), and admins pick from `HIGHLIGHT_COLORS` in the categories table or form. Each color is used once per company (partial unique index, migration `20261203060000_category_colors_unique.sql`; gray `#64748b` = no color of its own, shareable): a new category gets its standard color if free, else the first free one in `highlight_palette()`, else gray; changing to a taken color is refused with the other category's name. The Color column and swatches only show while script import is on for the company and project; Script page ticks (passes, breakdown status) are for iPads and computers, phones read.
- **Progress and sets:** above the reader, `ScriptProgress.tsx` counts the script's scenes broken down and lists loose ends (no location, no characters, sets with no location, uncategorised elements; scene numbers jump to the heading), and `ScriptSets.tsx` groups the script's scenes by `set_name` with the location they share: picking one sets `location_id` on every scene of the set (plain scene PATCHes, no new table), and "+ Add … as a new location" creates it from the set's place name first.
- **Breakdown status:** `scenes.breakdown` (not_started, in_progress, done = "Broken down"); the first highlight in a scene moves it to in_progress. On the Scenes table and form and the reader's breakdown card.
- **Revisions** (migration `20261204000000_script_revisions.sql`, `src/lib/script/revisions.ts`, tested in `test:script`): `scene_status` has `omitted`: the Check scenes step works out (`omittedScenes`) which scenes the draft showing now has (and ones already omitted) that the new draft doesn't, and `POST /script-versions/{id}/scenes` takes them as `omit` with a sort order just after the kept scene before them; a matched omitted scene comes back (Scheduled if on a shoot day). The reader shows "N OMITTED" before the next heading (`ScriptText omittedBefore`) and in the scene list; omitted scenes are left out of scene and page totals, shoot day pickers and Print all scenes. `script_versions.color` is the revision color (White, Blue, Pink, Yellow, Green, Goldenrod, Buff, Salmon, Cherry; `REVISION_COLORS`), defaulted to the next after the showing draft's, changeable under Drafts. `script_lines.revised` is set at upload by `revisedLines` (a multiset of kind + words against the showing draft's lines, ignoring spacing and case) and shown as an asterisk in the right margin (`ScriptText revisions`).
- **Keyboard and Undo** (`ScriptReader`, `TagPicker`; computers only, `useKeyboard` = `pointer: fine`; ignored while typing, `typing()`): C/L/E pick the kind, Enter picks the exact match or adds, Esc backs out or closes, Ctrl/⌘ Z undoes, ] [ or J K move between scenes, N adds a note, ? lists them. Undo is a per-visit stack of highlights added (deleted again) or removed (made again with the same span and item); a new item made by a highlight stays.
- **Audit:** `script_versions` and `script_tags` are audited; `script_lines` is not (thousands of rows written once per import; the version's audit row stands for them), the second exception after `alerts`.

### Alerts

- **Bell:** `AlertBell` in the header (every page) links to `/alerts` (`src/pages/AlertsPage.tsx`) with the unread count; it refreshes on page changes, after any save, when the app comes back into view and once a minute.
- **Table `alerts`** (migration `20261129010000_alerts.sql`): one row per person per thing (`kind`, `item_id`, `project_id`, `actor_id`, `read_at`). The database makes them: sharing a journal entry with someone who has an account alerts them (`kind = journal_shared`); unsharing, making the entry only the author's again, or deleting it removes the alert, and making it public keeps it. Assigning a task to someone else who has an account alerts them (`kind = task_assigned`, migration `20261130000000_task_alerts.sql`); reassigning moves the alert to the new person, and unassigning or deleting the task removes it. People see only their own alerts and can change only `read_at`.
- **API:** `GET /alerts` (`?unread=true&offset=&limit=`, returns `{ alerts, total }`; the page shows 5 at a time with **Show more**, and opens on Unread when there are any), `GET /alerts/count` (`{ unread, total }`), `PATCH /alerts/{id}` (`{ read }`), `POST /alerts/read-all`. Alerts whose item the person can no longer read are left out.
- **Not in the activity log:** an alert is only a copy of something that is (the share) plus a personal read mark, so it's the one table without the audit trigger.
- New kinds of alert add a `kind` (in the table's check and the API's `Alert` schema), a trigger that makes them, and a sentence and link in `AlertsPage`.
- **Budget alerts** (`kind = budget_warning | budget_over | budget_projected`, migration `20261203010000_budget_alerts.sql`, Michael's plan 2026-12-03): budget managers (`budget_managers(pid)`: company admins and Managers, with an account) get one alert per account per level, `item_id` = the account. Levels are on `projects`: `budget_alert_warn` (default 80, null = off), `budget_alert_over` (default 100), `budget_alert_projected` (default on); managers change them with `set_budget_alerts(pid, warn, over, projected)` (`PUT /projects/{id}/budget/alerts`; `GET /projects/{id}/budget` returns them as `alerts`). `budget_figures(pid)` works out each leaf account (accounts, and categories with no accounts) the cost report's way in SQL: budget from the baseline version (newest version when none is the baseline; lines priced as in `budgetMath`), actual, committed, projected. `sync_budget_alerts(pid)` makes an alert while an account is at or past a level (actual + committed ≥ level % of budget; spending with no budget is over; projected > budget), removes it when it drops back below or the person stops being a manager, and leaves existing alerts (and their read marks) alone; a lower level reached together with a higher one is made already read. It runs from statement-level triggers (transition tables, one per event) on `expenses`, `purchase_orders`, `budget_lines`, `budget_globals`, `budget_accounts`, `budgets`, `shoot_days`, `project_budget_access`, plus row triggers on the project's settings, the company's budgeting switch and company admins. The API adds `budget: { budget, actual, committed, projected, warn, over }` (from `budget_alert_figures`) and the page links to `itemPath.costReport` (`/budget?report=<account>`, which opens the Cost report section and highlights the row). Client marks use `spendLevel` in `src/lib/costReport.ts` (same rule): % used in the cost report and Actual in the budget table amber at warn, red at over. Settings UI: `BudgetAlerts` in `BudgetSetup.tsx`.
- **Mentions** (`kind = mentioned`, migration `20261201000000_mention_alerts.sql`, Michael's choice 2026-12-01): mentioning a person with `@` in any note or journal entry alerts them, if they have an account and can read it. `sync_mention_alerts(note_id, source, target, project, old_text, new_text, allowed)` keeps one note's alerts in step with its text (new mentions alert, removed mentions and deleted notes take the alert away, your own mention never alerts you); `allowed` null means anyone on the project, else only those people (team notes: admins and the person; private journal entries: the people it's shared with). Each note table has a small trigger calling it; a note kept in a field uses `note_key_id('<table>.<field>:<row>')` as its id. `source`/`target_id` say what the alert opens (task, scene, character, element, shoot day, team note, journal entry); the API returns that as `open: { kind, id }`.

### Emails from the app

Michael's choice (2026-12-04): the app sends its own emails through one SMTP account, for now his Gmail (`smtp.gmail.com:465`, an app password; about 500 emails a day). Moving to a service such as Resend only means changing the secrets.

- **Settings** are Edge Function secrets, never in the repo: `SMTP_USER`, `SMTP_PASS` (on once both are set), optional `SMTP_HOST` (default `smtp.gmail.com`), `SMTP_PORT` (465; Supabase blocks outgoing 25 and 587), `MAIL_FROM` (default `SMTP_USER`; Gmail only sends from its own address), `MAIL_FROM_NAME` (default "Movie Production"), `APP_URL` (links in emails, default the Netlify site) and `ALERT_EMAIL_SECRET`. Locally, the same names in `.env.local`. Read by `mailConfigFrom` in `supabase/functions/api/mail.ts` (nodemailer), passed in as `ApiConfig.mail`.
- **`GET /email/status`** says whether the app can send. While it can't, every button falls back to the person's own email app (`mailto:`), as before; while it can, each place also keeps **Open in my email app** (`src/lib/email.ts`: `useEmailOn`, `sendFromApp`).
- **`POST /emails`** (`{ messages: [{ to, subject, text }] }`, at most 100 addresses): each message goes on its own, from "<sender> via Movie Production" with Reply-To the sender. Every address must be visible to the caller in the `people` view (people on a project with them, or their company's people for admins), so the app can't be used to email strangers. Returns `{ sent, failed: [{ to, error }] }`; the save status says "Sending…" / "Sent".
- **Company send-as name and reply-to** (Michael chose 2026-12-04, migration `20261204040000_company_email_sender.sql`): `companies.email_from_name` and `email_reply_to` (admins, in Edit company, under Emails). `POST /emails` takes `company_id` or `project_id`; with them set, mail comes from "<sender> via <email_from_name>" with Reply-To the company address. The sending address is always the app's account (Gmail rewrites any other From). Alert emails follow them too (migration `20261204050000_alert_email_reply_to.sql`, Michael 2026-12-04: "any email sent from the platform replies to the company's reply-to"): `alert_email_batch()` makes one entry per person per company with `from_name`, `reply_to`/`reply_name` (the company's address, else the single actor's email when one person caused them all, else none).
- **Where it's used:** **Send invite** (`InviteButtons`), sending a call sheet version emails each person called their own link (ticked by default) plus **Email everyone again** and each person's **Email it** (`personalEmails` in `src/lib/callSheet.ts`), and **Email summary** to the people assigned (`TaskSummaryBar`). The shared call sheet link still goes by `mailto:`/sms, since its recipients are outside the app.
- **Alert emails** (migration `20261204030000_alert_emails.sql`): `profiles.email_alerts` (on by default; only the person changes it, on their profile). Every 5 minutes pg_cron runs `send_alert_emails()`, which takes `alert_email_batch()` (each person's unread alerts not yet emailed, 2 minutes to 1 day old, one entry per person with a sentence per alert from `alert_email_text`, marking them `emailed_at`) and posts it with pg_net to `POST /internal/alert-emails` with header `X-Alert-Secret`. The API checks it against `ALERT_EMAIL_SECRET` and sends one email per person (`alertEmail` in routes/emails.ts). The URL and secret live in Supabase Vault (`alert_email_url`, `alert_email_secret`); until both are set the job does nothing. An alert made again (`created_at` after `emailed_at`) is emailed again; existing alerts were marked emailed when it went live.

### Mentions in notes

- **Every note box** is `NoteBox` (`src/components/NoteBox.tsx`, loading the TipTap `NoteEditor` on demand): plain text and lines, no formatting, and `@` with the same list and picker as the Journal (`useMentionSuggest` in `src/components/MentionSuggest.tsx`, shared with `JournalEditor`). `singleLine` for short notes (call notes, schedule details, per-scene element and look notes).
- **Stored as plain text** with each mention as a token, `@[Scene 3: Kitchen](scene:<id>)` (`src/lib/mentions.ts`): the name it was written with and the item. No extra columns or tables.
- **Shown** by `NoteText` (links under today's names, "(deleted)" when gone) on project pages, and by `gridNoteHtml` in table cells. Call sheets, the public call sheet links, print and the call sheet email use `notePlain` ("@Ben Ortiz").
- **Table cells** edit the plain words (`notePlain`) and `relinkMentions` restores the mentions on save: an `@Name` still there keeps its link, and `@` plus the exact name of one thing on the project becomes a new mention.
- **What can be mentioned** comes from `useNoteMentionables()` (one shared list per project, reloaded after changes when a box next starts a mention).
- **Mentioned in** (`src/components/ItemMentions.tsx`, Michael 2026-12-01): a collapsible section on every mentionable item's form (like History) listing the notes that mention it, from `GET /projects/{id}/mentions?item=kind:id` (the Project notes list filtered by token, so only notes the caller can read).
- A new note field uses `NoteBox`/`NoteText`/`gridNoteHtml`, and is added to `projectNotes` in routes/notes.ts (so Project notes and Mentioned in see it), and gets a trigger calling `sync_mention_alerts`.


### How people join

1. A company admin adds someone by email, on the company's People list or a project's
   Team page. If they already have an account they're added straight away.
2. If nobody has signed up with that email yet, the admin gives their name (and phone)
   and they're added anyway, as a profile with `has_account = false`. They can be put
   on projects, given roles and assigned tasks right away.
3. The admin sends an invite from the person's form: **Send invite** emails it from the
   app (see Emails from the app; **Email invite** opens the admin's own email app via
   `mailto:` when the app can't send), and **Copy invite** copies it to paste anywhere (`src/lib/invite.ts`,
   `src/components/InviteButtons.tsx`). The link opens sign-up with their name and
   email filled in (`?invite=1&email=…`).
4. When someone signs up with that email and confirms it, the waiting profile becomes
   theirs (`claim_pending_profile`, run by triggers on `auth.users`): its id changes to
   their account id, and every link to it (companies, projects, roles, tasks) follows,
   since those foreign keys are `on update cascade`. Profiles no longer reference
   `auth.users` directly; deleting an account deletes its profile by trigger.
5. Until then an admin can correct their email. Removing a waiting person from their
   last company deletes them. People can also sign up first and be added later.
   Database: migration `20261124040000_people_without_accounts.sql`
   (`add_company_person`, `add_project_person`).

### Activity log (audit trail)

Every add, change and delete on every table is recorded by the database itself, so
nothing is missed whichever way a change is made (the API, a database function, a
cascade, a personal call sheet link, or a fix made straight in the database). Migration
`20261126000000_audit_log.sql`.

- **Where:** `audit_log`, one row per change: when, who (`actor_id`, and their name at
  the time), `source` (app, link, system), the action, the kind of item (`table_name`),
  its id (`row_key`), a readable label kept after the item is gone, what it belongs to
  (`parent_table`/`parent_key`, e.g. a note's task), its company and project, the person
  it's about (`subject_user_id`), full `before`/`after` values and the `changed` fields.
  `tx` groups everything done in one save (e.g. a project and all it held).
- **How:** the trigger `"Audit change"` (function `audit_row()`) on every table. Its
  name sorts before Postgres's own foreign-key triggers, so a deleted item is logged
  before the things deleted with it. Saves that change nothing but `updated_at` aren't
  logged. **A new table needs the same trigger** and a branch in `audit_row()`.
- **Also logged:** sign-ins (a trigger on `auth.sessions`), and each opening of a call
  sheet: in the app (`log_call_sheet_view`, `POST /shoot-days/{id}/opened`) and through
  a personal link (`call_sheet_for_link`, which also logs as the link's person), and
  through the shared link (`call_sheet_for_share`, no person). Turning the shared link on
  or off, making a new one and showing phones are logged by `share_call_sheet`; the
  link codes themselves are never logged.
- **Who sees it:** company admins only (row-level security). Entries about a person
  that aren't tied to a company (profile changes, sign-ins) show to admins of any
  company that person is in. Nobody can add, change or delete entries directly.
- **Private journal entries** are logged in full, but their content goes to
  `audit_private`, which nobody can read through the API; the log shows only that one
  was added, changed or deleted.
- **Kept forever**, with no foreign keys, so a deleted project's log stays.
  `audit_cleanup()` lets admins remove entries for now (each use leaves its own entry,
  which is never removed). It's temporary: switch it off for good by making
  `audit_cleanup_enabled()` return false in a new migration.
- **Viewing:** `supabase/functions/api/routes/audit.ts` turns entries into readable
  changes (names for linked ids, even deleted ones). The app shows them on the company's
  Activity page (`/companies/:id/activity`), the project's Activity page, and a closed
  History section on task, scene, shoot day, location and person forms
  (`src/components/ActivityLog.tsx`, `ItemHistory.tsx`, `src/lib/activity.ts`). An open
  History reloads after every change the API accepts: `src/lib/api.ts` fires
  `DATA_CHANGED` on window after each successful non-GET call.

### Saving status

`call()` in `src/lib/api.ts` counts the saves and deletes in flight (`watchWork`), and
`src/components/SaveStatus.tsx` (mounted once in `App.tsx`) shows a non-blocking pill at
the bottom of the screen: "Saving…"/"Deleting…" once a change has run 250ms, then
"Saved"/"Deleted" (or "Couldn't save" in red) briefly. Every page gets it without code
of its own; don't add per-page spinners for saves. Reads (GET) don't show it.

### Help

- **Where:** `/help` and `/help/<section>/<page>`, public: it opens with or without signing in (`App.tsx` sends any `/help` path to `src/help/HelpApp.tsx`, loaded only when opened).
- **Content:** one Markdown file per page in `help/<section>/<page>.md`, with a header giving its `title`, `summary` and `order`. `src/help/content.ts` reads them at build time, splits each page at its `## ` headings into collapsible sections, and lists the sections in its `SECTIONS` order (a section shows once it has a page). A line that is only `{{big-picture}}` places a React block (`BLOCKS` in `HelpApp.tsx`).
- **Search:** in the browser, over every page and section (`searchHelp`); results link to the section, which opens even if it was closed.
- **Ways in:** the ? Help link in the app header (`src/components/HelpLink.tsx`, opens a new tab), Help in the footer, "See how Movie Production works" on sign-in, and "What is this?" on personal and shared call sheet links.
- **Screenshots:** a line that is only `{{shots <name>}}` shows `public/help/img/<name>-ipad.jpg` and `<name>-phone.jpg`, taken from mocked sample data (Movie #1) at 820x1000 and 390x844 by the screenshot harness kept with the project files (`tools/ui-mock/help-shots.mjs`).
- **Plan:** the full page list and phases are in the docs plan (Claude Doc). Phase 1: Getting started and How it all fits together. Phase 2: a page for every feature (Your company, Your project, Working in the app, Who can see and change what).

## Architecture

```
 ┌──────────────────────────┐      HTTPS + JSON       ┌───────────────────────────┐        ┌──────────────────────────┐
 │  Web app (React)         │  Authorization: Bearer  │  API layer (Hono)         │  user's │  Supabase                │
 │  src/                    │ ──────────────────────▶ │  supabase/functions/api   │  token  │  Postgres + Auth         │
 │  Tailwind, mobile-first  │                         │  OpenAPI 3.1 + Swagger UI │ ──────▶ │  row-level security      │
 │  inman-grid tables     │ ◀────────────────────── │  /docs  /openapi.json     │         │  migrations in supabase/ │
 └──────────────────────────┘                         └───────────────────────────┘         └──────────────────────────┘
          │  sign-in only (Supabase Auth)                                                              ▲
          └────────────────────────────────────────────────────────────────────────────────────────────┘
```

There are three layers, and each one can be run and tested by itself.

### 1. Web app (`src/`)

- A React single-page app built with Vite.
- It reads and writes **all data through the API** (`src/lib/api.ts`). It never
  queries the database directly.
- It uses Supabase Auth in the browser to sign people in, email a password-reset
  link, and keep their session. The session's access token is sent to the API with every request.
  A reset link signs them in and stops on a new-password screen (`SetPassword`) until they save one.
- Tables use Michael's [inman-grid](https://github.com/michaelinman28/inman-grid)
  library through a React wrapper (`src/components/InmanGrid.tsx`). Tasks use
  its tree mode for sub-tasks (`src/components/TaskTree.tsx`).
- **Full screen tables.** Every major table has Full screen and Refresh (a CLAUDE.md standard). Scenes,
  Characters, Elements, Shoot days, Locations, Team, Journal, Project notes, Activity, Spending's Petty cash, Money in's Funding sources (trash can and a Payments button per row in full screen), a source's Payments and All payments, a scene's Shot list and a shoot day's Schedule use
  `src/components/FullScreenTable.tsx` (`useTableFullScreen` + `<FullScreenTable>`; each keeps its mode under
  its own `mp-<table>-full` key). Its `add` option puts "+ Add …" in the toolbar before Refresh (full screen only; + alone on phones), which adds a row with defaults and `editNewRow` starts typing in it;
  Team's "+ Add to project" opens a searchable list (`PickManyMenu`) of company members not on the project, Petty cash's "+ Give float" one of people who can hold a float, and the Schedule's "+ Add to day" one of item kinds and unscheduled scenes; Activity and Project notes (read-only) have no Add. A sub-table inside a row's form (a scene's Shot list, a shoot day's Schedule, a funding source's Payments) opens from the parent's full screen with a row button (`subFullButton` + `openSubFull`); its `back` option shows "‹ Scenes" and leaving it returns the parent to full screen. Budget, Spending's expenses and POs, and Tasks build theirs by hand on
  the same pieces, adding Add and Delete in full screen.
- Full screen tables (Budget, Spending's expenses and POs, Tasks, and `FullScreenTable`) share `src/lib/fullScreen.ts`:
  `useFullScreen(key)` keeps the mode per browser tab, locks page scroll, leaves on Esc and
  follows the visual viewport (on-screen keyboard). The table's toolbar carries Refresh
  (wrapped in `refreshing()`) and the Full screen toggle; full screen has no forms, so rows
  are added, changed and deleted in place, and a link that opens a form leaves it.
- Styling uses Tailwind CSS with a mobile-first approach (see below).

### 2. API layer (`supabase/functions/api`)

- A REST API built with [Hono](https://hono.dev) and `@hono/zod-openapi`. Each
  endpoint declares its request and response shapes with [zod](https://zod.dev)
  schemas (`schemas.ts`). Those schemas both validate requests and generate the
  OpenAPI document.
- **Swagger UI** is served at `/docs` and the spec at `/openapi.json`. A copy of
  the spec is kept in the repo at `api/openapi.json` (`npm run api:spec`).
- **Live Swagger UI is on the web app's host:** https://movie-prod.netlify.app/api-docs/
  (`api-docs/index.html` + `src/apiDocs/main.ts`, built by Vite as a second page with
  `swagger-ui-dist`, reading `VITE_API_URL/openapi.json`). Supabase Edge Functions send
  HTML to browsers as `text/plain` with a sandbox CSP, so a page served by the function
  shows as source code. On Supabase the API's `/docs` (and `/`) therefore redirect to
  that page (`docsPageUrl` in `index.ts`, override with the `API_DOCS_PAGE` secret).
  Locally, `npm run api` still serves Swagger UI itself at http://localhost:8787/docs,
  and `npm run dev` also serves the page at http://localhost:5173/api-docs/.
- The same code runs in two places:
  - **Locally on Node:** `npm run api` serves it at http://localhost:8787.
  - **On Supabase Edge Functions (Deno):** deployed as the function `api`, at
    `https://qixblelhruxdzxfaeamz.supabase.co/functions/v1/api`.
- **Hardening:** the API checks each access token's signature locally (`getClaims`, against the
  project's published signing key) rather than asking Supabase Auth on every request; requests over
  10 MB are refused; unexpected database errors are logged and answered with a plain message. The web
  host (`netlify.toml`) sends a Content Security Policy (only the app's own files, and connections only to
  Supabase), `X-Frame-Options: DENY` and other security headers, and keeps call sheet link pages out of
  search engines. The app's API client gives up on a request after 30 seconds (2 minutes for saves),
  retries a read once if the connection drops, and refreshes an expired session once before failing.
- **Security model:** the API never uses the database's secret key. It calls
  Supabase with the publishable key plus the caller's own access token, so
  every request runs as that person. Row-level security in the database is the
  single source of truth for who can see or change what. The API adds
  validation, friendlier errors and joined responses on top.
- Errors are always `{ "error": "message" }`, with 400, 401, 403, 404 or 409.

| Group | Endpoints |
|---|---|
| Account | `POST /auth/signup`, `POST /auth/signin`, `POST /auth/refresh`, `GET /me`, `PATCH /me` |
| Companies | `GET/POST /companies`, `GET/PATCH/DELETE /companies/{id}` |
| Roles | `GET/POST /companies/{id}/roles` (with how many people hold each), `PATCH/DELETE /roles/{id}` (custom roles only) |
| Company people | `GET/POST /companies/{id}/members`, `PATCH/DELETE /companies/{id}/members/{userId}`, `PUT …/roles` |
| Projects | `GET/POST /companies/{id}/projects`, `GET/PATCH/DELETE /projects/{id}` |
| Project team | `GET/POST /projects/{id}/members`, `DELETE /projects/{id}/members/{userId}`, `PUT …/roles` |
| Tasks | `GET/POST /projects/{id}/tasks`, `GET/PATCH/DELETE /tasks/{id}` (deleting a task deletes its sub-tasks) |
| Task notes | `GET/POST /tasks/{id}/notes`, `PATCH/DELETE /task-notes/{id}` |
| Scene notes | `GET/POST /scenes/{id}/notes`, `PATCH/DELETE /scene-notes/{id}` |
| Project notes | `GET /projects/{id}/notes`: every note on the project, each with the item it was taken on; `GET /projects/{id}/notes/page`: one page, filtered (`sources`, `author_ids`), searched (`q`) and sorted (`order`), with `total` and `facets` |
| Task categories | `GET/POST /companies/{id}/task-categories`, `PATCH/DELETE /task-categories/{id}` |
| Scenes | `GET/POST /projects/{id}/scenes` (with shot counts and time), `PUT /projects/{id}/scene-order`, `PATCH/DELETE /scenes/{id}` |
| Shots | `GET /projects/{id}/shots`, `GET/POST /scenes/{id}/shots`, `PUT /scenes/{id}/shot-order`, `PATCH/DELETE /shots/{id}` |
| Shoot days | `GET/POST /projects/{id}/shoot-days`, `PATCH/DELETE /shoot-days/{id}`, `POST /shoot-days/{id}/items`, `PUT /shoot-days/{id}/item-order`, `PATCH/DELETE /shoot-day-items/{id}`, `GET /shoot-days/{id}/calls`, `PUT/DELETE /shoot-days/{id}/calls/{userId}`, `POST /shoot-days/{id}/calls/everyone`, `POST /shoot-days/{id}/weather` |
| Call sheets | `GET /shoot-days/{id}/call-sheet`, `POST /shoot-days/{id}/send`, `POST /shoot-days/{id}/viewed`, `POST /shoot-days/{id}/confirm`, `GET /call-sheet-links/{token}` (no sign-in), `POST /shoot-days/{id}/share`, `GET /shared-call-sheets/{token}` (no sign-in) |
| Task tags | `GET/POST /companies/{id}/task-tags` (with how many tasks and journal entries use each), `PATCH/DELETE /task-tags/{id}`; a task's `tag_ids` are set with `PATCH /tasks/{id}` |
| Alerts | `GET /alerts`, `GET /alerts/count`, `PATCH /alerts/{id}`, `POST /alerts/read-all` |
| Journal | `GET/POST /projects/{id}/journal` (`?mention=<kind>:<id>` for entries mentioning an item, `?limit=`), `PATCH/DELETE /journal/{id}`; `tag_ids` and `shared_with` are set with the entry |
| Budget | `GET /budget-templates`, `GET /projects/{id}/budget`, `POST /projects/{id}/budget/start`, `GET/PATCH/DELETE /budgets/{id}`, `POST /projects/{id}/budgets` (empty or `copy_from`), `POST /projects/{id}/budget-sections`, `POST /projects/{id}/budget-accounts`, `POST /budgets/{id}/lines|globals|markups`, `PATCH/DELETE /budget-sections|budget-accounts|budget-lines|budget-globals|budget-markups/{id}`, `GET /projects/{id}/budget-access`, `PUT /projects/{id}/budget-access/{userId}`, `POST /budgets/{id}/import` |
| Spending | `GET /projects/{id}/spending`, `POST /projects/{id}/expenses`, `PATCH/DELETE /expenses/{id}`, `POST /projects/{id}/purchase-orders`, `PATCH/DELETE /purchase-orders/{id}`, `GET/POST /companies/{id}/vendors`, `PATCH/DELETE /vendors/{id}` |

### 3. Database (`supabase/migrations`)

- Supabase Postgres. Each schema change is a numbered SQL migration, applied in order.
- **Row-level security is on for every table.** Highlights:
  - You see only the companies you belong to, and the names of people in them. Phones and
    emails (a profile's and the extra ones in `person_contacts`) show only to the person, their
    company's admins and people on a project with them (`can_see_contact`). The API reads people
    through the `people` view, which blanks the rest; `profiles.email` and `profiles.phone` can't
    be selected directly (`hide_contact_columns()`; run it again after adding a column to `profiles`).
  - Database functions: nobody signed out can call any, except the three behind call sheet links
    (`call_sheet_for_link`, `confirm_call_sheet_link`, `call_sheet_for_share`). New functions are
    callable by signed-in people only (default privileges); grant `anon` explicitly if a link needs one.
    Every function has a fixed `search_path`. A test checks both.
  - Call sheet links stop working a week after the shoot day (`link_cutoff()`), and a day's shared
    link also stops once whoever turned it on (`shoot_days.share_by`) is no longer crew on the project.
  - You see a project if you're assigned to it, or if you're an admin of its company.
  - Only company admins manage people, projects and custom roles.
  - Everyone on a project, and admins of its company, can work on its tasks and
    add notes. Only a note's author edits it; the author or an admin can delete it.
  - Company members see the company's task categories and tags. Admins manage
    categories; anyone in the company can create tags; admins rename or delete them.
  - Everyone on a project (and admins) sees, adds, edits and reorders its scenes and
    shots. Whoever added a scene, or an admin, deletes it; anyone on the project deletes a shot.
  - Everyone on a project (and admins) sees its shoot days and schedules. Crew (admins,
    or anyone with a role outside Cast) also see everyone's calls, edit days, schedules
    and calls, and send and share call sheets; cast only see their own call. Whoever
    added a day (if crew), or an admin, deletes it. People mark a call sheet viewed or
    confirmed only for themselves.
  - Private journal entries are visible only to the author and the people they
    share them with (who see each other); public ones to the team and company
    admins. Only the author edits an entry; the author, or an admin for a public
    one, deletes it. Tags on an entry follow the entry's rules.
- Integrity rules live in the database too. A company always keeps at least one
  admin. Only company members can join its projects. Removing someone from a
  company removes them from its projects, and leaving a project unassigns their
  tasks there. Tasks can only be assigned to people on the project. Sub-tasks stay
  in their parent's project and can't form loops. A task's category and tags must
  belong to its company. A due time needs a due date, and a task has either a part
  of the day or an exact time, not both.

| Table | Purpose |
|---|---|
| `profiles` | One per account: name, email, phone |
| `companies` | Production companies |
| `company_members` | People in a company, with `is_admin` and `title` |
| `roles` | Standard roles (`company_id` null) and each company's custom roles |
| `company_member_roles`, `project_member_roles` | Roles a person holds in the company or on a project |
| `projects` | Films under a company: status, dates, logline |
| `project_members` | People assigned to a project, with their dietary needs there |
| `tasks` | Project tasks. `parent_id` makes a sub-task; due date with optional part of day or time |
| `task_notes` | Notes on a task, with author and time |
| `scene_notes` | Notes on a scene, with author and time (same rules as task notes) |
| `project_types` | Each company's project types (starts with Short, Feature, Commercial), in order; admins manage them under Project types on the company page, and `projects.project_type_id` picks one |
| `task_categories`, `task_tags`, `task_tag_links` | Each company's task categories and tags, and which tags each task has |
| `scenes` | A project's scenes in order: number, set, INT/EXT, time of day, pages in eighths, synopsis, characters, other needs, location, status |
| `shots` | Each scene's shots in order: size, angle, movement, lens, equipment, estimated minutes, done, notes |
| `shoot_days` | A project's shoot days: date, title, the note under the title (and who last wrote it), crew call, shooting call, lunch, wrap, weather, sunrise, sunset, call sheet notes, call sheet version and when and by whom it was sent |
| `shoot_day_locations` | Each day's locations in order (the first is the main one) |
| `shoot_day_items` | Each day's schedule in order: a scene, meal break, company move or note, with an optional time |
| `shoot_day_calls` | Who is called on each day: call, pickup and makeup times, character, note, which version they viewed and confirmed, and their personal link token |
| `characters` | A project's characters: cast number, type, description, age range, gender, traits, casting status, actor / stand-in / stunt double, wardrobe, hair and makeup, props, continuity |
| `scene_characters` | Which characters are in which scenes, with a look note per scene |
| `element_categories` | Each company's element categories, in order |
| `elements` | A project's breakdown elements: category, status, owner, quantity, character, location, description, notes |
| `scene_elements` | Which elements are in which scenes, with a note per scene |
| `character_notes` | Notes on a character (same rules as scene notes) |
| `team_note_types`, `team_notes` | Each company's team note types, and notes about people on a project (admins and the person only) |
| `alerts` | Each person's alerts (a task assigned to them, a journal entry shared with them, a mention, an expense, a budget account at its warning or over level), read or unread |
| `journal_entries`, `journal_entry_shares`, `journal_entry_tags` | The project journal, who private entries are shared with, and their tags (from `task_tags`) |

## Technologies

| Layer | Technology | Why |
|---|---|---|
| Language | TypeScript, everywhere | One language and shared types across the app and the API |
| Web app | React 19, Vite, React Router | Fast dev server, simple static build |
| Styling | **Tailwind CSS v4** (`@tailwindcss/vite`) | Utility classes keep styles next to markup, and its breakpoints are mobile-first by design |
| Tables | Inman Grid (Michael's library, formerly Lattice Grid; v1.11.0, vendored unchanged in `src/vendor/inman-grid`) | Sorting, filtering, editing and tree data for tasks |
| Rich text | TipTap 3 (`@tiptap/react`, starter kit, mention) | The journal's editor: formatting and @ mentions, works with the iPad keyboard |
| API | Hono, `@hono/zod-openapi`, zod, `@hono/swagger-ui` | Small, fast, runs on both Node and Deno, generates the OpenAPI spec from the code |
| Database and auth | Supabase (Postgres, Auth, Edge Functions) | Hosted Postgres with row-level security, email sign-in, and somewhere to run the API |
| Tests | pglite (in-memory Postgres) for security rules; Playwright for browser checks | Security rules are tested without a live database |
| Hosting | Netlify for the web app (`netlify.toml`); Supabase Edge Functions for the API | Free, deploys on every push to `main`, and a Deploy Preview for every pull request |

## Styling: Tailwind CSS, mobile first

Every screen is designed for a phone first, then enhanced for larger screens.

- **Write the phone layout first.** Unprefixed Tailwind classes are the phone
  styles. Add `sm:` (640px), `md:` (768px) and `lg:` (1024px) only to adapt
  for bigger screens. For example, `flex flex-col gap-3 md:flex-row` stacks on a
  phone and sits side by side on a laptop.
- **App shell (Material 3).** Every signed-in page sits in `src/components/shell/AppShell.tsx`:
  a top app bar (menu, project name over the page title, global search on `/`
  (`GlobalSearch.tsx`), light/dark, Alerts bell, account menu), a row of tabs for the pages of
  the current area, and the area nav: a bottom bar under 600px, a nav rail (with the
  quick-add button, `QuickAdd.tsx`) from 600px and the full drawer from 1100px (collapsible,
  kept per device). Tailwind has two extra breakpoints for it, `rail:` (600px) and `nav:`
  (1100px). A project has five areas: Overview; Plan (Tasks, Team, Journal, Project notes,
  Activity); Story (Script, Scenes, Characters, Elements, Breakdown sheets); Shoot
  (Stripboard, Shoot days, Call sheet, Locations); Money (Budget, Spending, Money in, Cost
  report). The company has its own (projects, people, roles, vendors, task settings,
  activity). All of it, with the menu counts (`GET /projects/{id}/counts`), is defined in
  `src/lib/shellNav.ts`; the account pages (Your profile, Alerts) keep the last project's
  menu. `ProjectLayout.tsx` still loads the project, team, roles and locations once for
  every page (`useProject()`) and renders the page heading: the h1, a one-line summary and
  the page's actions (`PageHead`, `src/lib/pageHead.ts`: a page's main `Section` named like
  the page fills them instead of showing its own heading). The main Add button of a page
  (`data-fab`) becomes the floating action button on phones (`PageFab.tsx`).
- **Colours, fonts and icons.** The Material 3 colour scheme is built from the green brand
  colour as theme tokens in `src/styles.css` (light and dark). Fonts (Roboto Flex; Courier
  Prime for script text) and icons are bundled with the app, so the Content Security Policy
  stays closed: `src/components/Icon.tsx` draws Material Symbols from paths generated by
  `node tools/icons.mjs` (add a name there and rerun it). View switches use `Segmented`
  and quick filters `FilterChips` (`src/components/Segmented.tsx`).
- **Search in Cards and Feed views.** `CardSearch` sits above any Cards or Feed view. Its
  text lives in a small shared store (`src/lib/cardSearch.ts`) keyed like the table
  (`InmanGrid`'s `searchKey`): the grid reads it when it's built and writes every change to
  its own Search box back, so Cards and Table keep the same search; leaving the page clears
  it. Cards match every word against the whole item and its table row (`searchTextOf`
  walks every text, number and date in it, leaving out ids, and adds dates as the table
  shows them), so they find at least what the table finds. Notes and Activity send it to the
  API as `q`, as their tables do.
- **One column by default.** Forms stack vertically and buttons go full width on
  phones. From 600px up a row's form or side panel (such as a person's roles) opens under
  its table, so the table keeps the full width; wide panels lay their fields out in two
  columns from `md:`/`lg:` up. Under 600px the same panel (`aside[data-form-for]`) opens as
  a full-screen sheet under the top bar and the pinned title bar (‹ name ›, Save, ×) and
  scrolls on its own (`--header-h` is set by `AppShell`).
- **Touch-friendly.** Buttons, checkboxes and links have tap targets of at least
  44px. Nothing depends on hover.
- **No sideways page scrolling.** The page fits a 360px-wide screen. Wide data
  tables scroll inside their own box, never the whole page.
- **Readable text.** Inputs use at least 16px text so phones don't zoom in when
  someone taps a field.
- **Green is the primary color.** Buttons, links, selection and focus use the
  accent green (`#15803d` in light mode, `#4ade80` in dark mode).
- **Light and dark themes with a switch.** A sun/moon switch in the header (and
  on the sign-in page) flips between light and dark. The app follows the
  device setting until someone uses the switch, then remembers their choice on
  that device (`src/lib/theme.tsx`, applied before first paint in `index.html`).
- **Theme tokens, not raw colors.** Colors are defined once in `src/styles.css`
  (`@theme`, with dark overrides under `[data-theme='dark']`). Components use the
  tokens (`bg-surface`, `text-muted`, `border-line`, `bg-accent`). inman-grid
  follows the same switch and is tinted to match.
- **inman-grid** keeps its own stylesheet. Tailwind styles the page around it.
- **Every section is collapsible (standard).** Each titled section below a page's
  heading, and each titled part of a side panel, uses the `Section` component
  (`src/components/Section.tsx`): its heading opens and closes it, it can show a short
  summary (a count, "1 of 5 done"), and whether it's open is remembered per device
  under a stable id such as `project.tasks`. Use `level="h4"` inside panels. The page
  heading itself (h1 and the actions beside it) is never collapsible. New sections
  must follow this.
- **Long lists on a form (standard).** In the script, Mentioned in, Journal, History,
  Sub-tasks, Project roles and Assigned expenses use `Section startClosed`: folded each
  time the form opens, not remembered, and their data loads in a child component that
  only mounts when opened (so no counts that would need a load). The list itself goes in
  `.section-scroll` (`max-height: 20rem`, scrolls inside; full height when printed), with
  any Add button or box outside it. Notes lists (`Notes.tsx`) stay open but use
  `.section-scroll` too, except in the floating notes window, which scrolls as a whole.
- **One pinned action button (standard).** While scrolling, the main action of the
  section on screen (Add task, Add location, Create project…) pins under the header
  once it scrolls past the top, so it's always one tap away on a phone. An open
  form's Save (`data-pin="2"`) takes the spot for as long as the form is open, on every
  page and wherever the form is (disabled until there's something to save). Only one button is pinned at a time
  (`src/components/PinnedAction.tsx`). Mark buttons with `data-pin`; the section or
  panel they belong to has `data-pin-scope`. Buttons marked `data-pin-also` in the same scope (the Script's Refresh) are pinned beside the pinned one.
- **Forms wait for Save; tables save as you go (standard).** In a form or side panel,
  every change (typed text and picks alike) is held until Save, which sits next to
  Undo changes and pins to the top while there's something to save. Selecting another
  row, following a link or closing the tab with unsaved changes asks first
  (`src/lib/unsaved.ts`, `UnsavedGuard`). Editing a table cell saves when the edit
  ends. One-off actions (add a sub-task or note, tick a sub-task done) happen at once.
- **Adding opens the new item's form (standard).** Adding a task, location, person,
  team member, role, category or tag selects it, highlights its row and opens its form
  (scrolled into view on a phone), since a name alone is rarely all it needs. A new
  company or project opens its page with the details form ready.
- **Items link to their home page (standard).** Every item has one home: the page
  where it's edited (a scene on Scenes, a location on Locations, a task on Tasks, a
  person on the project's Team or the company's People, a category or tag on Task
  categories and tags). Anywhere else it's shown (a scene on a shoot day or call
  sheet, a location on a task, scene or shoot day, a person on a call sheet or task,
  a task on the Overview), it links there, and the link opens the home page with the
  item selected, its row highlighted and its form open, as after adding it.
  Paths come from `itemPath` in `src/lib/links.ts` (`?open=<id>`); each home page
  reads that with `useOpenFromLink` from `src/lib/reveal.ts`. In tables, read-only
  cells link with `gridLinkHtml` / `gridLinkList`; a pick-list cell keeps opening its
  list on a click and gets a small open arrow (`gridDropdown(html, { to, title })`).
  In forms, an `OpenLink` (`src/components/OpenLink.tsx`) under a picker opens what's
  picked. The project's call sheet page links its scenes, people, location and next
  day (`CallSheetDocument`'s `links`); a personal call sheet link (`/sheet/<token>`)
  is outside the signed-in app, so it stays plain text. Unsaved form changes are
  asked about before leaving, as with any link.
- **"Back to …" after every link (standard).** Following any link in a page to another
  page of the app (not only an item link) remembers
  where it was followed from, and the page it opens shows "‹ Back to Scene 3" above
  its heading (and in the pinned bar under the header once that scrolls away). Going
  back, by that link or the browser's Back, returns to the same page with the same
  item's form open; each step keeps the one before, so shoot day → scene → character
  walks back to the scene and then the day. It's all in one place, so every item link
  gets it with nothing to add: `src/lib/backLink.ts` (`linkOut`, `goBack`),
  `LinkOutTracker` and `BackLink` (`src/components/BackLink.tsx`, mounted in `App.tsx`)
  and the table links in `InmanGrid`. `wantsBack` decides: any in-app link to another page, or an
  item link (`?open=`/`?person=`/`?new=`, or a call sheet), sets one; the menus (links
  inside `header` or `nav`, or marked `data-no-back`) and Help links don't. Where it came from lives in the browser's history
  state, so it survives a reload but not a copied link. The origin is named by the
  outermost open item form, marked `data-form-for="<id>"` and `data-form-label="Scene 3"`
  (the form a link sits in, else the page's open one); with no form open it's the
  page (`data-page-label`, else its name from the address, e.g. "Shoot days").
  `useOpenFromLink` reopens the form from the history state (`reopen`) and keeps the
  rest of that state.
- **Dropdown filters for fixed values (standard).** In every table, a column whose
  values come from a fixed set (person assigned, status, priority, category, location,
  department, admin, roles, tags…) filters with a dropdown of tick boxes and counts.
  List columns (roles, tags) list each name on its own (`filterSplit`, a local
  inman-grid option). Free text, dates and numbers keep the typed filter. Task names are typed too: the task tree's Task column has a filter box (a match keeps its parent tasks showing), the Quick filter searches task names, and Sub-task of filters by typing.
- **Every field is editable in both the table and the form (standard).** If someone
  may change a field, they can change it in the table (in place) and in the page's
  form or side panel. Pick-list fields use a `select` editor shown as a dropdown
  (`gridDropdown`), which the `InmanGrid` wrapper opens on one click and saves on
  pick. Free text uses the text or `textarea` editor. Lists of names (roles, tags) are
  typed comma-separated in the table and ticked or picked in the panel. A row that is
  also a link gets a separate Open link column when its name is editable. Fields that
  belong to someone else's record stay read-only outside their home: a person's name,
  nickname (optional, shown beside their name) and phone are edited on the company's People list (admins, in the table and the
  form) or on their own profile, along with their other emails and phones
  (`person_contacts`); the sign-in email is changed only by the person, on their
  profile, after confirming the new address. A person's name in a project's team form links to
  them on the company's People list (`/companies/:id?person=<user id>`). Role pickers
  group roles by department (plus Custom roles), each group a collapsible `Section`
  that starts closed unless it has a ticked role.
  When someone is added to a project, their project roles start as a copy of their
  company roles (trigger `copy_company_roles_to_project`); admins can then change them.
- **Start and due dates.** A task can have a start date (with a part of the day or an
  exact time) as well as a due date (migration `20261124050000_task_start.sql`; the
  due date can't be before the start). On the calendar (`TaskCalendar.tsx`) a task with
  both shows as a bar across every day from start to due; dragging any part of it
  moves both dates by the same number of days. The day list says "Starts…", "Day 2
  of 4" or "Due…".
- **Task summaries.** The task table has tick boxes (inman-grid `selection: 'multiple'`;
  ticking a parent ticks its sub-tasks). Ticked tasks show a bar to **Email summary**
  (sent from the app to the people assigned, or the person's own email app via `mailto:`
  to pick who it goes to) or **Copy summary** to paste anywhere (`src/lib/taskSummary.ts`,
  `src/components/TaskSummaryBar.tsx`). See Emails from the app.
- **Tables on phones.** Under 640px `InmanGrid.tsx` unpins every column (including the
  tree, group and tick-box columns), so the whole row scrolls sideways together.
- **Choosing columns, and a table's view.** Every table has a **Columns** button above it
  to tick which columns show. `InmanGrid` needs a `stateId` (e.g. `"project.tasks"`)
  and keeps the person's view of that table (columns shown, widths, order and sort) in
  sessionStorage for the browser session (`src/lib/gridView.ts`), so it holds across
  pages and reloads. Changes through the grid's own menu (Hide column, Autosize, Reset
  columns) are kept too. Filters aren't kept. The tree / task-name column always shows.
- **Paging (only where data keeps growing).** Michael's choice: tables don't page. They
  load all their rows and scroll, with filters, sort and quick search over every row.
  Only tables that keep growing without limit page, and the server does it: the activity
  log and Project notes. The API takes `offset`/`limit`, filters, a search (`q`) and the
  order, and returns one page with `total` (and, where useful, `facets` with counts for
  the dropdown filters). The page uses `useServerPages` (`src/lib/serverPages.ts`) and
  passes its `paging` to `InmanGrid`, which then turns off its own filtering, sends
  filter, sort and search changes to the hook, and shows `ServerPager` (25/50/100/250
  rows, 50 to start, kept with the table's view; shown once 25 or more rows match (the filters included); on
  phones two rows: rows per page and the count, then the page buttons). Give each set filter its choices with
  the column's `setValues` (only one page is loaded) and turn off filters and sorts the
  API can't do (`filter: false`, `sortable: false`). Ask Michael before paging any
  other table. (inman-grid's own pager stays available, off by
  default: page by top-level row in tree mode, reveal turns to the row's page.)
- **Phones and emails.** Phone numbers are stored as `###-###-####` (10 digits, or 11
  starting with 1), or `+` and digits for other countries; anything else is refused.
  Emails need a full address (`name@example.com`). The database enforces this
  (`format_phone`, `is_valid_email`/`check_email`, migration `20261124030000`), and
  `src/lib/contact.ts` applies the same rules in the app: phone fields tidy themselves
  when you leave them, and Save/Add says what's wrong before sending.

## Repository layout

```
src/                         React app
  components/                InmanGrid wrapper, TaskTree (grid + panel), TaskCalendar, TaskGantt, Notes (task and scene notes),
                             TagPicker, RolePicker, ThemeSwitch (sign-in page), Menu
  lib/api.ts                 API client used by every page
  lib/supabase.ts, auth.tsx  Sign-in session only
  pages/                     Companies, Company, Roles, Task settings, Project, Profile, Sign in
  help/                      The Help pages at /help (HelpApp, content.ts reads help/*.md, BigPicture)
  styles.css                 Tailwind entry and theme tokens
  vendor/inman-grid/       Michael's grid library
help/<section>/<page>.md      Help page text (Markdown with a small title/summary/order header)
supabase/
  migrations/                Database schema and security rules, one file per change:
                             initial schema, add people, profile phone, custom roles,
                             tasks, task due times, task notes, task categories and tags
  functions/api/             The API (app.ts, routes/, schemas.ts, index.ts for Edge Functions)
api/
  server.ts                  Runs the API on Node for local development
  export-spec.ts             Writes api/openapi.json
  openapi.json               The OpenAPI spec
tests/schema.test.mjs        Security rule tests on in-memory Postgres
netlify.toml                 Netlify build, environment and SPA routing
```

## Running it locally

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in the Supabase URL and publishable key.
3. `npm run api`: the API is at http://localhost:8787, with Swagger at http://localhost:8787/docs.
4. `npm run dev`: the app is at http://localhost:5173.

Checks: `npm run typecheck` (app and API), `npm run test:db` (security rules), `npm run test:e2e` (the main flows in a browser: the built app, the real API, and every migration on an in-memory Postgres behind a small stand-in for Supabase, all in `tests/e2e/stack/`; cases in [docs/TEST-CASES.md](docs/TEST-CASES.md)), `npm run build`.

## Making a change

1. **Database:** add a new numbered file in `supabase/migrations` (never edit an
   applied one), add tests for its rules to `tests/schema.test.mjs`, and apply it to
   the live project.
2. **API:** add the zod schemas in `schemas.ts` and the routes in `routes/`, run
   `npm run api:spec`, and redeploy the `api` Edge Function (see the README).
3. **App:** add the client call in `src/lib/api.ts` and build the screen, phone
   layout first.

## Environments

| What | Where |
|---|---|
| Web app | https://movie-prod.netlify.app/ (rebuilt on every push to `main`) |
| PR previews | `https://deploy-preview-<number>--movie-prod.netlify.app/` (one per pull request, linked on the PR) |
| API | https://qixblelhruxdzxfaeamz.supabase.co/functions/v1/api (Swagger at https://movie-prod.netlify.app/api-docs/) |
| Database | Supabase project `qixblelhruxdzxfaeamz` |

## Roadmap

1. Foundation: schema, security rules, sign-in (done)
2. Companies, projects and people (done)
3. Roles: manage custom roles per company (done)
4. Tasks and sub-tasks in a inman-grid tree, with due times, notes, categories and tags (done)
5. Scenes and shot lists, shoot days and call sheets (done)
6. Project journal with private, shared and public entries (done)
