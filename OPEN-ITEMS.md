# Route IQ: open items

Things that still need deciding, testing in the field, or building. Newest notes at the end of
each section. When an item is done, move it to **Done** at the bottom with the date.

## Up next (listed 2026-10-25, in working order)

From the first road test of Navigate on M-1-2 and a round of general improvements.

1. [x] **Navigation loop and backward jumps (bug).** *Fixed 2026-10-25.* On M-1-2 an unnamed street (really G Alley,
       split into several odd-angled pieces) sent navigation into an endless loop. Afterwards, a
       side street taken to turn around made it jump back to streets already done and drop the
       turn being worked toward. Fix: connected unnamed pieces count as one road, progress only
       moves forward, a detour keeps the target ("Return to …"), and skipping ahead on purpose
       still follows after a few seconds. Test as one chain: G Alley, side-street turnaround,
       back on route.
2. [x] **Turn off pull-down-to-refresh** *(done 2026-10-25)* everywhere, so a stray swipe can't wipe a half-filled
       form. Updates still come by closing and reopening the app.
3. [x] **Navigation voice starts on** *(done 2026-10-25)*; mute lasts only until the next Navigate.
4. [x] **"Back up" instead of "Turn around"** *(done 2026-10-25)* by default, spoken and with an amber banner and a
       backing icon. In Edit Map a back-up spot can be switched to a real turnaround
       (cul-de-sac / wide street); saved with the map.
5. [x] **Red "Not passable" highlight** *(done 2026-10-25)* for closed roads and roads on the map that aren't really
       there. Legend entry, shows on prints; navigation never routes through it or turns around on
       it (fixes Lark St: mark past the dead end red, nav says "Back up").
6. [x] **Name unnamed streets** *(done 2026-10-25)* in Edit Map; connected unnamed pieces take the name too. Used by
       navigation, labels and prints.
7. [x] **Point-to-point drawing:** *(done 2026-10-25)* tap points for clean straight segments, Undo removes the last
       point. Navigation follows a drawn dead end as a back-up leg ("Back up on Lark St").
8. [x] **Service Requests sort in tiers:** *(done 2026-10-25)* open under RCA pinned to the top, then open, then
       resolved; the chosen sort applies within each tier. A grouped address counts as open if
       any of its requests is, and goes to the RCA tier if any is open under RCA.
9. [x] **"Assigned To" on Service Requests:** *(done 2026-10-25)* defaults to Route Manager; choosing Driver makes a
       name box required. Names already used are suggested as you type, and the driver shows on
       the collapsed card.
10. [x] **Repeat addresses group into one card:** *(done 2026-10-25)* the newest request on top with its pills, then a
        "Previous Service Requests" heading listing dates; tapping a date opens that request
        (issues, resolved and when, yellow tagged, RCA, notes). Addresses match despite small
        spelling differences ("Ave" / "Avenue"). On save, a near match asks "Did you mean …?" and
        a brand-new address asks to confirm the spelling.
11. [ ] **RCA entries collapse** like Service Request cards.
12. [ ] *(later)* **Print areas:** drag one or more boxes (e.g. one per town); each prints as its own 11x17
        sheet, with an optional overview inset. Suggests boxes around clusters of highlighted
        streets to adjust. Open question: were the "200+ pages" sheets of paper (a bug) or the
        tile download count?
13. [ ] *(later)* **Move GPS points by hand:** a Move GPS Points mode; dots show when zoomed in, drop snaps
        to the nearest street (hold to place freely), Undo; order and arrows recalculate. Open
        question: also "Snap a section" (box drifted points, pick their street)?

## Map Lens (Routing → Map Lens)

- [ ] **Road-test navigation.** Drive a route with Navigate and Voice on, tablet mounted. Note
      missed or wrong turns, prompts too early or late, and whether "Head to … on the right"
      makes sense. First drive 2026-10-25 on M-1-2: findings are in Up next.
- [ ] **Navigation order follows one recorded GPS day.** Since 2026-10-22 each GPS point counts
      for one street only, the order uses the pass where the truck spent the most time, and the
      blocks between points are inferred along highlighted streets (M-1-2: 86 of 91 blocks in
      order, jumps 16 → 11). Remaining jumps are where the truck really drove other streets. If
      the recorded day isn't how the route should be run, add a way to set the order by hand.
- [ ] **Check arrows and Start/End pins** on a real route. M-1-2: 82 of 91 blocks got a driving
      direction from the GPS; the rest need Arrows mode or stay without arrows.
- [ ] **Print a handout on real 11x17 paper**, both "1 sheet, zoomed out" and "2 sheets, closer
      in", and pick which reads better for drivers.
- [ ] **Rebuild the routes whose screenshot maps were retired** (needs a Lytx Location History
      export for each): M-2-1, M-2-2, M-2-3, M-2-4, M-5-1 (Canton Recycle), MR-56 (Canton
      Recycle Side 2).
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

## Whole app

- [ ] **Shared data across tablets (Firestore).** On hold while only one tablet runs the app.
      Would let published maps, and later Service Requests and Route Sheets, sync to every tablet.
- [ ] **Google Drive sign-in is in Testing mode** in the Cloud project: anyone else who backs up or
      publishes to Drive must be added as a test user, or the app published.

## Done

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
