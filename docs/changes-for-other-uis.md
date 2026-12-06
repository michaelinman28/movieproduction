# Changes for other UIs (Material redesign)

The Material redesign (one PR) needed some new data and API routes. They're **already live**
(database migrations applied and the API deployed) and only add things, so any other UI,
including today's, keeps working and can adopt them when it wants.

| When | What | Database | API |
|---|---|---|---|
| 2026-12-05 | **Project phases**: the dated phases (Development, Pre-production, Shoot, Post, Delivery…) shown as the Overview's timeline. Everyone on the project sees them; company admins change them. Audited. | `project_phases` (migration `20261205000000_project_phases.sql`) | `GET/POST /projects/{id}/phases`, `PATCH/DELETE /phases/{id}` |
| 2026-12-05 | **Call reminders**: "Remind the N" on the Up next card alerts everyone called that day who hasn't confirmed the latest call sheet (alert kind `call_reminder`, also in alert emails). | `remind_unconfirmed(day)`; alert kind `call_reminder` (migration `20261205010000_call_reminders.sql`) | `POST /shoot-days/{id}/remind` → `{ reminded }`; alerts now include `call_reminder` (opens the day) |
| 2026-12-05 | **Where locations are on a map**, for the Locations page's map. Worked out by the API from each address (OpenStreetMap Nominatim, else the town through Open-Meteo) and kept until the address changes; a cache, so not in the activity log. | `location_places` (migration `20261205020000_location_places.sql`) | `GET /projects/{id}/location-places` → `[{ location_id, latitude, longitude }]` (looks up a few new addresses per call) |
| 2026-12-05 | **Which alerts reach you**: switches on Your profile turn kinds of alert off (mentions, tasks given to you, journal shares, call reminders, expenses, budget). A turned-off kind isn't made at all. Only the person chooses. | `profiles.alert_mutes text[]` (checked against the six groups), `alert_group(kind)`, trigger `alerts_skip_muted` (migration `20261205030000_alert_choices.sql`) | `GET /me` and `PATCH /me` carry `alert_mutes` |
| 2026-12-05 | **Counts for the menu** (open tasks, team, scenes not omitted, characters, elements, shoot days, locations in use). | none | `GET /projects/{id}/counts` |
| 2026-12-05 | **When someone was invited**: the Team page's Sign-in column says **Invited** (and the person's form says when) once an invite was sent from the app, instead of **No login**. Set by whoever sends it (the person or an admin of a company they're in, the same rule as changing their name). | `profiles.invited_at timestamptz`, shown on the `people` view (migration `20261205040000_invited_at.sql`) | `PATCH /people/{id}` takes `{ invited: true }`; profiles everywhere carry `invited_at` |
| 2026-12-05 | **Every day's schedule at once**, for the Stripboard (moves still use the existing add / delete / order routes). | none | `GET /projects/{id}/shoot-day-items` (all schedule rows of all the project's days) |

UI-only pieces (no data change) that another UI may want to copy: the app shell
(bottom bar, rail, drawer, tabs), global search, quick add, the page + button, the Up next
card, shoot day rows, the Stripboard (built on the existing shoot day schedules), the
Element setup, Budget setup and Cost report pages, and the Call sheet tab (opens the next day's call sheet).
lattice-grid v1.8.0 adds `selectionColumn: false` (one-row-selection tables have no tick boxes).

The cost report link in budget alerts now opens `/projects/{id}/cost-report?report=<account>` (was `/budget?report=`).
