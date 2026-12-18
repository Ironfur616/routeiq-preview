# Route IQ: open items

Things that still need deciding, testing in the field, or building. Newest notes at the end of
each section. When an item is done, move it to **Done** at the bottom with the date.

## Next version: user logins, an external dashboard and a driver app (planned 2026-12-10)

Nothing built yet. All of these depend on moving data off each device (today it lives in the
device's own storage, with Drive backups) into a shared online database that has its own logins.

1. [ ] **Pick the backend:** a hosted service with logins and a database that works with a
       GitHub Pages app (Supabase or Firebase), or the company's Microsoft 365 sign-in if IT
       allows it. Check with the company first: driver records (DQ file data) would be stored
       online, which changes the DQ Documents privacy rules (roster keeps only DL #, class, expiry, endorsements and
       medical dates; photos purged after 30 days; PDFs not stored).
2. [ ] **Roles:** e.g. admin, manager or trainer, driver. Each sees only what their role allows;
       drivers see only their own records.
3. [ ] **Keep working offline:** forms are filled in the truck, so save locally first and sync
       when there's signal.
4. [ ] **External dashboard:** a separate desktop web page reading the shared data (KPIs,
       observations, training progress, across all managers).
5. [ ] **Driver app:** a separate small app on the same logins. Decide what drivers do in it (see
       their training and road test status, sign documents, acknowledge infractions, read notes?).
6. [ ] **Moving existing data:** a one-time upload of each device's saved data into the new
       database.

## Up next: navigation test 8 (2026-11-02)

Test 7 (2026-11-02) went very well; two quality-of-life additions since, to try on the next drive:

- [ ] Heading Up: while following, the map turns so the way the truck drives is up, with the truck
      low on the screen. It holds still while backing. A drag, Whole Route or Follow Me off puts it
      north up; the Heading Up / North Up button in the navigation bar picks (remembered). Check it
      isn't jumpy at low speed, and whether the map's own (upside-down) street names bother.
- [ ] Back-up distance: Edit Map → Arrows, press and hold an R (blue back-ups have one now too) →
      Back-up distance. Set Summerlea to 350 ft on M-1-2, publish, and check the banner counts down
      from 350 and "pull forward" comes there.

## Earlier: third drive of M-1-2 (2026-10-26, in working order)

The GPS trail used for M-1-2 was a construction-detour day, so parts of the driving order follow
the detour. Re-importing a normal day (Replace GPS Trail) helps; these give control beyond that.

1. [x] **Route Order list** *(built 2026-10-26, then removed the same day: too complicated to move
       things with; Draw Route replaced it)* (Edit Map → ⋯ → Route Order): the route as rows (a stretch of street
       each) in driving order; drag or ↑ / ↓ to reorder, ⇄ for direction, Repeat to drive a stretch
       again, a Backing switch per row (amber "Back up…" in, "Pull forward…" out), a turnaround mark;
       first row is Start, last is End; Reset to GPS order. Navigation runs the list exactly.
       Test cases: Summerlea back-up that should be a right onto Wellington; Lark → turn around on
       Liberty (green) → back down Lark → right onto Spring; Lawrence / Poplar sequence (right onto
       Lawrence, back left down Poplar, pull out and turn left, back down Lawrence, continue).
2. [x] **Blue ignored or misplaced (bugs).** *(fixed 2026-10-26: both blue sections were drawn lines named
       for the wrong street, Glenn instead of Lark, and none for G Alley; drawn lines now take the street they
       run along, existing ones are renamed when the map is edited, and Name a Street works on them)* Blue on part of Lark, but navigation said to back down
       Glenn; blue on G Alley (named) gave no back-up prompt. Likely the GPS reversal guess winning
       over blue nearby, and short G Alley pieces skipped between fixes. Needs the M-1-2.route.json
       (Publish → save a copy) to reproduce, ideally after a normal-day trail is imported.
       With a Route Order list these may not happen: backing comes from each row (blue rows start
       Backing), and a reversal in the list is a turnaround, never a guessed back-up.
3. [x] **Trace a section** *(built 2026-10-26 as ⋯ → Trace a Section; now splices into the GPS trail like
       Draw Route)* (patch): drag along streets in the order they're driven for one stretch;
       that stretch's order and directions are replaced, the rest kept; updates the Route Order list.
4. [x] **Draw Route** *(built 2026-10-26, Edit Map → ⋯ → Draw Route)*: tap the start, then each corner
       in driving order (the line follows the highlighted streets between taps); Finish splices it into
       the GPS trail between its ends (a whole-route drawing replaces the whole trail).
5. [ ] *(later)* **Record Trail** from the tablet's GPS while driving, as a trail of its own.

## Parked (2026-10-25)

1. [ ] **Print areas:** drag one or more boxes (e.g. one per town); each prints as its own 11x17
       sheet, with an optional overview inset. Suggests boxes around clusters of highlighted
       streets to adjust. The "200+ pages" was the print screen offering 200+ sheets for a spread-out route: fixed
       2026-10-25 (empty sheets left out, plus "1 sheet, whole route"). One box per route was built
       2026-12-16 (⋯ → Set Print Area); more than one box, the overview inset and suggested boxes are still to build.
2. [ ] **Move GPS points by hand:** a Move GPS Points mode; dots show when zoomed in, drop snaps
       to the nearest street (hold to place freely), Undo; order and arrows recalculate. 
       Later: "Snap a Section" (box a run of drifted points, tap the street they belong on, all
       move onto it in order; one Undo), once navigation is reliable and stable.
3. [ ] **Print to the office Canon printer** *(shelved 2026-12-10, maybe a later build)*. The
       app can't send to a printer's IP itself: Chrome blocks web pages from reaching local network
       devices, and the https app can't call an http printer. Options when we come back to it:
       (a) one-time tablet setup, Android's Default Print Service (Mopria) or Canon Print Service
       with the printer added by IP, then print from the PDF viewer's Print / Share; (b) a
       one-tap Print button that goes straight to Android's print screen (small; first check the
       print screen can't strand the installed app, the reason Print / Share uses the share sheet);
       (c) true print-by-IP needs a small relay on the office network (bigger, office-only).

## Incident Report (Safety → Incident Report)

- [ ] **Road-test the scans on the tablet.** License: the back's barcode, read by Android's own reader
  (only the backup reader could be tested here). Insurance card: the first scan downloads the
  reader (about 7 MB) and needs a signal; after that it works offline. Try a few real cards.
- [ ] **Scene photos stay on the tablet** (not in backups) until 7 days after their report is saved
  or closed; the PDF carries them. If photos must be kept longer, they'd need a home (Drive).

## Training & Commercial sides (2026-11-02)

The menu has three sides now: Training | Residential | Commercial (Residential was called Operations at first). Built 2026-11-02: the switch,
Trainee Observation, the Trainee Roster and Commercial Accounts. Still to come:

- [ ] **Try it on the tablet**: add a trainee, Observe from their card (the form opens filled in),
      make the PDF and see the observation ticked on the roster; add an account and a visit.
- [ ] **Milestone list**: the six training milestones are a starting set; change them to the real ones.
- [ ] **Coaching log** for current employees (Development), fed by Write-Up follow-ups.
- [ ] **Certification expirations** (CDL, med card, forklift) with reminders before they lapse.
- [ ] **Red-dot reminders** for observations and account reviews coming due, like Notes has.
- [ ] **Sides by role** once sign-in (Firestore) is in: each person sees only their sides.

## Agenda: ideas for later (from open-source planners, 2026-11-02)

Built 2026-11-02: roll forward (Carried over / Move to today), repeating items, templates, who each
action item is for, Outcome / Decisions, links to trainees and accounts, Agenda PDF with sign-in
sheet. Still on the list (source in brackets):

- [ ] **Deadline early warning**: "Due in 3 days" before the due date (Org-mode).
- [ ] **Time blocks and a timeline** with a "now" line: huddle 6:00, ride-along 9:00 (Obsidian Day
      Planner, Super Productivity).
- [ ] **Priorities** A / B / C or High / Normal / Low, sorted and colored (Org-mode, Tasks.org).
- [ ] **Week view and an All open action items view** across every day (Org-mode, Vikunja).
- [ ] **Carry a meeting's unfinished items to its next session** in a repeating series (OpenProject).
- [ ] **Add to Agenda** from a Note, Service Request, RCA or a trainee's overdue observation
      (Super Productivity, Tasks.org).
- [ ] **Tags / labels** (Safety, Coaching, Customer, Equipment) with a filter; items following the
      mode (T / R / C) (Vikunja, Tasks.org).
- [ ] **Attachments**: photos or PDFs on an item (Vikunja, Nextcloud Deck).
- [ ] **Reminders**: a red dot for due agenda items now; pop-up notifications with Firestore (Tasks.org).
- [ ] **End-of-day review**: done today, still open, roll to tomorrow (Super Productivity).
- [ ] **Time tracking** per item, for a KPI card (Org-mode clocking, Super Productivity).
- [ ] **Archive** fully done items after a while, still searchable (Org-mode, Vikunja).
- [ ] **Calendar export** (.ics) to see the agenda in Google Calendar (Nextcloud, Thunderbird).
- [ ] **Remove saved templates** (only adding / replacing by name today).

## Playbook (Routing → Playbook; called Map Lens until 2026-10-27)

- [ ] **Weekly navigation smoke test** (asked 2026-11-02): a utility that replays recorded drives
  (M-1-2-DEMO's 11-01 drive first) through Navigate each week and flags anything that changed:
  the turn-by-turn steps, what's said and when, false off-route or back-ups, breaks, script errors.
  Today this is done by hand with the replay harness after each navigation change. To decide: run
  it in the app (a button that replays a saved drive and shows the differences) or as a scheduled
  check outside it, and which drives make up the set.
- [ ] **Simplify the Edit Map tools** (next update). The ⋯ menu and toolbar have grown cluttered;
  regroup them so the everyday tools are up front and the rarely used ones are tucked away. The ⋯ menu
  was grouped (View / Print / Edit / Map) and made scrollable on 2026-12-16; the toolbar is still to do.
- [ ] **Test on the tablet (2026-12-16):** the ⋯ menu reaches every item (Start/End Pins at the top), Set
      Print Area (drag a box, Print This Area, Clear Print Area), and Lytx files that failed to import
      before. If one still fails, note the red message it shows.
- [ ] **Tablet storage is nearly full (2026-12-17):** import worked, but Publish (and Publish + Save to
      Drive, Change Drive folder) did nothing: the published copy didn't fit, and the "storage full" note
      was hidden behind the Publish window. Publish now frees the draft first and shows the message in
      its window. Get that message from the tablet (how much Route IQ uses and how much is maps). If it
      isn't the maps, find what fills localStorage and move it (or the maps) to IndexedDB.
- [ ] **Edit a map while driving** (next update), so a correction (a back-up, a missed street, a
  note) can be made on the route without stopping. Record My Drive (2026-10-27) is the first piece.
- [ ] **Road-test Record My Drive** on the tablet: screen stays on, the red line follows the truck,
  Pause / Resume, closing and reopening the map mid-drive, Finish with Whole trail and Just that part.
- [ ] **Road-test navigation.** Drive a route with Navigate and Voice on, tablet mounted. Note
      missed or wrong turns, prompts too early or late, and whether "Head to … on the right"
      makes sense. First drive 2026-10-25 on M-1-2: its fixes are in Done; drive again to check them.
- [ ] **Navigation order follows one recorded GPS day.** Since 2026-10-22 each GPS point counts
      for one street only, the order uses the pass where the truck spent the most time, and the
      blocks between points are inferred along highlighted streets (M-1-2: 86 of 91 blocks in
      order, jumps 16 → 11). Remaining jumps are where the truck really drove other streets. If
      the recorded day isn't how the route should be run, add a way to set the order by hand.
- [ ] **Check arrows and Start/End pins** on a real route. M-1-2: 82 of 91 blocks got a driving
      direction from the GPS; the rest need Arrows mode or stay without arrows.
- [ ] **Print a print-area page on real 11x17 paper** (2026-12-17): check street names are big enough
      to read from the cab, and whether the readable limit (tile zoom 16) is too strict or too loose.
- [ ] **Crowded streets on a one-sheet print** (2026-12-17): where many short highlighted streets bunch
      together, some names find no free spot and are left off. If that happens on real routes, add numbered
      callouts with a street list in the margin.
- [ ] **Print a handout on real 11x17 paper**, both "1 sheet, zoomed out" and "2 sheets, closer
      in", and pick which reads better for drivers.
- [ ] **Rebuild the routes whose screenshot maps were retired** (needs a Lytx Location History
      export for each): M-2-1, M-2-2, M-2-3, M-2-4, M-5-1 (Canton Recycle), MR-56 (Canton
      Recycle Side 2).
- [ ] **Confirm phone users can import a Lytx export** (2026-11-15): the file picker's type filter
      was removed (Android greyed out CSVs and "unknown type" downloads). Waiting on the phone user
      to close and reopen Route IQ and try. If it still fails, ask whether the file is greyed out,
      a red message shows, or nothing happens after picking.
- [ ] **Share a Lytx CSV to Route IQ:** the manifest's share target only takes .xlsx and .json;
      add .csv / text/csv / text/comma-separated-values (needs a WebAPK update on each device).
- [ ] **Street downloads depend on one free public server** (Overpass, overpass-api.de): 30-45 s
      per route on a normal day, sometimes failing (it now retries once and shows a timer; the
      mirrors tried were down). The real fix is a different street source, e.g. free vector map
      tiles from a fast CDN, which needs its own street-cutting since tiles have no OSM way IDs.
- [ ] **Printing pulls many map tiles from OpenStreetMap.** Fine at today's volume; if printing
      gets heavy, switch to a tile provider meant for it (OSM's usage policy).

## Service Requests (formerly Missed Collections)

- [ ] **"Under RCA Investigation" doesn't link to the RCA tracker.** Choosing it could offer to
      open an RCA case filled in with the address and request details.
- [ ] **Reason list is built for missed pickups.** Add reasons for other customer call-ins as they
      come up.
- [ ] **Bulk Pickup Requests could become a request type** here instead of its own page.
- [ ] **Default view:** consider showing only open requests, with resolved ones tucked away like
      Archived.

## Route Sheets / house lists (route sequencing groundwork)

- [ ] **RouteSmart values for commercial rear-load stops** (they share routes with residential).
- [ ] **RouteSmart Frequency_Code value** to use (unconfirmed).
- [ ] **Navusoft/Zigenx export:** column headings still needed.
- [ ] **Washington city house list:** plan to come (MR-56 only covers East Washington).
- [ ] **Import cleanup rules** (capitalization, spelled-out road types on screen / short in exports,
      N/S/E/W directions) and **RouteSmart/Navusoft exports:** confirm what's built and what's left.

- [ ] **Skills Checklist: confirm the passing rules** (2026-11-16). Built on the 1-4 key from the guideline (section
      8.2's own scale not seen yet). Driving (Phase 4) flags any category averaging under 2.5; Solo Evaluation (Phase 5)
      flags any item under 3 (a guess at where the "3+" standard applies). My Signature fills the Driver Trainer
      Manager line.

## Whole app

- [ ] **Company branding as a setting, not in the code.** The app is Route IQ; the customer's name
      and logo should come from one branding setting (later a license/customer feature). Still
      hard-coded as of 2026-10-25 (brand.js now holds the name and logo; Route Audit's PDF reads it, the
      older reports should move to it): "Earthwise Environmental Solutions" in PDF headers
      (generate-pdf.js, rca.js, route-streets.js, map-live.js prints), the logo on PDFs
      (assets/icons/ew-logo-192.png), and "Earthwise Uniform" items on the observation forms. Outside
      PDFs the app shows only the Route IQ logo since 2026-10-27 (home screen, PIN / sign-in screen).
- [ ] **Post Accident form** (Training → Development → Post Accident). A placeholder page since 2026-11-03;
      waiting on details from the safety department before building it.
- [ ] **Onboarding section** (asked 2026-11-03, not built): a day-one checklist per trainee (paperwork, Paycor,
      direct deposit, benefits with an enrollment deadline on the Agenda, safety, day-one basics), editable list,
      on the trainee card and its own page, feeding the Onboarding agenda item; Onboarding PDF. Proposed, waiting on the user.
- [ ] **Crew Out form** (Field Notes → Crew Out; under Performance until 2026-11-01). A placeholder page (cone, "under development") since
      2026-11-01; the user is working out what goes on the form and how it's laid out.
- [ ] **Shared data across tablets (Firestore).** On hold while only one tablet runs the app.
      Would let published maps, and later Service Requests and Route Sheets, sync to every tablet.
      - [ ] **Home-screen widget** (asked 2026-11-01): live numbers on the tablet's home screen (open
            service requests and the like). Android widgets need a Play Store-style app (a Trusted Web
            Activity wrapper) that can read the data, so it waits for the data to live in Firestore.
            App shortcuts (long-press the icon) were offered as a stopgap and declined.
      - [ ] **Notes reminder notifications** (asked 2026-11-02): a notification on the tablet when a
            note's Remind on date comes, even with Route IQ closed. Today reminders only show in the
            Notes list (red overdue, amber today). Needs the reminders in Firestore and a push sender
            (a scheduled Cloud Function) on top of the notification permission and service worker.
- [ ] **Google Drive sign-in is in Testing mode** in the Cloud project: anyone else who backs up or
      publishes to Drive must be added as a test user, or the app published.

- [ ] **iOS / iPad builds: Device Type** (noted 2026-11-07). Settings → Device Type (Tablet / Phone, asked on first
      open, theme.js) picks keyboard behavior. A future iOS build should add its own choices there (iPad, iPhone)
      and bring the iPad fixes over from the `ipad` branch behind them, so Android tablet and phone stay as they are.

- [ ] **Employee ID format** (noted 2026-11-07, not urgent). The company has no employee ID numbers yet. When it
      does: if they're digits only, switch the Driver Road Test's Employee ID (rt-emp-id) to the number pad
      (inputmode="numeric"), and consider adding the ID to the Trainee Roster.

## Done
- 2026-12-17: Playbook one-sheet prints list every highlighted street on the sheet in a box at the map's
  bottom right ("Streets (n)", A to Z in columns, 9 pt down to 6.5 pt for long lists, then "+ n more");
  street labels keep clear of it. A print area lists only the streets inside it.
- 2026-12-17: Playbook one-sheet prints zoomed out past tile zoom 16 (print area "1 sheet", whole route
  "1 sheet") letter every named highlighted street themselves: bold 14 px with a white edge along the
  street, repeated on long stretches, never overlapping or under the Start/End pins; crowded names retry
  at 12 px. One-sheet prints are drawn at 192 dpi.
- 2026-12-17: Playbook print area fills an 11x17 page: landscape or portrait by the box's shape, zoomed
  to fit (fractional zoom), drawn at 192 dpi; the dashed box on the map is exactly what prints. A box too
  big for readable street names (tiles below zoom 16) gets an alert when drawn, an amber bar, and at print
  "Print area on N sheets (street names readable)" or "1 sheet anyway". Header (route, label, logo) kept.
- 2026-12-17: Playbook: Publish and Print on a map with nothing highlighted (a fresh import has only
  its GPS trail) pop up "Highlight the streets first" with a Start Highlighting button, instead of a
  note in the status line that looked like nothing happened.
- 2026-12-16: Playbook import that did nothing on the tablet (box closed, no map) works after the
  update that shows import problems on the page. Cause not confirmed (full storage, or the old cached
  version); if it comes back, the message under Import says why.
- 2026-12-16: Playbook: the ⋯ menu is a grouped panel (View / Print / Edit / Map) that scrolls inside the
  map, with a close button; before, its top items (Start/End Pins, Fit, Navigate) sat under the title bar.
  Set Print Area: drag a box, the map zooms to it, Print Map offers "Just the print area" (one 11x17 sheet,
  as close in as it fits); kept per route on the device (fleetMgrPrintAreas), not in the map file. Lytx import
  reads exports that were re-saved: header row below a title, tab or semicolon separated, UTF-16, renamed
  latitude/longitude columns, data on a later Excel sheet; the share-to-app check uses the same reader.
- 2026-11-16: Skills Checklist (skills-checklist.html / skills-checklist.js, Training menu): the program's A-F skills
  word for word (plus "Uses the ELD/DVIR app correctly" under B and "Uses the onboard tablet/routing system" under E),
  (C) critical items, rated 1-4 for Phase 2, 4 or 5. Each PDF saves that phase (fleetMgrSkillsChecklist), so later
  phases show the earlier ratings and the PDF has Phase 2 / 4 / 5 columns, initials, comments, category averages,
  critical items rated 1 with corrected dates, Pass / Extend / Remove, and each phase's signatures
  (mentor, trainee, Driver Trainer Manager; Route Manager at Phase 5). "Trainer" in the guideline is called mentor in the app.
  Same day: evaluations named by what's evaluated (Equipment = Phase 2, Driving = Phase 4, Solo Evaluation = Phase 5)
  and a fourth, Recertification / Remedial Training, with its own column. Recertification uses the 3+ rule like
  Solo Evaluation, and a driver can have any number (#1, #2, ...; Which Recertification picks a new one or one done);
  the PDF shows the latest three as columns and names any older ones as being on their own PDFs.
  Later: no SOP section numbers on the form or PDF; the mentor signs only the printed copy (no pad on the form).
  Pre / Post Training (optional, under the evaluation): each saved on its own; the Post form and PDF show the change
  since Pre-Training (overall and by category), and the PDF puts them side by side (up to six rating columns).
  Employee ID is labeled (State + DL Number); Truck Type has Other with a box to name it.
- 2026-11-07: DQ Documents (Training menu, and Save and Scan / Scan License and Med Card on the Trainee Roster):
  photos of the license front and back and the medical card, scanner-style (finds the card, corners to drag,
  flattened, Scan / Color / Black & White), PDF with one document per page, not kept in Saved PDFs. The roster keeps
  only license number, class, expiration, endorsements and the medical card's issue and expiration dates (shown on
  the card, expired / expiring soon marked). Photos live in IndexedDB (routeiq-dq), are never backed up, and are
  removed 30 days after they're taken (checked every time the app opens).
- 2026-11-07: Device Type (Settings, asked the first time the app opens on a device): Tablet keeps every form as it
  was; Phone stops code and pop-ups from opening the keyboard on their own (it waits for a tap; moving on while
  typing still works), scrolls the box being typed in into view, and hides the header and tab bar while the
  keyboard is up. Not chosen yet behaves as Tablet. Number fields already open the number pad.
- 2026-11-07: Ride-Along Training (ride-along.html / ride-along.js, Training menu): one form per day in the truck
  with a driver trainee; five sections scored 1-5 or N/O (collection items follow the truck type), section and
  overall scores, strengths / work on / plan, trainer sign-off from Day 3 (with a mentor, or solo), signatures. Each PDF logs the day
  (fleetMgrRideAlongLog); the form shows earlier days and the next day number, the PDF a progress table.
- 2026-11-07: Driver Road Test (road-test.html / road-test.js): the 49 CFR 391.31 road test. The eight required
  operations rated S / U / N/A (coupling marked "doesn't apply" unless there are combination units), result, examiner
  signature; the PDF adds the Certification of Road Test (391.31(f) wording) when passed. SSN is written in by hand,
  never stored; examiner name, title and organization / address fill in from Settings → My Signature
  (title and organization added there as optional fields), or are typed on the form.
- 2026-11-07: Playbook: Import Lytx GPS Export takes any file name (read by its contents, CSV or Excel;
  route and label typed in the Import box), and Sort by has All (the default, every map in route order).
- 2026-11-07: iPad changes (suggestions dropdown, Display Size, 600px form grid, legend fix) taken off main and
  firebase-integration to recheck Android features; kept on the ipad and ipad-firebase branches.
- 2026-11-03: Work days (work-days.js): no work on New Year's Day, Memorial Day, the 4th of July, Labor Day,
  Thanksgiving, Christmas Day; a weekday holiday makes that week's Saturday a make-up work day. Trainee
  observations land on work days (holiday on a day, Saturday back to Friday unless make-up, Sunday on to
  Monday); repeating agenda items move off holidays (every-weekday ones skip it and show on the make-up
  Saturday); the Agenda says "Thanksgiving: no work" / "Make-up work day" under the date.
- 2026-11-03: Trainee Roster: observations are 5 / 15 / 30 / 60 / 90 Day (10 Day became 15 Day; a logged 10 Day counts
  as the 15 Day); new milestones Defensive Driving, Fueling Procedure, Tablet Training, PPE and Uniforms (with shirt and
  pants sizes), and PPE and safety rules renamed Safety rules; a new trainee gets Agenda items (Onboarding on the start
  date, one per observation on its due date) that move with the start date and tick with the roster both ways; older
  trainees get them from Add Agenda Reminders on their card. Also: phone, email, emergency contact, specific roles,
  Transmission Restriction, Trainer renamed Mentor.
- 2026-11-02: Agenda: Carried over (earlier items with open action items or past due) with Move to
  today; Repeat (weekdays, weekly, every 2 weeks, monthly; days show until touched, then save on
  their own); templates (Driver Huddle, Safety Meeting, Account Review, Trainee Check-in, Save as
  Template); Who on each action item; Outcome / Decisions; Linked to trainees and accounts (listed on
  their cards, opening the item); Agenda PDF with an optional sign-in sheet. Recycle calendar's
  header icon is now a green recycle symbol (the calendar icon clashed with the Agenda).
- 2026-11-02: Agenda (header hexagon icon beside the gauge, and Field Notes → Agenda on every mode): a
  day planner of agenda items (Date, Topic, Objectives, Action Items, Due Date, Notes), all editable,
  action items tick off on the card, search across every item; in backups.
- 2026-11-02: KPI Dashboard follows the mode: Training (trainees, observations on time, over time,
  by trainer, milestones) and Commercial (accounts, reviews, onboarding, requests at accounts, site
  visits, by service) cards; Residential keeps the route-work cards.
- 2026-11-02: Header mode button (letter T / R / C) switches the menu side in one tap; Settings'
  gear moved to the menu footer beside Saved PDFs; a gauge in the header opens the Dashboard.
- 2026-11-02: Menu sides Training | Residential | Commercial, picked in Settings → Menu Side (moved
  there from the top of the menu the same day; the menu heading names the side). Training: Trainee Roster
  (start date, trainer, status, 10/30/60/90 Day observations from the Observation log, milestones,
  Sign-Off PDF) and Trainee Observation (the Observation form with trainee roles only); Employee
  Write-Up under Development. Commercial: Commercial Accounts (service, days, contact, review date,
  onboarding, site visits, the address's service requests). Notes on every side.
- 2026-11-02: Service Requests: Move out pile gets the trash can icon; new Bio-Waste reason with a
  biohazard icon; a search that's a reason name ("move out pile", "move") finds requests given that
  reason, not ones that only mention the words in their notes; Edit / Delete under the pills on the
  right of an open card; addresses and towns capitalized as typed (also New Customers, Bulk Pickup),
  and on entries saved before (fixed each time one of those pages opens).
- 2026-11-02: Navigation: Heading Up map while following; custom back-up distance per back-up
  (press and hold its R; published with the map as backDist).

- 2026-11-02: A red dot on the menu button (while the menu is closed) and next to Notes in the
  menu when a note's reminder is today or overdue; clears when it's marked Done.
- 2026-11-01: New menu section Field Notes (after Safety): Crew Out moved there, and Notes, the route
  manager's notepad: notes with an optional Remind on date (overdue red, today amber, soonest first),
  Done list, search, saves as you type; kept on the tablet (fleetMgrNotes) and in backups.
- 2026-11-01: Dates everywhere are Month / Day / Year dropdowns (date-select.js) in place of the
  calendar pop-up, including dates added by scripts (Incident Report vehicles, RCA evidence, Route Audit).
  Times are hh : mm boxes (number keypad) with AM / PM and Now in place of the clock pop-up; tapping a
  date or time title goes to its first box instead of opening a pop-up.
- 2026-11-01: Observations are one form (Performance → Observation): L.O.B. (Residential default,
  Commercial) and Role (Driver, Helper, Driver Trainee, Helper Trainee) show only that role's sections;
  Commercial adds Equipment Type (now printed) and offers driver roles only; trainees add Training Period.
  The five old forms are gone; their drafts and pins move over on first start. PDFs titled from the
  choices ("Commercial Driver Trainee Observation") and still two pages.
- 2026-11-01: Menu heading Route Management renamed Performance (Observations, RCA, Route Audit,
  Employee Write-Up).
- 2026-11-01: Service Requests: Reported by Driver box (stays ticked for the next entry), a
  "Reported by driver" chip, a Reported By filter, and a CSV column. KPI: request counts, trend, reasons,
  routes and repeat addresses are customer requests only; a new Reported by drivers card. Requests
  logged before 2026-11-01 count as customers' (tick Reported by Driver on the saved entry, next to
  Contacted Boro / Twp, to move one).
- 2026-11-01: Settings sections (Appearance, My Signature, Backup) start closed and open with a tap on
  their title; leaving Settings closes them all again.
- 2026-11-01: My Signature (Settings): the route manager's printed name and signature, saved on the
  tablet (in backups), fill in the route manager's signature on every form that has one (Observer on
  the five observations, Inspector on Safety Lane, Supervisor on Incident Report, Route Manager on
  Employee Write-Up). Each of those has Leave signature blank, for a copy signed by hand once printed
  (kept with the draft). Route Audit has no on-screen signature (OM / GM signs by hand), so no box.
- 2026-11-01: Navigation fixes from tests 4-6. Between blocks that don't touch, the way the trail
  really drove (downloaded streets that aren't highlighted count; a straight line where the trail went
  straight and no street is loaded), not the shortest highlighted way (Woodland/Allison detours, Hazel
  and Maple false back-ups). A block's place in the order is when the truck set off along it (Lawrence
  nosed onto early). Back-up setups read from the trail (Lark: pull past, back left). Blue ending at
  red is backed to the red line; while backing the banner says Back down X and Pull forward waits for
  the end. Off route after 6 s or 60 m off (was 12 s). Navigate re-reads the trail with the latest
  rules each start. Hand-named street labels lettered like the map's own.
- 2026-11-01: Every PDF's signatures now look like Employee Write-Up's: one signer to a row, the drawn
  signature on a long line, the date (and time) on a short line beside it, title and printed name
  below (observations, Safety Lane, Incident Report; the OM / GM lines match). Still signed on screen.
- 2026-11-01: Employee Write-Up (Route Management → Employee Write-Up): the paper infraction /
  write-up as a form. Employee, date, route, infraction, warning type (verbal, written, final),
  description, course of action, optional employee comments (blank lines on the PDF when empty).
  The route manager signs on screen; the employee signs and dates the printed PDF by hand.
  Generate PDF only (no Send in this version).
- 2026-10-27: Incident Report scans and photos. Scan Driver's License (the barcode on the back) fills the
  name, license number, expiration (and address for another driver); Scan Insurance Card reads the
  card's text and offers each field to check before filling. Scene photos (camera or gallery, with
  captions) are kept with the report's draft and printed two across in its PDF. All on the tablet.
