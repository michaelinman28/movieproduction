# Test cases

Every automated test of the app's screens, what it does and what should happen. The steps are written so a person can follow them by hand too.

**How the tests run.** Playwright opens the real app in a browser. The app talks to the real API, which talks to a throwaway copy of the database held in memory, with every migration and security rule applied. Nothing touches the live site or its data, no account or password is needed, and every test starts with its own new company, project and people.

- `npm run test:e2e` runs them all (about a minute and a half). Add part of a case's name to run just that one: `npm run test:e2e -- TASK-01`.
- On every pull request, GitHub runs them and shows the result as the **Browser tests** check. When one fails, its screenshots and a step-by-step recording are attached to that check's run.
- The first time on a computer, run `npx playwright install chromium`.

**Phone** means the case also runs at phone size (360 pixels wide, with touch). The rest run at laptop size only.

When you add or change a feature, add or change its case here and its test in `tests/e2e/` in the same pull request, with the same name. `npm run test:cases` checks that the two match.

## Accounts and signing in

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| ACCT-01 | Create an account, confirm the email and land on the welcome page | Choose Create an account. Fill in name, phone, email and password. Tap the link in the email. | "Check your email" names the address. The link signs you in to the welcome page. The phone is saved as 404-555-0123. | Yes |
| ACCT-02 | Sign in and sign out | Sign in with email and password. Open the account menu and sign out. | Your projects are listed, then the Sign in page shows. | Yes |
| ACCT-03 | A wrong password is refused | Sign in with the wrong password. | An error shows and you stay on Sign in. | |
| ACCT-04 | Reset a forgotten password | Tap Forgot password? and enter your email. Tap the link in the email, choose a new password, sign out, and sign in with it. | The new password works. | |
| ACCT-05 | A page that needs sign-in shows Sign in to someone signed out | Open a project's Tasks address while signed out. | Sign in shows, and nothing about the project. | |

## Companies, projects and people

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| CO-01 | Start a company | Sign in as someone in no company. Type a company name and tap Create company. | The company opens with its details form, and is on your home page. | |
| CO-02 | Create a project; it opens with its details form | On the company page tap New…, Project, type a name and tap Create project. | The project opens with its details form. | Yes |
| TEAM-01 | Add someone new by email; they join when they sign up | On Team tap Add people. Type a name and an email nobody uses. Then sign up as that person. | They're on the team at once, and see the project as soon as they confirm their email. | Yes |
| TEAM-02 | Change someone's project role | Open a person on Team, remove their role and save. | The role is gone, also after a reload. | |
| TEAM-03 | Remove someone from the project; they can no longer open it | Open a person on Team and tap Remove from project. | They leave the team, and the project no longer opens for them. | |
| ACCESS-01 | Someone outside the company sees none of it | Open a project's address signed in as someone from outside. | "Not found, or you do not have access to it." Its name shows nowhere. | |
| ACCESS-02 | Crew who are not admins get no admin pages or buttons | Open Team and Activity as crew. | Team shows with no Add people. Activity says only admins can see it. | |

## Tasks

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| TASK-01 | Add a task with who, when and priority | Tap New task. Fill in the name, priority, person and due date, and tap Create task. | The task is in the table with all of it, also after a reload. | Yes |
| TASK-02 | Change a task in its form; nothing is saved until Save | Open a task and pick another status. Then tap Save. | The table changes only after Save. | |
| TASK-03 | Undo changes puts the form back | Open a task, change its name and tap Undo changes. | The old name is back and Save is off. | |
| TASK-04 | Rename a task in the table | Double-tap a task's name in the table, type a new one and press Enter. | The new name is saved at once. | |
| TASK-05 | Add a sub-task from a task | Open a task, open Sub-tasks, type a name and tap Add sub-task. | Two tasks are counted, and the first shows (1) beside its name. | |
| TASK-06 | Mine and Blocked show only those tasks | Tap Mine, then Blocked. | Only your tasks show, then only blocked ones. | |
| TASK-07 | Delete a task | Open a task, tap Delete task and confirm. | It's gone, and Tasks says "No tasks yet". | |
| TASK-08 | A task assigned to someone shows on their Overview | Assign a task to someone, then open the project as them. | The task is on their Overview. | |

