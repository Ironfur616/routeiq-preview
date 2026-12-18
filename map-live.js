/* Live route maps in Playbook (map-lens.html): a route's streets highlighted on OpenStreetMap,
   built from a Lytx GPS export instead of screenshots.

   Import: a Lytx location-history export (.xlsx or .csv: date, time, type, latitude, longitude,
   speed(mph)...) is read on the device. Its "GPS Trail" rows, one every 30 seconds, are kept
   from leaving the yard (the first "Geofence End") to getting back (the last "Geofence Start").
   Any file name will do: the file is read by what's in it, and the route and label are typed in
   the Import box (a map's own Replace Trail keeps its route). The export
   also holds the truck, the yard and driving events, so it stays on this device: the trail lives
   only in the draft and is never published.

   Streets: OpenStreetMap's streets near the trail (the slow, collection-speed part of it) come
   from the Overpass API, cut into blocks from intersection to intersection. The download can take
   most of a minute, so it's kept in Cache Storage (routeiq-streets) per route. Load Streets Here
   adds the streets in view, for anything the truck didn't pass that day.

   Editing: tap a block to highlight it (tap it again to clear it, or with another color to
   recolor it); drag to highlight every block the finger passes. Draw is freehand, for what OSM
   doesn't have; Line draws straight from tap to tap (a tap near a street corner snaps to it, so
   the line joins the streets), finished with Done or a tap on its last point. Erase clears the blocks it touches and only the touched part of a freehand line.
   Two fingers always pan and zoom, and a second finger cancels what the first one started. Move
   pans with one finger. Yellow is the basic route street; green is "No collection area": still
   driven (navigation goes through it to get places) but nothing is picked up, which the banner says.
   Blue is "Back up": navigation says to back up on a blue street wherever it is, whatever the
   GPS trail shows, and pull forward on leaving it the way it came.
   Red is "Not passable": closed, or on the map but not really there. Navigation, the driving
   order, arrows and the Start / End pins leave red streets out.

   Name a Street (⋯) names a highlighted street OSM has no name for (or corrects one); an unnamed
   street's connected unnamed pieces take the name too. Hand-given names (nm) are used by
   navigation and are labeled on the map and on prints, since the map tiles can't show them.

   Draw Route (⋯) draws the route the way it's really driven, tap by tap along the highlighted
   streets, and splices it into the GPS trail (see Draw Route below). Record My Drive (⋯, or
   Record a Drive on the list for a new route) makes the trail from the tablet's own GPS while
   the route is driven (see Record My Drive below).

   Drawn lines (Draw and Line) are part of the driving order like blocks ("s:<index>"): they get
   a direction and time from the trail and the name of the street they start from.

   Street Note (⋯) puts a short note on a highlighted street or drawn line ("Back down, 2 stops"):
   a bubble pointing at it on the map and on prints, and a line in navigation's banner while
   that street is next or being driven. Not spoken. While editing, a bubble can be dragged anywhere
   (noteAt); a leader line and arrowhead then run from it to the street, on screen and on prints.

   The trail's time order also gives each highlighted block a direction of travel (arrows,
   off by default; Arrows mode sets them by hand) and the route's Start and End pins (on by
   default, dragged to adjust). Print Map makes the 11x17 handout from OpenStreetMap itself, so
   street names print.

   Drafts are kept in localStorage (fleetMgrRouteMaps, so they're in backups). Publish saves
   <route>.route.json (highlights only); once committed to assets/Maps/ and listed in
   map-library.js, every device has it, and the draft is dropped when the library holds one at
   least as new. Highlighted lines are kept in the drafts and files themselves, so viewing a map
   never needs the street download. */