- 2026-10-27: Incident Report (Safety → Incident Report): the paper vehicle accident report as a form.
  Driver, vehicle (damage areas), passengers and other vehicles (up to 4 each, as counted), the
  accident (follow-ups only when they apply), injuries and damage, description, a diagram drawn
  over a street template, other information, driver and supervisor statements with signatures. Its
  PDF is in the house format and goes to Saved PDFs. The paper form's fax fields were left out.
- 2026-10-27: Route IQ logo instead of Earthwise's on the home screen (faint, with all tabs closed;
  navy on light, white on dark) and the PIN screen. PDFs keep the Earthwise logo.
- 2026-10-27: Blue always means back up: a blue street the GPS never caught being backed down (the
  truck only seen stopped at its corner) still goes in the driving order, backed into on first
  reaching that corner. M-1-2 with the driver's 10-27 run: Lark at Glenn, and Lawrence then Poplar
  as set up before. Replace GPS Trail now clears deleted reversals and hand-set arrows.
- 2026-10-27: Record My Drive (Edit Map → ⋯, or Record a Drive on the Map Lens page for a new
  route): the tablet's own GPS breadcrumbs become the trail, with no Lytx export. Pause / Resume,
  Follow Me, Finish (whole trail, or just the part it covers) and Cancel; the recording is saved as
  it goes and comes back paused if the map or app is closed; streets along the drive download at
  Finish.