## Scenes, characters, elements and locations

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| SCENE-01 | Add a scene | Tap New scene. Fill in EXT, Day, set, pages (1 3/8) and synopsis, and tap Create scene. | The scene's card shows, and the page counts 1 scene and 1 3/8 pages. | Yes |
| SCENE-02 | Change a scene and see it on the Stripboard | Open a scene, change its set and save. Open the Stripboard. | Both show the new set. | |
| SCENE-03 | Add a shot to a scene | Open a scene, describe a shot and tap Add shot. | The shot is listed, and the scene's card counts 0/1 shots. | |
| SCENE-04 | A name typed in a scene's Cast becomes a character | Open a scene, type a new name in Cast, press Enter and save. | The character is on the Characters page with 1 scene. | |
| SCENE-05 | Add a note to a scene | Open a scene, type a note and tap Add note. | The note is listed in the scene and on the Notes page. | |
| CHAR-01 | Add a character and cast someone from the team | Tap New character. Fill in the name and type, pick an actor, and tap Create character. | The character counts as cast, and the actor's card on Team names the character. | |
| ELEM-01 | Add an element to a category | Tap New element. Fill in the name, category and quantity, and tap Create element. | The element is listed under its category. | |
| LOC-01 | Add a location, then stop using it | Tap New location and fill in the name, address and phone. Later set its status to Not using. | The phone is saved as 919-555-0199. Once it's not used, the location is hidden from the list. | |

## Shoot days and call sheets

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| DAY-01 | Create a shoot day and schedule a scene on it | Tap New shoot day and fill in the date, title and crew call. In its form pick a scene and tap Add to day. | The scene is on the day's schedule, and its card on Scenes says Scheduled. | Yes |
| DAY-02 | Lunch is filled in six hours after crew call | Open a day, set General crew call to 7:30 AM and save. | Lunch is 1:30 PM, and stays so. | |
| DAY-03 | Call someone and set their call time | Open a day, pick a person under Calls and tap Call. | The call sheet lists them at the crew call time. | |
| CALL-01 | The call sheet shows the day, its schedule and who is called | Open the call sheet of a day with a location, a scene and a call. | It shows the date, title, crew call, location, scene and its time, the person and their own call, and that it isn't sent. | Yes |
| CALL-02 | Send the call sheet; the person called confirms it | Tap Send version 1. Open it as the person called and tap Confirm. | It says 0 of 1 confirmed, then 1 of 1. | |
| CALL-03 | The shared link opens the sheet without signing in, and stops when turned off | Turn on the shared link and open it signed out. Then turn it off and reload. | The sheet shows without anyone's email. After it's turned off, it no longer shows. | |
| CALL-04 | A personal link shows that person's call and lets them confirm without signing in | Open a person's link signed out and tap Confirm. | Their call time shows, and the call sheet says 1 of 1 confirmed. | Yes |

## Budget and spending

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| BUDGET-01 | Start a budget from a template | Turn on budgeting, open Budget, pick Indie and tap Start budget. | The budget has 13 categories and 66 accounts. | |
| BUDGET-02 | A line adds up amount × x × rate, and the total follows | Tap Add to budget, Add line. Pick an account and fill in 4 × 2 × $500. | The budget's total is $4,000. | Yes |
| BUDGET-03 | An approved expense counts as spent; a submitted one does not | Add an expense of 40 + 12.50 and save. Then set it to Approved and save. | $0 approved, then $52.50 approved. | |
| BUDGET-04 | An approved purchase order shows as Committed on the budget | Approve a purchase order for $1,200. | The budget's Committed is $1,200. | |
| BUDGET-05 | Crew without budget access see no money pages | Open the project as crew, then the Budget address. | There's no Budget in the menu, and the page shows no figures. | |

## Journal

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| JOURNAL-01 | Everyone on the project reads a public entry; a private one stays private | Post a public and a private entry. Open Journal as someone else on the project. | They see the public one only. | |
| JOURNAL-02 | The Activity log says a private entry was added, never what it says | Write a private entry and open Activity. | It says "Private journal entry", with none of its text. | |

## Every page

| ID | Case | Steps | What should happen | Phone |
|---|---|---|---|---|
| PAGE-01 | Every page opens without an error and never scrolls sideways | Open all 26 pages of a new company and project. | Each shows its title, with no error and nothing wider than the screen. | Yes |
| PAGE-02 | Moving between pages with the menu | Open Characters from the menu, then go back. | Each page opens. | Yes |
| PAGE-03 | Leaving a form with unsaved changes asks first | Change a task without saving and tap Scenes in the menu. Choose to stay. | The app asks, and what you typed is still there. | |
| PAGE-04 | Dark mode stays on after a reload | Switch to dark in the account menu and reload. | The page is still dark. | |