(function () {
    "use strict";

    var DRAFTS_KEY = "fleetMgrRouteMaps";
    var SHEETS_KEY = "fleetMgrRouteStreets";
    var STREETS_CACHE = "routeiq-streets";
    // The main public Overpass server, tried twice: its wait is mostly its own queue (a small query
    // can take as long as a whole route), and the mirrors tried in 2026 failed or timed out
    var OVERPASS = [
        { url: "https://overpass-api.de/api/interpreter", wait: 100000 },
        { url: "https://overpass-api.de/api/interpreter", wait: 100000, pause: 4000 }
    ];
    var HIGHWAYS = "primary|secondary|tertiary|unclassified|residential|living_street|service|road";
    var CELL = 0.004;       // degrees: the squares of map the street download covers (~400 m)
    var MAX_CELLS = 200;
    var SLOW_MPH = 25;      // collection speed; faster is driving between places
    var COLORS = { y: "#FFE500", b: "#1E90FF", g: "#22C55E", r: "#DC2626" };
    var COLOR_NAMES = { y: "Yellow", b: "Blue", g: "Green", r: "Red" };
    var NOT_PASSABLE = "Not passable";
    var BACK_UP = "Back up";
    var NO_COLLECTION = "No collection area";
    var LINE_PX = 12;       // highlighter width on screen at any zoom
    var HIT_PX = 22;        // how near a tap has to land to a street
    var ERASE_PX = 18;
    var DRAW_STEP_PX = 3;

    var lib = window.MapLibrary;
    if (!lib || !window.L) return;

    var listEl = document.getElementById("mlv-list");
    var countEl = document.getElementById("mlv-count");
    var messageEl = document.getElementById("mlv-message");
    var fileInput = document.getElementById("mlv-import-file");

    /* ---------- Helpers ---------- */

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function round5(n) {
        return Math.round(n * 1e5) / 1e5;
    }

    function routeKey(route) {
        return String(route || "").trim().replace(/^route\s+/i, "").toLowerCase();
    }

    function title(route, label) {
        return "Route " + route + (label ? " · " + label : "");
    }

    function routeSheet(route) {
        try {
            var list = JSON.parse(localStorage.getItem(SHEETS_KEY) || "[]");
            var k = routeKey(route);
            return (Array.isArray(list) ? list : []).filter(function (r) {
                return r && routeKey(r.route) === k;
            })[0] || null;
        } catch (e) {
            return null;
        }
    }

    function bboxOf(g) {
        var b = [Infinity, Infinity, -Infinity, -Infinity];
        g.forEach(function (p) {
            if (p[0] < b[0]) b[0] = p[0];
            if (p[1] < b[1]) b[1] = p[1];
            if (p[0] > b[2]) b[2] = p[0];
            if (p[1] > b[3]) b[3] = p[1];
        });
        return b;
    }

    function distToSegment(px, py, ax, ay, bx, by) {
        var dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        var t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
        var x = ax + t * dx - px, y = ay + t * dy - py;
        return Math.sqrt(x * x + y * y);
    }

    /* ---------- Drafts and published maps ---------- */

    function loadDrafts() {
        try {
            var data = JSON.parse(localStorage.getItem(DRAFTS_KEY) || "{}");
            return data && typeof data === "object" && !Array.isArray(data) ? data : {};
        } catch (e) {
            return {};
        }
    }

    function draftFor(route) {
        var all = loadDrafts(), k = routeKey(route);
        for (var name in all) if (routeKey(name) === k) return all[name];
        return null;
    }

    function saveDraft(route, draft) {
        var all = loadDrafts(), k = routeKey(route);
        Object.keys(all).forEach(function (name) { if (routeKey(name) === k) delete all[name]; });
        if (draft) all[route] = draft;
        try {
            localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
            return true;
        } catch (e) {
            showProblem(storageFullText("saved"));
            return false;
        }
    }

    // What's using this device's app storage (localStorage, about 5 MB in all), for the "full" message
    function storageFullText(what) {
        var total = 0, maps = 0, count = 0;
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i), n = (k.length + (localStorage.getItem(k) || "").length) * 2;
                total += n;
                if (k === DRAFTS_KEY || k === PUBLISHED_KEY) maps += n;
            }
            count = Object.keys(loadDrafts()).length + Object.keys(loadLocalPublished()).length;
        } catch (e) { /* sizes unknown */ }
        function mb(n) { return n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
        return "This device's storage is full, so the map couldn't be " + (what || "saved") + "." +
            (total ? " Route IQ is using " + mb(total) + ", and " + count + " route map" + (count === 1 ? "" : "s") +
                " on this tablet (drafts and published copies) take " + mb(maps) + " of it." : "") +
            (!total || maps > total / 3 ? " Delete maps you no longer need (the trash icon on a map's card), then try again."
                : " Most of that isn't maps, so deleting maps won't free enough. Report this message.");
    }

    // A problem shown where it can be seen: the map's status line when the map is open, and the
    // message under Import / Record on the page (the map window may never have opened)
    function showProblem(text) {
        if (dialog.open) say(text);
        // The Publish window covers the map's status line: its own message line shows it
        if (publishDialogEl.open) publishStatus.textContent = text;
        messageEl.textContent = text;
        if (!dialog.open && messageEl.scrollIntoView) messageEl.scrollIntoView({ block: "center" });
    }

    // Maps published on this tablet (Publish): the same shape as a library file, plus the GPS trail,
    // kept so the map can be edited again (it never goes into a file that leaves the tablet).
    // In localStorage under fleetMgr..., so they're in backups.
    var PUBLISHED_KEY = "fleetMgrRouteMapsPublished";

    function loadLocalPublished() {
        try {
            var data = JSON.parse(localStorage.getItem(PUBLISHED_KEY) || "{}");
            return data && typeof data === "object" && !Array.isArray(data) ? data : {};
        } catch (e) {
            return {};
        }
    }

    function localPublishedName(route) {
        var k = routeKey(route);
        return Object.keys(loadLocalPublished()).filter(function (r) { return routeKey(r) === k; })[0] || null;
    }

    // quiet: the caller reports a full device itself
    function saveLocalPublished(route, m, quiet) {
        var all = loadLocalPublished(), k = routeKey(route);
        Object.keys(all).forEach(function (name) { if (routeKey(name) === k) delete all[name]; });
        if (m) all[route] = m;
        try {
            localStorage.setItem(PUBLISHED_KEY, JSON.stringify(all));
            return true;
        } catch (e) {
            if (!quiet) showProblem(storageFullText("published"));
            return false;
        }
    }

    var published = {};
    function libraryMap(name) {
        if (!published[name]) {
            published[name] = fetch(lib.liveUrl(name), { cache: "no-cache" })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (m) { return m && Array.isArray(m.blocks) ? m : null; })
                .catch(function () { return null; });
        }
        return published[name];
    }

    // The route's published map: the app library's file or this tablet's, whichever is newer
    // (the tablet's is marked local)
    function publishedMap(route) {
        var name = lib.findLive(route), localName = localPublishedName(route);
        var local = localName ? loadLocalPublished()[localName] : null;
        return (name ? libraryMap(name) : Promise.resolve(null)).then(function (m) {
            if (local && Array.isArray(local.blocks) && (!m || (local.updated || 0) >= (m.updated || 0))) {
                return Object.assign({}, local, { local: true });
            }
            return m;
        });
    }

    // A route's published map and local draft; a draft the library has caught up with is dropped
    function current(route) {
        return publishedMap(route).then(function (pub) {
            var draft = draftFor(route);
            if (draft && pub && (pub.updated || 0) >= (draft.updated || 0)) {
                saveDraft(route, null);
                draft = null;
            }
            return { lib: pub, draft: draft };
        });
    }

    function statusText(state) {
        if (state.draft && state.draft.published) return "Published, waiting for the app update";
        if (state.draft) return "Draft on this device";
        if (state.lib) return state.lib.local ? "Published on this tablet" : "Published";
        return "Not started";
    }

    // Published files list blocks; drafts keep them by id
    function fromFile(m) {
        var blocks = {};
        (m.blocks || []).forEach(function (b) {
            var copy = { c: b.c, n: b.n || "", g: b.g };
            if (b.d) copy.d = b.d;
            if (b.ob) copy.ob = b.ob;
            if (b.reach) copy.reach = b.reach;
            if (b.tb != null) copy.tb = b.tb;
            if (b.nm) copy.nm = 1;
            if (b.note) copy.note = b.note;
            if (b.noteAt) copy.noteAt = b.noteAt;
            if (b.de) copy.de = b.de;
            if (b.dm != null) copy.dm = b.dm;
            if (b.t != null) copy.t = b.t;
            blocks[b.id] = copy;
        });
        return {
            route: m.route, label: m.label || "", updated: m.updated || 0,
            legend: { b: (m.legend || {}).b || "", g: (m.legend || {}).g || "" },
            blocks: blocks, strokes: (m.strokes || []).slice(), trail: (m.trail || []).slice(),
            start: m.start || null, end: m.end || null,
            turnarounds: listToSet(m.turnarounds),
            skip: listToSet(m.skip),
            backDist: backDistOf(m.backDist),
            // Maps published before pins and arrows existed get the defaults
            show: m.show ? { markers: !!m.show.markers, arrows: !!m.show.arrows } : Object.assign({}, DEFAULT_SHOW)
        };
    }

    // How far the truck backs at a back-up set by hand (meters, by the reversal's spot); anything
    // that isn't a sensible distance is dropped
    function backDistOf(src) {
        var out = {};
        Object.keys(src || {}).forEach(function (k) {
            var m = Number(src[k]);
            if (m > 0 && m < 5000) out[k] = Math.round(m * 10) / 10;
        });
        return out;
    }

    // ["a", "b"] → { a: true, b: true }, for keys kept as a list in files
    function listToSet(list) {
        var set = {};
        (Array.isArray(list) ? list : []).forEach(function (k) { set[k] = true; });
        return set;
    }

    /* ---------- Reading a Lytx export ---------- */

    // An Excel workbook or CSV text, told apart by what's inside rather than the file's name; the
    // rows start at the header row, wherever it is (map-library.js gpsRows)
    function readRows(file) {
        return file.arrayBuffer().then(function (buf) {
            if (!buf.byteLength) throw new Error("That file is empty. If it came from Google Drive or email, download it to the tablet first, then import it.");
            var rows = lib.gpsRows(buf);
            if (!rows) throw new Error("This file has no latitude and longitude columns. In Lytx, export the vehicle's Location History (Detailed History) as CSV or Excel, and import that file without changing it.");
            return rows;
        });
    }

    // A time of day as a fraction of a day: an Excel time, or text like "2:18:47 PM" / "14:18:47"
    function dayFraction(time) {
        if (typeof time === "number") return time % 1;
        var m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?/i.exec(String(time || ""));
        if (!m) return 0;
        var h = Number(m[1]) % 24;
        if (m[4] && /^p/i.test(m[4]) && h < 12) h += 12;
        if (m[4] && /^a/i.test(m[4]) && h === 12) h = 0;
        return (h * 3600 + Number(m[2]) * 60 + Number(m[3] || 0)) / 86400;
    }

    // Seconds since 1970 from Excel serial days or text dates and times. Lytx gives local clock
    // times, so a serial's day and time are read as this device's local time.
    function timeOf(date, time) {
        if (typeof date === "number") {
            var days = (time === "" || time == null ? date : Math.floor(date) + dayFraction(time));
            var utc = new Date(Math.round((days - 25569) * 86400) * 1000);
            return Math.round(new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(),
                utc.getUTCHours(), utc.getUTCMinutes(), utc.getUTCSeconds()).getTime() / 1000);
        }
        if (typeof time === "number") {
            var s = Math.round((time % 1) * 86400);
            time = Math.floor(s / 3600) + ":" + ("0" + Math.floor(s / 60) % 60).slice(-2) + ":" + ("0" + s % 60).slice(-2);
        }
        var t = Date.parse((String(date || "") + " " + String(time || "")).trim());
        return isNaN(t) ? NaN : Math.round(t / 1000);
    }

    // A coordinate from a cell: a number, or text that may use a decimal comma
    function coord(v) {
        if (typeof v === "number") return v;
        return parseFloat(String(v == null ? "" : v).trim().replace(",", "."));
    }

    function lytxTrail(rows) {
        var head = (rows[0] || []).map(function (h) { return String(h).replace(/^﻿/, "").trim().toLowerCase(); });
        function col(test) {
            for (var i = 0; i < head.length; i++) if (test(head[i])) return i;
            return -1;
        }
        var cLat = col(lib.isLatName);
        var cLng = col(lib.isLngName);
        if (cLat < 0 || cLng < 0) throw new Error("This file has no latitude and longitude columns. Export Location History from Lytx.");
        var cType = col(function (h) { return h === "type" || h === "event type" || h === "event_type"; });
        var cDate = col(function (h) { return h === "date" || (/^date\b/.test(h) && h.indexOf("time") < 0); });
        var cTime = col(function (h) { return h === "time" || (/^time\b/.test(h) && h.indexOf("zone") < 0); });
        // One column with both, when there's no separate date
        if (cDate < 0) {
            cDate = col(function (h) { return /date.?time|timestamp/.test(h); });
            cTime = -1;
        }
        var cSpeed = col(function (h) { return /^speed\b/.test(h) && h.indexOf("limit") < 0 && h.indexOf("max") < 0; });
        var cVehicle = col(function (h) { return h === "vehicle_name" || h === "vehicle" || h === "vehicle name"; });
        var cHeading = col(function (h) { return h === "heading"; });

        var recs = rows.slice(1).map(function (r) {
            return {
                type: cType >= 0 ? String(r[cType]).trim() : "GPS Trail",
                lat: coord(r[cLat]), lng: coord(r[cLng]),
                mph: cSpeed >= 0 ? parseFloat(r[cSpeed]) || 0 : 0,
                t: cDate >= 0 ? timeOf(r[cDate], cTime >= 0 ? r[cTime] : 0) : NaN,
                vehicle: cVehicle >= 0 ? String(r[cVehicle]).trim() : "",
                heading: cHeading >= 0 && r[cHeading] !== "" ? parseFloat(r[cHeading]) : NaN
            };
        }).filter(function (r) { return isFinite(r.lat) && isFinite(r.lng) && (r.lat || r.lng); });
        if (recs.every(function (r) { return isFinite(r.t); })) recs.sort(function (a, b) { return a.t - b.t; });

        // From leaving the yard to getting back, when the export shows both
        var from = 0, to = recs.length - 1;
        var left = -1, back = -1;
        recs.forEach(function (r, i) {
            if (left < 0 && /geofence end/i.test(r.type)) left = i;
            if (left >= 0 && i > left && /geofence start/i.test(r.type)) back = i;
        });
        if (left >= 0) from = left;
        if (back > left) to = back;
        function trailIn(list) {
            var gps = list.filter(function (r) { return /gps trail/i.test(r.type); });
            return gps.length >= 2 ? gps : list;
        }
        var trailRows = trailIn(recs.slice(from, to + 1));
        // The yard's geofence didn't frame the day (a different geofence, or the export started
        // mid-route): the whole file, rather than nothing
        if (trailRows.length < 2) { trailRows = trailIn(recs); left = -1; }
        if (trailRows.length < 2) throw new Error("This file doesn't have a GPS trail in it (" + recs.length + " rows with a location). Check the date range in Lytx and export again.");

        var t0 = isFinite(trailRows[0].t) ? trailRows[0].t : 0;
        return {
            trail: trailRows.map(function (r) {
                // [lat, lng, mph, seconds from the start, heading in degrees (-1 when not given)]
                return [round5(r.lat), round5(r.lng), Math.round(r.mph), isFinite(r.t) ? r.t - t0 : 0,
                    isFinite(r.heading) ? Math.round(r.heading) : -1];
            }),
            start: isFinite(trailRows[0].t) ? new Date(trailRows[0].t * 1000) : null,
            end: isFinite(trailRows[trailRows.length - 1].t) ? new Date(trailRows[trailRows.length - 1].t * 1000) : null,
            vehicle: trailRows[0].vehicle || "",
            trimmed: left >= 0
        };
    }

    /* ---------- Streets from OpenStreetMap ---------- */

    function overpass(query) {
        var i = 0;
        function attempt() {
            var server = OVERPASS[i];
            var ctrl = window.AbortController ? new AbortController() : null;
            var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, server.wait) : null;
            return fetch(server.url, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: "data=" + encodeURIComponent(query),
                signal: ctrl ? ctrl.signal : undefined
            }).then(function (r) {
                clearTimeout(timer);
                if (!r.ok) throw new Error("Street server answered " + r.status);
                return r.json();
            }).catch(function (err) {
                clearTimeout(timer);
                if (++i < OVERPASS.length) {
                    return new Promise(function (resolve) { setTimeout(resolve, OVERPASS[i].pause || 0); }).then(attempt);
                }
                throw err;
            });
        }
        return attempt();
    }

    function wayFilter() {
        return '["highway"~"^(' + HIGHWAYS + ')$"]["service"!~"^(parking_aisle|drive-through|driveway)$"]';
    }

    function cellsQuery(points) {
        var cells = {};
        points.forEach(function (p) { cells[Math.floor(p[0] / CELL) + "," + Math.floor(p[1] / CELL)] = 1; });
        var keys = Object.keys(cells).slice(0, MAX_CELLS);
        var f = wayFilter();
        return "[out:json][timeout:90];(" + keys.map(function (k) {
            var a = k.split(","), s = a[0] * CELL, w = a[1] * CELL;
            return "way" + f + "(" + s.toFixed(4) + "," + w.toFixed(4) + "," + (s + CELL).toFixed(4) + "," + (w + CELL).toFixed(4) + ");";
        }).join("") + ");out geom;";
    }

    function boundsQuery(b) {
        return "[out:json][timeout:90];way" + wayFilter() + "(" + [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]
            .map(function (n) { return n.toFixed(5); }).join(",") + ");out geom;";
    }

    function compactWays(json) {
        return (json.elements || []).filter(function (e) {
            return e.type === "way" && e.nodes && e.geometry && e.nodes.length === e.geometry.length && e.geometry.every(Boolean);
        }).map(function (e) {
            var t = e.tags || {};
            return {
                id: e.id, n: t.name || t.ref || "", nodes: e.nodes,
                g: e.geometry.map(function (p) { return [round5(p.lat), round5(p.lon)]; })
            };
        });
    }

    function streetsKey(route) {
        // v2: private roads included
        return new URL("./streets/v2/" + encodeURIComponent(routeKey(route)), location.href).href;
    }

    function cachedWays(route) {
        if (!window.caches) return Promise.resolve(null);
        return caches.open(STREETS_CACHE).then(function (c) { return c.match(streetsKey(route)); })
            .then(function (r) { return r ? r.json() : null; })
            .catch(function () { return null; });
    }

    function cacheWays(route, ways) {
        if (!window.caches) return Promise.resolve();
        return caches.open(STREETS_CACHE).then(function (c) {
            return c.put(streetsKey(route), new Response(JSON.stringify(ways), { headers: { "Content-Type": "application/json" } }));
        }).catch(function () { /* the next edit downloads them again */ });
    }

    // Each way cut at every node another loaded way shares: one block per stretch between intersections
    function buildBlocks(ways) {
        var uses = {};
        ways.forEach(function (w) {
            var seen = {};
            w.nodes.forEach(function (n) {
                if (seen[n]) return;
                seen[n] = 1;
                uses[n] = (uses[n] || 0) + 1;
            });
        });
        var blocks = [];
        ways.forEach(function (w) {
            var start = 0, last = w.nodes.length - 1;
            for (var i = 1; i <= last; i++) {
                if (i === last || uses[w.nodes[i]] > 1) {
                    var g = w.g.slice(start, i + 1);
                    // A way's end that no other street shares is a dead end
                    var de = (start === 0 && uses[w.nodes[0]] === 1 ? 1 : 0) | (i === last && uses[w.nodes[i]] === 1 ? 2 : 0);
                    var block = { id: w.id + ":" + w.nodes[start] + ":" + w.nodes[i], n: w.n, g: g, bb: bboxOf(g) };
                    if (de) block.de = de;
                    blocks.push(block);
                    start = i;
                }
            }
        });
        return blocks;
    }

    /* ---------- Driving order: direction arrows, start and end ---------- */
    /* The Lytx trail is in time order, so it shows which way each highlighted block was driven
       and when. Each trail point goes to the one highlighted block it's nearest (within NEAR_M,
       away from the block's ends, where cross streets meet, and running the same way within 50°),
       never to two, so a point on one street can't also count for the street or alley beside it.
       The block's direction comes from those points (driven both ways: a double arrow). Its place
       in the route (t) is the start of the pass where the truck spent the most time on it, which
       is when it was collected (slow, with stops), not a quick drive-through on the way somewhere.
       Between two points in a row on highlighted blocks that don't touch, the truck drove the
       blocks in between: points 30 seconds apart skip right over short blocks, especially at
       speed. The shortest way between them along the highlighted blocks (up to PATH_MAX_M) gets
       those blocks credited, in that direction, at the times in between.
       Arrows mode sets a direction by hand (dm), which wins over the trail's (d). Its reversal
       markers switch Back up / Turn around on a tap; pressed and held they open a menu with
       Delete (not driven here): the stretch the reversal goes out and back along is left out of
       the order (draft.skip, it stays highlighted) and that trip is cut from the trail. */

    var NEAR_M = 20, END_M = 12, AGREE = 0.64; // cos 50°
    var PATH_MAX_M = 800, PATH_MAX_S = 600, W_PATH = 0.5;
    var PASS_GAP_S = 120;                       // points further apart in time are separate passes
    var DEFAULT_SHOW = { markers: true, arrows: false };

    // Flat meters around a latitude: plenty accurate across one route
    function localXY(lat0) {
        var kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
        return function (p) { return [p[1] * kx, p[0] * ky]; };
    }

    function travelVectors(trail, P) {
        return trail.map(function (p, i) {
            if (p.length > 4 && p[4] >= 0 && p[2] > 2) {
                var a = p[4] * Math.PI / 180;
                return [Math.sin(a), Math.cos(a)];
            }
            var a0 = P[Math.max(0, i - 1)], b0 = P[Math.min(P.length - 1, i + 1)];
            var dx = b0[0] - a0[0], dy = b0[1] - a0[1], len = Math.hypot(dx, dy);
            return len > 3 ? [dx / len, dy / len] : null;
        });
    }

    function lengths(G) {
        var cum = [0];
        for (var i = 1; i < G.length; i++) cum.push(cum[i - 1] + Math.hypot(G[i][0] - G[i - 1][0], G[i][1] - G[i - 1][1]));
        return cum;
    }

    // At 30 seconds apart, the trail's points miss short blocks. Between two slow points close
    // enough that the truck likely stayed on one street, points every DENSE_M along the line
    // between them carry that line's direction (time spread evenly between the two). They count
    // for less than real GPS points (W_FILLED).
    var DENSE_M = 10, DENSE_MAX_M = 120, W_FILLED = 0.25;
    function densify(trail, P, V) {
        var outP = [], outV = [], outT = [], outW = [];
        for (var i = 0; i < trail.length; i++) {
            outP.push(P[i]); outV.push(V[i]); outT.push(trail[i][3]); outW.push(1);
            if (i === trail.length - 1 || trail[i][2] > SLOW_MPH || trail[i + 1][2] > SLOW_MPH) continue;
            var a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
            if (len < 2 * DENSE_M || len > DENSE_MAX_M) continue;
            var v = [dx / len, dy / len], n = Math.floor(len / DENSE_M);
            for (var k = 1; k < n; k++) {
                outP.push([a[0] + dx * k / n, a[1] + dy * k / n]);
                outV.push(v);
                outT.push(trail[i][3] + (trail[i + 1][3] - trail[i][3]) * k / n);
                outW.push(W_FILLED);
            }
        }
        return { P: outP, V: outV, T: outT, W: outW };
    }

    // Blocks meet where their end points match (they're cut from the same OSM nodes)
    function nodeKey(pt) {
        return pt[0].toFixed(5) + "," + pt[1].toFixed(5);
    }

    // The highlighted blocks (edges { to, sh, sign }) from one block end to another, shortest
    // first, no longer than maxM; [] when they're the same point, null when there's no such way
    function shortestPath(adj, from, to, maxM) {
        if (from === to) return [];
        var dist = {}, prev = {}, open = [from], done = {};
        dist[from] = 0;
        while (open.length) {
            var bi = 0;
            for (var i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
            var u = open.splice(bi, 1)[0];
            if (u === to) break;
            done[u] = true;
            (adj[u] || []).forEach(function (e) {
                var nd = dist[u] + e.sh.len;
                if (nd > maxM || done[e.to]) return;
                if (dist[e.to] == null) open.push(e.to);
                if (dist[e.to] == null || nd < dist[e.to]) {
                    dist[e.to] = nd;
                    prev[e.to] = { from: u, e: e };
                }
            });
        }
        if (dist[to] == null) return null;
        var path = [];
        for (var n = to; n !== from; n = prev[n].from) path.unshift(prev[n].e);
        return path;
    }

    // A new trail for the whole route (Replace GPS Trail, or a recorded drive used as the whole
    // trail): fixes made for the old one go, so the new day's driving reads clean. Reversals taken
    // out (skip) and arrows set by hand (dm) are cleared; turnarounds stay, since they are about
    // the place (a cul-de-sac is still one) and only show where the new trail reverses.
    function freshTrail(draft) {
        delete draft.skip;
        Object.keys(draft.blocks || {}).forEach(function (id) {
            if (draft.blocks[id].dm == null) return;
            var nb = Object.assign({}, draft.blocks[id]);
            delete nb.dm;
            draft.blocks[id] = nb;
        });
        draft.strokes = (draft.strokes || []).map(function (s) {
            if (s.dm == null) return s;
            var ns = Object.assign({}, s);
            delete ns.dm;
            return ns;
        });
    }

    // Sets d (1 along the block's points, -1 against, 2 both) and t on every highlighted block.
    // Blocks are replaced, not changed, so undo snapshots keep their own copies.
    function computeDirections(draft) {
        var trail = draft.trail || [];
        var lines = routeLines(draft);
        Object.keys(lines).forEach(function (id) {
            var b = lines[id];
            if (passable(b) || (b.d == null && b.t == null)) return;
            var nb = Object.assign({}, b);
            delete nb.d;
            delete nb.t;
            delete nb.ob;
            delete nb.reach;
            delete nb.tb;
            setLine(draft, id, nb);
        });
        lines = routeLines(draft);
        var ids = Object.keys(lines).filter(function (id) { return passable(lines[id]); });
        if (trail.length < 3 || !ids.length) return;
        var xy = localXY(trail[0][0]);
        var P0 = trail.map(xy);
        var dense = densify(trail, P0, travelVectors(trail, P0));
        var P = dense.P, V = dense.V, T = dense.T, W = dense.W;
        var seq = []; // the points that went to a block, in time order

        // Each block in meters, with its box widened by NEAR_M for a quick first check
        var shapes = ids.map(function (id) {
            var G = lines[id].g.map(xy), cum = lengths(G);
            var box = [Infinity, Infinity, -Infinity, -Infinity];
            G.forEach(function (q) {
                box[0] = Math.min(box[0], q[0] - NEAR_M); box[1] = Math.min(box[1], q[1] - NEAR_M);
                box[2] = Math.max(box[2], q[0] + NEAR_M); box[3] = Math.max(box[3], q[1] + NEAR_M);
            });
            var g = lines[id].g;
            return { id: id, G: G, cum: cum, len: cum[cum.length - 1], box: box, votes: [],
                a: nodeKey(g[0]), b: nodeKey(g[g.length - 1]) };
        });

        // Every point to the single nearest block it fits
        for (var k = 0; k < P.length; k++) {
            var p = P[k], v = V[k];
            if (!v) continue;
            var pick = null;
            for (var n = 0; n < shapes.length; n++) {
                var sh = shapes[n], box = sh.box;
                if (p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3]) continue;
                var G = sh.G, best = Infinity, along = 0, seg = 0;
                for (var j = 1; j < G.length; j++) {
                    var ax = G[j - 1][0], ay = G[j - 1][1], dx = G[j][0] - ax, dy = G[j][1] - ay, l2 = dx * dx + dy * dy;
                    var t = l2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)) : 0;
                    var d = Math.hypot(ax + t * dx - p[0], ay + t * dy - p[1]);
                    if (d < best) { best = d; along = sh.cum[j - 1] + t * Math.sqrt(l2); seg = j; }
                }
                if (best > NEAR_M || !seg) continue;
                if (sh.len > 3 * END_M && (along < END_M || along > sh.len - END_M)) continue;
                var sx = G[seg][0] - G[seg - 1][0], sy = G[seg][1] - G[seg - 1][1], sl = Math.hypot(sx, sy);
                if (!sl) continue;
                var dot = (v[0] * sx + v[1] * sy) / sl;
                if (Math.abs(dot) <= AGREE) continue;
                // A drawn line lying on a street wins over the street: it was drawn to say what
                // happens there (a back-up into the first stretch of a block, say)
                var drawn = sh.id.indexOf("s:") === 0;
                if (!pick || (drawn && !pick.drawn) || (drawn === pick.drawn && best < pick.d)) {
                    pick = { sh: sh, d: best, sign: dot > 0 ? 1 : -1, along: along, drawn: drawn };
                }
            }
            if (pick) {
                pick.sh.votes.push({ t: T[k], sign: pick.sign, w: W[k], along: pick.along });
                seq.push({ sh: pick.sh, sign: pick.sign, t: T[k] });
            }
        }

        // The blocks between consecutive points that land on blocks which don't touch
        var adj = {};
        shapes.forEach(function (sh) {
            (adj[sh.a] = adj[sh.a] || []).push({ to: sh.b, sh: sh, sign: 1 });
            (adj[sh.b] = adj[sh.b] || []).push({ to: sh.a, sh: sh, sign: -1 });
        });
        for (var q = 1; q < seq.length; q++) {
            var x = seq[q - 1], y = seq[q];
            if (x.sh === y.sh || y.t - x.t > PATH_MAX_S) continue;
            var path = shortestPath(adj, x.sign > 0 ? x.sh.b : x.sh.a, y.sign > 0 ? y.sh.a : y.sh.b, PATH_MAX_M);
            if (!path) continue;
            path.forEach(function (e, i) {
                // Driven end to end, so it reached the far end
                e.sh.votes.push({ t: x.t + (y.t - x.t) * (i + 1) / (path.length + 1), sign: e.sign, w: W_PATH, along: e.sign > 0 ? e.sh.len : 0 });
            });
        }
        shapes.forEach(function (sh) { sh.votes.sort(function (u, w) { return u.t - w.t; }); });

        shapes.forEach(function (sh) {
            var plus = 0, minus = 0;
            sh.votes.forEach(function (vote) {
                if (vote.sign > 0) plus += vote.w; else minus += vote.w;
            });
            // A lone filled-in point isn't enough to call a direction
            var dir = 0;
            if (plus + minus >= 0.5) {
                if (plus && minus) dir = plus >= 3 * minus ? 1 : minus >= 3 * plus ? -1 : 2;
                else dir = plus ? 1 : -1;
            }
            // Passes: runs of points no more than PASS_GAP_S apart; the heaviest is the collection
            var passes = [], pass = null;
            sh.votes.forEach(function (vote) {
                if (!pass || vote.t - pass.last > PASS_GAP_S) {
                    pass = { start: vote.t, last: vote.t, w: 0, votes: [] };
                    passes.push(pass);
                }
                pass.last = vote.t;
                pass.w += vote.w;
                pass.votes.push(vote);
            });
            var main = null;
            passes.forEach(function (ps) { if (!main || ps.w > main.w) main = ps; });
            var nb = Object.assign({}, lines[sh.id]);
            if (dir) nb.d = dir; else delete nb.d;
            if (dir && main) nb.t = Math.round(setOff(main.votes, dir, sh.len) || main.start); else delete nb.t;
            // In and back out in one visit (a turnaround, partway or at the far end): ob is the way
            // in, reach how far in it went (left out when it's the whole block)
            delete nb.ob;
            delete nb.reach;
            delete nb.tb;
            var ob = main && outAndBack(main.votes);
            if (ob) {
                var vs = main.votes, far = -1;
                vs.forEach(function (v, i) {
                    if (v.sign === ob && (far < 0 || (ob > 0 ? v.along > vs[far].along : v.along < vs[far].along))) far = i;
                });
                var reach = ob > 0 ? vs[far].along : sh.len - vs[far].along;
                nb.d = 2;
                nb.ob = ob;
                if (reach < sh.len - END_M - 5) nb.reach = Math.max(10, Math.round(reach));
                // Whatever is driven between the farthest point and heading back (a turnaround on a
                // side street) happens inside this out-and-back
                for (var vi = far + 1; vi < vs.length; vi++) {
                    if (vs[vi].sign === -ob) { nb.tb = Math.round(vs[vi].t); break; }
                }
            }
            setLine(draft, sh.id, nb);
        });
        missedBackups(draft, trail, xy);
    }

    // Blue means back up there, every time. A blue street the GPS never caught being backed down
    // (30-second points often show the truck only stopped at its corner, as on M-1-2's Lark at
    // Glenn and Lawrence at Poplar, 2026-10-27) still goes in the order: backed into from the corner
    // the route's streets meet, and pulled out of, from the time the truck got to that corner. Of the
    // trail's visits to the corner, the one nearest in time to the streets driven from it is used.
    var BACKUP_NEAR_M = 40;
    function missedBackups(draft, trail, xy) {
        var lines = routeLines(draft), skip = draft.skip || {}, at = {};
        Object.keys(lines).forEach(function (id) {
            var b = lines[id];
            if (!passable(b) || b.t == null) return;
            [b.g[0], b.g[b.g.length - 1]].forEach(function (p) { (at[nodeKey(p)] = at[nodeKey(p)] || []).push(b.t); });
        });
        var P = trail.map(xy);
        // When the truck got to a corner (it can't back up there before). Of its visits there, the
        // first while the streets there were being driven (the back-up is done on arriving, as
        // Lawrence before Poplar), else the one nearest in time to them; and how far apart they are
        var CORNER_GAP_S = 180;
        function visitAt(pt, times) {
            var C = xy(pt), best = null, run = null;
            function close() {
                if (!run) return;
                var gap = Math.min.apply(null, times.map(function (t) { return Math.abs(t - run.t); }));
                var during = gap <= CORNER_GAP_S;
                if (!best || (during && !best.during) || (during === best.during && !during && gap < best.gap)) best = { t: run.t, gap: gap, during: during };
                run = null;
            }
            for (var i = 0; i < P.length; i++) {
                var d = Math.hypot(P[i][0] - C[0], P[i][1] - C[1]);
                if (d > BACKUP_NEAR_M) { close(); continue; }
                if (!run) run = { t: trail[i][3] };
            }
            close();
            return best;
        }
        Object.keys(lines).forEach(function (id) {
            var b = lines[id];
            if (b.c !== "b" || b.t != null || skip[id] || b.g.length < 2) return;
            var g = b.g, a = g[0], z = g[g.length - 1];
            var fromA = at[nodeKey(a)] ? visitAt(a, at[nodeKey(a)]) : null;
            var fromZ = at[nodeKey(z)] ? visitAt(z, at[nodeKey(z)]) : null;
            var use = fromA && (!fromZ || fromA.gap <= fromZ.gap) ? fromA : fromZ;
            if (fromA && fromZ && fromA.during !== fromZ.during) use = fromA.during ? fromA : fromZ;
            if (!use) return;
            var nb = Object.assign({}, b);
            nb.d = 2;
            nb.t = Math.round(use.t);
            nb.ob = use === fromA ? 1 : -1;
            delete nb.reach;
            delete nb.tb;
            setLine(draft, id, nb);
        });
    }

    /* When a pass along a block really got going: the last time it was near the end it starts from
       before it made it halfway along. A pass begins at its first point, and a truck that noses
       onto a block, waits at the corner and drives it a minute later (one pass: the points are
       never two minutes apart) was put in the order too soon (M-1-2's Lawrence, 2026-11-01: nosed
       on at 36:15, driven at 37:32, so it came before the Poplar back-up done in between). For a
       block driven one way only; null when the pass never gets halfway. */
    function setOff(votes, dir, len) {
        if (dir !== 1 && dir !== -1) return null;
        var near = Math.min(len / 3, 40), last = null;
        for (var i = 0; i < votes.length; i++) {
            var v = votes[i];
            if (v.sign !== dir) continue;
            var gone = dir > 0 ? v.along : len - v.along;
            if (gone > len / 2) return last != null ? last : v.t;
            if (gone <= near) last = v.t;
        }
        return null;
    }

    // A visit that goes one way and then mostly the other: the way in (1 or -1), else 0
    var OB_SHARE = 0.7;
    function outAndBack(votes) {
        if (votes.length < 4) return 0;
        function lean(list) {
            var plus = 0, all = 0;
            list.forEach(function (v) { all += v.w; if (v.sign > 0) plus += v.w; });
            if (!all) return 0;
            return plus / all >= OB_SHARE ? 1 : (all - plus) / all >= OB_SHARE ? -1 : 0;
        }
        var n = votes.length, first = lean(votes.slice(0, Math.ceil(n * 0.4))), last = lean(votes.slice(Math.floor(n * 0.6)));
        return first && last === -first ? first : 0;
    }

    function directionOf(b) {
        return b.c === "r" ? 0 : b.dm != null ? b.dm : (b.d || 0);
    }

    // Red is "Not passable": never part of the driving order
    function passable(b) {
        return b.c !== "r";
    }

    // Everything that can be driven, by id: highlighted blocks, and drawn lines as "s:<index>"
    function routeLines(draft) {
        var lines = {};
        Object.keys(draft.blocks).forEach(function (id) { lines[id] = draft.blocks[id]; });
        (draft.strokes || []).forEach(function (s, i) { if (s.g.length > 1) lines["s:" + i] = s; });
        return lines;
    }

    // Replaces a line (never changes it in place, so undo snapshots keep their own copies)
    function setLine(draft, id, line) {
        if (id.indexOf("s:") === 0) draft.strokes[+id.slice(2)] = line;
        else draft.blocks[id] = line;
    }

    // The nearest point on a highlighted block within maxM meters of pt, or null
    function snapToBlocks(draft, pt, maxM) {
        var xy = localXY(pt[0]), p = xy(pt), best = null, bestD = maxM;
        Object.keys(draft.blocks).forEach(function (id) {
            if (!passable(draft.blocks[id])) return;
            var g = draft.blocks[id].g;
            for (var j = 1; j < g.length; j++) {
                var a = xy(g[j - 1]), b = xy(g[j]), dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
                var t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
                var d = Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
                if (d < bestD) {
                    bestD = d;
                    best = [round5(g[j - 1][0] + t * (g[j][0] - g[j - 1][0])), round5(g[j - 1][1] + t * (g[j][1] - g[j - 1][1]))];
                }
            }
        });
        return best;
    }

    // Start: where the trail first reaches a highlighted street at collection speed; end: where it
    // last leaves one. Without a trail, the first and last driven blocks (or any) stand in.
    function autoEnds(draft) {
        var ids = Object.keys(draft.blocks);
        if (!ids.length && !draft.strokes.length) { draft.start = draft.end = null; return; }
        var trail = (draft.trail || []).filter(function (p) { return p[2] <= SLOW_MPH; });
        var start = null, end = null, i;
        for (i = 0; i < trail.length && !start; i++) start = snapToBlocks(draft, trail[i], 40);
        for (i = trail.length - 1; i >= 0 && !end; i--) end = snapToBlocks(draft, trail[i], 40);
        if (!start || !end) {
            var order = ids.map(function (id) { return draft.blocks[id]; }).sort(function (a, b) {
                return (a.t != null ? a.t : Infinity) - (b.t != null ? b.t : Infinity);
            });
            var lines = order.map(function (b) { return b.g; }).concat(draft.strokes.map(function (s) { return s.g; }));
            start = start || lines[0][0];
            end = end || lines[lines.length - 1][lines[lines.length - 1].length - 1];
        }
        draft.start = start;
        draft.end = end;
    }

    // Meters per pixel at a zoom level, at a latitude (web map tiles)
    function metersPerPixel(z, lat) {
        return 156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
    }

    // Where a block's arrows go: about every `spacing` meters (one at least), each turned to the
    // direction of travel (degrees clockwise from north, which is straight up on the north-up map)
    function arrowSpots(g, dir, spacing) {
        var xy = localXY(g[0][0]), G = g.map(xy), cum = lengths(G), len = cum[cum.length - 1];
        if (!len) return [];
        var n = Math.max(1, Math.round(len / (spacing || 140))), spots = [];
        for (var k = 0; k < n; k++) {
            var target = len * (k + 0.5) / n, j = 1;
            while (j < G.length - 1 && cum[j] < target) j++;
            var segLen = cum[j] - cum[j - 1] || 1, f = (target - cum[j - 1]) / segLen;
            var lat = g[j - 1][0] + f * (g[j][0] - g[j - 1][0]), lng = g[j - 1][1] + f * (g[j][1] - g[j - 1][1]);
            var deg = Math.atan2(G[j][0] - G[j - 1][0], G[j][1] - G[j - 1][1]) * 180 / Math.PI;
            spots.push({ ll: [lat, lng], deg: dir === -1 ? deg + 180 : deg, both: dir === 2 });
        }
        return spots;
    }

    // [{ text, ll, deg }]: where each hand-given street name is labeled
    function nameLabels(src) {
        var longest = {};
        Object.keys(src.blocks).forEach(function (id) {
            var b = src.blocks[id];
            if (!b.nm || !b.n) return;
            var xy = localXY(b.g[0][0]), cum = lengths(b.g.map(xy)), len = cum[cum.length - 1];
            if (!longest[b.n] || len > longest[b.n].len) longest[b.n] = { len: len, g: b.g };
        });
        return Object.keys(longest).map(function (name) {
            var spot = arrowSpots(longest[name].g, 1, Infinity)[0];
            if (!spot) return null;
            var deg = spot.deg - 90;
            deg = ((deg % 360) + 540) % 360 - 180;
            if (deg > 90) deg -= 180;
            if (deg < -90) deg += 180;
            return { text: name, ll: spot.ll, deg: deg };
        }).filter(Boolean);
    }

    // An arrowhead pointing from a moved bubble to its street, turned on the north-up map
    function noteHeadSvg(from, to) {
        var xy = localXY(to[0]), a = xy(from), b = xy(to);
        var deg = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
        return '<svg viewBox="-9 -9 18 18" width="18" height="18" aria-hidden="true" style="transform: rotate(' + deg.toFixed(1) + 'deg)">' +
            '<path d="M0-8L7 6H-7Z" fill="#043960" stroke="#FFFFFF" stroke-width="1.5"/></svg>';
    }

    // [{ id, text, ll, at }]: each street note, the middle of its street, and where its bubble was moved
    function noteSpots(src) {
        var lines = routeLines(src);
        return Object.keys(lines).filter(function (id) { return lines[id].note; }).map(function (id) {
            var spot = arrowSpots(lines[id].g, 1, Infinity)[0];
            return spot ? { id: id, text: lines[id].note, ll: spot.ll, at: lines[id].noteAt || null } : null;
        }).filter(Boolean);
    }

    /* ---------- Map ---------- */

    var dialog = document.getElementById("mlv-editor");
    var titleEl = document.getElementById("mlv-title");
    var statusEl = document.getElementById("mlv-status");
    var mapEl = document.getElementById("mlv-map");
    var editTools = document.getElementById("mlv-edit-tools");
    var viewTools = document.getElementById("mlv-view-tools");
    var moreEl = document.getElementById("mlv-more");
    var moreBtn = document.getElementById("mlv-more-btn");
    var trailBtn = document.getElementById("mlv-trail");
    var undoBtn = document.getElementById("mlv-undo");
    var redoBtn = document.getElementById("mlv-redo");
    var legendRow = document.getElementById("mlv-legend-row");
    var legendLabel = document.getElementById("mlv-legend-label");
    var legendInput = document.getElementById("mlv-legend-input");

    var map = null, hlRenderer = null, trailRenderer = null, streetsRenderer = null, navArrowRenderer = null;
    var trailGroup = null, strokeGroup = null, liveStroke = null;
    var arrowGroup = null, endsGroup = null, namesGroup = null, streetsLayer = null;
    var blockLayers = {};

    function say(text) {
        statusEl.textContent = text || "";
    }

    // A pop-up notice, for what the status line is too easy to miss; action: [label, function]
    var noticeEl = document.getElementById("mlv-notice-dialog");
    var noticeDialog = window.TrackerDialog ? TrackerDialog(noticeEl, {}) : null;
    var noticeActionBtn = document.getElementById("mlv-notice-action");
    var noticeAction = null;
    function notice(head, text, action) {
        document.getElementById("mlv-notice-title").textContent = head;
        document.getElementById("mlv-notice-text").textContent = text;
        noticeAction = action ? action[1] : null;
        noticeActionBtn.hidden = !action;
        if (action) noticeActionBtn.textContent = action[0];
        if (noticeDialog) noticeDialog.open();
        else noticeEl.showModal();
    }
    function closeNotice() {
        if (noticeDialog) noticeDialog.close();
        else noticeEl.close();
    }
    noticeActionBtn.addEventListener("click", function () {
        var act = noticeAction;
        closeNotice();
        if (act) act();
    });

    // Publish and Print use the highlighted streets; a fresh import has only the GPS trail
    function nothingHighlighted(route, what) {
        notice("Highlight the streets first",
            what + " uses the highlighted streets, and this map has only its GPS trail so far. In Edit Map, " +
            "pick Streets and yellow, then tap or drag along the streets the trail follows (blue for back-ups). " +
            "Once streets are highlighted, Publish and Print work.",
            ["Start Highlighting", function () {
                if (ed && routeKey(ed.route) === routeKey(route) && dialog.open) {
                    if (!ed.editing) startEditing();
                    ed.color = "y";
                    setMode("blocks");
                } else {
                    open(route, { edit: true });
                }
            }]);
    }

    function setupMap() {
        if (map) return;
        map = L.map(mapEl, {
            zoomControl: false, doubleClickZoom: false, boxZoom: false,
            zoomSnap: 0.5, wheelPxPerZoomLevel: 90, maxZoom: 19
        });
        L.control.zoom({ position: "topright" }).addTo(map);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
        }).addTo(map);
        // The highlighter: drawn opaque on a pane shown multiplied at partial strength, so streets
        // and their names show through and overlapping highlights don't darken
        // The trail is a guide for highlighting, so it's drawn over the highlighter (whose
        // multiply blend would otherwise tint it out of sight on highlighted streets)
        map.createPane("mlvTrail").style.zIndex = 430;
        // Navigation's turn arrow, over the highlights and the trail
        map.createPane("mlvNavArrow").style.zIndex = 450;
        navArrowRenderer = L.canvas({ pane: "mlvNavArrow" });
        var hl = map.createPane("mlvHighlight");
        hl.style.zIndex = 420;
        hl.style.mixBlendMode = "multiply";
        hl.style.opacity = "0.6";
        trailRenderer = L.canvas({ pane: "mlvTrail" });
        // The downloaded streets, faint, under everything else: what Streets mode can tap
        map.createPane("mlvStreets").style.zIndex = 405;
        streetsRenderer = L.canvas({ pane: "mlvStreets" });
        hlRenderer = L.canvas({ pane: "mlvHighlight", padding: 0.5 });
        trailGroup = L.layerGroup();
        strokeGroup = L.layerGroup().addTo(map);
        arrowGroup = L.layerGroup().addTo(map);
        endsGroup = L.layerGroup().addTo(map);
        namesGroup = L.layerGroup().addTo(map);
        // Moving the map by hand while navigating stops it following the truck
        map.on("dragstart", function () {
            if (nav && nav.follow) setFollow(false, true);
            if (rec && rec.follow) setRecFollow(false);
        });
        // A turned map stays turned through the drag (changing it mid-drag jumps), then goes north up
        map.on("dragend", function () {
            if (nav && !nav.follow) turnMap(null);
        });
        // Arrows are spaced on screen, so zooming re-spaces them
        map.on("zoomend", function () {
            if (ed && ((ed.draft.show || {}).arrows || (ed.editing && ed.mode === "arrows"))) syncExtras();
        });
        wirePointer();
    }

    function lineStyle(c) {
        return { renderer: hlRenderer, color: COLORS[c] || COLORS.y, weight: LINE_PX, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false };
    }

    /* ---------- Editor state ---------- */

    var ed = null;
    var openToken = 0;
    var saveTimer = null;
    var pushedHistory = false;

    function syncBlocks() {
        var want = ed.draft.blocks;
        Object.keys(blockLayers).forEach(function (id) {
            if (!want[id]) {
                map.removeLayer(blockLayers[id].layer);
                delete blockLayers[id];
            }
        });
        Object.keys(want).forEach(function (id) {
            var b = want[id], have = blockLayers[id];
            if (have && have.c === b.c) return;
            if (have) {
                have.layer.setStyle({ color: COLORS[b.c] });
                have.c = b.c;
                return;
            }
            blockLayers[id] = { c: b.c, bb: bboxOf(b.g), layer: L.polyline(b.g, lineStyle(b.c)).addTo(map) };
        });
    }

    function syncStrokes() {
        strokeGroup.clearLayers();
        ed.draft.strokes.forEach(function (s) {
            strokeGroup.addLayer(s.g.length > 1 ? L.polyline(s.g, lineStyle(s.c))
                : L.circleMarker(s.g[0], { renderer: hlRenderer, radius: LINE_PX / 2, stroke: false, fillColor: COLORS[s.c], fillOpacity: 1, interactive: false }));
        });
    }

    // Direction arrows (when shown, and always in Arrows mode) and the Start / End pins, which
    // can be dragged while editing
    var ARROW_SVG = '<svg viewBox="-10 -10 20 20" width="20" height="20" aria-hidden="true"><path d="M0-8L7 6 0 2-7 6Z"/></svg>';
    var BOTH_SVG = '<svg viewBox="-10 -12 20 24" width="20" height="24" aria-hidden="true"><path d="M0-11L6-1 0-4-6-1ZM0 11L6 1 0 4-6 1Z"/></svg>';

    function syncExtras() {
        if (!ed) return;
        arrowGroup.clearLayers();
        endsGroup.clearLayers();
        namesGroup.clearLayers();
        noteSpots(ed.draft).forEach(function (note) {
            var bubble = el("span", "mlv-note-text", note.text);
            var moved = !!note.at;
            // Moved: a leader from the bubble to the street, with an arrowhead on the street
            var leader = null, head = null;
            if (moved) {
                leader = L.polyline([note.at, note.ll], { color: "#043960", weight: 2.5, opacity: 1, interactive: false }).addTo(namesGroup);
                head = L.marker(note.ll, { interactive: false, keyboard: false, zIndexOffset: 690,
                    icon: L.divIcon({ className: "mlv-note-head", html: noteHeadSvg(note.at, note.ll), iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(namesGroup);
            }
            var canMove = !!(ed.editing && !nav);
            var m = L.marker(moved ? note.at : note.ll, { interactive: canMove, draggable: canMove, keyboard: false, zIndexOffset: 700,
                title: canMove ? "Drag to move this note" : "",
                icon: L.divIcon({ className: "mlv-note" + (moved ? " is-moved" : "") + (canMove ? " is-movable" : ""), html: bubble.outerHTML, iconSize: [0, 0] }) });
            m.on("drag", function () {
                if (!leader) return;
                leader.setLatLngs([m.getLatLng(), note.ll]);
            });
            m.on("dragend", function () {
                var ll = m.getLatLng(), line = routeLines(ed.draft)[note.id];
                if (!line) return;
                ed.undo.push(snapshot());
                ed.redo = [];
                setLine(ed.draft, note.id, Object.assign({}, line, { noteAt: [round5(ll.lat), round5(ll.lng)] }));
                changed();
                say("Note moved. Undo puts it back.");
            });
            namesGroup.addLayer(m);
        });
        nameLabels(ed.draft).forEach(function (label) {
            var span = el("span", null, label.text);
            span.style.transform = "translate(-50%, -50%) rotate(" + label.deg.toFixed(1) + "deg)";
            span.setAttribute("data-deg", label.deg.toFixed(1));
            namesGroup.addLayer(L.marker(label.ll, { interactive: false, keyboard: false,
                icon: L.divIcon({ className: "mlv-name", html: span.outerHTML, iconSize: [0, 0] }) }));
        });
        if (mapTurn != null) uprightNames();
        var show = ed.draft.show || {};
        if (show.arrows || (ed.editing && ed.mode === "arrows")) {
            var spacing = 110 * metersPerPixel(map.getZoom(), map.getCenter().lat);
            var lines = routeLines(ed.draft);
            Object.keys(lines).forEach(function (id) {
                var b = lines[id], dir = directionOf(b);
                if (!dir) return;
                arrowSpots(b.g, dir, spacing).forEach(function (spot) {
                    arrowGroup.addLayer(L.marker(spot.ll, {
                        interactive: false, keyboard: false,
                        icon: L.divIcon({
                            className: "mlv-arrow" + (b.dm != null ? " is-manual" : ""),
                            html: '<span style="transform: rotate(' + spot.deg.toFixed(1) + 'deg)">' + (spot.both ? BOTH_SVG : ARROW_SVG) + "</span>",
                            iconSize: [24, 24], iconAnchor: [12, 12]
                        })
                    }));
                });
            });
        }
        if (ed.editing && ed.mode === "arrows") reversalSpots();
        if (show.markers) {
            var canDrag = ed.editing && ed.mode === "move";
            [["start", "Start"], ["end", "End"]].forEach(function (pair) {
                var at = ed.draft[pair[0]];
                if (!at) return;
                var m = L.marker(at, {
                    // Dragged in Move mode only: in the other tools a tap on a pin goes through to
                    // the street under it (pins sit right on route streets)
                    draggable: canDrag, keyboard: false, interactive: canDrag,
                    title: canDrag ? "Drag to move the " + pair[1].toLowerCase() : pair[1] + (ed.editing ? " (use Move to drag)" : ""),
                    icon: L.divIcon({ className: "mlv-end mlv-end-" + pair[0], html: "<span>" + pair[1] + "</span>", iconSize: [60, 28], iconAnchor: [30, 14] })
                });
                m.on("dragend", function () {
                    var ll = m.getLatLng();
                    ed.undo.push(snapshot());
                    ed.redo = [];
                    ed.draft[pair[0]] = [round5(ll.lat), round5(ll.lng)];
                    ed.draft.endsAuto = false;
                    changed();
                });
                endsGroup.addLayer(m);
            });
        }
        syncMenu();
    }

    // Where the driving order reverses: a back-up unless marked a turnaround (cul-de-sac, wide street)
    function reversalSpots() {
        var plan = buildPlan(ed.draft);
        if (!plan) return;
        var seen = {};
        plan.steps.forEach(function (step, k) {
            // A back-up drawn blue gets a marker too, for its distance only (2026-11-02)
            var blueBack = step.blue && (step.turn === "backup" || step.turn === "backin");
            if (!blueBack && ((step.turn !== "backup" && step.turn !== "uturn" && step.turn !== "pullout") || step.blue)) return;
            if (seen[step.at]) return;
            seen[step.at] = true;
            var turn = step.turn === "uturn";
            var name = streetName(step.name);
            // How far the back-up runs: to the end of the street, unless set shorter by hand
            var fullM = 0, endLeg = step.next != null ? plan.steps[step.next].first : plan.legs.length;
            for (var li = step.first; li < endLeg; li++) fullM += plan.legs[li].len;
            var backing = step.turn === "backup" || blueBack ? { full: fullM, set: setBackDist } : null;
            function setBackDist(m) {
                ed.undo.push(snapshot());
                ed.redo = [];
                ed.draft.backDist = Object.assign({}, ed.draft.backDist);
                if (m) ed.draft.backDist[step.at] = Math.round(m * 10) / 10;
                else delete ed.draft.backDist[step.at];
                changed();
                say(m ? "Back up " + Math.round(m * FT_PER_M) + " ft on " + name + ", not the whole street. Navigation counts down from it."
                    : "Back up the whole of " + name + " here.");
            }
            var m = L.marker(plan.legs[step.first].g[0], {
                keyboard: false, zIndexOffset: 800,
                title: blueBack ? "Back down " + name + ". Tap or press and hold to set how far it backs." :
                    (turn ? "Turn around on " : step.turn === "pullout" ? "Back into " : "Back up on ") + name +
                    ". Tap to switch back-up / turnaround; press and hold for more.",
                icon: L.divIcon({ className: "mlv-reverse" + (turn ? " is-turnaround" : ""),
                    html: "<span>" + (turn ? TURN_ICONS.uturn : TURN_ICONS.backup) + "</span>", iconSize: [30, 30], iconAnchor: [15, 15] })
            });
            function setTurnaround(on) {
                ed.undo.push(snapshot());
                ed.redo = [];
                ed.draft.turnarounds = Object.assign({}, ed.draft.turnarounds);
                if (on) ed.draft.turnarounds[step.at] = true;
                else delete ed.draft.turnarounds[step.at];
                changed();
                say(on ? "Turn around on " + name + " here (cul-de-sac or wide street)." : "Back up on " + name + " here.");
            }
            // A stray: the stretch it goes out and back along comes out of the order, and that trip
            // comes out of the trail, which then runs straight on to the next turn
            function deleteReversal() {
                var out = reversalStretch(plan, k);
                ed.undo.push(snapshot());
                ed.redo = [];
                ed.draft.turnarounds = Object.assign({}, ed.draft.turnarounds);
                delete ed.draft.turnarounds[step.at];
                ed.draft.skip = Object.assign({}, ed.draft.skip);
                out.forEach(function (id) { ed.draft.skip[id] = true; });
                var cut = collapseTrail(out);
                changed();
                say(out.length ? "Deleted: " + name + " there is out of the driving order" + (cut ? " and its trip is out of the trail" : "") +
                    ", so the route goes straight on to the next turn. It stays highlighted; Undo puts it back."
                    : "Nothing to take out here.");
            }
            // Tap: back up or turn around. Press and hold (or right-click): the menu, with Delete.
            var held = false, timer = null;
            m.on("add", function () {
                var node = m.getElement();
                if (!node) return;
                node.addEventListener("pointerdown", function () {
                    held = false;
                    clearTimeout(timer);
                    timer = setTimeout(function () { held = true; openMenu(); }, LONG_PRESS_MS);
                });
                ["pointerup", "pointercancel", "pointerleave"].forEach(function (type) {
                    node.addEventListener(type, function () { clearTimeout(timer); });
                });
                node.addEventListener("contextmenu", function (e) { e.preventDefault(); });
            });
            m.on("contextmenu", function () {
                clearTimeout(timer);
                held = true;
                openMenu();
            });
            m.on("click", function () {
                if (held) { held = false; return; }
                // A blue back-up is set by its lines, so its marker only has the distance
                if (blueBack) openMenu();
                else setTurnaround(!turn);
            });
            function openMenu() {
                openReversalMenu(m, turn, name, blueBack ? null : setTurnaround, blueBack ? null : deleteReversal, backing, step.at);
            }
            arrowGroup.addLayer(m);
        });
    }

    var LONG_PRESS_MS = 600;
    var reversalMenu = null;

    // backing (back-ups only): { full: meters to the street's end, set(meters or null) }; at: the spot
    function openReversalMenu(marker, turn, name, setTurnaround, deleteReversal, backing, at) {
        if (reversalMenu) map.closePopup(reversalMenu);
        var box = el("div", "mlv-rev-menu");
        box.appendChild(el("p", "mlv-rev-menu-title", (turn ? "Turn around on " : "Back up on ") + name));
        function item(text, cls, fn, keepOpen) {
            var b = el("button", "mlv-rev-menu-btn" + (cls ? " " + cls : ""), text);
            b.type = "button";
            b.addEventListener("click", function () {
                if (!keepOpen) {
                    map.closePopup(reversalMenu);
                    reversalMenu = null;
                }
                fn();
            });
            box.appendChild(b);
            return b;
        }
        if (backing) {
            var setM = (ed.draft.backDist || {})[at];
            var ft = function (m) { return Math.round(m * FT_PER_M); };
            item("Back-up distance: " + (setM ? ft(setM) + " ft" : "whole street (" + ft(backing.full) + " ft)"), "", function () {
                // The menu turns into the distance box
                box.textContent = "";
                box.appendChild(el("p", "mlv-rev-menu-title", "Back-up distance on " + name));
                var label = el("label", "mlv-rev-menu-label", "How far the truck backs (ft)");
                var input = el("input", "mlv-rev-menu-input");
                input.type = "number";
                input.inputMode = "numeric";
                input.min = "10";
                input.step = "10";
                input.id = "mlv-back-ft";
                label.htmlFor = input.id;
                input.value = setM ? ft(setM) : "";
                input.placeholder = String(ft(backing.full));
                box.appendChild(label);
                box.appendChild(input);
                box.appendChild(el("p", "mlv-rev-menu-hint", "The street runs " + ft(backing.full) + " ft from here. Leave it empty for the whole street."));
                function saveFt() {
                    var v = parseFloat(input.value);
                    map.closePopup(reversalMenu);
                    reversalMenu = null;
                    backing.set(v > 0 && v < ft(backing.full) ? v / FT_PER_M : null);
                }
                input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); saveFt(); } });
                item("Save", "is-accent", saveFt);
                if (setM) item("Whole street", "", function () { backing.set(null); });
                item("Cancel", "", function () {});
                input.focus();
                reversalMenu.update();
            }, true);
        }
        if (setTurnaround) {
            if (turn) item("Back up here instead", "", function () { setTurnaround(false); });
            else item("Turn around here instead", "", function () { setTurnaround(true); });
        }
        if (deleteReversal) item("Delete: not driven here", "is-danger", deleteReversal);
        item("Cancel", "", function () {});
        // Lifting the finger after the hold counts as a map tap, which would close it: only its
        // buttons (or another tool) close it
        reversalMenu = L.popup({ closeButton: false, closeOnClick: false, autoClose: true, autoPan: true, className: "mlv-rev-popup", offset: [0, -12] })
            .setLatLng(marker.getLatLng()).setContent(box).openOn(map);
    }

    // Takes the trip along these lines out of the trail: each run of trail points on them that
    // includes when one of them was driven (its t) is dropped, so the trail goes straight from
    // before the trip to after it. Returns how many points came out.
    function collapseTrail(ids) {
        var trail = ed.draft.trail || [];
        if (!trail.length || !ids.length) return 0;
        var lines = routeLines(ed.draft), xy = localXY(trail[0][0]);
        var shapes = ids.filter(function (id) { return lines[id]; }).map(function (id) {
            var G = lines[id].g.map(xy);
            return { G: G, cum: lengths(G), t: lines[id].t };
        });
        var on = trail.map(function (p) {
            var P = xy(p);
            return shapes.some(function (sh) { return onLeg(sh, P).d <= NEAR_M; });
        });
        var keep = [], cut = 0;
        for (var i = 0; i < trail.length;) {
            if (!on[i]) { keep.push(trail[i]); i++; continue; }
            var j = i;
            while (j < trail.length && on[j]) j++;
            var t0 = trail[i][3], t1 = trail[j - 1][3];
            // Only the visit that put them in the order (a later, real visit stays)
            var stray = shapes.some(function (sh) { return sh.t != null && sh.t >= t0 - 30 && sh.t <= t1 + 30; });
            if (stray) cut += j - i;
            else for (var n = i; n < j; n++) keep.push(trail[n]);
            i = j;
        }
        if (cut) {
            ed.draft.trail = keep;
            drawTrail();
        }
        return cut;
    }

    // The stretch a reversal goes out and back along: going outward from the reversal, each leg
    // before it that the leg after it retraces, on the street it reverses on. Only what's driven
    // twice there comes out: not the street carried on along afterward, and not a street (Lark)
    // driven out and back only to reach it.
    function reversalStretch(plan, k) {
        var legs = plan.legs, i = plan.steps[k].first, name = legs[i].n, ids = {};
        for (var n = 0; i - 1 - n >= 0 && i + n < legs.length && legs[i - 1 - n].id === legs[i + n].id && legs[i + n].n === name; n++) {
            ids[legs[i + n].id] = true;
        }
        return Object.keys(ids);
    }

    function syncMenu() {
        var show = ed.draft.show || {};
        dialog.querySelectorAll('[data-more="markers"]').forEach(function (b) { b.textContent = "Start/End Pins: " + (show.markers ? "On" : "Off"); });
        dialog.querySelectorAll('[data-more="arrows"]').forEach(function (b) { b.textContent = "Direction Arrows: " + (show.arrows ? "On" : "Off"); });
        dialog.querySelectorAll('[data-more="ends"]').forEach(function (b) { b.hidden = !show.markers; });
    }

    // After the highlights change: directions from the trail, and auto-placed ends kept current
    function refreshOrder() {
        if ((ed.draft.trail || []).length) computeDirections(ed.draft);
        var show = ed.draft.show || {};
        if (show.markers && (ed.draft.endsAuto !== false || !ed.draft.start)) autoEnds(ed.draft);
    }

    function clearLayers() {
        Object.keys(blockLayers).forEach(function (id) { map.removeLayer(blockLayers[id].layer); });
        blockLayers = {};
        strokeGroup.clearLayers();
        trailGroup.clearLayers();
        arrowGroup.clearLayers();
        endsGroup.clearLayers();
        namesGroup.clearLayers();
        if (streetsLayer) { map.removeLayer(streetsLayer); streetsLayer = null; }
        if (liveStroke) { map.removeLayer(liveStroke); liveStroke = null; }
        if (lineLayer) { map.removeLayer(lineLayer); lineLayer = null; }
    }

    // Purple with a white outline: unlike the highlighters (yellow, blue, green) and OSM's red
    // and orange main roads, it stands out on every part of the map. Faster driving is dashed.
    var TRAIL_COLOR = "#7E22CE";

    function drawTrail() {
        trailGroup.clearLayers();
        var t = ed.draft.trail || [];
        if (t.length < 2) return;
        var run = [t[0]], fast = t[1][2] > SLOW_MPH;
        function flush() {
            if (run.length < 2) return;
            var line = run.map(function (p) { return [p[0], p[1]]; });
            trailGroup.addLayer(L.polyline(line, { renderer: trailRenderer, color: "#FFFFFF", weight: fast ? 4 : 5, opacity: 0.85,
                dashArray: fast ? "7 7" : null, lineCap: "round", lineJoin: "round", interactive: false }));
            trailGroup.addLayer(L.polyline(line, { renderer: trailRenderer, color: TRAIL_COLOR, weight: fast ? 2 : 2.5, opacity: fast ? 0.7 : 0.9,
                dashArray: fast ? "7 7" : null, lineCap: "round", lineJoin: "round", interactive: false }));
        }
        for (var i = 1; i < t.length; i++) {
            var f = t[i][2] > SLOW_MPH;
            if (f !== fast) {
                run.push(t[i]);
                flush();
                run = [t[i]];
                fast = f;
            } else {
                run.push(t[i]);
            }
        }
        flush();
        t.forEach(function (p) {
            if (p[2] <= SLOW_MPH) {
                trailGroup.addLayer(L.circleMarker([p[0], p[1]], { renderer: trailRenderer, radius: 2.5, color: "#FFFFFF", weight: 1.5, opacity: 0.9,
                    fillColor: TRAIL_COLOR, fillOpacity: 1, interactive: false }));
            }
        });
    }

    function showTrail(on) {
        ed.showTrail = on && (ed.draft.trail || []).length > 1;
        trailBtn.setAttribute("aria-pressed", String(ed.showTrail));
        trailBtn.disabled = !(ed.draft.trail || []).length;
        if (ed.showTrail) trailGroup.addTo(map);
        else map.removeLayer(trailGroup);
    }

    function fitRoute() {
        // While navigating: the whole route, north up, until Follow Me is tapped again
        if (nav) setFollow(false);
        var pts = [];
        Object.keys(ed.draft.blocks).forEach(function (id) { pts = pts.concat(ed.draft.blocks[id].g); });
        ed.draft.strokes.forEach(function (s) { pts = pts.concat(s.g); });
        if (!pts.length) pts = (ed.draft.trail || []).filter(function (p) { return p[2] <= SLOW_MPH; });
        if (!pts.length) pts = ed.draft.trail || [];
        if (pts.length) map.fitBounds(L.latLngBounds(pts.map(function (p) { return [p[0], p[1]]; })), { padding: [24, 24] });
        else map.setView([40.17, -80.25], 13);
    }

    /* ---------- Opening a route ---------- */

    function open(route, options) {
        options = options || {};
        stopNav();
        stopRecording(true);
        var token = ++openToken;
        setupMap();
        if (!dialog.open) {
            dialog.showModal();
            history.pushState({ mapLive: true }, "");
            pushedHistory = true;
        }
        map.invalidateSize();
        if (ed) clearLayers();
        stopAreaPick();
        ed = null;
        drawArea(null);
        titleEl.textContent = title(route, "");
        say("Loading…");
        editTools.hidden = viewTools.hidden = true;
        legendRow.hidden = true;
        moreEl.hidden = true;

        return current(route).then(function (state) {
            if (token !== openToken || !dialog.open) return;
            var source = state.draft || (state.lib ? fromFile(state.lib) : null);
            if (!source) {
                say("This route has no map yet.");
                return;
            }
            ed = {
                route: source.route || route, state: state,
                draft: JSON.parse(JSON.stringify(source)),
                editing: false, mode: "blocks", color: "y", showTrail: true,
                blocks: null, streetsPromise: null, undo: [], redo: [], action: null
            };
            ed.draft.blocks = ed.draft.blocks || {};
            ed.draft.strokes = ed.draft.strokes || [];
            ed.draft.legend = ed.draft.legend || { b: "", g: "" };
            ed.draft.show = ed.draft.show || { markers: false, arrows: false };
            ed.draft.turnarounds = ed.draft.turnarounds || {};
            ed.draft.skip = ed.draft.skip || {};
            ed.draft.backDist = ed.draft.backDist || {};
            // Route Order lists (removed) left on a map are dropped, so nothing unseen steers navigation
            delete ed.draft.order;
            if (ed.draft.show.markers && !ed.draft.start) autoEnds(ed.draft);
            titleEl.textContent = title(ed.route, ed.draft.label);
            // The map needs its view before anything is drawn on it (a moved note's leader line
            // can't be laid out without one, and opening stopped there)
            map.invalidateSize();
            fitRoute();
            syncBlocks();
            syncStrokes();
            syncExtras();
            drawTrail();
            syncPrintArea();
            if ((state.draft && !state.draft.published) || options.edit) startEditing();
            else setView();
            var saved = loadRecording(ed.route);
            if (saved || options.record) startRecording(!!saved && !options.record);
        }).catch(function (err) {
            // Never stuck on "Loading…": say what went wrong, so it can be reported
            console.error(err);
            if (token === openToken) say("This map couldn't open: " + (err && err.message ? err.message : err) + ". Close and try again, and report this message.");
        });
    }

    function setView() {
        finishLine();
        ed.editing = false;
        drawRoutePreview();
        ed.editing = false;
        editTools.hidden = true;
        viewTools.hidden = false;
        legendRow.hidden = true;
        map.dragging.enable();
        showTrail(false);
        syncExtras();
        syncStreets();
        say(statusText({ lib: ed.state.lib, draft: null }));
        requestAnimationFrame(function () { map.invalidateSize(); });
    }

    // A map published before the app learned something new about reading its trail (out-and-back
    // turnarounds, 2026-10-26) is read again when it's edited; a change makes it a draft to publish
    function recheckDirections() {
        if (!(ed.draft.trail || []).length) return;
        var before = JSON.stringify([ed.draft.blocks, ed.draft.strokes]);
        computeDirections(ed.draft);
        if (JSON.stringify([ed.draft.blocks, ed.draft.strokes]) === before) return;
        changed();
        say("This map's trail was read again with the latest navigation rules. Publish to keep it.");
    }

    function startEditing() {
        stopAreaPick();
        ed.editing = true;
        viewTools.hidden = true;
        editTools.hidden = false;
        setMode(ed.mode);
        // The trail guides the first highlighting; once streets are highlighted it starts hidden.
        // The Trail button's choice holds for the rest of the session.
        var highlighted = Object.keys(ed.draft.blocks).length > 0 || ed.draft.strokes.length > 0;
        showTrail(ed.trailChoice != null ? ed.trailChoice : !highlighted);
        refreshStatus();
        recheckDirections();
        loadStreets();
        requestAnimationFrame(function () { map.invalidateSize(); });
    }

    function refreshStatus() {
        if (!ed) return;
        var libUpdated = (ed.state.lib || {}).updated || 0;
        var draft = ed.draft.updated > libUpdated ? ed.draft : ed.state.draft;
        var text = statusText({ lib: ed.state.lib, draft: draft });
        if (ed.streetsState) text += " · " + ed.streetsState;
        say(text);
    }

    // "Downloading streets… 25 s": counts up each second until stop() is called, so a slow day
    // doesn't look frozen
    function downloadClock(what) {
        var started = Date.now(), token = openToken;
        function show() {
            if (token !== openToken || !ed) return;
            streetsNote(what + "\u2026 " + Math.round((Date.now() - started) / 1000) + " s (the street server can take a minute)");
        }
        show();
        var timer = setInterval(show, 1000);
        return { stop: function () { clearInterval(timer); } };
    }

    function streetsNote(text) {
        ed.streetsState = text;
        refreshStatus();
    }

    function loadStreets() {
        if (ed.streetsPromise) return ed.streetsPromise;
        var route = ed.route, token = openToken;
        ed.streetsPromise = cachedWays(route).then(function (ways) {
            if (ways && ways.length) return ways;
            var pts = (ed.draft.trail || []).filter(function (p) { return p[2] <= SLOW_MPH; });
            if (pts.length < 2) pts = ed.draft.trail || [];
            if (!pts.length) {
                Object.keys(ed.draft.blocks).forEach(function (id) { pts = pts.concat(ed.draft.blocks[id].g); });
                ed.draft.strokes.forEach(function (s) { pts = pts.concat(s.g); });
            }
            if (!pts.length) return [];
            var clock = downloadClock("Downloading streets");
            return overpass(cellsQuery(pts)).then(function (json) {
                clock.stop();
                var w = compactWays(json);
                cacheWays(route, w);
                return w;
            }, function (err) {
                clock.stop();
                throw err;
            });
        }).then(function (ways) {
            if (token !== openToken || !ed) return;
            ed.ways = {};
            ways.forEach(function (w) { ed.ways[w.id] = w; });
            ed.blocks = buildBlocks(ways);
            markDeadEnds();
            renameDrawnLines();
            resetStreetsLayer();
            streetsNote(ed.blocks.length ? "" : "No streets loaded yet. Use ⋯ → Load Streets Here.");
        }).catch(function (err) {
            console.error(err);
            if (token !== openToken || !ed) return;
            ed.streetsPromise = null;
            streetsNote("Streets couldn't be downloaded. Check the signal, then use ⋯ → Load Streets Here.");
        });
        return ed.streetsPromise;
    }

    function markDeadEnds() {
        ed.blocks.forEach(function (b) {
            var have = ed.draft.blocks[b.id];
            if (have && b.de && have.de !== b.de) ed.draft.blocks[b.id] = Object.assign({}, have, { de: b.de });
        });
    }

    function loadStreetsHere() {
        if (!ed) return;
        if (map.getZoom() < 15) {
            say("Zoom in closer first, so only the streets in this area download.");
            return;
        }
        var route = ed.route, token = openToken;
        var clock = downloadClock("Downloading the streets in view");
        overpass(boundsQuery(map.getBounds())).then(function (json) {
            clock.stop();
            if (token !== openToken || !ed) return;
            ed.ways = ed.ways || {};
            compactWays(json).forEach(function (w) { ed.ways[w.id] = w; });
            var ways = Object.keys(ed.ways).map(function (id) { return ed.ways[id]; });
            ed.blocks = buildBlocks(ways);
            resetStreetsLayer();
            ed.streetsPromise = Promise.resolve();
            cacheWays(route, ways);
            streetsNote("");
        }).catch(function (err) {
            clock.stop();
            console.error(err);
            if (token === openToken && ed) streetsNote("Streets couldn't be downloaded. Check the signal and try again.");
        });
    }

    /* ---------- Tools ---------- */

    // Shown while picking streets, so it's clear what can be tapped and where the download ends
    function syncStreets() {
        var want = !!(ed && ed.editing && ed.mode === "blocks" && ed.blocks && ed.blocks.length);
        if (want && !streetsLayer) {
            streetsLayer = L.layerGroup(ed.blocks.map(function (b) {
                return L.polyline(b.g, { renderer: streetsRenderer, color: "#475569", weight: 2, opacity: 0.45, dashArray: "4 4", interactive: false });
            })).addTo(map);
        } else if (!want && streetsLayer) {
            map.removeLayer(streetsLayer);
            streetsLayer = null;
        }
    }

    function resetStreetsLayer() {
        if (streetsLayer) map.removeLayer(streetsLayer);
        streetsLayer = null;
        syncStreets();
    }

    function setMode(mode) {
        if (reversalMenu) { map.closePopup(reversalMenu); reversalMenu = null; }
        if (mode !== "line") finishLine();
        ed.mode = mode;
        dialog.querySelectorAll("[data-mode]").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.getAttribute("data-mode") === mode));
        });
        if (mode === "move") map.dragging.enable();
        else map.dragging.disable();
        mapEl.classList.toggle("is-drawing", mode !== "move");
        syncColor();
        syncExtras();
        syncStreets();
        if (mode === "name") say("Tap the highlighted street to name.");
        if (mode === "note") say("Tap the highlighted street (or drawn line) the note is for.");
        drawRoutePreview();
        if (mode === "route") {
            say(routeDrawing() ? "Your drawing is where you left it. Tap the next corner; Finish puts it into the trail." :
                "Tap where the route starts, then each corner the truck turns at, in order. Between taps it follows the highlighted streets.");
        }
        if (mode === "trace") {
            say("Drag along the highlighted streets in the order they're driven. Lift to finish; that section of the trail is replaced.");
        }
        if (mode === "line") say("Tap where the line starts, then each point along it. A tap near a street corner snaps to it.");
        if (mode === "arrows") say("Tap a highlighted block to change its arrow: one way, the other way, both ways, none. An amber R is where the truck backs up: tap it to make it a turnaround, or press and hold it to set how far the truck backs.");
    }

    function syncColor() {
        dialog.querySelectorAll("[data-color]").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.getAttribute("data-color") === ed.color));
        });
        // Every color has a fixed meaning now, so there's no legend to type
        var labelled = false;
        legendRow.hidden = true;
        if (ed.editing && ed.color === "g" && ed.lastColorSaid !== "g") say("Green: no collection area. Navigation drives through it; nothing is picked up.");
        if (ed.editing && ed.color === "b" && ed.lastColorSaid !== "b") say("Blue: back up. Navigation says to back up on blue streets.");
        if (ed.editing && ed.color === "r" && ed.lastColorSaid !== "r") say("Red: not passable (closed, or on the map but not really there). Navigation never uses red streets.");
        ed.lastColorSaid = ed.color;
        if (labelled) {
            legendLabel.textContent = COLOR_NAMES[ed.color] + " means";
            legendInput.value = ed.draft.legend[ed.color] || "";
        }
        undoBtn.disabled = !ed.undo.length && !ed.line;
        redoBtn.disabled = !ed.redo.length;
    }

    function snapshot() {
        return {
            blocks: Object.assign({}, ed.draft.blocks), strokes: ed.draft.strokes.slice(),
            start: ed.draft.start, end: ed.draft.end, endsAuto: ed.draft.endsAuto,
            show: Object.assign({}, ed.draft.show), turnarounds: Object.assign({}, ed.draft.turnarounds), skip: Object.assign({}, ed.draft.skip),
            backDist: Object.assign({}, ed.draft.backDist),
            trail: ed.draft.trail, routeDraw: ed.draft.routeDraw || null
        };
    }

    function restore(s) {
        ed.draft.blocks = Object.assign({}, s.blocks);
        ed.draft.strokes = s.strokes.slice();
        ed.draft.start = s.start;
        ed.draft.end = s.end;
        ed.draft.endsAuto = s.endsAuto;
        ed.draft.show = Object.assign({}, s.show);
        ed.draft.turnarounds = Object.assign({}, s.turnarounds);
        ed.draft.skip = Object.assign({}, s.skip);
        ed.draft.backDist = Object.assign({}, s.backDist);
        if (s.trail !== ed.draft.trail) {
            ed.draft.trail = s.trail;
            drawTrail();
        }
        ed.draft.routeDraw = s.routeDraw || null;
        drawRoutePreview();
        syncBlocks();
        syncStrokes();
        syncExtras();
    }

    function changed() {
        refreshOrder();
        syncExtras();
        ed.draft.updated = Date.now();
        delete ed.draft.published;
        clearTimeout(saveTimer);
        var route = ed.route, draft = ed.draft;
        saveTimer = setTimeout(function () { saveTimer = null; saveDraft(route, draft); }, 400);
        refreshStatus();
        syncColor();
    }

    function flushSave() {
        if (saveTimer && ed) {
            clearTimeout(saveTimer);
            saveTimer = null;
            saveDraft(ed.route, ed.draft);
        }
    }

    function undoRedo(from, to) {
        if (!ed || !from.length) return;
        to.push(snapshot());
        restore(from.pop());
        changed();
    }

    // The nearest of `items` (each { g, bb }) within px of the point, or null; its distance in
    // screen pixels is left in nearest.d
    function nearest(items, latlng, px) {
        var cp = map.latLngToContainerPoint(latlng);
        var corner = map.containerPointToLatLng([cp.x + px, cp.y + px]);
        var dLat = Math.abs(corner.lat - latlng.lat), dLng = Math.abs(corner.lng - latlng.lng);
        var best = null, bestD = px;
        items.forEach(function (it) {
            var bb = it.bb;
            if (latlng.lat < bb[0] - dLat || latlng.lat > bb[2] + dLat || latlng.lng < bb[1] - dLng || latlng.lng > bb[3] + dLng) return;
            var prev = map.latLngToContainerPoint(it.g[0]);
            for (var i = 1; i < it.g.length; i++) {
                var next = map.latLngToContainerPoint(it.g[i]);
                var d = distToSegment(cp.x, cp.y, prev.x, prev.y, next.x, next.y);
                if (d < bestD) { bestD = d; best = it; }
                prev = next;
            }
        });
        nearest.d = bestD;
        return best;
    }

    function highlightedItems() {
        return Object.keys(ed.draft.blocks).map(function (id) {
            var have = blockLayers[id];
            return { id: id, g: ed.draft.blocks[id].g, bb: have ? have.bb : bboxOf(ed.draft.blocks[id].g) };
        });
    }

    // Blocks mode at one point: whichever is nearer the finger, a highlighted block or a downloaded
    // street. (Near an intersection, the street just highlighted is within reach too, and used to
    // win over the cross street actually tapped.) A tie goes to the highlight, so one made from
    // differently cut streets can still be cleared or recolored.
    function blocksAt(latlng, first) {
        var hit = nearest(highlightedItems(), latlng, HIT_PX), hitD = nearest.d;
        var street = ed.blocks ? nearest(ed.blocks.filter(function (b) { return !ed.draft.blocks[b.id]; }), latlng, HIT_PX) : null;
        var streetD = nearest.d;
        if (hit && street && streetD < hitD - 3) hit = null;
        if (hit) {
            var b = ed.draft.blocks[hit.id];
            if (b.c === ed.color) {
                if (first) ed.action.clearOnTap = hit.id;
                return;
            }
            if (ed.action.touched[hit.id]) return;
            ed.draft.blocks[hit.id] = Object.assign({}, b, { c: ed.color });
            ed.action.touched[hit.id] = true;
            ed.action.changed = true;
            syncBlocks();
            return;
        }
        if (!ed.blocks) {
            if (first) say(ed.streetsPromise ? "Streets are still downloading…" : "No streets loaded here. Use ⋯ → Load Streets Here.");
            return;
        }
        if (!street) {
            if (first) say("No downloaded street there (the faint gray lines can be tapped). Try ⋯ → Load Streets Here, or Draw.");
            return;
        }
        ed.draft.blocks[street.id] = { c: ed.color, n: street.n, g: street.g };
        if (street.de) ed.draft.blocks[street.id].de = street.de;
        ed.action.touched[street.id] = true;
        ed.action.changed = true;
        syncBlocks();
    }

    function pieceOf(s, g) {
        var p = { c: s.c, g: g };
        if (s.n) p.n = s.n;
        if (s.note) p.note = s.note;
        if (s.noteAt) p.noteAt = s.noteAt;
        if (s.nm) p.nm = 1;
        return p;
    }

    // Erase at one point: highlighted blocks it touches, and the touched part of freehand lines
    function eraseAt(latlng) {
        var hit;
        while ((hit = nearest(highlightedItems(), latlng, ERASE_PX))) {
            delete ed.draft.blocks[hit.id];
            ed.action.changed = true;
            syncBlocks();
        }
        var cp = map.latLngToContainerPoint(latlng);
        var out = [], cut = false;
        ed.draft.strokes.forEach(function (s) {
            var piece = [];
            s.g.forEach(function (p) {
                var q = map.latLngToContainerPoint(p);
                if (Math.hypot(q.x - cp.x, q.y - cp.y) <= ERASE_PX) {
                    cut = true;
                    if (piece.length > 1) out.push(pieceOf(s, piece));
                    piece = [];
                } else {
                    piece.push(p);
                }
            });
            if (piece.length > 1 || (piece.length === 1 && s.g.length === 1)) out.push(piece.length === s.g.length ? s : pieceOf(s, piece));
        });
        if (cut) {
            ed.draft.strokes = out;
            ed.action.changed = true;
            syncStrokes();
        }
    }

    // Arrows mode: one way, the other way, both ways, none, then back around (set by hand)
    var NEXT_DIR = { "1": -1, "-1": 2, "2": 0, "0": 1 };
    function arrowAt(latlng) {
        var hit = nearest(highlightedItems(), latlng, HIT_PX);
        if (!hit) return;
        var b = ed.draft.blocks[hit.id];
        if (!passable(b)) {
            say("Red streets are not passable, so they have no direction.");
            return;
        }
        ed.draft.blocks[hit.id] = Object.assign({}, b, { dm: NEXT_DIR[String(directionOf(b))] });
        ed.action.changed = true;
        syncExtras();
    }

    /* Line: straight from tap to tap. A tap near a street's corner (a block end) lands exactly on
       it, so the line joins the street network for navigation. */
    var lineDoneBtn = document.getElementById("mlv-line-done");
    var lineLayer = null;

    function snapToCorner(latlng) {
        var cp = map.latLngToContainerPoint(latlng), best = null, bestD = HIT_PX;
        function consider(p) {
            var q = map.latLngToContainerPoint(p), d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bestD) { bestD = d; best = p; }
        }
        (ed.blocks || []).forEach(function (b) { consider(b.g[0]); consider(b.g[b.g.length - 1]); });
        Object.keys(ed.draft.blocks).forEach(function (id) { var g = ed.draft.blocks[id].g; consider(g[0]); consider(g[g.length - 1]); });
        ed.draft.strokes.forEach(function (s) { consider(s.g[0]); consider(s.g[s.g.length - 1]); });
        return best ? [best[0], best[1]] : [round5(latlng.lat), round5(latlng.lng)];
    }

    // The street a drawn line starts (or ends) from: the block meeting its end, else the nearest
    /* The street a drawn line runs along: the named street (highlighted or downloaded) its middle
       lies on, running the same way; else, at one of its ends, the street it carries straight on
       from (a dead end drawn past where the map's street stops). A cross street that only meets
       its end doesn't count: a line drawn down Lark from the Glenn corner is Lark, not Glenn. */
    var ALONG_DEG = 35, ALONG_M = 20;
    function nameNear(g) {
        if (g.length < 2) return "";
        var xy = localXY(g[0][0]), G = g.map(xy), cum = lengths(G), len = cum[cum.length - 1];
        if (!len) return "";
        var streets = Object.keys(ed.draft.blocks).map(function (id) { return ed.draft.blocks[id]; })
            .concat(ed.blocks || []).filter(function (b) { return b.n && passable(b); });
        function bearing(a, b) { return Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI; }
        // The same way, either direction
        function parallel(a, b) { var d = angleApart(a, b); return d < ALONG_DEG || d > 180 - ALONG_DEG; }

        // The middle of the line and its direction there
        var j = 1;
        while (j < G.length - 1 && cum[j] < len / 2) j++;
        var f = (len / 2 - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
        var mid = [G[j - 1][0] + f * (G[j][0] - G[j - 1][0]), G[j - 1][1] + f * (G[j][1] - G[j - 1][1])];
        var dirMid = bearing(G[j - 1], G[j]);
        var best = null;
        streets.forEach(function (b) {
            var B = b.g.map(xy), hit = onLeg({ G: B, cum: lengths(B) }, mid);
            if (hit.d <= ALONG_M && hit.deg != null && parallel(hit.deg, dirMid) && (!best || hit.d < best.d)) best = { d: hit.d, n: b.n };
        });
        if (best) return best.n;

        // At an end: the street the line carries straight on from
        var ends = [[g[0], bearing(G[1], G[0])], [g[g.length - 1], bearing(G[G.length - 2], G[G.length - 1])]];
        var found = "";
        ends.forEach(function (end) {
            if (found) return;
            var key = nodeKey(end[0]);
            streets.forEach(function (b) {
                if (found) return;
                var B = b.g.map(xy), n = B.length;
                if (nodeKey(b.g[0]) === key && parallel(bearing(B[0], B[1]), end[1])) found = b.n;
                else if (nodeKey(b.g[n - 1]) === key && parallel(bearing(B[n - 2], B[n - 1]), end[1])) found = b.n;
            });
        });
        return found;
    }

    // Drawn lines nobody named by hand get their street's name again (lines drawn before names came
    // from the street they run along may have their cross street's); done when the streets load
    function renameDrawnLines() {
        var renamed = 0;
        ed.draft.strokes.forEach(function (s, i) {
            if (s.nm || s.g.length < 2) return;
            var n = nameNear(s.g);
            if (n && n !== (s.n || "")) {
                ed.draft.strokes[i] = Object.assign({}, s, { n: n });
                renamed++;
            }
        });
        if (renamed) {
            changed();
            say(renamed + " drawn line" + (renamed === 1 ? " was" : "s were") + " renamed for the street " + (renamed === 1 ? "it runs" : "they run") + " along. Publish to keep it.");
        }
    }

    function drawLinePreview() {
        if (lineLayer) { map.removeLayer(lineLayer); lineLayer = null; }
        if (!ed || !ed.line) return;
        var g = ed.line.g;
        lineLayer = L.layerGroup().addTo(map);
        if (g.length > 1) lineLayer.addLayer(L.polyline(g, lineStyle(ed.line.c)));
        g.forEach(function (p, i) {
            lineLayer.addLayer(L.circleMarker(p, { radius: i === g.length - 1 ? 7 : 5, color: "#043960", weight: 2, fillColor: "#FFFFFF", fillOpacity: 1, interactive: false }));
        });
    }

    function syncLineTools() {
        var drawing = !!(ed && ed.line);
        lineDoneBtn.hidden = !drawing;
        if (drawing) undoBtn.disabled = false;
    }

    function lineTap(latlng) {
        var p = snapToCorner(latlng);
        if (ed.line) {
            var last = ed.line.g[ed.line.g.length - 1], a = map.latLngToContainerPoint(last), b = map.latLngToContainerPoint(p);
            // A tap on the last point finishes the line
            if (Math.hypot(a.x - b.x, a.y - b.y) < HIT_PX) { finishLine(); return; }
            ed.line.g.push(p);
        } else {
            ed.line = { c: ed.color, g: [p] };
            say("Tap the next point. Tap Done (or the last point again) to finish; Undo takes back a point.");
        }
        drawLinePreview();
        syncLineTools();
    }

    // Keeps the line (two points or more) as a drawn line; fewer are dropped
    function finishLine() {
        if (!ed || !ed.line) return;
        var line = ed.line;
        ed.line = null;
        drawLinePreview();
        syncLineTools();
        if (line.g.length < 2) { syncColor(); return; }
        ed.undo.push(snapshot());
        ed.redo = [];
        ed.draft.strokes.push({ c: line.c, n: nameNear(line.g), g: line.g });
        syncStrokes();
        changed();
        say("Line drawn" + (ed.draft.strokes[ed.draft.strokes.length - 1].n ? " on " + ed.draft.strokes[ed.draft.strokes.length - 1].n : "") + ".");
    }

    function undoLinePoint() {
        ed.line.g.pop();
        if (!ed.line.g.length) ed.line = null;
        drawLinePreview();
        syncLineTools();
        if (!ed.line) syncColor();
    }

    lineDoneBtn.addEventListener("click", finishLine);

    // Highlighted blocks and drawn lines, for a tap
    function lineItems() {
        var lines = routeLines(ed.draft);
        return Object.keys(lines).map(function (id) {
            var have = blockLayers[id];
            return { id: id, g: lines[id].g, bb: have ? have.bb : bboxOf(lines[id].g) };
        });
    }

    function noteAt(latlng) {
        var hit = nearest(lineItems(), latlng, HIT_PX);
        if (!hit) {
            say("Tap a highlighted street or drawn line, or pick another tool.");
            return;
        }
        openStreetNote(hit.id);
    }

    function nameAt(latlng) {
        var hit = nearest(lineItems(), latlng, HIT_PX);
        if (!hit) {
            say("Tap a highlighted street or drawn line (only those can be named), or pick another tool.");
            return;
        }
        openNameStreet(hit.id);
    }

    function wirePointer() {
        var pointers = {};

        function count() { return Object.keys(pointers).length; }

        function begin(e) {
            var ll = map.mouseEventToLatLng(e);
            ed.action = { id: e.pointerId, before: snapshot(), touched: {}, changed: false, clearOnTap: null, moved: false, sx: e.clientX, sy: e.clientY, ll: ll };
            if (ed.mode === "blocks") blocksAt(ll, true);
            else if (ed.mode === "line") { /* a point is added on lifting, if the finger didn't move */ }
            else if (ed.mode === "trace") {
                ed.action.trace = { items: [] };
                liveStroke = L.polyline([ll, ll], { color: "#043960", weight: 6, opacity: 0.8, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(map);
                traceAt(ll);
            }
            else if (ed.mode === "name") nameAt(ll);
            else if (ed.mode === "note") noteAt(ll);
            else if (ed.mode === "arrows") arrowAt(ll);
            else if (ed.mode === "erase") eraseAt(ll);
            else if (ed.mode === "draw") {
                ed.action.stroke = { c: ed.color, g: [[round5(ll.lat), round5(ll.lng)]] };
                ed.action.last = { x: e.clientX, y: e.clientY };
                liveStroke = L.polyline([ll, ll], lineStyle(ed.color)).addTo(map);
            }
        }

        function cancel() {
            if (!ed || !ed.action) return;
            if (liveStroke) { map.removeLayer(liveStroke); liveStroke = null; }
            if (ed.action.changed) restore(ed.action.before);
            ed.action = null;
        }

        function finish() {
            var a = ed.action;
            ed.action = null;
            if (ed.mode === "line") {
                if (!a.moved) lineTap(a.ll);
                return;
            }
            if (ed.mode === "route") {
                if (!a.moved) routeTap(a.ll);
                return;
            }
            if (a.trace) {
                if (liveStroke) { map.removeLayer(liveStroke); liveStroke = null; }
                setMode("blocks");
                finishTrace(a.trace);
                return;
            }
            if (liveStroke) { map.removeLayer(liveStroke); liveStroke = null; }
            if (a.stroke) {
                a.stroke.n = nameNear(a.stroke.g);
                ed.draft.strokes.push(a.stroke);
                a.changed = true;
                syncStrokes();
            }
            // A tap on a block already in this color clears it; a drag across it doesn't
            if (a.clearOnTap && !a.moved && !Object.keys(a.touched).length) {
                delete ed.draft.blocks[a.clearOnTap];
                a.changed = true;
                syncBlocks();
            }
            if (a.changed) {
                ed.undo.push(a.before);
                if (ed.undo.length > 100) ed.undo.shift();
                ed.redo = [];
                changed();
            }
        }

        mapEl.addEventListener("pointerdown", function (e) {
            pointers[e.pointerId] = true;
            if (!ed || !ed.editing || ed.mode === "move" || areaPicking) return;
            if (e.target.closest && e.target.closest(".leaflet-control, .leaflet-marker-icon.leaflet-interactive, .leaflet-popup")) return;
            if (count() > 1) { cancel(); return; }
            if (e.pointerType === "mouse" && e.button !== 0) return;
            begin(e);
        }, true);

        mapEl.addEventListener("pointermove", function (e) {
            if (!ed || !ed.action || ed.action.id !== e.pointerId || count() > 1) return;
            var a = ed.action;
            if (Math.hypot(e.clientX - a.sx, e.clientY - a.sy) > 8) a.moved = true;
            var events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
            if (!events.length) events = [e];
            events.forEach(function (ce) {
                var ll = map.mouseEventToLatLng(ce);
                if (ed.mode === "blocks") {
                    if (a.moved) blocksAt(ll, false);
                } else if (ed.mode === "trace" && a.trace) {
                    liveStroke.addLatLng(ll);
                    traceAt(ll);
                } else if (ed.mode === "erase") {
                    eraseAt(ll);
                } else if (ed.mode === "draw" && a.stroke) {
                    if (Math.hypot(ce.clientX - a.last.x, ce.clientY - a.last.y) < DRAW_STEP_PX) return;
                    a.last = { x: ce.clientX, y: ce.clientY };
                    a.stroke.g.push([round5(ll.lat), round5(ll.lng)]);
                    liveStroke.addLatLng(ll);
                }
            });
        });

        function up(e) {
            delete pointers[e.pointerId];
            if (!ed || !ed.action || ed.action.id !== e.pointerId) return;
            if (e.type === "pointercancel") cancel();
            else finish();
        }
        mapEl.addEventListener("pointerup", up, true);
        mapEl.addEventListener("pointercancel", up, true);
    }

    /* ---------- Toolbar ---------- */

    dialog.querySelectorAll("[data-mode]").forEach(function (b) {
        b.addEventListener("click", function () { if (ed) setMode(b.getAttribute("data-mode")); });
    });

    dialog.querySelectorAll("[data-color]").forEach(function (b) {
        b.addEventListener("click", function () {
            if (!ed) return;
            ed.color = b.getAttribute("data-color");
            if (ed.line) { ed.line.c = ed.color; drawLinePreview(); }
            if (ed.mode === "erase" || ed.mode === "move") setMode("blocks");
            else syncColor();
        });
    });

    undoBtn.addEventListener("click", function () {
        if (!ed) return;
        if (ed.line) undoLinePoint();
        else undoRedo(ed.undo, ed.redo);
    });
    redoBtn.addEventListener("click", function () { if (ed) undoRedo(ed.redo, ed.undo); });
    trailBtn.addEventListener("click", function () {
        if (!ed) return;
        showTrail(!ed.showTrail);
        ed.trailChoice = ed.showTrail;
    });
    document.getElementById("mlv-edit").addEventListener("click", function () { if (ed) startEditing(); });

    legendInput.addEventListener("input", function () {
        if (!ed || ed.color !== "g") return;
        ed.draft.legend[ed.color] = legendInput.value.trim();
        changed();
    });

    function toggleMore(show) {
        if (show && ed) syncAreaButtons();
        moreEl.hidden = !show;
        moreBtn.setAttribute("aria-expanded", String(show));
        if (show) moreEl.querySelector(".mlv-more-body").scrollTop = 0;
    }
    moreBtn.addEventListener("click", function () { toggleMore(moreEl.hidden); });
    document.getElementById("mlv-more-close").addEventListener("click", function () { toggleMore(false); });
    // A tap anywhere else (the map, the toolbar) closes the menu
    dialog.addEventListener("pointerdown", function (e) {
        if (moreEl.hidden || moreEl.contains(e.target) || moreBtn.contains(e.target)) return;
        toggleMore(false);
    }, true);

    dialog.querySelectorAll("[data-more]").forEach(function (b) {
        b.addEventListener("click", function () {
            toggleMore(false);
            if (!ed) return;
            var what = b.getAttribute("data-more");
            if (what === "fit") fitRoute();
            else if (what === "streets") loadStreetsHere();
            else if (what === "reimport") { importFor = ed.route; fileInput.click(); }
            else if (what === "publish") openPublish();
            else if (what === "print") printRoute(ed.route, b);
            else if (what === "area") startAreaPick();
            else if (what === "area-clear") clearPrintArea();
            else if (what === "navigate") startNav();
            else if (what === "rename") openRename();
            else if (what === "name") { if (ed.editing) setMode("name"); }
            else if (what === "note") { if (ed.editing) setMode("note"); }
            else if (what === "trace") { if (ed.editing) setMode("trace"); }
            else if (what === "route") { if (ed.editing) setMode("route"); }
            else if (what === "record") startRecording(false);
            else if (what === "delete") deleteMap(ed.route);
            else if (what === "markers" || what === "arrows") {
                ed.undo.push(snapshot());
                ed.redo = [];
                ed.draft.show[what] = !ed.draft.show[what];
                if (what === "markers" && ed.draft.show.markers && !ed.draft.start) ed.draft.endsAuto = true;
                changed();
            } else if (what === "ends") {
                ed.undo.push(snapshot());
                ed.redo = [];
                ed.draft.endsAuto = true;
                changed();
            }
        });
    });

    dialog.addEventListener("keydown", function (e) {
        if (!ed || !ed.editing || !(e.ctrlKey || e.metaKey) || e.target === legendInput) return;
        var k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) undoRedo(ed.undo, ed.redo);
        else if (k === "y" || (k === "z" && e.shiftKey)) undoRedo(ed.redo, ed.undo);
        else return;
        e.preventDefault();
    });

    /* ---------- Print area ---------- */
    /* Set Print Area: drag a box over the part of the map to print; the map zooms to it. The box is
       kept for the route on this device ([south, west, north, east]) and shown dashed on the map.
       Print Map then offers "Just the print area": one sheet of that box, as close in as it fits.
       It's a printing choice, not part of the map, so it never makes a draft or goes in the file. */

    var AREA_KEY = "fleetMgrPrintAreas";
    var areaBar = document.getElementById("mlv-area-bar");
    var areaText = document.getElementById("mlv-area-text");
    var areaPrintBtn = document.getElementById("mlv-area-print");
    var areaRedoBtn = document.getElementById("mlv-area-redo");
    var areaDoneBtn = document.getElementById("mlv-area-done");
    var areaPicking = false, areaDrag = null, areaLayer = null;

    function loadAreas() {
        try { return JSON.parse(localStorage.getItem(AREA_KEY)) || {}; } catch (e) { return {}; }
    }

    function printArea(route) {
        var box = loadAreas()[routeKey(route)];
        return Array.isArray(box) && box.length === 4 && box.every(isFinite) ? box : null;
    }

    function savePrintArea(route, box) {
        var all = loadAreas();
        if (box) all[routeKey(route)] = box;
        else delete all[routeKey(route)];
        try { localStorage.setItem(AREA_KEY, JSON.stringify(all)); } catch (e) { /* just this visit */ }
    }

    function areaBounds(box) {
        return L.latLngBounds([box[0], box[1]], [box[2], box[3]]);
    }

    function drawArea(bounds) {
        if (!map) return;
        if (areaLayer) { map.removeLayer(areaLayer); areaLayer = null; }
        if (!bounds) return;
        areaLayer = L.rectangle(bounds, {
            color: "#043960", weight: 3, dashArray: "8 6", fillColor: "#043960", fillOpacity: 0.08, interactive: false
        }).addTo(map);
    }

    // The saved box on the map, and the menu's wording to match
    function syncPrintArea() {
        var box = ed ? printArea(ed.route) : null;
        // Exactly what prints: the box widened to the page's shape
        drawArea(box ? planArea(box).bounds : null);
        if (ed) syncAreaButtons();
    }

    // The bar's words for a set print area
    function areaFitText(plan) {
        return plan.fits ? "Print area set: one 11x17 sheet, " + plan.orient + ", street names readable. The dashed box is exactly what prints."
            : "Bigger than one 11x17 sheet shows all street names (" + plan.many.sheets.length + " sheets would). On 1 sheet, the print labels the highlighted streets itself. Or draw a smaller box.";
    }

    function syncAreaButtons() {
        var has = !!printArea(ed.route);
        dialog.querySelectorAll('[data-more="area"]').forEach(function (b) { b.textContent = has ? "Change Print Area" : "Set Print Area"; });
        dialog.querySelectorAll('[data-more="area-clear"]').forEach(function (b) { b.hidden = !has; });
    }

    function setAreaPicking(on) {
        areaPicking = on;
        areaDrag = null;
        // Panning off while dragging the box; afterwards, as the current tool wants it
        if (on || (ed && ed.editing && ed.mode !== "move")) map.dragging.disable();
        else map.dragging.enable();
        mapEl.classList.toggle("is-drawing", on || !!(ed && ed.editing && ed.mode !== "move"));
        var box = ed && printArea(ed.route), has = !!box;
        var plan = has && !on ? planArea(box) : null;
        areaText.textContent = on ? "Drag a box around the part of the map to print. Pinch to zoom first if you need to."
            : plan ? areaFitText(plan) : "";
        areaBar.classList.toggle("is-warning", !!(plan && !plan.fits));
        areaPrintBtn.hidden = on || !has;
        areaRedoBtn.hidden = on;
        areaDoneBtn.textContent = on ? "Cancel" : "Done";
    }

    function startAreaPick() {
        if (!ed || !map || nav || rec) return;
        // Tools with their own bar or half-drawn work are put away first
        if (ed.editing && ed.mode !== "blocks" && ed.mode !== "move") setMode("blocks");
        areaBar.hidden = false;
        setAreaPicking(true);
    }

    function stopAreaPick() {
        if (areaBar.hidden && !areaPicking) return;
        areaBar.hidden = true;
        areaPicking = false;
        areaDrag = null;
        if (map && ed) {
            if (ed.editing && ed.mode !== "move") map.dragging.disable();
            else map.dragging.enable();
            mapEl.classList.toggle("is-drawing", !!(ed.editing && ed.mode !== "move"));
        }
        syncPrintArea();
    }

    function clearPrintArea() {
        if (!ed) return;
        savePrintArea(ed.route, null);
        stopAreaPick();
        syncPrintArea();
        say("Print area cleared. Print Map prints the whole route.");
    }

    // Registered before the editing tools' handlers (setupMap), and they stand aside while picking
    mapEl.addEventListener("pointerdown", function (e) {
        if (!areaPicking) return;
        e.stopPropagation();
        if (e.target.closest && e.target.closest(".leaflet-control")) return;
        // A second finger: that's a pinch, not a box
        if (areaDrag) { areaDrag = null; syncPrintArea(); return; }
        if (e.pointerType === "mouse" && e.button !== 0) return;
        areaDrag = { id: e.pointerId, start: map.mouseEventToLatLng(e), sx: e.clientX, sy: e.clientY };
        try { mapEl.setPointerCapture(e.pointerId); } catch (err) { /* moves still arrive */ }
    }, true);

    mapEl.addEventListener("pointermove", function (e) {
        if (!areaPicking || !areaDrag || e.pointerId !== areaDrag.id) return;
        drawArea(L.latLngBounds(areaDrag.start, map.mouseEventToLatLng(e)));
    }, true);

    function areaUp(e) {
        if (!areaPicking || !areaDrag || e.pointerId !== areaDrag.id) return;
        var a = areaDrag;
        areaDrag = null;
        // A tap or a cancelled touch isn't a box
        if (e.type === "pointercancel" || Math.hypot(e.clientX - a.sx, e.clientY - a.sy) < 24) {
            syncPrintArea();
            return;
        }
        var b = L.latLngBounds(a.start, map.mouseEventToLatLng(e));
        var box = [round5(b.getSouth()), round5(b.getWest()), round5(b.getNorth()), round5(b.getEast())];
        savePrintArea(ed.route, box);
        syncPrintArea();
        setAreaPicking(false);
        var plan = planArea(box);
        map.fitBounds(plan.bounds, { padding: [16, 16] });
        if (!plan.fits) {
            notice("Print area too big for one full-detail page",
                "At 11x17, this box only fits with the map zoomed out so far that the map itself stops naming smaller streets. " +
                "You can still print it on one sheet: the print labels every highlighted street itself. Or print it on " +
                plan.many.sheets.length + " sheets with all streets named (Print This Area gives the choice), or draw a smaller box.",
                ["Draw a Smaller Box", function () { setAreaPicking(true); }]);
        }
    }
    mapEl.addEventListener("pointerup", areaUp, true);
    mapEl.addEventListener("pointercancel", areaUp, true);

    areaDoneBtn.addEventListener("click", stopAreaPick);
    areaRedoBtn.addEventListener("click", function () { setAreaPicking(true); });
    areaPrintBtn.addEventListener("click", function () { if (ed) printRoute(ed.route, areaPrintBtn, "area"); });

    /* ---------- Close ---------- */

    document.getElementById("mlv-close").addEventListener("click", function () { if (dialog.open) dialog.close(); });

    dialog.addEventListener("close", function () {
        stopNav();
        stopRecording(true);
        openToken++;
        flushSave();
        if (ed && map) clearLayers();
        stopAreaPick();
        ed = null;
        drawArea(null);
        toggleMore(false);
        if (pushedHistory) {
            pushedHistory = false;
            history.back();
        }
        renderList();
    });

    window.addEventListener("popstate", function () {
        if (pushedHistory && dialog.open) {
            pushedHistory = false;
            dialog.close();
        }
    });

    window.addEventListener("resize", function () { if (map && dialog.open) map.invalidateSize(); });

    /* ---------- Import ---------- */

    var importDialogEl = document.getElementById("mlv-import-dialog");
    var importDialog = window.TrackerDialog ? TrackerDialog(importDialogEl, {}) : null;
    var importRoute = document.getElementById("mlv-import-route");
    var importLabel = document.getElementById("mlv-import-label");
    var importSummary = document.getElementById("mlv-import-summary");
    var importNote = document.getElementById("mlv-import-note");
    var pendingImport = null;
    var importFor = null; // Replace GPS Trail: the route whose trail is being replaced

    var importTitle = document.getElementById("mlv-import-title");
    var importSubmit = document.getElementById("mlv-import-submit");
    var recordNew = false; // the dialog is naming a route for Record a Drive, not an import

    function importMode(record) {
        recordNew = record;
        importTitle.textContent = record ? "Record a Drive" : "Import GPS Trail";
        importSubmit.textContent = record ? "Start Recording" : "Import";
    }

    document.getElementById("mlv-import-open").addEventListener("click", function () {
        importFor = null;
        fileInput.click();
    });

    document.getElementById("mlv-record-open").addEventListener("click", function () {
        importMode(true);
        importFor = null;
        pendingImport = null;
        importRoute.value = "";
        importRoute.readOnly = false;
        importLabel.value = "";
        importFileLabel = "";
        importLabelTouched = false;
        importSummary.textContent = "Name the route, then drive it with this tablet. Its GPS breadcrumbs become the map's trail. Keep the screen on and Route IQ in front while you drive.";
        importNote.textContent = "";
        messageEl.textContent = "";
        if (importDialog) importDialog.open();
        else importDialogEl.showModal();
    });

    function timeText(d) {
        return d ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    }

    fileInput.addEventListener("change", function () {
        var file = fileInput.files[0];
        fileInput.value = "";
        if (file) importFile(file);
    });

    function importFile(file) {
        messageEl.textContent = "Reading " + file.name + "\u2026";
        var t;
        readRows(file).then(function (rows) {
            t = lytxTrail(rows);
            return importFor ? current(importFor) : {};
        }).then(function (state) {
            importMode(false);
            pendingImport = t;
            // The route is typed here (a map's own Replace Trail keeps its route and label)
            importRoute.value = importFor || "";
            importRoute.readOnly = !!importFor;
            var existing = state.draft || state.lib;
            importLabel.value = (existing && existing.label) || "";
            importFileLabel = "";
            importLabelTouched = false;
            importSummary.textContent = t.trail.length + " GPS points" +
                (t.start ? ", " + t.start.toLocaleDateString() + " " + timeText(t.start) + "–" + timeText(t.end) : "") +
                (t.vehicle ? ", truck " + t.vehicle : "") +
                (t.trimmed ? " (yard to yard)" : "") + ".";
            updateImportNote();
            messageEl.textContent = "";
            if (dialog.open) toggleMore(false);
            if (importDialog) importDialog.open();
            else importDialogEl.showModal();
        }).catch(function (err) {
            console.error(err);
            messageEl.textContent = err && err.message ? err.message : "That file couldn't be read.";
            if (dialog.open) say(messageEl.textContent);
        });
    }

    // A GPS export shared to Route IQ from another app: the service worker keeps shared files in
    // its inbox, Route Sheets takes the route spreadsheets and opens Playbook for a GPS export
    // (latitude / longitude columns). The first one waiting is imported.
    var SHARE_INBOX = "routeiq-share-inbox";
    function checkSharedGps() {
        if (!window.caches) return;
        caches.open(SHARE_INBOX).then(function (cache) {
            return cache.keys().then(function (requests) {
                return requests.reduce(function (chain, req) {
                    return chain.then(function (found) {
                        if (found) return found;
                        return cache.match(req).then(function (res) {
                            var name = decodeURIComponent((res && res.headers.get("X-File-Name")) || "");
                            return res.blob().then(function (blob) {
                                var file = new File([blob], name, { type: blob.type });
                                return lib.isGpsFile(file).then(function (gps) { return gps ? { req: req, file: file } : null; });
                            });
                        });
                    });
                }, Promise.resolve(null)).then(function (found) {
                    if (!found) return;
                    return cache.delete(found.req).then(function () {
                        importFor = null;
                        importFile(found.file);
                    });
                });
            });
        }).catch(function () { /* nothing was shared */ });
    }

    function updateImportNote() {
        var route = importRoute.value.trim();
        var existing = route && (draftFor(route) || lib.findLive(route));
        importNote.textContent = !existing ? "" : recordNew ? "Route " + route + " already has a map. Its map opens and records; at Finish you choose to replace the whole trail or just the part you drove."
            : "Route " + route + " already has a map. This replaces its GPS trail and keeps the highlighted streets, names and notes. Reversals you deleted and arrows you set by hand are cleared, so the new trail reads clean.";
    }
    importRoute.addEventListener("input", updateImportNote);

    // The label follows the route typed (that route's own label, if it has a map), until it's typed in
    var importFileLabel = "", importLabelTouched = false, labelLookup = 0;
    importLabel.addEventListener("input", function () { importLabelTouched = true; });
    importRoute.addEventListener("input", function () {
        if (importLabelTouched) return;
        var ask = ++labelLookup;
        current(cleanRoute(importRoute.value)).then(function (state) {
            if (ask !== labelLookup || importLabelTouched) return;
            var existing = state.draft || state.lib;
            importLabel.value = importFileLabel || (existing && existing.label) || "";
        });
    });

    document.getElementById("mlv-import-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var route = cleanRoute(importRoute.value);
        if (route && recordNew) {
            var newLabel = importLabel.value.trim();
            if (importDialog) importDialog.close();
            else importDialogEl.close();
            current(route).then(function (state) {
                if (!state.draft && !state.lib) {
                    var base = { route: route, label: newLabel, legend: { b: "", g: "" }, blocks: {}, strokes: [], trail: [],
                        show: Object.assign({}, DEFAULT_SHOW), endsAuto: true, updated: Date.now() };
                    if (!saveDraft(route, base)) return;
                    renderList();
                }
                open(state.draft ? state.draft.route : state.lib ? state.lib.route : route, { edit: true, record: true });
            }).catch(function (err) {
                console.error(err);
                showProblem("Route " + route + " couldn't be started: " + (err && err.message ? err.message : err) + ".");
            });
            return;
        }
        if (!route || !pendingImport) return;
        var label = importLabel.value.trim();
        var t = pendingImport;
        pendingImport = null;
        if (importDialog) importDialog.close();
        else importDialogEl.close();

        current(route).then(function (state) {
            var base = state.draft || (state.lib ? fromFile(state.lib) : null) ||
                { route: route, label: label, legend: { b: "", g: "" }, blocks: {}, strokes: [] };
            base.route = base.route || route;
            base.label = label;
            base.trail = t.trail;
            freshTrail(base);
            base.show = base.show || Object.assign({}, DEFAULT_SHOW);
            if (base.endsAuto !== false) base.endsAuto = true;
            computeDirections(base);
            if (base.show.markers) autoEnds(base);
            base.updated = Date.now();
            delete base.published;
            if (!saveDraft(base.route, base)) return;
            messageEl.textContent = "";
            // Streets already downloaded for this route are kept (the download is the slow part);
            // Load Streets Here fills in anywhere the new trail goes that they don't cover
            renderList();
            open(base.route, { edit: true });
        }).catch(function (err) {
            // Never a silent nothing: say what went wrong, so it can be reported
            console.error(err);
            showProblem("Route " + route + " couldn't be imported: " + (err && err.message ? err.message : err) + ". Try again, and report this message if it repeats.");
        });
        messageEl.textContent = "Importing Route " + route + "\u2026";
    });

    /* ---------- Delete ---------- */
    /* Removes a route's map from this tablet: its draft, the copy published here, and its
       downloaded streets. A map built into the app (the library) can't be deleted from here. */

    function deleteMap(route) {
        if (!window.TrackerDialog) return;
        var inLibrary = lib.findLive(route);
        TrackerDialog.confirmDelete({
            title: "Delete Route " + route + "'s map?",
            message: "This deletes the map on this tablet: its highlighted streets, any draft and the copy published here." +
                (inLibrary ? " The copy built into the app stays; it can only be taken out of the app itself." : " This cannot be undone, except from a backup made before now."),
            confirmLabel: "Delete map"
        }, function () {
            saveDraft(route, null);
            saveLocalPublished(route, null);
            if (window.caches) caches.open(STREETS_CACHE).then(function (c) { return c.delete(streetsKey(route)); }).catch(function () {});
            // Close the map without saving it back
            if (ed && routeKey(ed.route) === routeKey(route)) {
                clearTimeout(saveTimer);
                saveTimer = null;
                if (map) clearLayers();
                ed = null;
                if (dialog.open) dialog.close();
            }
            messageEl.textContent = "Deleted Route " + route + "'s map." + (inLibrary ? " The app's built-in copy is still listed." : "");
            renderList();
        });
    }

    /* ---------- Rename / Label ---------- */
    /* The route name (as on Route Sheets) and the label printed in the header can change after the
       map is made. A new name moves the draft, and the route's downloaded streets, over to it. A
       published map's file is named for the route, so the copy under the old name stays in the
       app until the map is published under the new one and the old file is taken out. */

    var renameDialogEl = document.getElementById("mlv-rename-dialog");
    var renameDialog = window.TrackerDialog ? TrackerDialog(renameDialogEl, {}) : null;
    var renameRoute = document.getElementById("mlv-rename-route");
    var renameLabel = document.getElementById("mlv-rename-label");
    var renameNote = document.getElementById("mlv-rename-note");
    var renameError = document.getElementById("mlv-rename-error");

    // "route ms-77 " → "MS-77": route codes are uppercase on Route Sheets (matching ignores case anyway)
    function cleanRoute(text) {
        return String(text || "").trim().replace(/^route\s+/i, "").replace(/\s+/g, " ").toUpperCase();
    }

    // Another map already using this name (a draft on this device or a published map)
    function nameTaken(route) {
        if (routeKey(route) === routeKey(ed.route)) return false;
        return !!(draftFor(route) || lib.findLive(route) || localPublishedName(route));
    }

    function updateRenameNote() {
        var route = cleanRoute(renameRoute.value);
        var renaming = route && routeKey(route) !== routeKey(ed.route);
        renameError.hidden = true;
        renameNote.textContent = !renaming ? ""
            : lib.findLive(ed.route) ? "Route " + ed.route + " is in the app's library under that name. Publish again after renaming; the old copy stays in the app until it's taken out."
            : localPublishedName(ed.route) ? "Route " + ed.route + " is published on this tablet. After renaming it's a draft under the new name until you publish again."
            : "";
    }
    renameRoute.addEventListener("input", updateRenameNote);

    function openRename() {
        if (!ed || !ed.editing) return;
        renameRoute.value = ed.route;
        renameLabel.value = ed.draft.label || "";
        updateRenameNote();
        if (renameDialog) renameDialog.open();
        else renameDialogEl.showModal();
    }

    function moveStreets(from, to) {
        if (!window.caches) return;
        caches.open(STREETS_CACHE).then(function (c) {
            return c.match(streetsKey(from)).then(function (r) {
                if (!r) return;
                return c.put(streetsKey(to), r).then(function () { return c.delete(streetsKey(from)); });
            });
        }).catch(function () { /* the new name downloads them again */ });
    }

    document.getElementById("mlv-rename-form").addEventListener("submit", function (e) {
        e.preventDefault();
        if (!ed) return;
        var route = cleanRoute(renameRoute.value), label = renameLabel.value.trim();
        if (!route) return;
        if (nameTaken(route)) {
            renameError.textContent = "Route " + route + " already has a map. Pick another name, or open that map instead.";
            renameError.hidden = false;
            return;
        }
        var old = ed.route;
        flushSave();
        ed.draft.label = label;
        if (route !== old) {
            ed.draft.route = route;
            // The draft now lives under the new name; a published copy under the old name stays
            if (routeKey(route) !== routeKey(old)) {
                saveDraft(old, null);
                saveLocalPublished(old, null);
                moveStreets(old, route);
                ed.state = { lib: null, draft: null };
            }
            ed.route = route;
        }
        changed();
        flushSave();
        titleEl.textContent = title(ed.route, ed.draft.label);
        if (renameDialog) renameDialog.close();
        else renameDialogEl.close();
        say("Saved as " + title(ed.route, ed.draft.label) + "." + (routeKey(route) !== routeKey(old) ? " Publish to make it the finished map under the new name." : ""));
        renderList();
    });

    /* ---------- Name a Street ---------- */

    var nameDialogEl = document.getElementById("mlv-name-dialog");
    var nameDialog = window.TrackerDialog ? TrackerDialog(nameDialogEl, {}) : null;
    var nameInput = document.getElementById("mlv-name-input");
    var nameNote = document.getElementById("mlv-name-note");
    var namingId = null;

    // An unnamed block and every unnamed highlighted block joined to it, end to end
    function unnamedRun(id) {
        var blocks = ed.draft.blocks, ends = {};
        Object.keys(blocks).forEach(function (k) {
            var b = blocks[k];
            if (b.n || !passable(b)) return;
            [b.g[0], b.g[b.g.length - 1]].forEach(function (p) { (ends[nodeKey(p)] = ends[nodeKey(p)] || []).push(k); });
        });
        var run = {}, todo = [id];
        run[id] = true;
        while (todo.length) {
            var b = blocks[todo.pop()];
            [b.g[0], b.g[b.g.length - 1]].forEach(function (p) {
                (ends[nodeKey(p)] || []).forEach(function (k) {
                    if (!run[k]) { run[k] = true; todo.push(k); }
                });
            });
        }
        return Object.keys(run);
    }

    function openNameStreet(id) {
        var b = routeLines(ed.draft)[id], drawn = id.indexOf("s:") === 0;
        namingId = id;
        nameInput.value = b.n || "";
        var count = b.n || drawn ? 1 : unnamedRun(id).length;
        nameNote.textContent = drawn ? "A drawn line. Its name is used for navigation; it keeps this name from now on."
            : b.n ? "This block is named " + b.n + " on the map data. A new name here is used for navigation and printed on the map."
            : "The map data has no name for this street." + (count > 1 ? " The name goes on all " + count + " connected unnamed pieces." : "");
        if (nameDialog) nameDialog.open();
        else nameDialogEl.showModal();
        setTimeout(function () { nameInput.focus(); }, 50);
    }

    document.getElementById("mlv-name-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var lines = ed ? routeLines(ed.draft) : {};
        if (!ed || !namingId || !lines[namingId]) return;
        var name = nameInput.value.trim().replace(/\s+/g, " ");
        if (!name) return;
        var ids = lines[namingId].n || namingId.indexOf("s:") === 0 ? [namingId] : unnamedRun(namingId);
        ed.undo.push(snapshot());
        ed.redo = [];
        ids.forEach(function (id) {
            setLine(ed.draft, id, Object.assign({}, lines[id], { n: name, nm: 1 }));
        });
        namingId = null;
        if (nameDialog) nameDialog.close();
        else nameDialogEl.close();
        setMode("blocks");
        changed();
        say("Named " + name + (ids.length > 1 ? " (" + ids.length + " pieces)" : "") + ".");
    });

    /* ---------- Street Note ---------- */

    var noteDialogEl = document.getElementById("mlv-note-dialog");
    var noteDialog = window.TrackerDialog ? TrackerDialog(noteDialogEl, {}) : null;
    var noteInput = document.getElementById("mlv-note-input");
    var noteRemove = document.getElementById("mlv-note-remove");
    var notingId = null;

    function openStreetNote(id) {
        var line = routeLines(ed.draft)[id];
        notingId = id;
        document.getElementById("mlv-note-street").textContent = streetName(line.n);
        noteInput.value = line.note || "";
        noteRemove.hidden = !line.note;
        if (noteDialog) noteDialog.open();
        else noteDialogEl.showModal();
        setTimeout(function () { noteInput.focus(); }, 50);
    }

    function saveNote(text) {
        if (!ed || !notingId) return;
        var line = routeLines(ed.draft)[notingId];
        if (!line) return;
        ed.undo.push(snapshot());
        ed.redo = [];
        var next = Object.assign({}, line);
        if (text) next.note = text;
        else { delete next.note; delete next.noteAt; }
        setLine(ed.draft, notingId, next);
        notingId = null;
        if (noteDialog) noteDialog.close();
        else noteDialogEl.close();
        setMode("blocks");
        changed();
        say(text ? "Note added to " + streetName(next.n) + "." : "Note removed.");
    }

    document.getElementById("mlv-note-form").addEventListener("submit", function (e) {
        e.preventDefault();
        saveNote(noteInput.value.trim().replace(/\s+/g, " "));
    });
    noteRemove.addEventListener("click", function () { saveNote(""); });

    /* ---------- Publish ---------- */

    var publishDialogEl = document.getElementById("mlv-publish-dialog");
    var publishDialog = window.TrackerDialog ? TrackerDialog(publishDialogEl, {}) : null;

    function fileText(d) {
        var blocks = Object.keys(d.blocks).sort().map(function (id) {
            var b = d.blocks[id], out = { id: id, c: b.c, n: b.n || "" };
            if (b.nm) out.nm = 1;
            if (b.note) out.note = b.note;
            if (b.note && b.noteAt) out.noteAt = b.noteAt;
            if (b.de) out.de = b.de;
            if (b.d) out.d = b.d;
            if (b.ob) out.ob = b.ob;
            if (b.reach) out.reach = b.reach;
            if (b.tb != null) out.tb = b.tb;
            if (b.dm != null) out.dm = b.dm;
            if (b.t != null) out.t = b.t;
            out.g = b.g;
            return "    " + JSON.stringify(out);
        });
        var strokes = d.strokes.map(function (s) {
            var out = { c: s.c };
            if (s.n) out.n = s.n;
            if (s.nm) out.nm = 1;
            if (s.note) out.note = s.note;
            if (s.note && s.noteAt) out.noteAt = s.noteAt;
            if (s.d) out.d = s.d;
            if (s.ob) out.ob = s.ob;
            if (s.reach) out.reach = s.reach;
            if (s.tb != null) out.tb = s.tb;
            if (s.t != null) out.t = s.t;
            out.g = s.g;
            return "    " + JSON.stringify(out);
        });
        return "{\n" +
            '  "route": ' + JSON.stringify(d.route) + ",\n" +
            '  "label": ' + JSON.stringify(d.label || "") + ",\n" +
            '  "updated": ' + d.updated + ",\n" +
            '  "legend": ' + JSON.stringify({ b: d.legend.b || "", g: d.legend.g || "" }) + ",\n" +
            '  "show": ' + JSON.stringify({ markers: !!(d.show || {}).markers, arrows: !!(d.show || {}).arrows }) + ",\n" +
            '  "start": ' + JSON.stringify(d.start || null) + ",\n" +
            '  "end": ' + JSON.stringify(d.end || null) + ",\n" +
            '  "turnarounds": ' + JSON.stringify(Object.keys(d.turnarounds || {}).sort()) + ",\n" +
            '  "skip": ' + JSON.stringify(Object.keys(d.skip || {}).sort()) + ",\n" +
            '  "backDist": ' + JSON.stringify(backDistOf(d.backDist)) + ",\n" +
            '  "blocks": [\n' + blocks.join(",\n") + (blocks.length ? "\n" : "") + "  ],\n" +
            '  "strokes": [\n' + strokes.join(",\n") + (strokes.length ? "\n" : "") + "  ]\n}\n";
    }

    function shareFile(file) {
        var top = window;
        try { if (window.top.navigator) top = window.top; } catch (e) { /* not inside the app */ }
        try {
            if (top.navigator.canShare && top.navigator.canShare({ files: [file] })) {
                return top.navigator.share({ files: [file], title: file.name }).catch(function () {});
            }
        } catch (e) { /* fall through to a download */ }
        var url = URL.createObjectURL(file);
        var link = document.createElement("a");
        link.href = url;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        return Promise.resolve();
    }

    // The app shell's Google Drive upload (drive-backup.js): same sign-in and folder as backups
    function drive() {
        try {
            var d = window.top.DriveBackup;
            return d && d.configured() ? d : null;
        } catch (e) {
            return null;
        }
    }

    var publishStatus = document.getElementById("mlv-publish-status");
    var driveBtn = document.getElementById("mlv-publish-drive");

    var driveChange = document.getElementById("mlv-publish-drive-change");

    // Published maps get their own Drive folder ("maps" slot), apart from the backups
    function paintDrive() {
        var d = drive();
        driveBtn.hidden = !d;
        driveChange.hidden = !(d && d.folder("maps"));
        if (!d) return;
        var folder = d.folder("maps");
        driveBtn.textContent = folder ? "Publish + Save to Drive · " + folder.name : "Publish + Save to Google Drive";
        d.preload("maps");
    }

    function openPublish() {
        if (!Object.keys(ed.draft.blocks).length && !ed.draft.strokes.length) {
            nothingHighlighted(ed.route, "Publish");
            return;
        }
        document.getElementById("mlv-publish-file").textContent = title(ed.route, ed.draft.label);
        publishStatus.textContent = "";
        paintDrive();
        if (publishDialog) publishDialog.open();
        else publishDialogEl.showModal();
    }

    // Publishes on this tablet: keeps the map as it would be in the library (plus its trail) and
    // lets the draft go, so it opens ready to view, navigate and print, and Route Sheets finds it.
    // Returns the file for a Drive or shared copy (highlights only), or null if it couldn't save.
    function publishFile() {
        clearTimeout(saveTimer);
        saveTimer = null;
        ed.draft.updated = Date.now();
        delete ed.draft.published;
        var text = fileText(ed.draft);
        var m = JSON.parse(text);
        if ((ed.draft.trail || []).length) m.trail = ed.draft.trail;
        // The draft goes first, so a nearly full device never needs room for both copies at once;
        // if the published copy still doesn't fit, the draft is put back
        var draft = JSON.parse(JSON.stringify(ed.draft));
        saveDraft(ed.route, null);
        if (!saveLocalPublished(ed.route, m, true)) {
            var drafts = loadDrafts();
            drafts[ed.route] = draft;
            try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts)); } catch (e) { /* still open in memory */ }
            showProblem(storageFullText("published"));
            return null;
        }
        ed.state = { lib: Object.assign({}, m, { local: true }), draft: null };
        renderList();
        return new File([text], ed.route + ".route.json", { type: "application/json" });
    }

    // Done editing: the published map, ready to view
    function showPublished() {
        if (ed.editing) setView();
        else refreshStatus();
    }

    function driveError(err) {
        var kind = err && err.kind;
        if (kind === "cancelled") return "No folder picked, so nothing was saved.";
        if (kind === "loading") return "Still connecting to Google. Tap again in a moment.";
        if (kind === "signin") return "Google sign-in didn’t finish. Tap Save to Drive to try again.";
        if (kind === "expired") return "The Google sign-in ran out. Tap Save to Drive again.";
        if (kind === "folder") return "That Drive folder can’t be found anymore. Tap Save to Drive to pick it again.";
        return "Published on this tablet. " + (navigator.onLine === false
            ? "The tablet is offline, so the Drive copy wasn’t saved. Connect, then tap Save to Drive again."
            : "The Drive copy didn’t upload. Try again, or use Share / Save File.");
    }

    function saveToDrive(chooseAgain) {
        var d = drive();
        if (!ed || !d) return;
        var file = publishFile();
        if (!file) return;
        showPublished();
        driveBtn.disabled = true;
        publishStatus.textContent = d.folder("maps") && !chooseAgain ? "Saving to Google Drive…"
            : "Pick the Route Maps folder (it's inside the backups folder)…";
        d.save(file, { slot: "maps", chooseAgain: chooseAgain }).then(function (done) {
            return "Published on this tablet, and saved " + file.name + " to Google Drive in " + done.folder + ".";
        }, driveError).then(function (message) {
            publishStatus.textContent = message;
            driveBtn.disabled = false;
            paintDrive();
        });
    }

    driveBtn.addEventListener("click", function () { saveToDrive(false); });
    driveChange.addEventListener("click", function () { saveToDrive(true); });

    function closePublish() {
        if (publishDialog) publishDialog.close();
        else publishDialogEl.close();
    }

    // Publish: on this tablet only
    document.getElementById("mlv-publish-local").addEventListener("click", function () {
        if (!ed || !publishFile()) return;
        closePublish();
        showPublished();
        say("Published on this tablet.");
    });

    // Publish and hand a copy to the share screen (email, Drive app, Files...)
    document.getElementById("mlv-publish-go").addEventListener("click", function () {
        if (!ed) return;
        var file = publishFile();
        if (!file) return;
        closePublish();
        showPublished();
        say("Published on this tablet.");
        shareFile(file);
    });

    /* ---------- Trace a Section ----------
       Drag a finger along the highlighted streets in the order they're driven; lifting it puts
       that path into the GPS trail the same way Draw Route's Finish does (spliceIntoTrail), so
       navigation drives that section the traced way. Corners brushed in passing don't count. */

    // While tracing: the highlighted line under the finger and how far along it, in meters
    function traceAt(latlng) {
        var hit = nearest(lineItems(), latlng, HIT_PX);
        if (!hit) return;
        var t = ed.action.trace, line = routeLines(ed.draft)[hit.id];
        var xy = localXY(line.g[0][0]), G = line.g.map(xy), cum = lengths(G);
        var along = onLeg({ G: G, cum: cum }, xy([latlng.lat, latlng.lng])).along;
        var last = t.items[t.items.length - 1];
        if (last && last.id === hit.id) last.to = along;
        else t.items.push({ id: hit.id, from: along, to: along, len: cum[cum.length - 1] });
    }

    function finishTrace(t) {
        var items = t.items.filter(function (it) {
            var span = Math.abs(it.to - it.from);
            return t.items.length === 1 || span >= Math.min(15, it.len * 0.4);
        });
        if (!items.length) { say("Nothing traced. Drag along the highlighted streets in the order they're driven."); return; }
        // Each traced street end to end, the way the finger went
        var lines = routeLines(ed.draft), path = [];
        items.forEach(function (it) {
            var g = lines[it.id].g.slice();
            if (it.to < it.from) g.reverse();
            path = path.concat(path.length && nodeKey(path[path.length - 1]) === nodeKey(g[0]) ? g.slice(1) : g);
        });
        if (path.length < 2) return;
        var how = spliceIntoTrail(path, "trace");
        say("Traced " + items.length + " street" + (items.length === 1 ? "" : "s") + ". " + how + " Undo puts the old trail back. Publish to keep it.");
    }

    /* ---------- Draw Route ----------
       The route manager draws the route the way it's really driven, and it goes into the GPS
       trail in place of what the truck recorded (a detour day, a missed street). The first tap is
       the start; each tap after is the next corner, and between taps the line follows the
       highlighted streets by itself (a straight line where they don't connect). Tapping back the
       way it came is a reversal (a back-up unless marked a turnaround). Undo point takes back a
       tap; the drawing is kept with the draft, so it can be finished later. Finish splices it into
       the trail: between the trail points nearest its two ends (in either order) the trail is
       replaced by the drawing, sampled every few meters at collection speed; the rest is kept. A
       whole-route drawing replaces the whole trail. Trace a Section uses the same splice. */

    var ROUTE_SAMPLE_M = 8, ROUTE_SPEED_MS = 3, ROUTE_MPH = 5, SPLICE_NEAR_M = 80;
    var routeBar = document.getElementById("mlv-route-bar");
    var routeBarText = document.getElementById("mlv-route-bar-text");
    var routeLayer = null;

    // The highlighted (passable) streets as a graph between their end points
    function routeGraph() {
        var lines = routeLines(ed.draft), adj = {}, ends = {};
        var any = Object.keys(lines)[0];
        var xy = localXY(any ? lines[any].g[0][0] : map.getCenter().lat);
        Object.keys(lines).forEach(function (id) {
            if (!passable(lines[id]) || lines[id].g.length < 2) return;
            var g = lines[id].g, a = nodeKey(g[0]), z = nodeKey(g[g.length - 1]), len = lengths(g.map(xy));
            var sh = { id: id, len: len[len.length - 1] };
            (adj[a] = adj[a] || []).push({ to: z, sh: sh, sign: 1 });
            (adj[z] = adj[z] || []).push({ to: a, sh: sh, sign: -1 });
            ends[a] = g[0];
            ends[z] = g[g.length - 1];
        });
        return { adj: adj, ends: ends, lines: lines, xy: xy };
    }

    // A tap lands on a corner of the route's streets when near one, else on the street, else where tapped
    function snapRoutePoint(latlng, graph) {
        var cp = map.latLngToContainerPoint(latlng), best = null, bestD = HIT_PX * 1.6;
        Object.keys(graph.ends).forEach(function (k) {
            var q = map.latLngToContainerPoint(graph.ends[k]), d = Math.hypot(q.x - cp.x, q.y - cp.y);
            if (d < bestD) { bestD = d; best = graph.ends[k]; }
        });
        if (best) return { pt: [best[0], best[1]], node: true };
        var hit = nearest(lineItems(), latlng, HIT_PX);
        if (hit) {
            var g = graph.lines[hit.id].g, P = graph.xy([latlng.lat, latlng.lng]), G = g.map(graph.xy), bi = 1, bt = 0, bd = Infinity;
            for (var i = 1; i < G.length; i++) {
                var dx = G[i][0] - G[i - 1][0], dy = G[i][1] - G[i - 1][1], l2 = dx * dx + dy * dy;
                var t = l2 ? Math.max(0, Math.min(1, ((P[0] - G[i - 1][0]) * dx + (P[1] - G[i - 1][1]) * dy) / l2)) : 0;
                var d = Math.hypot(G[i - 1][0] + t * dx - P[0], G[i - 1][1] + t * dy - P[1]);
                if (d < bd) { bd = d; bi = i; bt = t; }
            }
            return { pt: [round5(g[bi - 1][0] + bt * (g[bi][0] - g[bi - 1][0])), round5(g[bi - 1][1] + bt * (g[bi][1] - g[bi - 1][1]))], node: false };
        }
        return { pt: [round5(latlng.lat), round5(latlng.lng)], node: false };
    }

    // From one tap to the next: along the highlighted streets when both are corners joined by them
    function routeSegment(a, b, graph) {
        if (a.node && b.node) {
            var straight = Math.hypot.apply(null, (function () { var A = graph.xy(a.pt), B = graph.xy(b.pt); return [A[0] - B[0], A[1] - B[1]]; })());
            var path = shortestPath(graph.adj, nodeKey(a.pt), nodeKey(b.pt), Math.max(600, straight * 3));
            if (path && path.length) {
                var pts = [a.pt];
                path.forEach(function (e) {
                    var g = graph.lines[e.sh.id].g.slice();
                    if (e.sign < 0) g.reverse();
                    pts = pts.concat(g.slice(1));
                });
                return pts;
            }
        }
        return [a.pt, b.pt];
    }

    function routeDrawing() {
        return ed.draft.routeDraw || null;
    }

    function routePath(rd) {
        var pts = rd.taps.length ? [rd.taps[0].pt] : [];
        rd.segs.forEach(function (seg) { pts = pts.concat(seg.slice(1)); });
        return pts;
    }

    function drawRoutePreview() {
        if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
        routeBar.hidden = !(ed && ed.editing && ed.mode === "route");
        if (routeBar.hidden) return;
        var rd = routeDrawing();
        if (!rd || !rd.taps.length) {
            routeBarText.textContent = "Tap where the route starts.";
            return;
        }
        var path = routePath(rd), xy = localXY(path[0][0]), len = lengths(path.map(xy));
        routeBarText.textContent = "Drawing the route: " + rd.taps.length + " tap" + (rd.taps.length === 1 ? "" : "s") +
            ", " + distText(len[len.length - 1]) + ". Tap the next corner.";
        routeLayer = L.layerGroup().addTo(map);
        if (path.length > 1) {
            routeLayer.addLayer(L.polyline(path, { color: "#FFFFFF", weight: 11, opacity: 1, interactive: false }));
            routeLayer.addLayer(L.polyline(path, { color: "#7E22CE", weight: 6, opacity: 1, interactive: false }));
        }
        routeLayer.addLayer(L.marker(rd.taps[0].pt, { interactive: false, keyboard: false, zIndexOffset: 900,
            icon: L.divIcon({ className: "mlv-end mlv-end-start", html: "<span>Start</span>", iconSize: [60, 28], iconAnchor: [30, 14] }) }));
        var last = rd.taps[rd.taps.length - 1].pt;
        if (rd.taps.length > 1) routeLayer.addLayer(L.circleMarker(last, { radius: 7, color: "#043960", weight: 3, fillColor: "#FFFFFF", fillOpacity: 1, interactive: false }));
    }

    // Kept with the draft, so a long drawing can be finished another time
    function saveRouteDrawing(rd) {
        ed.draft.routeDraw = rd;
        ed.draft.updated = Date.now();
        clearTimeout(saveTimer);
        var route = ed.route, draft = ed.draft;
        saveTimer = setTimeout(function () { saveTimer = null; saveDraft(route, draft); }, 400);
    }

    function routeTap(latlng) {
        var graph = routeGraph(), tap = snapRoutePoint(latlng, graph);
        var rd = routeDrawing() ? JSON.parse(JSON.stringify(routeDrawing())) : { taps: [], segs: [] };
        if (rd.taps.length) {
            var prev = rd.taps[rd.taps.length - 1];
            if (nodeKey(prev.pt) === nodeKey(tap.pt)) return;
            rd.segs.push(routeSegment(prev, tap, graph));
        }
        rd.taps.push(tap);
        saveRouteDrawing(rd);
        drawRoutePreview();
    }

    function undoRoutePoint() {
        var rd = routeDrawing();
        if (!rd || !rd.taps.length) return;
        rd = JSON.parse(JSON.stringify(rd));
        rd.taps.pop();
        rd.segs.pop();
        saveRouteDrawing(rd.taps.length ? rd : null);
        drawRoutePreview();
    }

    // The drawing as trail points every ROUTE_SAMPLE_M, timed from t0 to t1 (or at ROUTE_SPEED_MS)
    function routeAsTrail(path, t0, t1) {
        var xy = localXY(path[0][0]), G = path.map(xy), cum = lengths(G), len = cum[cum.length - 1] || 1, out = [];
        var n = Math.max(2, Math.ceil(len / ROUTE_SAMPLE_M) + 1), j = 1;
        var span = t1 != null && t1 > t0 ? t1 - t0 : len / ROUTE_SPEED_MS;
        for (var k = 0; k < n; k++) {
            var at = len * k / (n - 1);
            while (j < G.length - 1 && cum[j] < at) j++;
            var f = (at - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
            out.push([round5(path[j - 1][0] + f * (path[j][0] - path[j - 1][0])), round5(path[j - 1][1] + f * (path[j][1] - path[j - 1][1])),
                ROUTE_MPH, Math.round(t0 + span * at / len), -1]);
        }
        return out;
    }

    function finishRoute() {
        var rd = routeDrawing();
        if (!rd || rd.taps.length < 2) {
            say("Draw at least from a start to one more corner first.");
            return;
        }
        var how = spliceIntoTrail(routePath(rd), "drawing");
        say(how + " Undo puts the old trail back. Publish to keep it.");
    }

    // Puts a path (Draw Route's, a traced one, or a recorded drive) into the GPS trail; says what
    // it did. asTrail(t0, t1) gives the path as trail points timed from t0 to t1 (t1 null: its own
    // pace); a drawing is sampled at collection speed.
    function spliceIntoTrail(path, what, asTrail) {
        var trail = ed.draft.trail || [];
        asTrail = asTrail || function (t0, t1) { return routeAsTrail(path, t0, t1); };
        var xy = localXY(path[0][0]);
        // Every time the trail passes near a point: the nearest trail point of each pass by it
        function visits(pt) {
            var P = xy(pt), out = [], best = -1, bestD = Infinity;
            for (var i = 0; i <= trail.length; i++) {
                var d = i < trail.length ? Math.hypot(P[0] - xy(trail[i])[0], P[1] - xy(trail[i])[1]) : Infinity;
                if (d <= SPLICE_NEAR_M) {
                    if (d < bestD) { bestD = d; best = i; }
                } else if (best >= 0) {
                    out.push(best);
                    best = -1;
                    bestD = Infinity;
                }
            }
            return out;
        }
        // Where the drawing's start and end are on the trail, in either order (a drawing can run
        // against the way the truck went that day); what's between them is replaced. A route passes
        // the same corners many times, so of all the passes by its start and end, the pair whose
        // stretch of trail is closest in length to the drawing is the visit that was redrawn.
        var cum = [0];
        for (var c = 1; c < trail.length; c++) {
            var a1 = xy(trail[c - 1]), b1 = xy(trail[c]);
            cum.push(cum[c - 1] + Math.hypot(b1[0] - a1[0], b1[1] - a1[1]));
        }
        var drawLen = lengths(path.map(xy));
        drawLen = drawLen[drawLen.length - 1];
        var fromS = trail.length ? visits(path[0]) : [], fromE = trail.length ? visits(path[path.length - 1]) : [];
        var iS = fromS.length ? fromS[0] : -1, iE = fromE.length ? fromE[0] : -1, bestFit = Infinity;
        fromS.forEach(function (s) {
            fromE.forEach(function (e) {
                if (s === e) return;
                var fit = Math.abs(Math.abs(cum[e] - cum[s]) - drawLen);
                if (fit < bestFit) { bestFit = fit; iS = s; iE = e; }
            });
        });
        var next, how;
        if (iS < 0 && iE < 0) {
            // Nowhere near the recorded trail (or there's none): the drawing is the trail
            next = asTrail(0, null);
            how = trail.length ? "Your " + what + " is nowhere near the recorded trail, so it is now this map's whole trail."
                : "Your " + what + " is now this map's trail.";
        } else if (iS < 0 || iE < 0) {
            // Only one end is on the trail (the other runs onto streets the truck didn't drive):
            // the drawing goes in there and nothing is taken out
            var at = iS >= 0 ? iS : iE, t = trail[at][3];
            var put = asTrail(t, t + 1);
            next = trail.slice(0, at).concat(put, trail.slice(at));
            how = "Only one end of your " + what + " is on the trail, so it was added there and nothing was replaced.";
        } else {
            var iA = Math.min(iS, iE), iB = Math.max(iS, iE);
            var drawn = asTrail(trail[iA][3], trail[iB][3]);
            next = trail.slice(0, iA).concat(drawn, trail.slice(iB + 1));
            how = iA === 0 && iB === trail.length - 1 ? "Your " + what + " replaced the whole trail."
                : "Your " + what + " replaced the part of the trail between its start and end; the rest is kept.";
        }
        ed.undo.push(snapshot());
        ed.redo = [];
        ed.draft.trail = next;
        if (what === "drawing") ed.draft.routeDraw = null;
        if (ed.draft.endsAuto !== false) ed.draft.endsAuto = true;
        if (ed.editing) setMode("blocks");
        drawTrail();
        showTrail(true);
        ed.trailChoice = true;
        changed();
        return how;
    }

    document.getElementById("mlv-route-undo").addEventListener("click", function () { if (ed) undoRoutePoint(); });
    document.getElementById("mlv-route-finish").addEventListener("click", function () { if (ed) finishRoute(); });
    document.getElementById("mlv-route-cancel").addEventListener("click", function () {
        if (!ed) return;
        saveRouteDrawing(null);
        setMode("blocks");
        say("Drawing thrown away. The trail is unchanged.");
    });

    /* ---------- Record My Drive ----------
       The route manager drives the route with the tablet, and its own GPS breadcrumbs become the
       trail: for a new route (Record a Drive on the list) or one that has changed, without a Lytx
       export. A point is kept every RECORD_STEP_M meters (none while standing still, none from a
       poor fix) as [lat, lng, mph, seconds from the start, heading], the same as an import, only
       closer together. The screen is kept on: a web page stops getting locations once the screen
       goes off or another app is in front. The recording is saved as it goes, on its own
       (fleetMgrRouteRecordings, so it is in backups but never in a published map), and a closed
       app or map picks it back up, paused.
       Finish uses it as the whole trail, or in place of just the part of the trail it covers
       (the same splice as Draw Route), then downloads the streets along it. */

    var RECORD_STEP_M = 6, RECORD_ACCURACY_M = 35, RECORD_SAVE_MS = 5000, MPH_PER_MS = 2.23694;
    var recBar = document.getElementById("mlv-rec-bar");
    var recText = document.getElementById("mlv-rec-text");
    var recDot = document.getElementById("mlv-rec-dot");
    var recTools = document.getElementById("mlv-rec-tools");
    var recChoice = document.getElementById("mlv-rec-choice");
    var recPauseBtn = document.getElementById("mlv-rec-pause");
    var recFollowBtn = document.getElementById("mlv-rec-follow");
    var RECORDINGS_KEY = "fleetMgrRouteRecordings";
    var rec = null;

    function recording() {
        return rec ? rec.data : null;
    }

    function loadRecording(route) {
        try {
            return JSON.parse(localStorage.getItem(RECORDINGS_KEY) || "{}")[routeKey(route)] || null;
        } catch (e) { return null; }
    }

    function storeRecording(route, data) {
        try {
            var all = JSON.parse(localStorage.getItem(RECORDINGS_KEY) || "{}");
            if (data) all[routeKey(route)] = data;
            else delete all[routeKey(route)];
            localStorage.setItem(RECORDINGS_KEY, JSON.stringify(all));
        } catch (e) {
            say("This device's storage is full, so the recording couldn't be saved. Finish it now to keep it.");
        }
    }

    function recDistance(pts) {
        if (pts.length < 2) return 0;
        var len = lengths(pts.map(localXY(pts[0][0])));
        return len[len.length - 1];
    }

    function syncRecBar() {
        if (!rec || !recording()) return;
        var r = recording(), mins = r.pts.length > 1 ? Math.round((r.pts[r.pts.length - 1][3] - r.pts[0][3]) / 60) : 0;
        var where = rec.lastFix ? (rec.poor ? " Weak GPS signal; waiting for a better one." : "") : " Finding your location…";
        recText.textContent = (rec.paused ? "Paused: " : "Recording: ") + (rec.dist < 15 ? "0 ft" : distText(rec.dist)) + ", " + mins + " min, " +
            r.pts.length + " point" + (r.pts.length === 1 ? "" : "s") + "." + where;
        recDot.classList.toggle("is-paused", rec.paused);
        recPauseBtn.textContent = rec.paused ? "Resume" : "Pause";
        recFollowBtn.setAttribute("aria-pressed", String(rec.follow));
    }

    function saveRecording(now) {
        if (!rec || !ed) return;
        if (!now && Date.now() - rec.savedAt < RECORD_SAVE_MS) return;
        rec.savedAt = Date.now();
        storeRecording(ed.route, rec.data);
    }

    function recKeepAwake() {
        if (!rec || rec.wake || !navigator.wakeLock || document.visibilityState !== "visible") return;
        navigator.wakeLock.request("screen").then(function (lock) {
            if (!rec) { lock.release(); return; }
            rec.wake = lock;
            lock.addEventListener("release", function () { if (rec && rec.wake === lock) rec.wake = null; });
        }).catch(function () { /* not allowed here; the screen may dim */ });
    }
    document.addEventListener("visibilitychange", function () {
        if (!rec) return;
        if (document.visibilityState === "visible") recKeepAwake();
        else saveRecording(true);
    });

    function setRecFollow(on) {
        if (!rec) return;
        rec.follow = on;
        if (on && rec.me) map.setView(rec.me.getLatLng(), Math.max(map.getZoom(), 17));
        syncRecBar();
    }

    function onRecFix(pos) {
        if (!rec || !ed || !recording()) return;
        var c = pos.coords, ll = [c.latitude, c.longitude];
        rec.lastFix = Date.now();
        if (!rec.me) {
            rec.me = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: 1000,
                icon: L.divIcon({ className: "mlv-me", html: ME_ICON, iconSize: [44, 44], iconAnchor: [22, 22] }) }).addTo(map);
        } else {
            rec.me.setLatLng(ll);
        }
        var cone = rec.me.getElement() && rec.me.getElement().querySelector(".mlv-me-cone");
        var heading = c.heading != null && !isNaN(c.heading) && (c.speed == null || c.speed > 1) ? c.heading : null;
        if (cone) {
            cone.style.display = heading == null ? "none" : "";
            if (heading != null) cone.style.transform = "rotate(" + heading.toFixed(0) + "deg)";
        }
        if (rec.follow) {
            // Zoomed in on the first fix, not animated (the next fix would stop it partway), and
            // again until it takes: a view change still settling from opening the map can undo it
            if (!rec.zoomed) {
                map.setView(ll, Math.max(map.getZoom(), 17), { animate: false });
                rec.zoomed = map.getZoom() >= 16;
            } else {
                map.panTo(ll, { animate: false });
            }
        }
        rec.poor = c.accuracy > RECORD_ACCURACY_M;
        if (rec.paused || rec.poor) { syncRecBar(); return; }
        var r = recording(), pts = r.pts, last = pts[pts.length - 1];
        var t = Math.round((pos.timestamp || Date.now()) / 1000 - r.started), d = 0;
        if (last) {
            var xy = localXY(last[0]), A = xy(last), B = xy(ll);
            d = Math.hypot(B[0] - A[0], B[1] - A[1]);
            if (d < RECORD_STEP_M) { syncRecBar(); return; }
        }
        var mph = c.speed != null && !isNaN(c.speed) ? c.speed * MPH_PER_MS
            : last && t > last[3] ? d / (t - last[3]) * MPH_PER_MS : 0;
        pts.push([round5(ll[0]), round5(ll[1]), Math.round(mph), Math.max(t, last ? last[3] : 0), heading == null ? -1 : Math.round(heading)]);
        rec.dist += d;
        rec.line.addLatLng(ll);
        rec.halo.addLatLng(ll);
        saveRecording(false);
        syncRecBar();
    }

    // Starts (or picks back up) the recording. A recording found on opening comes back paused.
    function startRecording(paused) {
        if (!ed || rec) return;
        if (!navigator.geolocation) {
            say("This device can't share its location.");
            return;
        }
        stopNav();
        finishLine();
        flushSave();
        toggleMore(false);
        if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
        routeBar.hidden = true;
        var data = loadRecording(ed.route) || { started: Math.round(Date.now() / 1000), pts: [] };
        var pts = data.pts.map(function (p) { return [p[0], p[1]]; });
        rec = {
            data: data, wasEditing: ed.editing, paused: !!paused, follow: true, dist: recDistance(data.pts),
            watch: null, wake: null, me: null, lastFix: 0, poor: false, savedAt: 0,
            halo: L.polyline(pts, { color: "#FFFFFF", weight: 8, opacity: 0.9, interactive: false }).addTo(map),
            line: L.polyline(pts, { color: "#DC2626", weight: 4, opacity: 1, interactive: false }).addTo(map)
        };
        ed.editing = false;
        ed.action = null;
        editTools.hidden = viewTools.hidden = true;
        legendRow.hidden = true;
        dialog.classList.add("is-recording");
        map.dragging.enable();
        mapEl.classList.remove("is-drawing");
        showTrail(false);
        syncExtras();
        syncStreets();
        recTools.hidden = false;
        recChoice.hidden = true;
        recBar.hidden = false;
        syncRecBar();
        say(paused ? "A drive was being recorded on this map. Resume to keep going, or Finish to use it." :
            "Recording your drive. Keep the screen on and Route IQ in front; Finish when you're done.");
        saveRecording(true);
        recKeepAwake();
        rec.watch = navigator.geolocation.watchPosition(onRecFix, function (err) {
            if (!rec) return;
            if (err.code === 1) say("Location is turned off for Route IQ. Allow location for this site in the browser's settings, then try again.");
        }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
        requestAnimationFrame(function () { map.invalidateSize(); });
    }

    // Stops listening; keep leaves the recording with the draft (closing the map mid-drive)
    function stopRecording(keep) {
        if (!rec) return;
        var r = rec;
        rec = null;
        if (r.watch != null) navigator.geolocation.clearWatch(r.watch);
        if (r.wake) r.wake.release().catch(function () {});
        [r.me, r.line, r.halo].forEach(function (layer) { if (layer && map) map.removeLayer(layer); });
        recBar.hidden = true;
        dialog.classList.remove("is-recording");
        if (ed) storeRecording(ed.route, keep ? r.data : null);
        return r;
    }

    function leaveRecording(r) {
        if (!ed || !dialog.open) return;
        if (r.wasEditing) startEditing();
        else setView();
    }

    function finishRecording() {
        var r = recording();
        if (!rec || !r) return;
        if (r.pts.length < 2) {
            say("Nothing recorded yet. Drive a little first (the GPS needs a good signal).");
            return;
        }
        if (!(ed.draft.trail || []).length) { useRecording(true); return; }
        rec.paused = true;
        syncRecBar();
        recTools.hidden = true;
        recChoice.hidden = false;
        recText.textContent = "Use this drive (" + distText(rec.dist) + ") as the whole trail, or in place of just the part of the trail it covers?";
    }

    // The recording into the trail; then the map is edited with it, and the streets along it load
    function useRecording(whole) {
        var pts = recording().pts.slice();
        var r = stopRecording(false);
        var how;
        if (whole) {
            ed.undo.push(snapshot());
            ed.redo = [];
            var t0 = pts[0][3];
            ed.draft.trail = pts.map(function (p) { return [p[0], p[1], p[2], p[3] - t0, p[4]]; });
            freshTrail(ed.draft);
            ed.draft.skip = {};
            if (ed.draft.endsAuto !== false) ed.draft.endsAuto = true;
            drawTrail();
            showTrail(true);
            ed.trailChoice = true;
            changed();
            how = "Your drive is now this map's trail.";
        } else {
            var path = pts.map(function (p) { return [p[0], p[1]]; });
            how = spliceIntoTrail(path, "drive", function (t0, t1) {
                // Kept as driven; only the clock moves to fit where it goes in
                var a = pts[0][3], span = pts[pts.length - 1][3] - a || 1;
                var scale = t1 != null && t1 > t0 ? (t1 - t0) / span : 1;
                return pts.map(function (p) { return [p[0], p[1], p[2], Math.round(t0 + (p[3] - a) * scale), p[4]]; });
            });
        }
        r.wasEditing = true;
        leaveRecording(r);
        showTrail(true);
        say(how + " Undo puts the old trail back. Highlight the streets along it, then Publish.");
        streetsAlong(pts);
    }

    // The streets around a new trail, added to the ones already downloaded
    function streetsAlong(pts) {
        var slow = pts.filter(function (p) { return p[2] <= SLOW_MPH; });
        if (slow.length < 2) slow = pts;
        var route = ed.route, token = openToken;
        var clock = downloadClock("Downloading the streets along your drive");
        Promise.resolve(ed.streetsPromise).catch(function () {}).then(function () {
            return overpass(cellsQuery(slow));
        }).then(function (json) {
            clock.stop();
            if (token !== openToken || !ed) return;
            ed.ways = ed.ways || {};
            compactWays(json).forEach(function (w) { ed.ways[w.id] = w; });
            var ways = Object.keys(ed.ways).map(function (id) { return ed.ways[id]; });
            ed.blocks = buildBlocks(ways);
            markDeadEnds();
            renameDrawnLines();
            resetStreetsLayer();
            ed.streetsPromise = Promise.resolve();
            cacheWays(route, ways);
            streetsNote("");
        }).catch(function (err) {
            clock.stop();
            console.error(err);
            if (token === openToken && ed) streetsNote("Streets along the drive couldn't be downloaded. Check the signal, then use ⋯ → Load Streets Here.");
        });
    }

    recPauseBtn.addEventListener("click", function () {
        if (!rec) return;
        rec.paused = !rec.paused;
        syncRecBar();
        saveRecording(true);
    });
    recFollowBtn.addEventListener("click", function () { if (rec) setRecFollow(!rec.follow); });
    document.getElementById("mlv-rec-finish").addEventListener("click", finishRecording);
    document.getElementById("mlv-rec-whole").addEventListener("click", function () { if (rec) useRecording(true); });
    document.getElementById("mlv-rec-part").addEventListener("click", function () { if (rec) useRecording(false); });
    document.getElementById("mlv-rec-back").addEventListener("click", function () {
        if (!rec) return;
        rec.paused = false;
        recTools.hidden = false;
        recChoice.hidden = true;
        syncRecBar();
    });
    document.getElementById("mlv-rec-cancel").addEventListener("click", function () {
        if (!rec) return;
        function drop() {
            var r = stopRecording(false);
            if (r) leaveRecording(r);
            say("Recording thrown away. The trail is unchanged.");
        }
        if (recording().pts.length < 2 || !window.TrackerDialog) { drop(); return; }
        TrackerDialog.confirmDelete({
            title: "Throw away this recording?",
            message: "The " + distText(rec.dist) + " recorded so far is deleted. The map's trail stays as it was.",
            confirmLabel: "Throw away"
        }, drop);
    });

    /* ---------- Navigation ---------- */
    /* Shows where the truck is on the route and what's next. The highlighted blocks with a
       first-driven time (t, from the GPS trail) are put in driving order, each turned the way it
       was driven. Back-to-back blocks on the same street, without a sharp turn between, are one
       step; each new step starts with a turn worked out from the change in direction. Blocks the
       trail never confirmed aren't in the order (they still show on the map).

       Each position fix finds the block the truck is on, only from the last one forward, so a
       street driven twice, or one already done that a detour passes, can't send it back. Where
       a block is driven both ways (or backed down) the truck's heading picks the right one. A
       jump of more than one block must hold for two fixes, and one past the look-ahead for
       SKIP_S seconds (a street skipped on purpose). Off the route for a while, it says to return
       to the street it was on and keeps the turn it was working toward. Voice reads
       each turn once well ahead and again close up (on each time Navigate starts). The screen is kept on, and
       Follow Me keeps the truck centered until the map is moved by hand. */

    var FT_PER_M = 3.28084;
    // Off the route: no route street within ON_ROUTE_M (or the fix's accuracy, up to ON_ROUTE_MAX_M)
    // for OFF_ROUTE_S seconds, or for OFF_ROUTE_GO_M driven, whichever comes first (well under
    // 500 ft at any speed; it took 12 s and 35-60 m before, too long, 2026-11-01)
    var ON_ROUTE_M = 30, ON_ROUTE_MAX_M = 45, OFF_ROUTE_S = 6, OFF_ROUTE_GO_M = 60;
    var BACK_END_M = 10; // backing down a street: what comes next is said this close to its end
    var SAY_AHEAD_M = 150, SAY_NOW_M = 40, SHOW_BEFORE_SAY_MS = 2000;
    var VIA_MAX_M = 600;  // how far to drive along highlighted streets between blocks that don't touch
    var LOOK_AHEAD = 25, SKIP_S = 10, SHORT_SKIP_M = 100, AHEAD_DRIVEN_M = 30, WRONG_WAY_DEG = 120;
    var navBanner = document.getElementById("mlv-nav-banner");
    var navIcon = document.getElementById("mlv-nav-icon");
    var navMain = document.getElementById("mlv-nav-main");
    var navSub = document.getElementById("mlv-nav-sub");
    var navDist = document.getElementById("mlv-nav-dist");
    var navThen = document.getElementById("mlv-nav-then");
    var navNote = document.getElementById("mlv-nav-note");
    var NOTE_AHEAD_M = 300; // the next street's note shows from this far before the turn
    var QUICK_TURN_M = 30.5; // 100 ft: a turn this soon after the one before is announced with it
    var NO_COLLECTION_FLAG = "No collection \u2014 keep going";
    var navTools = document.getElementById("mlv-nav-tools");
    var navFollowBtn = document.getElementById("mlv-nav-follow");
    var navVoiceBtn = document.getElementById("mlv-nav-voice");
    var nav = null;
    var navVoiceOn = true; // on each time Navigate starts; muting lasts until then

    var TURN_ICONS = { straight: "↑", slightLeft: "↖", slightRight: "↗", left: "←", right: "→", uturn: "↶", backup: "R", backin: "R", pullout: "↑", pullfwd: "↑", goto: "➜", end: "⚑", none: "•" };

    function distText(m) {
        var ft = m * FT_PER_M;
        if (ft < 1000) return Math.max(50, Math.round(ft / 50) * 50) + " ft";
        var mi = m / 1609.34;
        return (mi < 10 ? mi.toFixed(1) : String(Math.round(mi))) + " mi";
    }

    function streetName(n) {
        return n || "the unnamed street";
    }

    // Degrees clockwise from north at the start or end of a line, in flat meters
    function bearingOf(G, atEnd) {
        var a = atEnd ? G[Math.max(0, G.length - 2)] : G[0], b = atEnd ? G[G.length - 1] : G[Math.min(1, G.length - 1)];
        return Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
    }

    function turnBetween(fromDeg, toDeg) {
        var d = ((toDeg - fromDeg + 540) % 360) - 180; // -180..180, positive is to the right
        var a = Math.abs(d);
        if (a < 25) return "straight";
        if (a < 60) return d > 0 ? "slightRight" : "slightLeft";
        if (a < 150) return d > 0 ? "right" : "left";
        return "uturn";
    }

    function stepText(step) {
        var name = streetName(step.name);
        switch (step.turn) {
            case "start": return "Start on " + name;
            // A jump to a section that doesn't join on: where it lies, not a turn
            case "goto": return step.sameStreet ? "Continue to the next stretch of " + name
                : "Head to " + name + (step.side ? ", " + step.side : "");
            case "straight": return "Continue onto " + name;
            case "slightLeft": return "Bear left onto " + name;
            case "slightRight": return "Bear right onto " + name;
            case "left": return "Turn left onto " + name;
            case "right": return "Turn right onto " + name;
            case "uturn": return step.sameStreet ? "Turn around on " + name : "Turn around onto " + name;
            case "backup":
                if (step.setup) return "Turn " + step.setup + " onto " + name + ", then back down " + name;
                if (step.backSide) return (step.passFirst ? "Pull past " + name + ", then back" : "Back") + " to the " + step.backSide + " down " + name;
                return step.sameStreet ? "Back up on " + name : "Back up onto " + name;
            case "backin":
                if (step.backSide) return (step.passFirst ? "Pull past " + name + ", then back" : "Back") + " to the " + step.backSide + " down " + name;
                return "Back into " + name;
            case "pullout": return "Pull forward out of " + name;
            case "pullfwd": return "Pull forward out of " + name;
            default: return name;
        }
    }

    // The driving order: legs (one block each, turned the way it was driven) and steps (runs of legs).
    // streets: the downloaded streets (ed.blocks), when loaded, so the way between two blocks that
    // don't touch can use a street that isn't highlighted (driven, but nothing collected there)
    function buildPlan(draft, streets) {
        var lines = routeLines(draft);
        var skip = draft.skip || {};
        var ids = Object.keys(lines).filter(function (id) {
            var b = lines[id];
            return b.t != null && directionOf(b) && passable(b) && !skip[id];
        }).sort(function (a, b) { return lines[a].t - lines[b].t; });
        if (!ids.length) return null;
        var xy = localXY(lines[ids[0]].g[0][0]);

        // Every highlighted block as a two-way street between its end points, to drive between
        // blocks that don't touch along route streets (not just the ordered ones), and the
        // downloaded streets that aren't highlighted (never one marked red)
        var adj = {}, routeAdj = {}, others = {};
        function addEdge(id, g, street) {
            var a = nodeKey(g[0]), z = nodeKey(g[g.length - 1]);
            var G = g.map(xy), len = lengths(G);
            var sh = { id: id, len: len[len.length - 1], G: G, street: street };
            (adj[a] = adj[a] || []).push({ to: z, sh: sh, sign: 1 });
            (adj[z] = adj[z] || []).push({ to: a, sh: sh, sign: -1 });
            if (street) return;
            (routeAdj[a] = routeAdj[a] || []).push({ to: z, sh: sh, sign: 1 });
            (routeAdj[z] = routeAdj[z] || []).push({ to: a, sh: sh, sign: -1 });
        }
        Object.keys(lines).forEach(function (id) {
            if (passable(lines[id])) addEdge(id, lines[id].g, false);
        });
        (streets || []).forEach(function (s) {
            if (draft.blocks[s.id] || s.g.length < 2) return;
            others[s.id] = { n: s.n || "", c: "", g: s.g };
            addEdge(s.id, s.g, true);
        });
        function lineOf(id) {
            return lines[id] || others[id];
        }

        // The recorded trail, to see which way the truck really went between two blocks
        var trail = draft.trail || [], TP = trail.map(xy);
        // Whether the trail drove along a line (not just across its ends) between two times
        var VISIT_M = 15;
        function visited(sh, t0, t1) {
            var key = sh.id + "@" + t0 + "-" + t1;
            if (visitCache[key] != null) return visitCache[key];
            var G = sh.G, edge = Math.min(END_M, sh.len / 3), hit = false;
            for (var i = 0; i < trail.length && !hit; i++) {
                if (trail[i][3] < t0) continue;
                if (trail[i][3] > t1) break;
                var p = TP[i], run = 0;
                for (var j = 1; j < G.length; j++) {
                    var ax = G[j - 1][0], ay = G[j - 1][1], dx = G[j][0] - ax, dy = G[j][1] - ay, l2 = dx * dx + dy * dy;
                    var f = l2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)) : 0;
                    var along = run + f * Math.sqrt(l2);
                    if (Math.hypot(ax + f * dx - p[0], ay + f * dy - p[1]) <= VISIT_M && along >= edge && along <= sh.len - edge) { hit = true; break; }
                    run += Math.sqrt(l2);
                }
            }
            visitCache[key] = hit;
            return hit;
        }
        var visitCache = {};

        var legs = [], prevEnd = null, prevEndLL = null, prevId = null, clock = null;
        function addLeg(id, g, via) {
            var G = g.map(xy), cum = lengths(G), line = lineOf(id);
            legs.push({ id: id, n: line.n || "", c: line.c, note: line.note || "", g: g, G: G, cum: cum, len: cum[cum.length - 1], via: !!via,
                t: via ? null : line.t });
            prevEnd = G[G.length - 1];
            prevEndLL = g[g.length - 1];
            prevId = id;
        }
        // A dead end: nothing else passable on the route meets that end, and it really ends there
        // (a drawn line, the street data says so, or it meets a red "Not passable" street)
        var redEnds = {};
        Object.keys(lines).forEach(function (id) {
            var g = lines[id].g;
            if (!passable(lines[id])) redEnds[nodeKey(g[0])] = redEnds[nodeKey(g[g.length - 1])] = true;
        });
        function deadEnd(pt) {
            var key = nodeKey(pt), here = routeAdj[key] || [];
            if (here.length !== 1) return false;
            var id = here[0].sh.id, line = lines[id], g = line.g;
            if (id.indexOf("s:") === 0 || redEnds[key]) return true;
            return !!(line.de && (((line.de & 1) && nodeKey(g[0]) === key) || ((line.de & 2) && nodeKey(g[g.length - 1]) === key)));
        }
        /* Not touching where the last leg ended: go there the way the truck went. The cheapest way
           along the streets, where a street the trail drove between leaving the last block and
           starting this one costs a quarter of its length, one it didn't costs double (a street
           that isn't highlighted half again more): two ways of nearly the same length are told
           apart by what the truck really did (M-1-2's Hazel, 2026-11-01: back down Hazel was 14 m
           shorter than the Maple and Bruce it drove, and read as a back-up). Without a trail, the
           shortest way. */
        var STRAIGHT_M = 25;
        function goTo(g, until, name) {
            if (!prevEndLL || nodeKey(prevEndLL) === nodeKey(g[0])) return;
            var from = nodeKey(prevEndLL), to = nodeKey(g[0]), lastId = prevId;
            var t0 = null, t1 = until != null ? until + 5 : null;
            if (trail.length && clock != null && t1 != null) {
                // From when the truck got to where the last leg ends
                var end = prevEnd;
                for (var i = 0; i < trail.length; i++) {
                    if (trail[i][3] < clock) continue;
                    if (trail[i][3] > t1) break;
                    if (Math.hypot(TP[i][0] - end[0], TP[i][1] - end[1]) <= 20) { t0 = trail[i][3]; break; }
                }
                if (t0 == null) t0 = clock;
            }
            function cost(e) {
                var c = e.sh.len * (e.sh.street ? 1.5 : 1);
                if (t0 != null) c *= visited(e.sh, t0, t1) ? 0.25 : 2;
                return c;
            }
            // Cheapest first, never longer than VIA_MAX_M on the ground
            var best = {}, prev = {}, open = [from], done = {};
            best[from] = { c: 0, m: 0 };
            while (open.length) {
                var bi = 0;
                for (var k = 1; k < open.length; k++) if (best[open[k]].c < best[open[bi]].c) bi = k;
                var u = open.splice(bi, 1)[0];
                if (u === to) break;
                done[u] = true;
                (adj[u] || []).forEach(function (e) {
                    if (done[e.to]) return;
                    var m = best[u].m + e.sh.len, c = best[u].c + cost(e);
                    if (m > VIA_MAX_M) return;
                    if (!best[e.to]) open.push(e.to);
                    if (!best[e.to] || c < best[e.to].c) {
                        best[e.to] = { c: c, m: m };
                        prev[e.to] = { from: u, e: e };
                    }
                });
            }
            var path = [];
            if (best[to]) for (var n = to; n !== from; n = prev[n].from) path.unshift(prev[n].e);
            // No way, a long way round, or straight back down the block just driven, when the trail
            // shows the truck went straight across along a street nothing here has (the downloaded
            // streets aren't loaded, or it's missing from them): a straight line between the two,
            // under the next block's name
            var direct = Math.hypot(xy(g[0])[0] - prevEnd[0], xy(g[0])[1] - prevEnd[1]);
            var awkward = !best[to] || best[to].m > 1.5 * direct + 60 || (path.length && path[0].sh.id === lastId);
            if (awkward && t0 != null && direct >= 60 && direct <= VIA_MAX_M && straightBetween(prevEnd, xy(g[0]), t0, t1)) {
                var cid = "c:" + legs.length;
                others[cid] = { n: inLineName(prevEndLL, g[0]) || name || "", c: "", g: [prevEndLL, g[0]] };
                addLeg(cid, [prevEndLL, g[0]], true);
                return;
            }
            path.forEach(function (e) {
                var vg = lineOf(e.sh.id).g.slice();
                if (e.sign < 0) vg.reverse();
                addLeg(e.sh.id, vg, true);
            });
        }
        // The name of a route street meeting either end of a straight line from a to b and running
        // in line with it (the street the line stands in for: Jefferson, between Woodland and Maple)
        function inLineName(a, b) {
            var A = xy(a), B = xy(b), deg = Math.atan2(B[0] - A[0], B[1] - A[1]) * 180 / Math.PI, found = "";
            Object.keys(lines).forEach(function (id) {
                var ln = lines[id], g = ln.g;
                if (found || !ln.n || !passable(ln)) return;
                [[g[0], g[1]], [g[g.length - 1], g[g.length - 2]]].forEach(function (end) {
                    if (found || !end[1] || (nodeKey(end[0]) !== nodeKey(a) && nodeKey(end[0]) !== nodeKey(b))) return;
                    var P = xy(end[0]), Q = xy(end[1]);
                    var off = angleApart(Math.atan2(Q[0] - P[0], Q[1] - P[1]) * 180 / Math.PI, deg);
                    if (off <= 25 || off >= 155) found = ln.n;
                });
            });
            return found;
        }
        // The trail from t0 to where it reaches b (by t1) stays within STRAIGHT_M of the line from a to b
        function straightBetween(a, b, t0, t1) {
            var seg = { G: [a, b], cum: [0, Math.hypot(b[0] - a[0], b[1] - a[1])] };
            for (var i = 0; i < trail.length; i++) {
                if (trail[i][3] < t0) continue;
                if (trail[i][3] > t1) break;
                if (onLeg(seg, TP[i]).d > STRAIGHT_M) return false;
                if (Math.hypot(TP[i][0] - b[0], TP[i][1] - b[1]) <= 15) return true;
            }
            return false;
        }
        // A block just driven on the way here, the same way, isn't driven again (the trail's order
        // can put a block a few seconds after the one beyond it)
        function alreadyDriven(id, g) {
            for (var i = legs.length - 1; i >= 0 && i >= legs.length - 6; i--) {
                var leg = legs[i];
                if (leg.id === id && leg.via && nodeKey(leg.g[0]) === nodeKey(g[0])) {
                    leg.via = false;
                    leg.t = lines[id].t;
                    return true;
                }
            }
            return false;
        }
        // A line cut off m meters from its start
        function cutAt(g, m) {
            var G = g.map(xy), cum = lengths(G), out = [g[0]];
            for (var j = 1; j < g.length; j++) {
                if (cum[j] < m) { out.push(g[j]); continue; }
                var f = (m - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
                out.push([round5(g[j - 1][0] + f * (g[j][0] - g[j - 1][0])), round5(g[j - 1][1] + f * (g[j][1] - g[j - 1][1]))]);
                break;
            }
            return out;
        }
        // Out-and-backs still to come back along: the latest one first (one inside another, as
        // Lark out, Liberty out and back, Lark back)
        var open = [];
        function comeBack(o) {
            var back = o.go.slice().reverse();
            goTo(back, o.tb, lines[o.id].n);
            if (o.tb != null) clock = o.tb;
            addLeg(o.id, back, true);
            // Only the innermost one turns around; an outer one is just driven back along
            if (o.turns) legs[legs.length - 1].obKey = "ob:" + o.id;
        }
        // Every point of line a within 8 m of line b
        function liesAlong(a, b) {
            var B = b.map(xy), cum = lengths(B);
            return a.every(function (pt) { return onLeg({ G: B, cum: cum }, xy(pt)).d <= 8; });
        }
        function closeBefore(t) {
            while (open.length && (t == null || t >= open[open.length - 1].tb)) comeBack(open.pop());
        }
        ids.forEach(function (id) {
            var b = lines[id], g = b.g.slice(), dir = directionOf(b);
            closeBefore(b.t);
            // A drawn line lying along the street being backed down and pulled out of is part of
            // that back-up, not a stop of its own (M-1-2's green line at the end of blue Poplar)
            if (open.length && id.indexOf("s:") === 0 && liesAlong(g, lines[open[open.length - 1].id].g)) return;
            // Something driven inside an out-and-back: that one doesn't turn around itself
            if (open.length) open[open.length - 1].turns = false;
            if (b.ob && passable(b)) {
                // In and back out the same way: two legs, reversing where the truck turned. A blue
                // street that ends at red is backed all the way to the red line, however far the
                // recorded drive went (M-1-2's Lark)
                var go = b.ob < 0 ? g.reverse() : g;
                if (b.reach && !(b.c === "b" && redEnds[nodeKey(go[go.length - 1])])) go = cutAt(go, b.reach);
                goTo(go, b.t, b.n);
                clock = b.t;
                addLeg(id, go, false);
                var o = { id: id, go: go, tb: b.tb, turns: true };
                if (b.tb != null) open.push(o);
                else comeBack(o);
                return;
            }
            if (dir === -1) g.reverse();
            // Driven both ways: start from whichever end is nearer where the last block ended
            else if (dir === 2 && prevEnd) {
                var s = xy(g[0]), e = xy(g[g.length - 1]);
                if (Math.hypot(e[0] - prevEnd[0], e[1] - prevEnd[1]) < Math.hypot(s[0] - prevEnd[0], s[1] - prevEnd[1])) g.reverse();
            }
            if (alreadyDriven(id, g)) {
                clock = b.t;
                return;
            }
            goTo(g, b.t, b.n);
            clock = b.t;
            addLeg(id, g, false);
            // Driven both ways into a dead end: in, then back out the same way
            if (dir === 2 && deadEnd(g[g.length - 1]) && !deadEnd(g[0])) addLeg(id, g.slice().reverse(), true);
        });
        closeBefore(null);
        function continuation(pt, name, notId, away) {
            if (!name) return null;
            var key = nodeKey(pt), found = null;
            Object.keys(lines).forEach(function (id) {
                var ln = lines[id];
                if (found != null || id === notId || ln.n !== name || !passable(ln)) return;
                var g = ln.g;
                if (nodeKey(g[0]) !== key && nodeKey(g[g.length - 1]) !== key) return;
                var G = (nodeKey(g[0]) === key ? g : g.slice().reverse()).map(xy);
                var b = Math.atan2(G[1][0] - G[0][0], G[1][1] - G[0][1]) * 180 / Math.PI;
                if (angleApart(b, away) > 120) found = b;
            });
            return found;
        }
        /* How the truck set up to back into a street from a corner: "past" (it pulled on past the
           corner on the street it was on, then backed in) or "turn" (it turned onto the street's
           far side across the corner, then backed straight across). From the trail just before it
           backed in: where it was near the corner, not on the way in and not in the street itself.
           Without a trail (a map from the library), a turn, as before. */
        function setupOf(leg, facing, intoDeg) {
            var C = leg.G[0], how = null;
            if (trail.length && leg.t != null) {
                for (var i = 0; i < trail.length; i++) {
                    var t = trail[i][3];
                    if (t < leg.t - 90) continue;
                    if (t > leg.t + 5) break;
                    var dx = TP[i][0] - C[0], dy = TP[i][1] - C[1], d = Math.hypot(dx, dy);
                    if (d < 4 || d > 40) continue;
                    var at = Math.atan2(dx, dy) * 180 / Math.PI;
                    if (angleApart(at, intoDeg) <= 45 || angleApart(at, facing + 180) <= 45) continue;
                    how = angleApart(at, intoDeg + 180) <= 45 ? "turn" : "past";
                }
                if (how) return how;
            }
            return "turn";
        }
        // Into a dead end and straight back out the same way: the truck backs in and pulls out
        // forward, so backing in is its own step at the mouth (unless the end is a turnaround)
        function backsIn(i) {
            var leg = legs[i], out = legs[i + 1], end = leg && leg.g[leg.g.length - 1];
            return !!(out && out.id === leg.id && deadEnd(end) && !(draft.turnarounds || {})[nodeKey(end)]);
        }
        var steps = [];
        legs.forEach(function (leg, i) {
            leg.step = steps.length;
            if (i === 0) {
                steps.push({ first: 0, name: leg.n, turn: "start" });
                return;
            }
            var prev = legs[i - 1], last = steps[steps.length - 1];
            var a = prev.G[prev.G.length - 1], b = leg.G[0];
            var gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
            var turn = turnBetween(bearingOf(prev.G, true), bearingOf(leg.G, false));
            // Unnamed pieces that join count as one street too, unless there's a real turn between
            var same = leg.n === prev.n && (!!leg.n || gap < 60);
            var into = backsIn(i);
            // Blue: backing up starts where blue starts, and reversing out of it is pulling forward
            // (into a different blue street counts too, even straight from another blue one)
            var blueIn = leg.c === "b" && (prev.c !== "b" || prev.n !== leg.n) && turn !== "uturn";
            var blueOut = prev.c === "b" && leg.c !== "b" && turn === "uturn";
            if (same && gap < 60 && turn !== "uturn" && !into && !blueIn && (leg.n || /straight|slight/.test(turn))) {
                leg.step = steps.length - 1;
                return;
            }
            var side = null;
            if (gap >= 60) {
                var toward = turnBetween(bearingOf(prev.G, true), Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI);
                side = toward === "straight" ? "ahead" : toward === "uturn" ? "behind you"
                    : /Left|left/.test(toward) ? "on the left" : "on the right";
            }
            // Reversing on the route is backing up, unless that spot is marked a turnaround
            var at = leg.obKey || nodeKey(leg.g[0]);
            if (gap < 60 && turn === "uturn" && !(draft.turnarounds || {})[at]) turn = backsIn(i - 1) ? "pullout" : "backup";
            // Reversing while on a blue street: it was backing, so now it pulls forward
            var blueTurn = gap < 60 && turn === "backup" && prev.c === "b" && leg.c === "b" && !backsIn(i - 1);
            if (into) turn = "backin";
            else if (blueTurn) turn = "pullfwd";
            else if (gap < 60 && blueOut) turn = "pullout";
            else if (gap < 60 && blueIn) turn = "backup";
            var step = { first: i, name: leg.n, turn: gap >= 60 ? "goto" : turn, sameStreet: same, side: side, at: at, blue: blueIn || blueOut };
            // Backing into a different street, or around a corner into the same one (G Alley's
            // bend): how the driver sets it up
            if (step.turn === "backup" && (!same || /left|right/i.test(turnBetween(bearingOf(prev.G, true), bearingOf(leg.G, false))))) {
                var facing = bearingOf(prev.G, true), intoDeg = bearingOf(leg.G, false);
                if (last.turn === "pullfwd" || last.turn === "pullout") {
                    // Just pulled forward out of one stretch: back into the next to one side
                    var sideTurn = turnBetween(facing, intoDeg);
                    if (/left|right/i.test(sideTurn)) step.backSide = /Left|left/.test(sideTurn) ? "left" : "right";
                } else if (setupOf(leg, facing, intoDeg) === "past") {
                    // Pulled past the corner on the street it was on, then backed in (M-1-2's Lark at
                    // Glenn: "pull past Lark, back down it on the left")
                    var sidePast = turnBetween(facing, intoDeg);
                    if (/left|right/i.test(sidePast)) {
                        step.backSide = /Left|left/.test(sidePast) ? "left" : "right";
                        step.passFirst = true;
                    }
                } else {
                    // The street goes on across the corner: turn onto it, then back down this side
                    var across = continuation(leg.g[0], leg.n, leg.id, intoDeg);
                    if (across != null) {
                        var setup = turnBetween(facing, across);
                        if (/left|right/i.test(setup)) step.setup = /Left|left/.test(setup) ? "left" : "right";
                    }
                }
            }
            // Backing into a side street (a dead end): the truck pulls past it, then backs down it on
            // the side it's on (M-1-2's Lark at Glenn: "pull past Lark, back down it on the left")
            if (step.turn === "backin" && !same) {
                var sideIn = turnBetween(bearingOf(prev.G, true), bearingOf(leg.G, false));
                if (/left|right/i.test(sideIn)) {
                    step.backSide = /Left|left/.test(sideIn) ? "left" : "right";
                    step.passFirst = last.turn !== "pullfwd" && last.turn !== "pullout";
                }
            }
            steps.push(step);
            last.next = steps.length - 1;
        });
        return { legs: legs, steps: steps, xy: xy };
    }

    // The plan to navigate by: the map's trail read again with the latest rules first (on a copy, so
    // the published map is untouched), so a map published before a fix still gets it
    function planFor(draft, streets) {
        var use = draft;
        if ((draft.trail || []).length) {
            use = JSON.parse(JSON.stringify(draft));
            computeDirections(use);
        }
        return buildPlan(use, streets);
    }

    // Distance from a point to a leg, how far along it the nearest spot is, and its direction there
    function onLeg(leg, p) {
        var best = Infinity, along = 0, deg = null;
        for (var j = 1; j < leg.G.length; j++) {
            var ax = leg.G[j - 1][0], ay = leg.G[j - 1][1], dx = leg.G[j][0] - ax, dy = leg.G[j][1] - ay, l2 = dx * dx + dy * dy;
            var t = l2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)) : 0;
            var d = Math.hypot(ax + t * dx - p[0], ay + t * dy - p[1]);
            if (d < best) { best = d; along = leg.cum[j - 1] + t * Math.sqrt(l2); if (l2) deg = Math.atan2(dx, dy) * 180 / Math.PI; }
        }
        return { d: best, along: along, deg: deg };
    }

    function angleApart(a, b) {
        return Math.abs(((b - a + 540) % 360) - 180);
    }

    // The leg the truck is on among legs from..to: the nearest within reach, earlier ones winning
    // near-ties. A leg pointing against the truck's heading counts only when nothing else fits:
    // a street driven both ways, or backed down, has two legs on the same line.
    function matchLeg(legs, p, near, heading, from, to) {
        var best = null;
        for (var i = Math.max(0, from); i <= to && i < legs.length; i++) {
            var hit = onLeg(legs[i], p);
            if (hit.d > near) continue;
            var wrongWay = heading != null && hit.deg != null && angleApart(heading, hit.deg) > WRONG_WAY_DEG;
            var score = hit.d + (wrongWay ? 50 : 0);
            if (!best || score < best.score - 5) best = { i: i, d: hit.d, along: hit.along, score: score, wrongWay: wrongWay };
        }
        return best;
    }

    function nearestRouteStreet(p) {
        var best = null;
        var lines = routeLines(ed.draft);
        Object.keys(lines).forEach(function (id) {
            var b = lines[id], xy = nav.xy;
            if (!passable(b)) return;
            var d = onLeg({ G: b.g.map(xy), cum: lengths(b.g.map(xy)) }, p).d;
            if (!best || d < best.d) best = { d: d, n: b.n };
        });
        return best;
    }

    // extra: { dist: the big countdown to the turn, then: the step after it }
    function setBanner(icon, main, sub, warn, extra) {
        extra = extra || {};
        navBanner.hidden = false;
        navBanner.classList.toggle("is-warning", !!warn);
        navBanner.classList.toggle("is-backup", !warn && !!extra.backup);
        navIcon.textContent = icon;
        navDist.textContent = extra.dist || "";
        navMain.textContent = main;
        navSub.textContent = sub || "";
        navThen.textContent = extra.then || "";
        navThen.hidden = !extra.then;
        // A second turn right after this one: the Then line stands out
        navThen.classList.toggle("is-soon", !!extra.soon);
        var flags = [extra.flag || "", extra.note ? "Note: " + extra.note : ""].filter(Boolean);
        navNote.textContent = flags.join("  \u00B7  ");
        navNote.hidden = !flags.length;
        navNote.classList.toggle("is-flag", !!extra.flag);
        if (!extra.turnAt) { showTurn(null); showTurnArrow(null); }
    }

    /* The next turn drawn on the streets themselves, like a car navigator: the last stretch of the
       street being driven, through the corner, and down the new street to an arrowhead. On the
       north-up map it points the way the truck really goes (a left/right symbol in a circle
       pointed the wrong way whenever the truck wasn't heading north). Amber for a back-up. */
    var ARROW_BACK_M = 35, ARROW_AHEAD_M = 40;

    // Points along the legs from leg i, forward (dir 1, from its start) or back (-1, from its end),
    // for up to maxM meters
    function alongLegs(legs, i, dir, maxM) {
        var out = [], left = maxM;
        for (; legs[i] && left > 0; i += dir) {
            var g = legs[i].g, G = legs[i].G, n = g.length;
            var j0 = dir > 0 ? 0 : n - 1;
            if (!out.length) out.push(g[j0]);
            for (var j = j0 + dir; j >= 0 && j < n; j += dir) {
                var a = G[j - dir], b = G[j], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
                if (d >= left) {
                    var f = left / (d || 1), p = g[j - dir], q = g[j];
                    out.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
                    left = 0;
                    break;
                }
                out.push(g[j]);
                left -= d;
            }
        }
        return out;
    }

    // extraM: a quick second turn this far on, which the arrow runs through too
    function showTurnArrow(k, backup, extraM) {
        if (!nav) return;
        var key = k == null ? null : k + (backup ? "b" : "") + (extraM ? "q" : "");
        if (nav.arrowKey === key) return;
        nav.arrowKey = key;
        if (nav.arrow) { map.removeLayer(nav.arrow); nav.arrow = null; }
        if (k == null) return;
        var legs = nav.plan.legs, step = nav.plan.steps[k], i = step.first;
        // A jump to a section that doesn't join on has no corner: just the way in
        var back = step.turn === "goto" ? [] : alongLegs(legs, i - 1, -1, ARROW_BACK_M).reverse();
        var ahead = alongLegs(legs, i, 1, ARROW_AHEAD_M + (extraM || 0));
        var path = back.concat(back.length ? ahead.slice(1) : ahead);
        if (path.length < 2) return;
        var color = backup ? "#b45309" : "#043960";
        var a = nav.xy(path[path.length - 2]), b = nav.xy(path[path.length - 1]);
        var deg = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
        nav.arrow = L.layerGroup([
            L.polyline(path, { renderer: navArrowRenderer, color: "#FFFFFF", weight: 17, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }),
            L.polyline(path, { renderer: navArrowRenderer, color: color, weight: 9, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }),
            L.marker(path[path.length - 1], { interactive: false, keyboard: false, zIndexOffset: 900,
                icon: L.divIcon({ className: "mlv-turn-head",
                    html: '<svg viewBox="-16 -16 32 32" width="32" height="32" aria-hidden="true" style="transform: rotate(' + deg.toFixed(1) + 'deg)">' +
                        '<path d="M0-13L12 9H-12Z" fill="' + color + '" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"/></svg>',
                    iconSize: [32, 32], iconAnchor: [16, 16] }) })
        ]).addTo(map);
    }

    // The upcoming turn marked on the map where it happens, so it can be seen coming
    function showTurn(at, icon, backup) {
        if (!nav) return;
        if (!at) {
            if (nav.turn) { map.removeLayer(nav.turn); nav.turn = null; }
            return;
        }
        var html = '<span class="mlv-turn-ring"></span><span class="mlv-turn-icon">' + icon + "</span>";
        if (!nav.turn) {
            nav.turn = L.marker(at, { interactive: false, keyboard: false, zIndexOffset: 900,
                icon: L.divIcon({ className: "mlv-turn", html: html, iconSize: [40, 40], iconAnchor: [20, 20] }) }).addTo(map);
        } else {
            nav.turn.setLatLng(at);
            var el = nav.turn.getElement();
            if (el) el.querySelector(".mlv-turn-icon").textContent = icon;
        }
        var node = nav.turn.getElement();
        if (node) node.classList.toggle("is-backup", !!backup);
    }

    function speak(text) {
        if (!navVoiceOn || !window.speechSynthesis) return;
        try {
            window.speechSynthesis.cancel();
            var u = new SpeechSynthesisUtterance(text);
            u.lang = "en-US";
            window.speechSynthesis.speak(u);
        } catch (e) { /* no voice on this device */ }
    }

    function keepAwake() {
        if (!nav || nav.wake || !navigator.wakeLock || document.visibilityState !== "visible") return;
        navigator.wakeLock.request("screen").then(function (lock) {
            if (!nav) { lock.release(); return; }
            nav.wake = lock;
            lock.addEventListener("release", function () { if (nav && nav.wake === lock) nav.wake = null; });
        }).catch(function () { /* not allowed here; the screen may dim */ });
    }
    document.addEventListener("visibilitychange", keepAwake);

    var ME_ICON = '<span class="mlv-me-cone"></span><span class="mlv-me-dot"></span>';

    function showMe(ll, accuracy, heading) {
        if (!nav.me) {
            nav.me = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: 1000,
                icon: L.divIcon({ className: "mlv-me", html: ME_ICON, iconSize: [44, 44], iconAnchor: [22, 22] }) }).addTo(map);
            nav.ring = L.circle(ll, { radius: accuracy, interactive: false, stroke: false, fillColor: "#1E90FF", fillOpacity: 0.12 }).addTo(map);
        } else {
            nav.me.setLatLng(ll);
            nav.ring.setLatLng(ll).setRadius(accuracy);
        }
        var cone = nav.me.getElement() && nav.me.getElement().querySelector(".mlv-me-cone");
        if (cone) {
            cone.style.display = heading == null ? "none" : "";
            if (heading != null) cone.style.transform = "rotate(" + heading.toFixed(0) + "deg)";
        }
    }

    function onFix(pos) {
        if (!nav || !ed) return;
        var c = pos.coords, ll = L.latLng(c.latitude, c.longitude);
        nav.lastFixAt = Date.now();
        var p = nav.xy([c.latitude, c.longitude]);
        // Heading: the device's while moving, else from the last fix if it moved enough
        var heading = c.heading != null && !isNaN(c.heading) && (c.speed == null || c.speed > 1) ? c.heading : null;
        if (heading == null && nav.lastP && Math.hypot(p[0] - nav.lastP[0], p[1] - nav.lastP[1]) > 8) {
            heading = Math.atan2(p[0] - nav.lastP[0], p[1] - nav.lastP[1]) * 180 / Math.PI;
        }
        // Only a heading from moving (not the last one kept while stopped) turns the map
        var moving = heading != null && (c.speed == null || c.speed > TURN_MIN_MS);
        if (heading == null) heading = nav.heading;
        if (!nav.lastP || Math.hypot(p[0] - nav.lastP[0], p[1] - nav.lastP[1]) > 8) nav.lastP = p;
        nav.heading = heading;
        showMe(ll, Math.min(c.accuracy || 20, 200), heading);
        update(p, c.accuracy || 20, pos.timestamp || Date.now());
        if (!nav || !nav.follow) return;
        // Backing up, the GPS heading points behind the truck: the map stays as it was
        if (headingUp && moving && !nav.backing) turnMap(heading);
        followView(ll);
    }

    /* Heading up (2026-11-02): while following the truck, the map turns so the way it's driving
       is up, and the truck sits low on the screen so more of what's ahead shows. Leaflet can't turn
       a map, so its box is made a square as wide as the screen's diagonal (no corner ever shows),
       centred on the screen and turned with CSS. Street names on the map are kept upright. A hand
       drag, Whole Route or Follow Me off puts it back north up; the North Up button keeps it so. */
    var TURN_MIN_MS = 2;     // ~4.5 mph: slower than this the GPS heading wanders
    var TURN_MIN_DEG = 8;    // smaller changes than this don't turn the map
    var AHEAD_FRAC = 0.25;   // the truck sits this far below the middle of the screen
    var HEADING_UP_KEY = "fleetMgrMapHeadingUp";
    var headingUp = true;
    try { headingUp = localStorage.getItem(HEADING_UP_KEY) !== "no"; } catch (e) { /* default */ }
    var mapTurn = null;      // how far the map is turned (degrees, unwrapped so it eases the short way); null: north up
    var navTurnBtn = document.getElementById("mlv-nav-turn");

    function sizeTurned() {
        var wrap = mapEl.parentNode, W = wrap.clientWidth, H = wrap.clientHeight, D = Math.ceil(Math.hypot(W, H));
        mapEl.style.left = Math.floor((W - D) / 2) + "px";
        mapEl.style.top = Math.floor((H - D) / 2) + "px";
        mapEl.style.width = D + "px";
        mapEl.style.height = D + "px";
    }

    // deg: the heading to put at the top, or null for north up
    function turnMap(deg) {
        if (deg == null) {
            if (mapTurn == null) return;
            var center = map.getCenter();
            mapTurn = null;
            mapEl.classList.remove("is-turned");
            ["left", "top", "width", "height", "transform"].forEach(function (k) { mapEl.style[k] = ""; });
            map.invalidateSize({ pan: false });
            map.setView(center, map.getZoom(), { animate: false });
            uprightNames();
            return;
        }
        if (mapTurn == null) {
            var was = map.getCenter();
            mapEl.classList.add("is-turned");
            sizeTurned();
            map.invalidateSize({ pan: false });
            map.setView(was, map.getZoom(), { animate: false });
            mapTurn = -deg;
        } else {
            var d = ((-deg - mapTurn) % 360 + 540) % 360 - 180;
            if (Math.abs(d) < TURN_MIN_DEG) return;
            mapTurn += d;
        }
        mapEl.style.transform = "rotate(" + mapTurn.toFixed(1) + "deg)";
        uprightNames();
    }

    // Street names along the streets, flipped where the turned map would show them upside down
    function uprightNames() {
        var turn = mapTurn || 0;
        mapEl.querySelectorAll(".mlv-name span[data-deg]").forEach(function (span) {
            var deg = parseFloat(span.getAttribute("data-deg"));
            var seen = ((deg + turn) % 360 + 360) % 360;
            if (seen > 90 && seen < 270) deg += 180;
            span.style.transform = "translate(-50%, -50%) rotate(" + deg.toFixed(1) + "deg)";
        });
    }

    // Centres on the truck; turned heading up, the middle of the screen is a little ahead of it
    function followView(ll) {
        var z = Math.max(map.getZoom(), 17);
        if (mapTurn == null) {
            map.setView(ll, z, { animate: true });
            return;
        }
        var a = -mapTurn * Math.PI / 180, ahead = mapEl.parentNode.clientHeight * AHEAD_FRAC;
        var pt = map.project(ll, z).add(L.point(Math.sin(a) * ahead, -Math.cos(a) * ahead));
        map.setView(map.unproject(pt, z), z, { animate: true });
    }

    function syncTurnBtn() {
        navTurnBtn.textContent = headingUp ? "Heading Up" : "North Up";
        navTurnBtn.setAttribute("aria-pressed", String(headingUp));
    }

    navTurnBtn.addEventListener("click", function () {
        headingUp = !headingUp;
        try { localStorage.setItem(HEADING_UP_KEY, headingUp ? "yes" : "no"); } catch (e) { /* this time only */ }
        syncTurnBtn();
        if (!nav) return;
        if (!headingUp) turnMap(null);
        else if (nav.follow && nav.heading != null) turnMap(nav.heading);
        if (nav.follow && nav.me) followView(nav.me.getLatLng());
    });
    syncTurnBtn();

    function update(p, accuracy, now) {
        nav.backing = false;
        if (!nav.plan) {
            setBanner(TURN_ICONS.none, "Showing where you are", "Turn-by-turn needs this map's driving order: Replace GPS Trail, then publish again.");
            return;
        }
        var legs = nav.plan.legs, steps = nav.plan.steps, near = Math.max(ON_ROUTE_M, Math.min(accuracy, ON_ROUTE_MAX_M));
        var heading = nav.heading, best, i;
        if (!nav.started) {
            best = matchLeg(legs, p, near, heading, 0, legs.length - 1);
        } else {
            // Only forward from the last block: one already done never pulls it back
            best = matchLeg(legs, p, near, heading, nav.idx, nav.idx + LOOK_AHEAD);
            // Skipping more than one block counts once the truck has driven that block the right way
            // a little (not GPS drift, or waiting at a corner a later block starts from), unless
            // what's skipped is short enough to have been driven since the last fix
            var skipped = 0;
            if (best) for (i = nav.idx + 1; i < best.i; i++) skipped += legs[i].len;
            if (best && best.i > nav.idx + 1 && skipped > SHORT_SKIP_M) {
                var a = nav.ahead;
                var driven = a && !best.wrongWay && (best.i > a.i || best.along - a.along >= AHEAD_DRIVEN_M);
                if (!driven) {
                    if (!a || best.i < a.i) nav.ahead = { i: best.i, along: best.along };
                    best = matchLeg(legs, p, near, heading, nav.idx, nav.idx + 1);
                    if (!best) return;
                } else nav.ahead = null;
            } else nav.ahead = null;
            // Past the look-ahead: a street skipped on purpose, once it's been driven a while
            if (!best) {
                var far = matchLeg(legs, p, near, heading, nav.idx + LOOK_AHEAD + 1, legs.length - 1);
                if (far && !far.wrongWay) {
                    if (!nav.skip || far.i < nav.skip.i || far.i > nav.skip.i + 3) nav.skip = { i: far.i, since: now };
                    else if (now - nav.skip.since >= SKIP_S * 1000) best = far;
                    else nav.skip.i = far.i;
                } else nav.skip = null;
            }
        }
        if (!best) {
            if (nav.done) return; // past the end: it stays at "End of route"
            if (!nav.offSince) { nav.offSince = now; nav.offFrom = p; }
            if (!nav.started) {
                var routeStreet = nearestRouteStreet(p);
                var where = routeStreet ? streetName(routeStreet.n) + ", " + distText(routeStreet.d) : "";
                setBanner(TURN_ICONS.goto, "Head to the route", where ? "Nearest route street: " + where : "");
            } else if (now - nav.offSince > OFF_ROUTE_S * 1000 || Math.hypot(p[0] - nav.offFrom[0], p[1] - nav.offFrom[1]) >= OFF_ROUTE_GO_M) {
                // Back to where it left off, keeping the turn it was working toward
                var was = legs[nav.idx], wasStep = steps[was.step];
                var then = wasStep.next != null ? "Then " + (TURN_ICONS[steps[wasStep.next].turn] || TURN_ICONS.straight) + "  " + stepText(steps[wasStep.next]) : "";
                setBanner("!", "Return to " + streetName(was.n), "Off route", true, { dist: distText(onLeg(was, p).d), then: then });
                if (!nav.offSaid) { speak("Off route. Return to " + streetName(was.n) + "."); nav.offSaid = true; }
            }
            return;
        }
        nav.skip = null;
        nav.started = true;
        nav.offSince = null;
        nav.offSaid = false;
        nav.idx = best.i;
        var leg = legs[best.i], step = steps[leg.step];
        if (step.next == null) {
            // Last step: the rest of the way to the end
            var left = leg.len - best.along;
            for (i = best.i + 1; i < legs.length; i++) left += legs[i].len;
            var lastLeg = legs[legs.length - 1];
            var endAt = lastLeg.g[lastLeg.g.length - 1];
            if (left < 25) {
                nav.done = true;
                setBanner(TURN_ICONS.end, "End of route", "That's the last highlighted street.");
                if (nav.said !== "end") { speak("You've reached the end of the route."); nav.said = "end"; }
            } else {
                setBanner(TURN_ICONS.end, "End of route", "Now on " + streetName(leg.n), false, { dist: distText(left), turnAt: true, note: leg.note,
                    flag: leg.c === "g" ? NO_COLLECTION_FLAG : "" });
                showTurnArrow(null);
                showTurn(endAt, TURN_ICONS.end);
            }
            return;
        }
        var next = steps[step.next], toTurn = leg.len - best.along;
        for (i = best.i + 1; i < next.first; i++) toTurn += legs[i].len;
        var text = stepText(next);
        var icon = TURN_ICONS[next.turn] || TURN_ICONS.straight;
        var after = next.next != null ? steps[next.next] : null;
        // How far the turn after this one comes after it: within QUICK_TURN_M they're said together
        var gapToAfter = Infinity;
        if (after) {
            gapToAfter = 0;
            for (i = next.first; i < after.first; i++) gapToAfter += legs[i].len;
        }
        var quick = after && gapToAfter <= QUICK_TURN_M && after.turn !== "goto";
        var then = after ? "Then " + (TURN_ICONS[after.turn] || TURN_ICONS.straight) + "  " + stepText(after) +
            (quick ? ", " + distText(gapToAfter) + " later" : "") : "Then the end of the route";
        var said = quick ? text + ", then " + stepText(after).charAt(0).toLowerCase() + stepText(after).slice(1) : text;
        var backup = next.turn === "backup" || next.turn === "backin";
        var nextNote = legs[next.first].note;
        var note = nextNote && (toTurn <= NOTE_AHEAD_M || !leg.note) ? nextNote : leg.note;
        // Just started pulling forward out of a street it backed down: said now, when it happens
        if ((step.turn === "pullfwd" || step.turn === "pullout") && nav.said !== leg.step + "now" && nav.pulled !== leg.step) {
            nav.pulled = leg.step;
            speak(stepText(step) + ".");
        }
        // Backing down a street: the banner says so, with how far is left, until the end of it. What
        // comes after (pull forward) waits until the truck gets there or starts pulling out; it was
        // shown and said as soon as the back-up began (M-1-2's Lark, 2026-11-01)
        var backing = step.turn === "backup" || step.turn === "backin";
        nav.backing = backing;
        if (backing) {
            // A back-up set shorter by hand (press and hold its marker): counts down from that, and
            // what's next is said when it's reached, not at the street's end (Summerlee, 2026-11-02)
            var backM = (ed.draft.backDist || {})[step.at], toEnd = toTurn;
            if (backM) {
                var stepLen = 0;
                for (i = step.first; i < next.first; i++) stepLen += legs[i].len;
                if (backM < stepLen) toEnd = Math.max(0, toTurn - (stepLen - backM));
            }
            setBanner(TURN_ICONS.backup, "Back down " + streetName(leg.n), (backM ? "" : "To the end, then ") + (backM ? text : text.charAt(0).toLowerCase() + text.slice(1)), false,
                { dist: distText(toEnd), then: "", turnAt: true, backup: true, note: leg.note, flag: leg.c === "g" ? NO_COLLECTION_FLAG : "" });
            showTurn(null);
            showTurnArrow(null);
            if (toEnd <= BACK_END_M && nav.said !== step.next + "now" && nav.pulled !== step.next) {
                speak(said + ".");
                nav.said = step.next + "now";
                nav.pulled = step.next;
            }
            return;
        }
        setBanner(icon, text, "Now on " + streetName(leg.n), false, { dist: distText(toTurn), then: then, turnAt: true, backup: backup, note: note,
            soon: quick, flag: leg.c === "g" ? NO_COLLECTION_FLAG : "" });
        showTurn(null);
        showTurnArrow(step.next, backup, quick ? gapToAfter : 0);
        // The early prompt waits until the turn has been on screen a moment, so it's seen first
        if (nav.showing !== step.next) {
            nav.showing = step.next;
            nav.showingSince = now;
        }
        var seenLongEnough = now - nav.showingSince >= SHOW_BEFORE_SAY_MS;
        // Voice: once well ahead, once close (each step only once)
        if (toTurn <= SAY_NOW_M && nav.said !== step.next + "now") {
            speak(said + ".");
            nav.said = step.next + "now";
        } else if (toTurn <= SAY_AHEAD_M && toTurn > SAY_NOW_M && seenLongEnough && nav.said !== step.next + "ahead" && nav.said !== step.next + "now") {
            speak("In " + distText(toTurn).replace("ft", "feet").replace("mi", "miles") + ", " + said.charAt(0).toLowerCase() + said.slice(1) + ".");
            nav.said = step.next + "ahead";
        }
    }

    /* Full screen while navigating: the app's tab (its iframe) fills the screen, hiding the app's
       header and the tablet's bars, and the map's own title bar hides too. Leaving full screen
       (the back gesture) keeps navigating; a tap on the map goes back in. */
    function topDocument() {
        try { return window.top.document; } catch (e) { return document; }
    }

    function navFullscreen(on) {
        var doc = topDocument(), target = window.frameElement || document.documentElement;
        try {
            if (on && !doc.fullscreenElement && target.requestFullscreen) {
                var p = target.requestFullscreen({ navigationUI: "hide" });
                if (p && p.catch) p.catch(function () { /* not allowed here: the map still fills the tab */ });
            } else if (!on && doc.fullscreenElement && doc.exitFullscreen) {
                var q = doc.exitFullscreen();
                if (q && q.catch) q.catch(function () {});
            }
        } catch (e) { /* no full screen on this device */ }
    }

    topDocument().addEventListener("fullscreenchange", function () {
        if (map && dialog.open) requestAnimationFrame(function () {
            if (mapTurn != null) sizeTurned();
            map.invalidateSize();
        });
    });
    mapEl.addEventListener("pointerdown", function () {
        if (nav && !topDocument().fullscreenElement) navFullscreen(true);
    });

    // keepTurn: a drag just started, so the map goes north up when it ends (dragend), not now
    function setFollow(on, keepTurn) {
        if (!nav) return;
        nav.follow = on;
        navFollowBtn.setAttribute("aria-pressed", String(on));
        if (!on && !keepTurn) turnMap(null);
        if (on && headingUp && nav.heading != null) turnMap(nav.heading);
        if (on && nav.me) followView(nav.me.getLatLng());
    }

    function startNav() {
        if (!ed || nav || rec) return;
        stopAreaPick();
        if (!navigator.geolocation) {
            say("This device can't share its location.");
            return;
        }
        finishLine();
        flushSave();
        if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
        routeBar.hidden = true;
        nav = {
            wasEditing: ed.editing, plan: planFor(ed.draft, ed.blocks), idx: 0, follow: true,
            xy: null, me: null, ring: null, watch: null, wake: null, said: null, started: false
        };
        nav.xy = nav.plan ? nav.plan.xy : localXY(map.getCenter().lat);
        // The downloaded streets let the plan use a street that isn't highlighted between blocks
        // (from the tablet's copy; downloaded if it has none). Ready before the first fix, as a rule.
        if (!ed.blocks) {
            var navNow = nav;
            loadStreets().then(function () {
                if (nav !== navNow || nav.started || !ed || !ed.blocks) return;
                var better = planFor(ed.draft, ed.blocks);
                if (!better) return;
                nav.plan = better;
                nav.xy = better.xy;
            });
        }
        ed.editing = false;
        ed.action = null;
        editTools.hidden = viewTools.hidden = true;
        legendRow.hidden = true;
        navTools.hidden = false;
        dialog.classList.add("is-navigating");
        navFullscreen(true);
        map.dragging.enable();
        mapEl.classList.remove("is-drawing");
        showTrail(false);
        syncExtras();
        syncStreets();
        setFollow(true);
        navVoiceOn = true;
        navVoiceBtn.setAttribute("aria-pressed", String(navVoiceOn));
        navVoiceBtn.textContent = "Voice: " + (navVoiceOn ? "On" : "Off");
        setBanner(TURN_ICONS.none, "Finding your location…", "");
        say(nav.plan ? nav.plan.steps.length + " steps on this route." : "Showing your location.");
        // Spoken now, while the Navigate tap still counts, so the tablet lets later prompts through
        speak("Starting navigation.");
        keepAwake();
        nav.watch = navigator.geolocation.watchPosition(onFix, function (err) {
            if (!nav) return;
            if (err.code !== 1 && nav.lastFixAt && Date.now() - nav.lastFixAt < 20000) return;
            setBanner("!", err.code === 1 ? "Location is turned off for Route IQ" : "Can't find your location",
                err.code === 1 ? "Allow location for this site in the browser's settings, then tap Navigate again." : "Waiting for a GPS signal…", true);
        }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
        requestAnimationFrame(function () { map.invalidateSize(); });
    }

    function stopNav() {
        if (!nav) return;
        var n = nav;
        nav = null;
        turnMap(null);
        if (n.watch != null) navigator.geolocation.clearWatch(n.watch);
        if (n.wake) n.wake.release().catch(function () {});
        if (n.me) map.removeLayer(n.me);
        if (n.ring) map.removeLayer(n.ring);
        if (n.turn) map.removeLayer(n.turn);
        if (n.arrow) map.removeLayer(n.arrow);
        navFullscreen(false);
        dialog.classList.remove("is-navigating");
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        navBanner.hidden = true;
        navTools.hidden = true;
        if (ed && dialog.open) {
            if (n.wasEditing) startEditing();
            else setView();
        }
    }

    navFollowBtn.addEventListener("click", function () { if (nav) setFollow(!nav.follow); });
    navVoiceBtn.addEventListener("click", function () {
        navVoiceOn = !navVoiceOn;
        navVoiceBtn.setAttribute("aria-pressed", String(navVoiceOn));
        navVoiceBtn.textContent = "Voice: " + (navVoiceOn ? "On" : "Off");
        if (navVoiceOn) speak("Voice directions on.");
        else if (window.speechSynthesis) window.speechSynthesis.cancel();
    });
    document.getElementById("mlv-nav-stop").addEventListener("click", stopNav);

    /* ---------- Print Map ---------- */
    /* An 11x17 landscape handout drawn from OpenStreetMap, so street names print. Each sheet is
       a 1584 x 900 pixel picture (the page's map area at 96 dpi, the size OSM's labels are made
       for), laid in the house format: slim header (route, label, sheet; logo at the right), the
       map, a legend, and the credit OSM requires. A route too big for one sheet is cut into as
       many as it needs, overlapping a little (see planSheets for the zoom), leaving out sheets
       with no route on them (a route in two towns doesn't print the country between). It can
       also go on one sheet, zoomed out as far as that takes. Never names a
       driver: maps outlast whoever drives the route. */

    var SHEET_W = 1584, SHEET_H = 900, SHEET_PAD = 48, SHEET_OVERLAP = 64;
    var END_COLORS = { start: "#15803d", end: "#b91c1c" };

    var logoPromise = null;
    function loadLogo() {
        if (!logoPromise) {
            logoPromise = fetch("assets/icons/ew-logo-192.png")
                .then(function (r) { return r.blob(); })
                .then(function (blob) {
                    return new Promise(function (resolve, reject) {
                        var reader = new FileReader();
                        reader.onload = function () { resolve(reader.result); };
                        reader.onerror = reject;
                        reader.readAsDataURL(blob);
                    });
                })
                .catch(function () { logoPromise = null; return null; });
        }
        return logoPromise;
    }

    function contentPoints(src) {
        var pts = [];
        Object.keys(src.blocks).forEach(function (id) { pts = pts.concat(src.blocks[id].g); });
        src.strokes.forEach(function (s) { pts = pts.concat(s.g); });
        if (src.show && src.show.markers) [src.start, src.end].forEach(function (p) { if (p) pts.push(p); });
        return pts;
    }

    // The sheets for printing at one zoom: OSM's labels print the same size at every zoom, so
    // 17 is closer in (more sheets) and 16 farther out (fewer); 16 still names residential
    // streets, and 15 and out drop too many of them
    function planSheets(src, z) {
        var crs = L.CRS.EPSG3857, pts = contentPoints(src);
        if (!pts.length) return null;
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach(function (p) {
            var q = crs.latLngToPoint(L.latLng(p[0], p[1]), z);
            minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
            minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
        });
        var w = maxX - minX + 2 * SHEET_PAD, h = maxY - minY + 2 * SHEET_PAD;
        var cols = Math.max(1, Math.ceil((w - SHEET_OVERLAP) / (SHEET_W - SHEET_OVERLAP)));
        var rows = Math.max(1, Math.ceil((h - SHEET_OVERLAP) / (SHEET_H - SHEET_OVERLAP)));
        var plan = { z: z, cols: cols, rows: rows, minX: minX, minY: minY, w: w, h: h };
        // The sheets' grid, centered on the route
        var gridW = plan.cols * SHEET_W - (plan.cols - 1) * SHEET_OVERLAP;
        var gridH = plan.rows * SHEET_H - (plan.rows - 1) * SHEET_OVERLAP;
        var x0 = plan.minX - SHEET_PAD - (gridW - plan.w) / 2, y0 = plan.minY - SHEET_PAD - (gridH - plan.h) / 2;
        plan.sheets = [];
        var lines = contentLines(src).map(function (g) {
            return g.map(function (p) { var q = crs.latLngToPoint(L.latLng(p[0], p[1]), z); return [q.x, q.y]; });
        });
        for (var r = 0; r < plan.rows; r++) {
            for (var c = 0; c < plan.cols; c++) {
                var sheet = { x: Math.round(x0 + c * (SHEET_W - SHEET_OVERLAP)), y: Math.round(y0 + r * (SHEET_H - SHEET_OVERLAP)) };
                // Inside the overlap only counts on the neighbor, so a sliver doesn't earn a sheet
                var m = SHEET_OVERLAP;
                var box = [sheet.x + m, sheet.y + m, sheet.x + SHEET_W - m, sheet.y + SHEET_H - m];
                if (plan.cols * plan.rows === 1 || lines.some(function (g) { return lineHitsBox(g, box); })) plan.sheets.push(sheet);
            }
        }
        return plan;
    }

    /* The print area fills the map on one 11x17 page: landscape or portrait, whichever the box
       suits, zoomed (in fractions, not whole steps) so the box just fits, centered. The page is
       drawn at twice the pixels (192 dpi) so lines and lettering print sharp. Map tiles come from
       the nearest whole zoom, scaled: up to 20% smaller from the closer zoom (which names more
       streets), otherwise larger from the farther one. Street names on OpenStreetMap stay complete
       from tile zoom 16 in; a box needing less than that is too big for one readable sheet, and it
       can go on several sheets at zoom 16 instead. */
    var AREA_FRAMES = { landscape: { w: 1584, h: 900 }, portrait: { w: 1008, h: 1474 } };
    var AREA_RATIO = 2, AREA_MAX_Z = 19, READABLE_TILE_Z = 16, AREA_MARGIN = 12;

    function tileZoomFor(z) {
        var up = Math.ceil(z);
        return Math.min(AREA_MAX_Z, up - z <= 0.32 ? up : Math.floor(z));
    }

    function planArea(box) {
        var crs = L.CRS.EPSG3857;
        var nw = crs.latLngToPoint(L.latLng(box[2], box[1]), 0), se = crs.latLngToPoint(L.latLng(box[0], box[3]), 0);
        var bw = Math.max(se.x - nw.x, 1e-9), bh = Math.max(se.y - nw.y, 1e-9);
        var best = null;
        Object.keys(AREA_FRAMES).forEach(function (orient) {
            var f = AREA_FRAMES[orient];
            var z = Math.log(Math.min((f.w - 2 * AREA_MARGIN) / bw, (f.h - 2 * AREA_MARGIN) / bh)) / Math.LN2;
            if (!best || z > best.z) best = { orient: orient, z: z, w: f.w, h: f.h };
        });
        var z = Math.min(best.z, AREA_MAX_Z);
        var c = crs.latLngToPoint(L.latLng((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), z);
        var plan = {
            area: true, orient: best.orient, z: z, tileZ: tileZoomFor(z), ratio: AREA_RATIO, w: best.w, h: best.h,
            sheets: [{ x: c.x - best.w / 2, y: c.y - best.h / 2 }]
        };
        plan.fits = plan.tileZ >= READABLE_TILE_Z;
        // What prints, for the dashed outline on the map
        var s = plan.sheets[0];
        plan.bounds = L.latLngBounds(crs.pointToLatLng(L.point(s.x, s.y), z), crs.pointToLatLng(L.point(s.x + best.w, s.y + best.h), z));
        if (!plan.fits) plan.many = planAreaSheets(box);
        return plan;
    }

    // A box too big for one readable sheet: landscape sheets at zoom 16, overlapping a little
    function planAreaSheets(box) {
        var crs = L.CRS.EPSG3857, z = READABLE_TILE_Z, f = AREA_FRAMES.landscape;
        var nw = crs.latLngToPoint(L.latLng(box[2], box[1]), z), se = crs.latLngToPoint(L.latLng(box[0], box[3]), z);
        var w = se.x - nw.x, h = se.y - nw.y;
        var cols = Math.max(1, Math.ceil((w - SHEET_OVERLAP) / (f.w - SHEET_OVERLAP)));
        var rows = Math.max(1, Math.ceil((h - SHEET_OVERLAP) / (f.h - SHEET_OVERLAP)));
        var gridW = cols * f.w - (cols - 1) * SHEET_OVERLAP, gridH = rows * f.h - (rows - 1) * SHEET_OVERLAP;
        var x0 = nw.x - (gridW - w) / 2, y0 = nw.y - (gridH - h) / 2, sheets = [];
        for (var r = 0; r < rows; r++) {
            for (var col = 0; col < cols; col++) sheets.push({ x: x0 + col * (f.w - SHEET_OVERLAP), y: y0 + r * (f.h - SHEET_OVERLAP) });
        }
        return { area: true, orient: "landscape", z: z, tileZ: z, ratio: AREA_RATIO, w: f.w, h: f.h, cols: cols, rows: rows, sheets: sheets };
    }

    // The zoom (16 down to 10) that fits everything on one sheet
    function fitZoom(src) {
        for (var z = 16; z > 10; z--) {
            var plan = planSheets(src, z);
            if (plan.cols * plan.rows === 1) return z;
        }
        return 10;
    }

    function contentLines(src) {
        var lines = [];
        Object.keys(src.blocks).forEach(function (id) { lines.push(src.blocks[id].g); });
        src.strokes.forEach(function (s) { lines.push(s.g); });
        if (src.show && src.show.markers) [src.start, src.end].forEach(function (p) { if (p) lines.push([p]); });
        return lines;
    }

    // Whether a line (points in pixels) crosses or touches a box [x1, y1, x2, y2]
    function lineHitsBox(g, b) {
        function inside(p) { return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]; }
        if (g.length === 1) return inside(g[0]);
        for (var i = 1; i < g.length; i++) {
            var a = g[i - 1], d = [g[i][0] - a[0], g[i][1] - a[1]], t0 = 0, t1 = 1, ok = true;
            // Liang-Barsky: clip the segment to the box
            [[-d[0], a[0] - b[0]], [d[0], b[2] - a[0]], [-d[1], a[1] - b[1]], [d[1], b[3] - a[1]]].forEach(function (pq) {
                if (!ok) return;
                if (pq[0] === 0) { if (pq[1] < 0) ok = false; return; }
                var t = pq[1] / pq[0];
                if (pq[0] < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
                if (t0 > t1) ok = false;
            });
            if (ok) return true;
        }
        return false;
    }

    function tileImage(z, x, y) {
        return new Promise(function (resolve) {
            var img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = function () { resolve(img); };
            img.onerror = function () { resolve(null); };
            img.src = "https://tile.openstreetmap.org/" + z + "/" + x + "/" + y + ".png";
        });
    }

    function drawArrow(ctx, x, y, deg, both) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(deg * Math.PI / 180);
        ctx.beginPath();
        if (both) {
            ctx.moveTo(0, -11); ctx.lineTo(6, -1); ctx.lineTo(0, -4); ctx.lineTo(-6, -1); ctx.closePath();
            ctx.moveTo(0, 11); ctx.lineTo(6, 1); ctx.lineTo(0, 4); ctx.lineTo(-6, 1); ctx.closePath();
        } else {
            ctx.moveTo(0, -8); ctx.lineTo(7, 6); ctx.lineTo(0, 2); ctx.lineTo(-7, 6); ctx.closePath();
        }
        ctx.lineJoin = "round";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.fillStyle = "#043960";
        ctx.fill();
        ctx.restore();
    }

    // A note bubble pointing at (x, y): above it (below near the top edge), or centered on c
    // ([x, y]) where it was moved; kept on the sheet, with a leader and arrowhead to (x, y)
    function drawNote(ctx, x, y, text, c) {
        ctx.save();
        ctx.font = "bold 13px Helvetica, Arial, sans-serif";
        var words = text.split(" "), rows = [], row = "";
        words.forEach(function (w) {
            var tryRow = row ? row + " " + w : w;
            if (row && ctx.measureText(tryRow).width > 190) { rows.push(row); row = w; }
            else row = tryRow;
        });
        if (row) rows.push(row);
        var w = Math.max.apply(null, rows.map(function (r) { return ctx.measureText(r).width; })) + 16;
        var h = rows.length * 16 + 10, stem = 30;
        var bx, by;
        if (c) {
            bx = Math.max(4, Math.min(drawW - w - 4, c[0] - w / 2));
            by = Math.max(4, Math.min(drawH - h - 4, c[1] - h / 2));
        } else {
            var below = y - stem - h < 4;
            bx = Math.max(4, Math.min(drawW - w - 4, x - w / 2));
            by = below ? y + stem : y - stem - h;
        }
        // Leader from the bubble's nearest edge to just short of the street, then the arrowhead
        var ex = Math.max(bx + 6, Math.min(bx + w - 6, x)), ey = Math.max(by, Math.min(by + h, y));
        var len = Math.hypot(x - ex, y - ey);
        if (len > 8) {
            var ux = (x - ex) / len, uy = (y - ey) / len;
            var tipX = x - ux * 4, tipY = y - uy * 4;
            ctx.strokeStyle = "#043960";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(tipX - ux * 8, tipY - uy * 8);
            ctx.stroke();
            ctx.fillStyle = "#043960";
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - ux * 10 - uy * 6, tipY - uy * 10 + ux * 6);
            ctx.lineTo(tipX - ux * 10 + uy * 6, tipY - uy * 10 - ux * 6);
            ctx.closePath();
            ctx.fill();
        }
        // Bubble
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, w, h, 6);
        else ctx.rect(bx, by, w, h);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#1a1a1a";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        rows.forEach(function (r, i) { ctx.fillText(r, bx + 8, by + 6 + i * 16); });
        ctx.restore();
    }

    function drawPin(ctx, x, y, text, color) {
        ctx.save();
        ctx.font = "bold 15px Helvetica, Arial, sans-serif";
        var w = Math.max(56, ctx.measureText(text).width + 22), h = 26;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 13);
        else ctx.rect(x - w / 2, y - h / 2, w, h);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, x, y + 1);
        ctx.restore();
    }

    /* Street names for a zoomed-out print, where OpenStreetMap's tiles leave the smaller streets
       unnamed: every named highlighted street is lettered along itself, bold with a white edge
       (14 px, about 10.5 pt on paper). Pieces of a street are joined end to end first. Every
       street gets one label (the middle of its longest stretch, or the nearest spot that's free)
       before long streets get repeats; labels never overlap each other or run off the sheet. */
    var ROUTE_NAME_PX = 14, ROUTE_NAME_SMALL_PX = 12;
    function routeNameFont(px) { return "bold " + px + "px Helvetica, Arial, sans-serif"; }

    // keepOut: [x1, y1, x2, y2] boxes no label may cross (the street list's corner)
    function drawRouteNames(ctx, src, at, W, H, keepOut) {
        // Each name's lines, in sheet pixels
        var byName = {};
        function add(name, g) {
            name = String(name || "").trim();
            if (!name || g.length < 2) return;
            (byName[name] = byName[name] || []).push(g.map(at));
        }
        Object.keys(src.blocks).forEach(function (id) { add(src.blocks[id].n, src.blocks[id].g); });
        (src.strokes || []).forEach(function (st) { add(st.n, st.g); });

        function near(a, b) { return Math.abs(a[0] - b[0]) < 3 && Math.abs(a[1] - b[1]) < 3; }
        // Joins pieces that meet end to end into longer runs
        function chains(lines) {
            lines = lines.map(function (g) { return g.slice(); });
            var joined = true;
            while (joined) {
                joined = false;
                for (var i = 0; i < lines.length && !joined; i++) {
                    for (var j = 0; j < lines.length && !joined; j++) {
                        if (i === j) continue;
                        var a = lines[i], b = lines[j];
                        var m = near(a[a.length - 1], b[0]) ? b
                            : near(a[a.length - 1], b[b.length - 1]) ? b.slice().reverse() : null;
                        if (!m) continue;
                        lines[i] = a.concat(m.slice(1));
                        lines.splice(j, 1);
                        joined = true;
                    }
                }
            }
            return lines.map(function (g) {
                var cum = [0];
                for (var k = 1; k < g.length; k++) cum.push(cum[k - 1] + Math.hypot(g[k][0] - g[k - 1][0], g[k][1] - g[k - 1][1]));
                return { g: g, cum: cum, len: cum[cum.length - 1] };
            }).sort(function (x, y) { return y.len - x.len; });
        }
        // The point d pixels along a run
        function pointAt(c, d) {
            d = Math.max(0, Math.min(c.len, d));
            for (var k = 1; k < c.g.length; k++) {
                if (c.cum[k] >= d) {
                    var t = (d - c.cum[k - 1]) / ((c.cum[k] - c.cum[k - 1]) || 1);
                    return [c.g[k - 1][0] + (c.g[k][0] - c.g[k - 1][0]) * t, c.g[k - 1][1] + (c.g[k][1] - c.g[k - 1][1]) * t];
                }
            }
            return c.g[c.g.length - 1];
        }

        ctx.save();
        var placed = (keepOut || []).map(function (box) { return { pin: true, box: box }; });
        // The Start / End pins are drawn over everything: labels keep clear of them
        var show = src.show || {};
        if (show.markers) [src.start, src.end].forEach(function (p) {
            if (!p) return;
            var q = at(p);
            placed.push({ pin: true, box: [q[0] - 36, q[1] - 16, q[0] + 36, q[1] + 16] });
        });
        // A label centered d along run c, if it fits on the sheet and clear of the others
        function tryPlace(name, c, d, tw, px) {
            var p = pointAt(c, d), a = pointAt(c, d - tw / 2), b = pointAt(c, d + tw / 2);
            var deg = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
            if (deg > 90) deg -= 180;
            if (deg < -90) deg += 180;
            var r = deg * Math.PI / 180, hw = tw / 2 + 3, hh = px / 2 + 3;
            var ex = Math.abs(Math.cos(r)) * hw + Math.abs(Math.sin(r)) * hh;
            var ey = Math.abs(Math.sin(r)) * hw + Math.abs(Math.cos(r)) * hh;
            var box = [p[0] - ex, p[1] - ey, p[0] + ex, p[1] + ey];
            if (box[0] < 4 || box[1] < 4 || box[2] > W - 4 || box[3] > H - 4) return false;
            for (var k = 0; k < placed.length; k++) {
                var o = placed[k].box;
                if (box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]) return false;
            }
            placed.push({ text: name, x: p[0], y: p[1], r: r, px: px, box: box });
            return true;
        }

        // Longest streets first, so the main ones get the clearest spots
        var streets = Object.keys(byName).map(function (name) {
            var cs = chains(byName[name]);
            ctx.font = routeNameFont(ROUTE_NAME_PX);
            var tw = ctx.measureText(name).width;
            ctx.font = routeNameFont(ROUTE_NAME_SMALL_PX);
            return { name: name, chains: cs, tw: tw, twSmall: ctx.measureText(name).width, total: cs.reduce(function (t, c) { return t + c.len; }, 0) };
        }).filter(function (st) {
            // Not on this sheet at all: nothing to label
            return st.chains.some(function (c) { return c.g.some(function (q) { return q[0] >= 0 && q[1] >= 0 && q[0] <= W && q[1] <= H; }); });
        }).sort(function (x, y) { return y.total - x.total; });

        // One label each: the middle of a run, else the nearest free spot along it; where streets
        // crowd together, a second try in smaller lettering
        var TRY = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9];
        function placeOne(st, tw, px) {
            return st.chains.some(function (c) {
                return TRY.some(function (t) { return tryPlace(st.name, c, c.len * t, tw, px); });
            });
        }
        var missed = streets.filter(function (st) { return !placeOne(st, st.tw, ROUTE_NAME_PX); });
        missed.forEach(function (st) { placeOne(st, st.twSmall, ROUTE_NAME_SMALL_PX); });
        // Repeats along long runs, about every 450 px (4.7 in on paper)
        streets.forEach(function (st) {
            var gap = Math.max(450, st.tw * 3);
            st.chains.forEach(function (c) {
                if (c.len < gap * 1.5) return;
                for (var d = gap / 2; d < c.len; d += gap) tryPlace(st.name, c, d, st.tw, ROUTE_NAME_PX);
            });
        });

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        placed.forEach(function (l) {
            if (l.pin) return;
            ctx.save();
            ctx.font = routeNameFont(l.px);
            ctx.translate(l.x, l.y);
            ctx.rotate(l.r);
            ctx.lineWidth = 4;
            ctx.strokeStyle = "#ffffff";
            ctx.strokeText(l.text, 0, 0);
            ctx.fillStyle = "#0b1f33";
            ctx.fillText(l.text, 0, 0);
            ctx.restore();
        });
        ctx.restore();
    }

    // The names of the highlighted streets on a sheet (any part of them on it), A to Z
    function sheetStreets(src, at, W, H) {
        var names = {};
        function add(name, g) {
            name = String(name || "").trim();
            if (!name || names[name]) return;
            if (g.some(function (p) { var q = at(p); return q[0] >= 0 && q[1] >= 0 && q[0] <= W && q[1] <= H; })) names[name] = true;
        }
        Object.keys(src.blocks).forEach(function (id) { add(src.blocks[id].n, src.blocks[id].g); });
        (src.strokes || []).forEach(function (st) { add(st.n, st.g); });
        return Object.keys(names).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }); });
    }

    // The sheet being drawn, in 96 dpi pixels (drawNote keeps bubbles on it)
    var drawW = SHEET_W, drawH = SHEET_H;

    // One sheet's picture. z may be a fraction; opts (a print-area plan): w / h, the sheet's size
    // in 96 dpi pixels; ratio, pixels drawn per one of those; tileZ, the zoom the tiles come from.
    function renderSheet(src, z, ox, oy, opts) {
        opts = opts || {};
        var W = opts.w || SHEET_W, H = opts.h || SHEET_H, ratio = opts.ratio || 1;
        var tz = opts.tileZ != null ? opts.tileZ : z;
        var crs = L.CRS.EPSG3857;
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(W * ratio);
        canvas.height = Math.round(H * ratio);
        var ctx = canvas.getContext("2d");
        ctx.scale(ratio, ratio);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.fillStyle = "#f2efe9";
        ctx.fillRect(0, 0, W, H);
        function at(p) {
            var q = crs.latLngToPoint(L.latLng(p[0], p[1]), z);
            return [q.x - ox, q.y - oy];
        }
        // A tile's size on the sheet: 256 at its own zoom, scaled to the sheet's
        var ts = 256 * Math.pow(2, z - tz);
        var n = Math.pow(2, tz), loads = [];
        for (var tx = Math.floor(ox / ts); tx <= Math.floor((ox + W - 1) / ts); tx++) {
            for (var ty = Math.floor(oy / ts); ty <= Math.floor((oy + H - 1) / ts); ty++) {
                if (ty < 0 || ty >= n) continue;
                (function (tx, ty) {
                    loads.push(tileImage(tz, ((tx % n) + n) % n, ty).then(function (img) {
                        // A hair over size, so scaled tiles leave no seams
                        if (img) ctx.drawImage(img, tx * ts - ox, ty * ts - oy, ts + 0.5, ts + 0.5);
                    }));
                })(tx, ty);
            }
        }
        return Promise.all(loads).then(function () {
            var SHEET_W = W, SHEET_H = H;
            drawW = W;
            drawH = H;
            // The highlighter, as on screen: opaque on its own layer, multiplied at partial strength
            var ink = document.createElement("canvas");
            ink.width = canvas.width;
            ink.height = canvas.height;
            var ictx = ink.getContext("2d");
            ictx.scale(ratio, ratio);
            ictx.lineCap = "round";
            ictx.lineJoin = "round";
            ictx.lineWidth = LINE_PX;
            function line(g, c) {
                ictx.strokeStyle = COLORS[c] || COLORS.y;
                ictx.beginPath();
                g.forEach(function (p, i) {
                    var q = at(p);
                    if (i) ictx.lineTo(q[0], q[1]);
                    else ictx.moveTo(q[0], q[1]);
                });
                if (g.length === 1) ictx.lineTo(at(g[0])[0] + 0.01, at(g[0])[1]);
                ictx.stroke();
            }
            Object.keys(src.blocks).forEach(function (id) { line(src.blocks[id].g, src.blocks[id].c); });
            src.strokes.forEach(function (s) { line(s.g, s.c); });
            ctx.globalAlpha = 0.6;
            ctx.globalCompositeOperation = "multiply";
            ctx.drawImage(ink, 0, 0, W, H);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = "source-over";
            ink.width = 0;

            var show = src.show || {};
            if (show.arrows) {
                var spacing = 120 * metersPerPixel(z, crs.pointToLatLng(L.point(ox + SHEET_W / 2, oy + SHEET_H / 2), z).lat);
                var lines = routeLines(src);
                Object.keys(lines).forEach(function (id) {
                    var b = lines[id], dir = directionOf(b);
                    if (!dir) return;
                    arrowSpots(b.g, dir, spacing).forEach(function (spot) {
                        var q = at(spot.ll);
                        if (q[0] > -20 && q[1] > -20 && q[0] < SHEET_W + 20 && q[1] < SHEET_H + 20) drawArrow(ctx, q[0], q[1], spot.deg, spot.both);
                    });
                });
            }
            noteSpots(src).forEach(function (note) {
                var q = at(note.ll);
                if (q[0] >= 0 && q[1] >= 0 && q[0] <= SHEET_W && q[1] <= SHEET_H) drawNote(ctx, q[0], q[1], note.text, note.at ? at(note.at) : null);
            });
            // Zoomed out past where the tiles name every street: the print letters the route's own
            var streets = sheetStreets(src, at, W, H);
            // A one-sheet print lists its streets in the bottom-right corner (buildPrint)
            var keepOut = opts.list && streets.length ? [listBoxOnSheet(streets, W, H)] : [];
            if (tz < READABLE_TILE_Z) drawRouteNames(ctx, src, at, W, H, keepOut);
            else nameLabels(src).forEach(function (label) {
                var q = at(label.ll);
                if (q[0] < -100 || q[1] < -100 || q[0] > SHEET_W + 100 || q[1] > SHEET_H + 100) return;
                ctx.save();
                ctx.translate(q[0], q[1]);
                ctx.rotate(label.deg * Math.PI / 180);
                // Lettered like the tiles' own street names, as on screen
                ctx.font = "11px \"Noto Sans\", \"DejaVu Sans\", Roboto, Arial, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.lineWidth = 2.5;
                ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
                ctx.strokeText(label.text, 0, 0);
                ctx.fillStyle = "#222222";
                ctx.fillText(label.text, 0, 0);
                ctx.restore();
            });
            if (show.markers) {
                if (src.start) drawPin(ctx, at(src.start)[0], at(src.start)[1], "Start", END_COLORS.start);
                if (src.end) drawPin(ctx, at(src.end)[0], at(src.end)[1], "End", END_COLORS.end);
            }
            var data = canvas.toDataURL("image/jpeg", 0.9);
            canvas.width = 0;
            return { data: data, w: W, h: H, streets: streets };
        });
    }

    function hexToRgb(hex) {
        var v = parseInt(hex.slice(1), 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    // Colors are listed when blue, green or red is used (yellow is then "Route streets"); pins and
    // arrows when they're shown
    function legendItems(src) {
        var used = {}, items = [], legend = src.legend || {}, show = src.show || {};
        Object.keys(src.blocks).forEach(function (id) { used[src.blocks[id].c] = true; });
        src.strokes.forEach(function (s) { used[s.c] = true; });
        if (used.b || used.g || used.r) {
            if (used.y) items.push({ swatch: COLORS.y, label: "Route streets" });
            if (used.b) items.push({ swatch: COLORS.b, label: BACK_UP });
            if (used.g) items.push({ swatch: COLORS.g, label: NO_COLLECTION });
            if (used.r) items.push({ swatch: COLORS.r, label: NOT_PASSABLE });
        }
        if (show.markers && (src.start || src.end)) items.push({ pin: true, label: "Start / End of route" });
        if (show.arrows) items.push({ arrow: true, label: "Direction of travel" });
        return items;
    }

    /* The street list on a one-sheet print: a white box in the map's bottom-right corner, "Streets
       (n)" over the names A to Z in columns. It may take up to 45% of the map's height and 60% of
       its width; a long list goes to smaller type (9 down to 6.5 pt) before the last names are
       folded into "+ n more". (mx, my, mw, mh): the map on the page, in points. */
    // The list's layout, in points: measure(text, size) is a text's width in points at that size
    var LIST_PAD = 7, LIST_INSET = 8;
    function listLayout(names, mw, mh, measure) {
        var maxW = mw * 0.6, maxH = mh * 0.45;
        var L = { shown: names.slice() };
        function lay() {
            L.lineH = L.size * 1.25;
            L.rows = Math.max(1, Math.floor((maxH - LIST_PAD * 2 - L.size * 1.6) / L.lineH));
            L.cols = Math.ceil(L.shown.length / L.rows);
            L.rows = Math.ceil(L.shown.length / L.cols);
            L.colW = Math.max.apply(null, L.shown.map(function (n) { return measure(n, L.size); })) + 12;
            return L.cols * L.colW + LIST_PAD * 2 - 12 <= maxW;
        }
        for (L.size = 9; L.size >= 6.5; L.size -= 0.5) if (lay()) break;
        if (L.size < 6.5) {
            L.size = 6.5;
            // Still too many: as many as fit, then "+ n more"
            while (L.shown.length > 1 && !lay()) L.shown.pop();
            var more = names.length - L.shown.length;
            if (more) { L.shown.pop(); L.shown.push("+ " + (more + 1) + " more"); lay(); }
        }
        L.titleH = L.size * 1.6;
        L.boxW = Math.max(L.cols * L.colW - 12 + LIST_PAD * 2, 70);
        L.boxH = LIST_PAD * 2 + L.titleH + L.rows * L.lineH - (L.lineH - L.size);
        return L;
    }

    // Where the list sits on a sheet, in its 96 dpi pixels: the street labels keep clear of it
    function listBoxOnSheet(names, W, H) {
        var c = document.createElement("canvas").getContext("2d");
        var L = listLayout(names, W * 0.75, H * 0.75, function (t, size) { c.font = size + "px Helvetica, Arial, sans-serif"; return c.measureText(t).width; });
        var k = 1 / 0.75, w = L.boxW * k, h = L.boxH * k, inset = LIST_INSET * k;
        return [W - inset - w - 6, H - inset - h - 6, W, H];
    }

    function streetList(doc, names, mx, my, mw, mh) {
        doc.setFont("helvetica", "normal");
        var L = listLayout(names, mw, mh, function (t, size) { doc.setFontSize(size); return doc.getTextWidth(t); });
        var bx = mx + mw - LIST_INSET - L.boxW, by = my + mh - LIST_INSET - L.boxH;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(4, 57, 96);
        doc.setLineWidth(0.75);
        doc.rect(bx, by, L.boxW, L.boxH, "FD");
        doc.setTextColor(4, 57, 96);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(L.size + 1);
        doc.text("Streets (" + names.length + ")", bx + LIST_PAD, by + LIST_PAD + L.size);
        doc.setTextColor(26, 26, 26);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(L.size);
        L.shown.forEach(function (n, i) {
            var c = Math.floor(i / L.rows), r = i % L.rows;
            doc.text(n, bx + LIST_PAD + c * L.colW, by + LIST_PAD + L.titleH + L.size + r * L.lineH);
        });
    }

    // images: renderSheet's pictures ({ data, w, h } in 96 dpi pixels); orient: "portrait" for a
    // tall print area, landscape otherwise. Each page: the header (route, label, sheet; logo at
    // the right), the map filling the width, the legend, and the credit OSM requires.
    function buildPrint(src, images, logo, orient) {
        var NAVY = [4, 57, 96], GREEN = [4, 102, 53], GRAY = [110, 118, 126], INK = [26, 26, 26];
        var portrait = orient === "portrait";
        var PAGE_W = portrait ? 792 : 1224, PAGE_H = portrait ? 1224 : 792, M = 18, CONTENT_W = PAGE_W - M * 2, LOGO = 40;
        var doc = new window.jspdf.jsPDF({ unit: "pt", format: "tabloid", orientation: portrait ? "portrait" : "landscape" });
        function color(fn, c) { doc[fn](c[0], c[1], c[2]); }
        var legend = legendItems(src);
        var printed = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

        images.forEach(function (image, i) {
            if (i > 0) doc.addPage("tabloid", portrait ? "portrait" : "landscape");
            var MAP_W = image.w * 0.75, MAP_H = image.h * 0.75; // 96 dpi → points
            var y = M;
            if (logo) doc.addImage(logo, "PNG", PAGE_W - M - LOGO, y - 4, LOGO, LOGO);
            doc.setFont("helvetica", "bold");
            doc.setFontSize(18);
            color("setTextColor", NAVY);
            doc.text("Route " + src.route + " Map" + (src.label ? "  ·  " + src.label : "") +
                (images.length > 1 ? "  ·  Sheet " + (i + 1) + " of " + images.length : ""), M, y + 16);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(10);
            color("setTextColor", GRAY);
            doc.text("Earthwise Environmental Solutions", M, y + 30);
            y += 38;
            color("setFillColor", GREEN);
            doc.rect(M, y, CONTENT_W, 2.5, "F");
            y += 7;

            doc.addImage(image.data, "JPEG", M + (CONTENT_W - MAP_W) / 2, y, MAP_W, MAP_H, undefined, "FAST");
            // One sheet: every highlighted street on it, listed in the map's bottom-right corner
            if (images.length === 1 && image.streets && image.streets.length) {
                streetList(doc, image.streets, M + (CONTENT_W - MAP_W) / 2, y, MAP_W, MAP_H);
            }
            color("setDrawColor", [200, 206, 212]);
            doc.setLineWidth(0.5);
            doc.rect(M + (CONTENT_W - MAP_W) / 2, y, MAP_W, MAP_H, "S");
            y += MAP_H + 9;

            var x = M;
            doc.setFontSize(10);
            legend.forEach(function (item) {
                doc.setFont("helvetica", "bold");
                var need = (item.swatch ? 34 : item.pin ? 37 : item.arrow ? 20 : 0) + doc.getTextWidth(item.label);
                if (x > M && x + need > PAGE_W - M) { x = M; y += 14; }
                if (item.swatch) {
                    var rgb = hexToRgb(item.swatch).map(function (v) { return Math.round(255 - (255 - v) * 0.6); });
                    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
                    doc.roundedRect(x, y, 28, 10, 2, 2, "F");
                    x += 34;
                } else if (item.pin) {
                    color("setFillColor", hexToRgb(END_COLORS.start));
                    doc.roundedRect(x, y - 1, 14, 12, 6, 6, "F");
                    color("setFillColor", hexToRgb(END_COLORS.end));
                    doc.roundedRect(x + 17, y - 1, 14, 12, 6, 6, "F");
                    x += 37;
                } else if (item.arrow) {
                    color("setFillColor", NAVY);
                    doc.triangle(x + 2, y + 9, x + 14, y + 5, x + 2, y + 1, "F");
                    x += 20;
                }
                color("setTextColor", INK);
                doc.setFont("helvetica", "bold");
                doc.text(item.label, x, y + 8.5);
                x += doc.getTextWidth(item.label) + 24;
            });

            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            color("setTextColor", GRAY);
            doc.text("Map © OpenStreetMap contributors  ·  Printed " + printed, M, PAGE_H - M + 4);
            doc.text("Route " + src.route + "  ·  Page " + (i + 1) + " of " + images.length, PAGE_W - M, PAGE_H - M + 4, { align: "right" });
        });
        return doc;
    }

    // Asks which way to print a route that doesn't fit on one sheet close up
    var printDialogEl = document.getElementById("mlv-print-dialog");
    var printDialog = window.TrackerDialog ? TrackerDialog(printDialogEl, {}) : null;
    var printChoice = null;

    function sheetsText(n, how) {
        return n + " sheet" + (n === 1 ? "" : "s") + ", " + how;
    }

    var printTextEl = document.getElementById("mlv-print-text");
    var PRINT_TEXT = printTextEl.textContent;

    // area: the print area's plan, when one is set. With no far / near, the whole route fits on
    // one sheet close up (whole is then that sheet).
    function askSheets(whole, far, near, area) {
        return new Promise(function (resolve, reject) {
            var areaBtn = document.getElementById("mlv-print-area");
            var manyBtn = document.getElementById("mlv-print-area-many");
            var wholeBtn = document.getElementById("mlv-print-whole");
            var farBtn = document.getElementById("mlv-print-far");
            var nearBtn = document.getElementById("mlv-print-near");
            var routeToo = whole || far || near;
            areaBtn.hidden = !area;
            manyBtn.hidden = !(area && !area.fits);
            if (area) {
                areaBtn.textContent = area.fits ? "Print area, 1 sheet (" + area.orient + ")" : "Print area on 1 sheet (route streets labeled)";
                areaBtn.className = area.fits ? "generate-pdf" : "send-email";
                var n = area.fits ? 0 : area.many.sheets.length;
                if (!area.fits) manyBtn.textContent = "Print area on " + n + " sheet" + (n === 1 ? "" : "s") + " (street names readable)";
            }
            printTextEl.textContent = !area ? PRINT_TEXT
                : area.fits ? "The print area (the dashed box) fills one 11x17 sheet, street names readable." + (routeToo ? " Or print the whole route." : "")
                : "The print area is too big for one 11x17 sheet with street names readable. Print it on " + area.many.sheets.length +
                    " sheets, or on one sheet where the map names only bigger streets and the print labels every highlighted street itself" + (routeToo ? ". Or print the whole route." : ".");
            wholeBtn.hidden = !whole;
            wholeBtn.textContent = "1 sheet, whole route" + (whole && whole.z < READABLE_TILE_Z ? " (route streets labeled)" : "");
            farBtn.hidden = !far;
            if (far) farBtn.textContent = sheetsText(far.sheets.length, "zoomed out");
            nearBtn.hidden = !near || !far || near.sheets.length === far.sheets.length;
            if (near) nearBtn.textContent = sheetsText(near.sheets.length, "closer in");
            printChoice = { area: area, areaMany: area && area.many, whole: whole, far: far, near: near, resolve: resolve, reject: reject };
            if (printDialog) printDialog.open();
            else printDialogEl.showModal();
        });
    }

    function choosePrint(which) {
        var c = printChoice;
        printChoice = null;
        if (printDialog) printDialog.close();
        else printDialogEl.close();
        if (!c) return;
        if (which) c.resolve(c[which]);
        else c.reject({ cancelled: true });
    }

    document.getElementById("mlv-print-area").addEventListener("click", function () { choosePrint("area"); });
    document.getElementById("mlv-print-area-many").addEventListener("click", function () { choosePrint("areaMany"); });
    document.getElementById("mlv-print-whole").addEventListener("click", function () { choosePrint("whole"); });
    document.getElementById("mlv-print-far").addEventListener("click", function () { choosePrint("far"); });
    document.getElementById("mlv-print-near").addEventListener("click", function () { choosePrint("near"); });
    // Closed any other way (X, Escape): nothing prints
    printDialogEl.addEventListener("close", function () { if (printChoice) choosePrint(null); });

    // only "area": straight to the print area, without asking
    function printRoute(route, button, only) {
        if (!window.jspdf) {
            alert("The PDF library did not load. Reload the page and try again.");
            return;
        }
        if (ed && routeKey(ed.route) === routeKey(route)) flushSave();
        var label = button.textContent;
        button.disabled = true;
        button.textContent = "Preparing…";
        current(route).then(function (state) {
            var src = state.draft ? JSON.parse(JSON.stringify(state.draft)) : state.lib ? fromFile(state.lib) : null;
            if (!src) throw { message: "This route has no map yet." };
            src.blocks = src.blocks || {};
            src.strokes = src.strokes || [];
            src.show = src.show || {};
            if (src.show.markers && !src.start) autoEnds(src);
            var box = printArea(route), area = box ? planArea(box) : null;
            // Print This Area: straight to it when it fits one readable sheet
            if (area && only === "area" && area.fits) return [src, area];
            var near = planSheets(src, 17);
            if (!near && !area) throw { nothing: true };
            // The whole route fits close up: no need to ask, unless there's a print area to choose
            if (!area && near.sheets.length === 1) return [src, near];
            var far = null, whole = null;
            if (near && near.sheets.length === 1) {
                whole = near;
                near = null;
            } else if (near && only !== "area") {
                far = planSheets(src, 16);
                whole = far.sheets.length > 1 ? planSheets(src, fitZoom(src)) : null;
            } else {
                near = null;
            }
            return askSheets(whole, far, near, area).then(function (plan) { return [src, plan]; });
        }).then(function (picked) {
            var src = picked[0], plan = picked[1];
            var images = [];
            return plan.sheets.reduce(function (chain, sheet) {
                return chain.then(function () {
                    // A one-sheet print (zoomed out the most) is drawn at twice the pixels, so its lettering stays sharp
                    var one = plan.sheets.length === 1;
                    var opts = Object.assign({}, plan.area ? plan : one ? { ratio: AREA_RATIO } : {}, { list: one });
                    return renderSheet(src, plan.z, sheet.x, sheet.y, opts).then(function (image) { images.push(image); });
                });
            }, Promise.resolve()).then(loadLogo).then(function (logo) {
                var doc = buildPrint(src, images, logo, plan.orient);
                var now = new Date();
                var day = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
                var name = ("Route " + src.route + " Map" + (plan.area ? " (print area)" : "") + " - " + day + ".pdf").replace(/[\\/:*?"<>|]/g, "");
                var file = new File([doc.output("blob")], name, { type: "application/pdf" });
                if (window.PdfStore) window.PdfStore.add(file.name, file).catch(function () {});
                var viewer = null;
                try { viewer = window.top.PdfViewer; } catch (e) { /* not inside the app */ }
                if (viewer) viewer.open(file);
                else doc.save(file.name);
            });
        }).catch(function (err) {
            if (err && err.cancelled) return;
            if (err && err.nothing) { nothingHighlighted(route, "Print"); return; }
            console.error(err);
            var text = err && err.message && !(err instanceof Error) ? err.message : "Sorry, the map couldn't be printed. Check the signal and try again.";
            if (dialog.open) say(text);
            else messageEl.textContent = text;
        }).then(function () {
            button.disabled = false;
            button.textContent = label;
        });
    }

    /* ---------- Route list ---------- */

    var renderToken = 0;

    function allRoutes() {
        var names = {};
        lib.live.forEach(function (r) { names[routeKey(r)] = r; });
        Object.keys(loadLocalPublished()).concat(Object.keys(loadDrafts())).forEach(function (r) { if (!names[routeKey(r)]) names[routeKey(r)] = r; });
        return Object.keys(names).map(function (k) { return names[k]; }).sort(function (a, b) {
            return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
        });
    }

    var searchEl = document.getElementById("mlv-search");
    var sortEl = document.getElementById("mlv-sort");
    var SORT_KEY = "fleetMgrMapLensSort";
    var DAY_ORDER = { monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 7 };

    // What the list searches and sorts by: Route Sheets' driver, day and area, and this tablet's
    // label and last change (a library map's label shows on its card once its file loads)
    function mapInfo(route) {
        var info = routeSheet(route) || {};
        var draft = draftFor(route), localName = localPublishedName(route);
        var local = localName ? loadLocalPublished()[localName] : null;
        return {
            route: route,
            label: (draft && draft.label) || (local && local.label) || "",
            driver: info.driver || "", day: info.day || "", area: info.area || "",
            changed: Math.max(draft ? draft.updated || 0 : 0, local ? local.updated || 0 : 0),
            onTablet: !!(draft || local)
        };
    }

    function renderList() {
        var token = ++renderToken;
        var all = allRoutes().map(mapInfo);
        var term = searchEl.value.trim().toLowerCase();
        var shown = all.filter(function (m) {
            return !term || [m.route, "route " + m.route, m.label, m.driver, m.day, m.area].join("\n").toLowerCase().indexOf(term) !== -1;
        });
        var by = sortEl.value;
        shown.sort(function (a, b) {
            var byRoute = a.route.localeCompare(b.route, undefined, { numeric: true, sensitivity: "base" });
            if (by === "day") return ((DAY_ORDER[a.day.toLowerCase()] || 9) - (DAY_ORDER[b.day.toLowerCase()] || 9)) || byRoute;
            if (by === "driver") return (a.driver || "\uffff").localeCompare(b.driver || "\uffff") || byRoute;
            if (by === "changed") return (b.changed - a.changed) || byRoute;
            return byRoute;
        });
        listEl.textContent = "";
        shown.forEach(function (m) { listEl.appendChild(buildCard(m, token)); });
        countEl.textContent = !all.length ? "No route maps yet. Export a route day's Location History from Lytx, then tap Import Lytx GPS Export."
            : !shown.length ? "No map matches \u201C" + searchEl.value.trim() + "\u201D."
            : term ? shown.length + " of " + all.length + " route maps match."
            : all.length + " route map" + (all.length === 1 ? "" : "s") + ".";
    }

    searchEl.addEventListener("input", renderList);
    try { if (localStorage.getItem(SORT_KEY)) sortEl.value = localStorage.getItem(SORT_KEY); } catch (e) { /* default order */ }
    // All: every map in route order (the default)
    if (!sortEl.value) sortEl.value = "all";
    sortEl.addEventListener("change", function () {
        try { localStorage.setItem(SORT_KEY, sortEl.value); } catch (e) { /* just this visit */ }
        renderList();
    });

    function cardId(route) {
        return "mlv-route-" + route.replace(/[^A-Za-z0-9-]/g, "_");
    }

    function buildCard(m, token) {
        var route = m.route;
        var info = routeSheet(route);
        var card = el("article", "mt-entry ml-card");
        card.id = cardId(route);
        var head = el("div", "mt-entry-head entry-head");
        var h = el("h3", "mt-entry-address", title(route, m.label));
        head.appendChild(h);
        // Delete, for a map kept on this tablet (a draft or published here)
        if (m.onTablet && window.TrackerDialog) {
            head.appendChild(TrackerDialog.entryTools("route " + route + " map", null, function () { deleteMap(route); }));
        }
        card.appendChild(head);
        card.appendChild(el("p", "mt-entry-meta", info
            ? [info.driver, info.day, info.area].filter(Boolean).join(" · ") || "On Route Sheets"
            : "Not on Route Sheets yet."));
        var chips = el("div", "mt-chips");
        var chip = el("span", "mt-chip", "…");
        chips.appendChild(chip);
        card.appendChild(chips);
        current(route).then(function (state) {
            if (token !== renderToken) return;
            var src = state.draft || state.lib;
            if (src && src.label) h.textContent = title(route, src.label);
            chip.textContent = statusText(state);
            chip.classList.add(state.draft ? "ml-chip-draft" : "ml-chip-done");
            card.classList.add("ml-card-traced");
        });
        var actions = el("div", "mt-entry-actions");
        var b = el("button", "mt-btn", "Open Map");
        b.type = "button";
        b.addEventListener("click", function () { open(route); });
        actions.appendChild(b);
        var print = el("button", "mt-btn", "Print Map");
        print.type = "button";
        print.setAttribute("aria-label", "Print the map for route " + route);
        print.addEventListener("click", function () { printRoute(route, print); });
        actions.appendChild(print);
        card.appendChild(actions);
        return card;
    }

    // Opened from a route's card on Route Sheets: map-lens.html?route=M-1-2, or, with Playbook
    // already open in a tab, the shell's "routeiq-open" event carrying that address
    function showFromQuery(query) {
        var m = /[?&]route=([^&]*)/.exec(query || "");
        if (!m) return;
        var route = decodeURIComponent(m[1]);
        var name = lib.findLive(route) || localPublishedName(route) ||
            Object.keys(loadDrafts()).filter(function (r) { return routeKey(r) === routeKey(route); })[0];
        if (!name) {
            messageEl.textContent = "Route " + route + " doesn't have a map yet.";
            return;
        }
        var card = document.getElementById(cardId(name));
        if (card) card.scrollIntoView({ block: "start" });
        open(name);
    }

    window.addEventListener("routeiq-open", function (e) {
        var query = String(e.detail || "").replace(/^[^?]*/, "");
        if (/[?&]import-shared=1/.test(query)) checkSharedGps();
        showFromQuery(query);
    });

    // Traces from the retired screenshot maps (map-lens.js, removed 2026-10-22): nothing opens them
    try { localStorage.removeItem("fleetMgrMapLens"); } catch (e) { /* storage blocked */ }
    window.addEventListener("storage", function (e) { if (e.key === SHEETS_KEY && !dialog.open) renderList(); });

    renderList();
    showFromQuery(location.search);
    if (/[?&]import-shared=1/.test(location.search)) checkSharedGps();
})();