- 2026-10-26: Navigation reads M-1-2's drawn trail the way it's driven: turnarounds partway down a
  block (and ones reached through another street, like Liberty off Lark), a blue line drawn over the
  start of a block speaks for that stretch, back-ups say how they're set up ("Turn right onto
  Lawrence, then back down Lawrence", "Back to the left down Poplar", "Pull forward out of …"), and
  Draw Route's Finish replaces the visit that was redrawn. Arrows mode: tap an R to switch back-up /
  turnaround; press and hold for a menu with Delete (not driven here), which takes the stray stretch
  out of the order and its trip out of the trail.
- 2026-10-26: Navigation: a turn 100 ft or less after the one before is announced with it ("…, then
  turn left onto …", Then line highlighted, arrow through both corners); green is a fixed "No
  collection area" (driven through, banner says "No collection — keep going"); street note bubbles
  can be dragged in Edit Map, with a leader and arrowhead to the street on screen and on prints.
- 2026-10-26: Route Audit (Route Management → Route Audit): General Information, Recap of Service
  Issues and Scheduled Bulk Pickups (worked out from Service Requests, RCA, Bulk Pickup and New
  Customers), Mapping Issues, Accident / Incident / Injury, Breakdown Report, Recognition, Future
  Service Concerns; Save Form / Send make a PDF in the house format, kept in Saved PDFs.
- 2026-10-25: Menu reorganized (KPI, Route Management with Observations / RCA / Route Audit, Services,
  Routing, Safety); app named Route IQ; repo made private (GitHub Pro); firebase-integration brought
  up to date with main. Service Requests: Open cards light red when collapsed, bulk pickups at the
  same address shown on the card, MSW / RCY reasons split with trash / recycle icons on the pills
  and beside Resolved.
- 2026-10-25: Street notes (Edit Map → ⋯ → Street Note): a bubble pointing at the street on the map
  and on prints, and a line in navigation's banner (not spoken).
- 2026-10-25: Blue is "Back up" (fixed legend; navigation backs up on blue streets and pulls forward
  leaving them); navigation goes full screen (a tap on the map goes back in after a back gesture);
  the next turn is drawn on the streets (arrow along the corner, amber for a back-up) instead of
  a circle whose left/right arrow pointed wrong unless heading north.
- 2026-10-25: Road-test fixes and general improvements: navigation only moves forward (fixes the G Alley
  loop and the jumps back after a turnaround), says "Return to <street>" off route; pull-down-to-refresh
  off; voice starts on; "Back up" by default with an amber banner (turnarounds marked in Arrows mode);
  red "Not passable"; Name a Street; Line tool, drawn lines in navigation, dead ends backed into;
  Service Requests in tiers (open RCA first), Assigned To, one card per address with its earlier
  requests and a spelling check on save; RCA cards collapse.

- 2026-10-22: Navigation shows the next turn early: a big countdown, a "Then" line for the turn
  after, and a pulsing marker at the corner. The voice waits until the turn has been on screen
  2 s. Gaps between sections follow highlighted streets (M-1-2 "Head to" jumps 11 → 2).
- 2026-10-22: Map Lens: delete a map (card trash icon or ⋯ → Delete Map); route list search and
  sort; GPS exports shared to Route IQ go to Map Lens; old screenshot drafts cleared; street
  download retries once with a timer.
- 2026-10-22: GPS trail visible on every part of the map; street taps pick the right street;
  Rename / Label for maps; Publish on the tablet without Drive.
- 2026-10-22: New PIN, kept only as a fingerprint (hash) in the code; earlier PINs no longer work.
  The PIN screen is a convenience lock for a shared tablet, not real security.