## Findings from the QA report on version 129

One test for each confirmed finding, numbered as in the report. The ones marked **Open** aren't fixed yet: their tests run every time and still find the bug, without failing the check. When a fix goes in, delete the bug's line from `tests/e2e/known-bugs.ts` and change Open to Fixed here. From then on its test fails if the bug comes back.

| ID | Case | What should happen | Now |
|---|---|---|---|
| BUG-01 | The menu shows how many of everything there are | With one scene, the menu shows 1 beside Scenes. | Fixed |
| BUG-03a | A note added in a person's form is kept | Add note on a person in Team lists the note. | Fixed |
| BUG-03b | A note added in a task's form is kept | Add note on a task lists the note. | Fixed |
| BUG-03c | No form sits inside another form | None of the item forms has another form inside it, which is what loses the notes above. | Fixed |
| BUG-04 | Activity says it is searching while the answer loads | "Searching…" shows until the new results arrive. | Fixed |
| BUG-05 | Journal entries read as plain text in Activity | No `<p>` or other code in the text. | Fixed |
| BUG-06 | Adding a person logs no empty "Alert mutes" | The entry leaves it out. | Fixed |
| BUG-07 | A sign-in in Activity names the browser in plain words | For example "Chrome on Android", not "Mozilla/5.0…". | Fixed |
| BUG-08 | Activity setup explains the clean-up tool clearly | The confusing sentence is gone. | Fixed |
| BUG-11 | A project with no tasks shows one message, not two | Only "No tasks yet". | Fixed |
| BUG-12 | A project with no team says how to add people | A message that mentions Add people. | Fixed |
| BUG-13 | A scene card says INT or EXT, and "No shots yet" | INT KITCHEN, and never "0/0 shots". | Fixed |
| BUG-15 | A wrong password says "Email or password is incorrect" | That wording. | Fixed |
| BUG-16 | Switching to Create an account clears the password, not the email | The email stays and the password box is empty. | Fixed |
| BUG-17 | A negative cast number is refused in the form, where you can see it | The message is inside the open form. | Fixed |
| BUG-18 | A category name that is taken gives a clear message | No database wording ("duplicate key value…"). | Fixed |
| BUG-19 | A saved character form no longer says "Unsaved changes" | After casting an actor and saving, the hint goes away. | Fixed |
| BUG-20 | A very long description is cut short on its card | Scene, character, element and location cards stay under 260 pixels tall. | Not found: cards already cut it to three lines |
| BUG-21a | A location's phone error shows in the form, where you can see it | The message is inside the open form. | Fixed |
| BUG-21b | Activity writes a task's status as "To do" | "Status: To do", not "Todo". | Fixed |
| BUG-22 | An empty calendar day says how to add a task | It doesn't say "above", where there's no such button. | Fixed |
| BUG-23 | A call sheet with one scene says "1 scene" | Not "1 scenes". | Fixed |

Four findings have no test, because the fix plan recommends leaving them as they are: 02 (comes from Netlify's badge, not the app), 09 and 14 (work as decided) and 10 (needs a hand-edited address).

## What these tests don't cover

- **Real iPads and phones.** Phone size is Chrome set to a phone's screen. Safari, on-screen keyboards and printing still need a look on a device.
- **Sending email.** The tests check that an email would go out and what its link does, not that Gmail delivers it.
- **Outside lookups.** Maps and weather are always "not available" in the tests.
- **Supabase itself.** The tests use a small stand-in for its sign-in and data services (`tests/e2e/stack/`). A setting changed only on the live project won't show up here.
- **Not written yet:** script import and tagging, stripboard dragging, petty cash, money in, cost report, vendors, custom roles, alerts, @ mentions, full screen tables and exports.

## Other automated checks

| Command | What it checks | When it runs |
|---|---|---|
| `npm run test:db` | The database's rules: who can see and change what, in 859 checks | Every Netlify build |
| `npm run test:script` | Reading script files (Final Draft, Fountain, Word, PDF) | Every pull request |
| `npm run test:help` | Every Help link and screenshot exists | Every Netlify build |
| `npm run test:cases` | This page matches the tests | Every pull request |
| `npm run typecheck` | The code fits together | Every Netlify build |
