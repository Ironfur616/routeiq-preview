/* Live route maps in Map Lens (map-lens.html): a route's streets highlighted on OpenStreetMap,
   built from a Lytx GPS export instead of screenshots.

   Import: a Lytx location-history export (.xlsx or .csv: date, time, type, latitude, longitude,
   speed(mph)...) is read on the device. Its "GPS Trail" rows, one every 30 seconds, are kept
   from leaving the yard (the first "Geofence End") to getting back (the last "Geofence Start").
   The file name gives the route ("route M-1-2.xlsx"; text after "_" is the label). The export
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
   streets, and splices it into the GPS trail (see Draw Route below).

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
            say("This device's storage is full, so the map couldn't be saved. Publish it or free some space.");
            return false;
        }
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

    function saveLocalPublished(route, m) {
        var all = loadLocalPublished(), k = routeKey(route);
        Object.keys(all).forEach(function (name) { if (routeKey(name) === k) delete all[name]; });
        if (m) all[route] = m;
        try {
            localStorage.setItem(PUBLISHED_KEY, JSON.stringify(all));
            return true;
        } catch (e) {
            say("This device's storage is full, so the map couldn't be published. Free some space and try again.");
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
            order: m.order && Array.isArray(m.order.rows) ? m.order : null,
            // Maps published before pins and arrows existed get the defaults
            show: m.show ? { markers: !!m.show.markers, arrows: !!m.show.arrows } : Object.assign({}, DEFAULT_SHOW)
        };
    }

    // ["a", "b"] → { a: true, b: true }, for keys kept as a list in files
    function listToSet(list) {
        var set = {};
        (Array.isArray(list) ? list : []).forEach(function (k) { set[k] = true; });
        return set;
    }

    /* ---------- Reading a Lytx export ---------- */

    function parseCsv(text) {
        var rows = [], row = [], field = "", quoted = false;
        for (var i = 0; i < text.length; i++) {
            var ch = text[i];
            if (quoted) {
                if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
                else if (ch === '"') quoted = false;
                else field += ch;
            } else if (ch === '"') {
                quoted = true;
            } else if (ch === ",") {
                row.push(field); field = "";
            } else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && text[i + 1] === "\n") i++;
                row.push(field); rows.push(row); row = []; field = "";
            } else {
                field += ch;
            }
        }
        if (field || row.length) { row.push(field); rows.push(row); }
        return rows;
    }

    function readRows(file) {
        if (/\.csv$/i.test(file.name)) return file.text().then(parseCsv);
        if (!window.XLSX) return Promise.reject(new Error("The spreadsheet reader didn't load."));
        return file.arrayBuffer().then(function (buf) {
            var wb = XLSX.read(new Uint8Array(buf), { type: "array" });
            return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
        });
    }

    // Seconds since 1970 from Excel serial days or text dates and times. Lytx gives local clock
    // times, so a serial's day and time are read as this device's local time.
    function timeOf(date, time) {
        if (typeof date === "number") {
            var days = date + (typeof time === "number" ? time : 0);
            var utc = new Date(Math.round((days - 25569) * 86400) * 1000);
            return Math.round(new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(),
                utc.getUTCHours(), utc.getUTCMinutes(), utc.getUTCSeconds()).getTime() / 1000);
        }
        var t = Date.parse(String(date || "") + " " + String(time || ""));
        return isNaN(t) ? NaN : Math.round(t / 1000);
    }

    function lytxTrail(rows) {
        var head = (rows[0] || []).map(function (h) { return String(h).trim().toLowerCase(); });
        function col(test) {
            for (var i = 0; i < head.length; i++) if (test(head[i])) return i;
            return -1;
        }
        var cLat = col(function (h) { return h === "latitude" || h === "lat"; });
        var cLng = col(function (h) { return h === "longitude" || h === "lng" || h === "lon"; });
        if (cLat < 0 || cLng < 0) throw new Error("This file has no latitude and longitude columns. Export Location History from Lytx.");
        var cType = col(function (h) { return h === "type"; });
        var cDate = col(function (h) { return h === "date"; });
        var cTime = col(function (h) { return h === "time"; });
        var cSpeed = col(function (h) { return /^speed\b/.test(h) && h.indexOf("limit") < 0 && h.indexOf("max") < 0; });
        var cVehicle = col(function (h) { return h === "vehicle_name" || h === "vehicle"; });
        var cHeading = col(function (h) { return h === "heading"; });

        var recs = rows.slice(1).map(function (r) {
            return {
                type: cType >= 0 ? String(r[cType]).trim() : "GPS Trail",
                lat: parseFloat(r[cLat]), lng: parseFloat(r[cLng]),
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
        var trailRows = recs.slice(from, to + 1).filter(function (r) { return /gps trail/i.test(r.type); });
        if (!trailRows.length) trailRows = recs.slice(from, to + 1);
        if (trailRows.length < 2) throw new Error("This file doesn't have a GPS trail in it.");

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

    // "route M-1-2.xlsx" → M-1-2; "route M-5-1_Canton Recycle.xlsx" → M-5-1, Canton Recycle
    function nameFromFile(name) {
        var base = String(name).replace(/\.[^.]+$/, "").replace(/^route\s+/i, "").trim();
        var i = base.indexOf("_");
        return i < 0 ? { route: base, label: "" } : { route: base.slice(0, i).trim(), label: base.slice(i + 1).replace(/_/g, " ").trim() };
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
       Arrows mode sets a direction by hand (dm), which wins over the trail's (d). */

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
                if (!pick || best < pick.d) pick = { sh: sh, d: best, sign: dot > 0 ? 1 : -1 };
            }
            if (pick) {
                pick.sh.votes.push({ t: T[k], sign: pick.sign, w: W[k] });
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
                e.sh.votes.push({ t: x.t + (y.t - x.t) * (i + 1) / (path.length + 1), sign: e.sign, w: W_PATH });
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
                    pass = { start: vote.t, last: vote.t, w: 0 };
                    passes.push(pass);
                }
                pass.last = vote.t;
                pass.w += vote.w;
            });
            var main = null;
            passes.forEach(function (ps) { if (!main || ps.w > main.w) main = ps; });
            var nb = Object.assign({}, lines[sh.id]);
            if (dir) nb.d = dir; else delete nb.d;
            if (dir && main) nb.t = Math.round(main.start); else delete nb.t;
            setLine(draft, sh.id, nb);
        });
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
        var listed = draft.order && draft.order.rows.length ? orderSequence(draft, routeLines(draft)) : null;
        if (listed && listed.length) {
            var lines = routeLines(draft), a = listed[0], z = listed[listed.length - 1];
            var ga = lines[a.id].g, gz = lines[z.id].g;
            draft.start = a.dir < 0 ? ga[ga.length - 1] : ga[0];
            draft.end = z.dir < 0 ? gz[0] : gz[gz.length - 1];
            return;
        }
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
        // Route Order: a tap on the map picks the stretch there
        map.on("click", function (e) { if (orderOpen()) selectOrderAt(e.latlng); });
        // Moving the map by hand while navigating stops it following the truck
        map.on("dragstart", function () { if (nav && nav.follow) setFollow(false); });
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
            namesGroup.addLayer(L.marker(label.ll, { interactive: false, keyboard: false,
                icon: L.divIcon({ className: "mlv-name", html: span.outerHTML, iconSize: [0, 0] }) }));
        });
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
        plan.steps.forEach(function (step) {
            if ((step.turn !== "backup" && step.turn !== "uturn" && step.turn !== "pullout") || step.blue || step.manual || seen[step.at]) return;
            seen[step.at] = true;
            var turn = step.turn === "uturn";
            var m = L.marker(plan.legs[step.first].g[0], {
                keyboard: false, zIndexOffset: 800,
                title: (turn ? "Turn around on " : step.turn === "pullout" ? "Back into " : "Back up on ") + streetName(step.name) + ". Tap to change.",
                icon: L.divIcon({ className: "mlv-reverse" + (turn ? " is-turnaround" : ""),
                    html: "<span>" + (turn ? TURN_ICONS.uturn : TURN_ICONS.backup) + "</span>", iconSize: [30, 30], iconAnchor: [15, 15] })
            });
            m.on("click", function () {
                ed.undo.push(snapshot());
                ed.redo = [];
                ed.draft.turnarounds = Object.assign({}, ed.draft.turnarounds);
                if (turn) delete ed.draft.turnarounds[step.at];
                else ed.draft.turnarounds[step.at] = true;
                changed();
                say(turn ? "Back up on " + streetName(step.name) + " here." : "Turn around on " + streetName(step.name) + " here (cul-de-sac or wide street).");
            });
            arrowGroup.addLayer(m);
        });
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
        var token = ++openToken;
        setupMap();
        if (!dialog.open) {
            dialog.showModal();
            history.pushState({ mapLive: true }, "");
            pushedHistory = true;
        }
        map.invalidateSize();
        if (ed) clearLayers();
        ed = null;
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
            ed.draft.order = ed.draft.order || null;
            ensureStrokeIds(ed.draft);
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
            if ((state.draft && !state.draft.published) || options.edit) startEditing();
            else setView();
        }).catch(function (err) {
            // Never stuck on "Loading…": say what went wrong, so it can be reported
            console.error(err);
            if (token === openToken) say("This map couldn't open: " + (err && err.message ? err.message : err) + ". Close and try again, and report this message.");
        });
    }

    function setView() {
        finishLine();
        closeOrder();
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

    function startEditing() {
        ed.editing = true;
        viewTools.hidden = true;
        editTools.hidden = false;
        setMode(ed.mode);
        // The trail guides the first highlighting; once streets are highlighted it starts hidden.
        // The Trail button's choice holds for the rest of the session.
        var highlighted = Object.keys(ed.draft.blocks).length > 0 || ed.draft.strokes.length > 0;
        showTrail(ed.trailChoice != null ? ed.trailChoice : !highlighted);
        refreshStatus();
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
            closeOrder();
            say(routeDrawing() ? "Your drawing is where you left it. Tap the next corner; Finish puts it into the trail." :
                "Tap where the route starts, then each corner the truck turns at, in order. Between taps it follows the highlighted streets.");
        }
        if (mode === "trace") {
            closeOrder();
            say("Drag along the highlighted streets in the order they're driven. Lift to finish; that stretch of the order is replaced.");
        }
        if (mode === "line") say("Tap where the line starts, then each point along it. A tap near a street corner snaps to it.");
        if (mode === "arrows") say("Tap a highlighted block to change its arrow: one way, the other way, both ways, none. An amber R is where the truck backs up; tap it to make it a turnaround.");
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
            show: Object.assign({}, ed.draft.show), turnarounds: Object.assign({}, ed.draft.turnarounds),
            order: ed.draft.order ? JSON.parse(JSON.stringify(ed.draft.order)) : null,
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
        ed.draft.order = s.order ? JSON.parse(JSON.stringify(s.order)) : null;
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
        ensureStrokeIds(ed.draft);
        refreshOrder();
        syncExtras();
        ed.draft.updated = Date.now();
        delete ed.draft.published;
        clearTimeout(saveTimer);
        var route = ed.route, draft = ed.draft;
        saveTimer = setTimeout(function () { saveTimer = null; saveDraft(route, draft); }, 400);
        refreshStatus();
        syncColor();
        renderOrder();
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
            // With Route Order open the map is for picking stretches, not editing
            if (orderOpen()) return;
            if (!ed || !ed.editing || ed.mode === "move") return;
            if (e.target.closest && e.target.closest(".leaflet-control, .leaflet-marker-icon.leaflet-interactive")) return;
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
        moreEl.hidden = !show;
        moreBtn.setAttribute("aria-expanded", String(show));
    }
    moreBtn.addEventListener("click", function () { toggleMore(moreEl.hidden); });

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
            else if (what === "navigate") startNav();
            else if (what === "rename") openRename();
            else if (what === "name") { if (ed.editing) setMode("name"); }
            else if (what === "note") { if (ed.editing) setMode("note"); }
            else if (what === "order") openOrder();
            else if (what === "trace") { if (ed.editing) setMode("trace"); }
            else if (what === "route") { if (ed.editing) setMode("route"); }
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

    /* ---------- Close ---------- */

    document.getElementById("mlv-close").addEventListener("click", function () { if (dialog.open) dialog.close(); });

    dialog.addEventListener("close", function () {
        stopNav();
        openToken++;
        flushSave();
        if (ed && map) clearLayers();
        ed = null;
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

    document.getElementById("mlv-import-open").addEventListener("click", function () {
        importFor = null;
        fileInput.click();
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
        var t, names;
        readRows(file).then(function (rows) {
            t = lytxTrail(rows);
            names = nameFromFile(file.name);
            return current(importFor || names.route);
        }).then(function (state) {
            pendingImport = t;
            importRoute.value = importFor || names.route;
            importRoute.readOnly = !!importFor;
            // A route that already has a map keeps its label unless the file name gives one
            var existing = state.draft || state.lib;
            importLabel.value = names.label || (existing && existing.label) || "";
            importFileLabel = names.label;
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
    // its inbox, Route Sheets takes the route spreadsheets and opens Map Lens for a GPS export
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
                            if (!/\.(xlsx|xls|csv)$/i.test(name)) return null;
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
        importNote.textContent = existing ? "Route " + route + " already has a map. This replaces its GPS trail and keeps the highlighted streets." : "";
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
            base.show = base.show || Object.assign({}, DEFAULT_SHOW);
            if (base.endsAuto !== false) base.endsAuto = true;
            computeDirections(base);
            if (base.show.markers) autoEnds(base);
            base.updated = Date.now();
            delete base.published;
            if (!saveDraft(base.route, base)) return;
            // Streets already downloaded for this route are kept (the download is the slow part);
            // Load Streets Here fills in anywhere the new trail goes that they don't cover
            renderList();
            open(base.route, { edit: true });
        });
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
            if (b.dm != null) out.dm = b.dm;
            if (b.t != null) out.t = b.t;
            out.g = b.g;
            return "    " + JSON.stringify(out);
        });
        var strokes = d.strokes.map(function (s) {
            var out = { c: s.c };
            if (s.uid) out.uid = s.uid;
            if (s.n) out.n = s.n;
            if (s.nm) out.nm = 1;
            if (s.note) out.note = s.note;
            if (s.note && s.noteAt) out.noteAt = s.noteAt;
            if (s.d) out.d = s.d;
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
            '  "order": ' + JSON.stringify(d.order && d.order.rows.length ? d.order : null) + ",\n" +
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
            say("Nothing is highlighted yet.");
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
        if (!saveLocalPublished(ed.route, m)) return null;
        saveDraft(ed.route, null);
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

    /* ---------- Route Order ----------
       The driving order as a list the route manager controls (⋯ → Route Order). Until the list
       is changed, navigation follows the GPS trail; the first change saves the map's own order
       (draft.order), and Reset to GPS order drops it.

       draft.order = { rows: [{ items: [{ ref, dir }], back }] }: each row a stretch of one street,
       its blocks (or drawn lines) in driving order. ref is a block's id, or "u:<uid>" for a drawn
       line (stroke indexes shift when lines are erased; uids don't). dir 1 drives along the line's
       points, -1 against. back: the row is backed down. In this order a reversal is a turnaround,
       unless that row is Backing; leaving a backing row forward is "Pull forward…".

       Trace a Section (⋯): drag along the highlighted streets in the order they're driven; those
       stretches move to where the first of them was in the order, the way they were traced. */

    function newUid() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }

    // Every drawn line gets a lasting id (a split line's second piece gets a new one)
    function ensureStrokeIds(draft) {
        var seen = {};
        (draft.strokes || []).forEach(function (s, i) {
            if (!s.uid || seen[s.uid]) draft.strokes[i] = Object.assign({}, s, { uid: newUid() });
            seen[draft.strokes[i].uid] = true;
        });
    }

    function refOf(draft, id) {
        return id.indexOf("s:") === 0 ? "u:" + draft.strokes[+id.slice(2)].uid : id;
    }

    // A ref's line id now ("s:<index>" for a drawn line), or null when it's gone
    function resolveRef(draft, ref) {
        if (ref.indexOf("u:") === 0) {
            var uid = ref.slice(2);
            for (var i = 0; i < draft.strokes.length; i++) if (draft.strokes[i].uid === uid) return draft.strokes[i].g.length > 1 ? "s:" + i : null;
            return null;
        }
        return draft.blocks[ref] ? ref : null;
    }

    // The list as legs to drive, or null when the map follows its trail
    function orderSequence(draft, lines) {
        var rows = draft.order && draft.order.rows;
        if (!rows || !rows.length) return null;
        var out = [];
        rows.forEach(function (row, r) {
            row.items.forEach(function (it) {
                var id = resolveRef(draft, it.ref);
                if (!id || !lines[id] || !passable(lines[id])) return;
                out.push({ id: id, dir: it.dir < 0 ? -1 : 1, back: !!row.back, row: r });
            });
        });
        return out;
    }

    // Items (in driving order) into rows: a row runs while the street, backing and joining stay the
    // same and the truck doesn't reverse
    function rowsFromItems(draft, items) {
        var lines = routeLines(draft), rows = [], row = null, prevEnd = null, prevName = null, prevId = null;
        items.forEach(function (it) {
            var id = resolveRef(draft, it.ref);
            if (!id) return;
            var g = lines[id].g, start = it.dir < 0 ? g[g.length - 1] : g[0], end = it.dir < 0 ? g[0] : g[g.length - 1];
            var name = lines[id].n || "";
            var joins = prevEnd && nodeKey(prevEnd) === nodeKey(start);
            if (!row || !joins || name !== prevName || !!it.back !== row.back || id === prevId) {
                row = { items: [], back: !!it.back };
                rows.push(row);
            }
            row.items.push({ ref: it.ref, dir: it.dir < 0 ? -1 : 1 });
            prevEnd = end;
            prevName = name;
            prevId = id;
        });
        return rows;
    }

    // The trail's order as rows (blue streets start out Backing)
    function orderFromGps(draft) {
        var plan = buildPlan(draft, true);
        if (!plan) return { rows: [] };
        var lines = routeLines(draft);
        return { rows: rowsFromItems(draft, plan.legs.map(function (leg) {
            var g = lines[leg.id].g;
            return { ref: refOf(draft, leg.id), dir: nodeKey(leg.g[0]) === nodeKey(g[0]) ? 1 : -1, back: leg.c === "b" };
        })) };
    }

    // Rows to a flat list, each item with its row's backing
    function flatItems(order) {
        var out = [];
        order.rows.forEach(function (row) {
            row.items.forEach(function (it) { out.push({ ref: it.ref, dir: it.dir, back: row.back }); });
        });
        return out;
    }

    // Changes the order (a copy of the current one, or the trail's when there's none yet)
    function editOrder(fn, message) {
        ed.undo.push(snapshot());
        ed.redo = [];
        var order = ed.draft.order ? JSON.parse(JSON.stringify(ed.draft.order)) : orderFromGps(ed.draft);
        fn(order);
        ed.draft.order = order;
        changed();
        if (message) say(message);
    }

    /* ---- The panel and the map ----
       Map-first: while Route Order is open every stretch is drawn on the map with its number
       (START and END marked), backing ones in amber, and the map pans and zooms freely. Tap a
       stretch on the map, or a row in the list, to select it; the bar at the top of the panel
       says which stretch it is (cross street to cross street) and holds the actions. */

    var orderPanel = document.getElementById("mlv-order");
    var orderList = document.getElementById("mlv-order-list");
    var orderLoose = document.getElementById("mlv-order-loose");
    var orderLooseList = document.getElementById("mlv-order-loose-list");
    var orderNote = document.getElementById("mlv-order-note");
    var orderReset = document.getElementById("mlv-order-reset");
    var orderSelBox = document.getElementById("mlv-order-sel");
    var orderSelTitle = document.getElementById("mlv-order-sel-title");
    var orderSelWhere = document.getElementById("mlv-order-sel-where");
    var orderBackBtn = document.getElementById("mlv-order-backing");
    var orderMoveTo = document.getElementById("mlv-order-moveto");
    var orderFlash = null, orderLayer = null;
    var orderSel = null; // the selected row's index

    function orderOpen() {
        return !!(ed && orderPanel && !orderPanel.hidden);
    }

    function compass(deg) {
        return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(((deg % 360) + 360) % 360 / 45) % 8];
    }

    function currentOrder() {
        return ed.draft.order && ed.draft.order.rows.length ? ed.draft.order : orderFromGps(ed.draft);
    }

    function rowGeometry(row) {
        var lines = routeLines(ed.draft), pts = [];
        row.items.forEach(function (it) {
            var id = resolveRef(ed.draft, it.ref);
            if (!id) return;
            var g = lines[id].g.slice();
            if (it.dir < 0) g.reverse();
            pts = pts.concat(g);
        });
        return pts;
    }

    // The point halfway along a line, for its number badge
    function halfway(pts) {
        var xy = localXY(pts[0][0]), G = pts.map(xy), cum = lengths(G), half = cum[cum.length - 1] / 2, j = 1;
        while (j < G.length - 1 && cum[j] < half) j++;
        var f = (half - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
        return [pts[j - 1][0] + f * (pts[j][0] - pts[j - 1][0]), pts[j - 1][1] + f * (pts[j][1] - pts[j - 1][1])];
    }

    // The other street at a corner (highlighted or on the map), for "Glenn St → Spring St"
    // "dead end" when no other street meets it there; "" when the corner isn't known
    function crossStreet(pt, name) {
        var key = nodeKey(pt), lines = routeLines(ed.draft), found = "", meets = 0;
        Object.keys(lines).map(function (id) { return lines[id]; }).concat(ed.blocks || []).forEach(function (b) {
            if (nodeKey(b.g[0]) !== key && nodeKey(b.g[b.g.length - 1]) !== key) return;
            meets++;
            if (!found && b.n && b.n !== name) found = b.n;
        });
        // Only the stretch itself (and its own copy among the map's streets) ends here
        return found || (ed.blocks && meets <= 2 ? "dead end" : "");
    }

    function rowInfo(row) {
        var lines = routeLines(ed.draft), first = resolveRef(ed.draft, row.items[0].ref);
        var name = first ? lines[first].n || "" : "";
        var pts = rowGeometry(row);
        if (pts.length < 2) return null;
        var xy = localXY(pts[0][0]), A = xy(pts[0]), Z = xy(pts[pts.length - 1]);
        var from = crossStreet(pts[0], name), to = crossStreet(pts[pts.length - 1], name);
        return { name: streetName(name), pts: pts, where: (from || "…") + " → " + (to || "…"),
            heading: compass(Math.atan2(Z[0] - A[0], Z[1] - A[1]) * 180 / Math.PI), blocks: row.items.length };
    }

    function badge(text, cls) {
        return L.divIcon({ className: "mlv-order-badge " + (cls || ""), html: "<span>" + text + "</span>", iconSize: [0, 0] });
    }

    function drawOrderOnMap(order, infos) {
        if (orderLayer) { map.removeLayer(orderLayer); orderLayer = null; }
        if (orderFlash) { map.removeLayer(orderFlash); orderFlash = null; }
        if (!orderOpen()) return;
        orderLayer = L.layerGroup().addTo(map);
        var last = order.rows.length - 1;
        order.rows.forEach(function (row, r) {
            var info = infos[r];
            if (!info) return;
            orderLayer.addLayer(L.polyline(info.pts, { color: row.back ? "#b45309" : "#043960", weight: 4, opacity: 0.75, interactive: false }));
            var label = r === 0 ? "START · 1" : r === last ? "END · " + (r + 1) : String(r + 1);
            var cls = (r === 0 ? "is-start" : r === last ? "is-end" : "") + (row.back ? " is-back" : "") + (r === orderSel ? " is-selected" : "");
            orderLayer.addLayer(L.marker(r === 0 ? info.pts[0] : r === last ? info.pts[info.pts.length - 1] : halfway(info.pts),
                { icon: badge(label, cls), interactive: false, keyboard: false, zIndexOffset: r === orderSel ? 1000 : r === 0 || r === last ? 900 : 0 }));
        });
        var sel = orderSel != null && infos[orderSel];
        if (sel) {
            orderFlash = L.layerGroup([
                L.polyline(sel.pts, { color: "#FFFFFF", weight: 14, opacity: 1, interactive: false }),
                L.polyline(sel.pts, { color: order.rows[orderSel].back ? "#b45309" : "#1E90FF", weight: 8, opacity: 1, interactive: false })
            ]).addTo(map);
        }
    }

    function selectRow(r, pan) {
        orderSel = r;
        renderOrder();
        var info = r != null && rowInfo(currentOrder().rows[r]);
        if (pan && info) {
            var b = L.latLngBounds(info.pts);
            if (!map.getBounds().contains(b)) map.fitBounds(b, { padding: [60, 60], maxZoom: 18 });
        }
        var li = r != null && orderList.children[r];
        if (li && li.scrollIntoView) li.scrollIntoView({ block: "nearest" });
    }

    // A tap on the map selects the stretch there; tapping again where stretches overlap (one driven
    // twice) steps through them
    function selectOrderAt(latlng) {
        var order = currentOrder(), cp = map.latLngToContainerPoint(latlng), hits = [];
        order.rows.forEach(function (row, r) {
            var pts = rowGeometry(row);
            for (var i = 1; i < pts.length; i++) {
                var a = map.latLngToContainerPoint(pts[i - 1]), b = map.latLngToContainerPoint(pts[i]);
                if (distToSegment(cp.x, cp.y, a.x, a.y, b.x, b.y) <= HIT_PX) { hits.push(r); return; }
            }
        });
        if (!hits.length) return;
        var at = hits.indexOf(orderSel);
        selectRow(at >= 0 ? hits[(at + 1) % hits.length] : hits[0], false);
    }

    function renderOrder() {
        if (!orderOpen()) return;
        var manual = !!(ed.draft.order && ed.draft.order.rows.length);
        var order = currentOrder();
        var lines = routeLines(ed.draft), last = order.rows.length - 1;
        if (orderSel != null && orderSel > last) orderSel = last >= 0 ? last : null;
        var infos = order.rows.map(rowInfo);
        orderNote.textContent = manual ? "Your order. Navigation drives it as listed." :
            "Following the GPS trail. Any change here makes it your own order.";
        orderReset.hidden = !manual;
        orderUndo.disabled = !ed.undo.length;

        // The selected stretch and what can be done with it
        var sel = orderSel != null && infos[orderSel];
        orderSelBox.hidden = !sel;
        if (sel) {
            var row = order.rows[orderSel];
            orderSelTitle.textContent = (orderSel === 0 ? "START · " : orderSel === last ? "END · " : "") +
                (orderSel + 1) + " of " + order.rows.length + " · " + sel.name;
            orderSelWhere.textContent = sel.where + " · heading " + sel.heading + (sel.blocks > 1 ? " · " + sel.blocks + " blocks" : "") +
                (row.back ? " · backed down" : "");
            orderBackBtn.textContent = "Back up: " + (row.back ? "On" : "Off");
            orderBackBtn.classList.toggle("is-on", !!row.back);
            orderBackBtn.setAttribute("aria-pressed", String(!!row.back));
            orderMoveTo.max = order.rows.length;
            orderMoveTo.placeholder = String(orderSel + 1);
        }

        orderList.textContent = "";
        order.rows.forEach(function (row, r) {
            var info = infos[r];
            var li = el("li", "mlv-order-row" + (row.back ? " is-back" : "") + (r === orderSel ? " is-selected" : ""));
            var body = el("button", "mlv-order-body");
            body.type = "button";
            var top = el("span", "mlv-order-name");
            top.appendChild(el("span", "mlv-order-num", String(r + 1)));
            if (r === 0) top.appendChild(el("span", "mlv-order-tag is-start", "START"));
            if (r === last) top.appendChild(el("span", "mlv-order-tag is-end", "END"));
            top.appendChild(document.createTextNode(info ? info.name : "(missing)"));
            body.appendChild(top);
            if (info) body.appendChild(el("span", "mlv-order-meta", info.where + (row.back ? " · backed down" : "")));
            body.addEventListener("click", function () { selectRow(r, true); });
            li.appendChild(body);
            orderList.appendChild(li);
        });

        // Highlighted streets the order doesn't drive
        var used = {};
        order.rows.forEach(function (row) { row.items.forEach(function (it) { var id = resolveRef(ed.draft, it.ref); if (id) used[id] = true; }); });
        var loose = Object.keys(lines).filter(function (id) { return !used[id] && passable(lines[id]); });
        orderLoose.hidden = !loose.length;
        orderLooseList.textContent = "";
        loose.forEach(function (id) {
            var li = el("li", "mlv-order-row is-loose");
            var body = el("button", "mlv-order-body");
            body.type = "button";
            var info = rowInfo({ items: [{ ref: refOf(ed.draft, id), dir: 1 }], back: false });
            body.appendChild(el("span", "mlv-order-name", streetName(lines[id].n)));
            body.appendChild(el("span", "mlv-order-meta", (info ? info.where + " · " : "") +
                (lines[id].c === "g" ? "No collection area" : lines[id].c === "b" ? "Back up" : "Not driven in the order")));
            body.addEventListener("click", function () {
                if (!info) return;
                if (orderFlash) map.removeLayer(orderFlash);
                orderFlash = L.layerGroup([L.polyline(info.pts, { color: "#FFFFFF", weight: 14, interactive: false }),
                    L.polyline(info.pts, { color: "#16a34a", weight: 8, interactive: false })]).addTo(map);
                map.fitBounds(L.latLngBounds(info.pts), { padding: [60, 60], maxZoom: 18 });
            });
            li.appendChild(body);
            var add = el("button", "mlv-order-act", "Add");
            add.type = "button";
            add.addEventListener("click", function () {
                editOrder(function (o) { o.rows.push({ back: lines[id].c === "b", items: [{ ref: refOf(ed.draft, id), dir: 1 }] }); },
                    streetName(lines[id].n) + " added as the last stretch. Use Move earlier or Move to # to put it in place.");
                selectRow(currentOrder().rows.length - 1, true);
            });
            li.appendChild(add);
            orderLooseList.appendChild(li);
        });

        drawOrderOnMap(order, infos);
    }

    // The actions on the selected stretch
    function onSelected(fn, message) {
        if (orderSel == null) return;
        var r = orderSel;
        editOrder(function (o) { fn(o, r); }, message);
    }

    function moveSelected(to) {
        var n = currentOrder().rows.length;
        to = Math.max(0, Math.min(n - 1, to));
        if (orderSel == null || to === orderSel) return;
        var from = orderSel;
        editOrder(function (o) { o.rows.splice(to, 0, o.rows.splice(from, 1)[0]); }, "Moved to " + (to + 1) + ".");
        selectRow(to, true);
    }

    document.getElementById("mlv-order-prev").addEventListener("click", function () {
        if (orderSel != null && orderSel > 0) selectRow(orderSel - 1, true);
    });
    document.getElementById("mlv-order-next").addEventListener("click", function () {
        var n = currentOrder().rows.length;
        selectRow(orderSel == null ? 0 : Math.min(n - 1, orderSel + 1), true);
    });
    document.getElementById("mlv-order-earlier").addEventListener("click", function () { if (orderSel != null) moveSelected(orderSel - 1); });
    document.getElementById("mlv-order-later").addEventListener("click", function () { if (orderSel != null) moveSelected(orderSel + 1); });
    document.getElementById("mlv-order-moveto-go").addEventListener("click", function () {
        var n = parseInt(orderMoveTo.value, 10);
        orderMoveTo.value = "";
        if (n >= 1) moveSelected(n - 1);
    });
    document.getElementById("mlv-order-reverse").addEventListener("click", function () {
        onSelected(function (o, r) {
            o.rows[r].items = o.rows[r].items.reverse().map(function (it) { return { ref: it.ref, dir: -it.dir }; });
        }, "Reversed: it's driven the other way now.");
    });
    document.getElementById("mlv-order-again").addEventListener("click", function () {
        var r = orderSel;
        onSelected(function (o, r2) {
            o.rows.splice(r2 + 1, 0, { back: false, items: o.rows[r2].items.slice().reverse().map(function (it) { return { ref: it.ref, dir: -it.dir }; }) });
        }, "Added: driven again the other way, right after. That's a turnaround unless you turn Back up on.");
        if (r != null) selectRow(r + 1, false);
    });
    orderBackBtn.addEventListener("click", function () {
        onSelected(function (o, r) { o.rows[r].back = !o.rows[r].back; }, "");
    });
    document.getElementById("mlv-order-remove").addEventListener("click", function () {
        onSelected(function (o, r) { o.rows.splice(r, 1); }, "Taken out. It's listed under Not in the order, with Add.");
    });

    function openOrder() {
        if (!ed || !ed.editing) return;
        orderSel = null;
        orderPanel.hidden = false;
        // The map shrinks to the space above the panel, so no stretch is hidden behind it
        mapEl.parentNode.classList.add("has-order");
        // The editing tools step aside while ordering (Done brings them back)
        editTools.hidden = true;
        moreEl.hidden = true;
        // The map moves freely while picking stretches
        map.dragging.enable();
        mapEl.classList.remove("is-drawing");
        renderOrder();
        requestAnimationFrame(function () { map.invalidateSize(); });
        say("Tap a stretch on the map, or a row in the list, to select it.");
    }

    function closeOrder() {
        if (!orderPanel || orderPanel.hidden) return;
        orderPanel.hidden = true;
        mapEl.parentNode.classList.remove("has-order");
        if (ed && ed.editing) editTools.hidden = false;
        orderSel = null;
        if (orderFlash) { map.removeLayer(orderFlash); orderFlash = null; }
        if (orderLayer) { map.removeLayer(orderLayer); orderLayer = null; }
        if (ed && ed.editing) setMode(ed.mode);
        requestAnimationFrame(function () { map.invalidateSize(); });
    }

    document.getElementById("mlv-order-close").addEventListener("click", closeOrder);
    // The toolbar is hidden while ordering, so the panel has its own Undo
    var orderUndo = document.getElementById("mlv-order-undo");
    orderUndo.addEventListener("click", function () { if (ed) undoRedo(ed.undo, ed.redo); });
    orderReset.addEventListener("click", function () {
        if (!ed || !ed.draft.order) return;
        ed.undo.push(snapshot());
        ed.redo = [];
        ed.draft.order = null;
        changed();
        say("Back to the GPS trail's order. Undo restores your order.");
    });

    /* ---- Trace a Section ---- */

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
        // Corners brushed in passing (a sliver of a cross street) don't count
        var items = t.items.filter(function (it, i) {
            var span = Math.abs(it.to - it.from);
            return t.items.length === 1 || span >= Math.min(15, it.len * 0.4);
        });
        if (!items.length) { say("Nothing traced. Drag along the highlighted streets in the order they're driven."); return; }
        var traced = items.map(function (it) {
            var line = routeLines(ed.draft)[it.id];
            return { ref: refOf(ed.draft, it.id), dir: it.to >= it.from ? 1 : -1, back: line.c === "b" };
        });
        editOrder(function (o) {
            var flat = flatItems(o), refs = {};
            traced.forEach(function (it) { refs[it.ref] = true; });
            // The traced stretches go where the first of them was; elsewhere they're taken out
            var at = -1, kept = [];
            flat.forEach(function (it) {
                if (refs[it.ref]) { if (at < 0) at = kept.length; return; }
                kept.push(it);
            });
            if (at < 0) at = kept.length;
            o.rows = rowsFromItems(ed.draft, kept.slice(0, at).concat(traced, kept.slice(at)));
        });
        openOrder();
        say("Traced " + traced.length + " stretch" + (traced.length === 1 ? "" : "es") + " into the order. Check them on the map.");
    }

    /* ---------- Draw Route ----------
       The route manager draws the route the way it's really driven, and it goes into the GPS
       trail in place of what the truck recorded (a detour day, a missed street). The first tap is
       the start; each tap after is the next corner, and between taps the line follows the
       highlighted streets by itself (a straight line where they don't connect). Tapping back the
       way it came is a reversal (a back-up unless marked a turnaround). Undo point takes back a
       tap; the drawing is kept with the draft, so it can be finished later. Finish splices it into
       the trail: from the trail point nearest its start to the one nearest its end (after it),
       the trail is replaced by the drawing, sampled every few meters at collection speed; the
       rest is kept. A whole-route drawing replaces the whole trail. Finishing drops a Route Order
       list, so navigation follows the trail again. */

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
        var path = routePath(rd), trail = ed.draft.trail || [];
        var xy = localXY(path[0][0]);
        function nearestIndex(pt, from) {
            var P = xy(pt), best = -1, bestD = SPLICE_NEAR_M;
            for (var i = from; i < trail.length; i++) {
                var Q = xy(trail[i]), d = Math.hypot(P[0] - Q[0], P[1] - Q[1]);
                if (d < bestD) { bestD = d; best = i; }
            }
            return best;
        }
        // Where the drawing's start and end are on the trail, in either order (a drawing can run
        // against the way the truck went that day); what's between them is replaced
        var iS = trail.length ? nearestIndex(path[0], 0) : -1;
        var iE = trail.length ? nearestIndex(path[path.length - 1], 0) : -1;
        var next, how;
        if (iS < 0 && iE < 0) {
            // Nowhere near the recorded trail (or there's none): the drawing is the trail
            next = routeAsTrail(path, 0, null);
            how = trail.length ? "Your drawing is nowhere near the recorded trail, so it is now this map's whole trail."
                : "Your drawn route is now this map's trail.";
        } else if (iS < 0 || iE < 0) {
            // Only one end is on the trail (the other runs onto streets the truck didn't drive):
            // the drawing goes in there and nothing is taken out
            var at = iS >= 0 ? iS : iE, t = trail[at][3];
            var put = routeAsTrail(path, t, t + 1);
            next = trail.slice(0, at).concat(put, trail.slice(at));
            how = "Only one end of your drawing is on the trail, so it was added there and nothing was replaced.";
        } else {
            var iA = Math.min(iS, iE), iB = Math.max(iS, iE);
            var drawn = routeAsTrail(path, trail[iA][3], trail[iB][3]);
            next = trail.slice(0, iA).concat(drawn, trail.slice(iB + 1));
            how = iA === 0 && iB === trail.length - 1 ? "Your drawing replaced the whole trail."
                : "Your drawing replaced the part of the trail between its start and end; the rest is kept.";
        }
        ed.undo.push(snapshot());
        ed.redo = [];
        ed.draft.trail = next;
        ed.draft.routeDraw = null;
        // The trail decides the order again
        ed.draft.order = null;
        if (ed.draft.endsAuto !== false) ed.draft.endsAuto = true;
        setMode("blocks");
        drawTrail();
        showTrail(true);
        ed.trailChoice = true;
        changed();
        say(how + " Undo puts the old trail back. Publish to keep it.");
    }

    document.getElementById("mlv-route-undo").addEventListener("click", function () { if (ed) undoRoutePoint(); });
    document.getElementById("mlv-route-finish").addEventListener("click", function () { if (ed) finishRoute(); });
    document.getElementById("mlv-route-cancel").addEventListener("click", function () {
        if (!ed) return;
        saveRouteDrawing(null);
        setMode("blocks");
        say("Drawing thrown away. The trail is unchanged.");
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
    var ON_ROUTE_M = 35, OFF_ROUTE_M = 70, OFF_ROUTE_S = 12;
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

    var TURN_ICONS = { straight: "↑", slightLeft: "↖", slightRight: "↗", left: "←", right: "→", uturn: "↶", backup: "R", backin: "R", pullout: "↑", pullturn: "↑", goto: "➜", end: "⚑", none: "•" };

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
            case "backup": return step.sameStreet ? "Back up on " + name : "Back up onto " + name;
            case "backin": return "Back into " + name;
            case "pullout": return "Pull forward out of " + name;
            case "pullturn":
                if (step.sameStreet) return "Pull forward on " + name;
                if (/left|right/i.test(step.pull || "")) return "Pull forward, then " + (/slight/.test(step.pull) ? "bear " : "turn ") +
                    (/Left|left/.test(step.pull) ? "left" : "right") + " onto " + name;
                return "Pull forward onto " + name;
            default: return name;
        }
    }

    // The driving order: legs (one block each, turned the way it was driven) and steps (runs of legs)
    // The driving order: the Route Order list when the map has one (useGps forces the trail's)
    function buildPlan(draft, useGps) {
        var lines = routeLines(draft);
        // [{ id, dir, back, row }] from the list, or null to order by the trail
        var manual = useGps ? null : orderSequence(draft, lines);
        var ids = manual ? [] : Object.keys(lines).filter(function (id) {
            var b = lines[id];
            return b.t != null && directionOf(b) && passable(b);
        }).sort(function (a, b) { return lines[a].t - lines[b].t; });
        if (manual ? !manual.length : !ids.length) return null;
        var xy = localXY(lines[manual ? manual[0].id : ids[0]].g[0][0]);

        // Every highlighted block as a two-way street between its end points, to drive between
        // blocks that don't touch along route streets (not just the ordered ones)
        var adj = {};
        Object.keys(lines).forEach(function (id) {
            if (!passable(lines[id])) return;
            var g = lines[id].g, a = nodeKey(g[0]), z = nodeKey(g[g.length - 1]);
            var len = lengths(g.map(xy));
            var sh = { id: id, len: len[len.length - 1] };
            (adj[a] = adj[a] || []).push({ to: z, sh: sh, sign: 1 });
            (adj[z] = adj[z] || []).push({ to: a, sh: sh, sign: -1 });
        });

        var legs = [], prevEnd = null, prevEndLL = null;
        function addLeg(id, g, via, back, row) {
            var G = g.map(xy), cum = lengths(G);
            legs.push({ id: id, n: lines[id].n || "", c: lines[id].c, note: lines[id].note || "", g: g, G: G, cum: cum, len: cum[cum.length - 1], via: !!via,
                back: !!back, row: row == null ? null : row });
            prevEnd = G[G.length - 1];
            prevEndLL = g[g.length - 1];
        }
        // A dead end: nothing else passable on the route meets that end, and it really ends there
        // (a drawn line, the street data says so, or it meets a red "Not passable" street)
        var redEnds = {};
        Object.keys(lines).forEach(function (id) {
            var g = lines[id].g;
            if (!passable(lines[id])) redEnds[nodeKey(g[0])] = redEnds[nodeKey(g[g.length - 1])] = true;
        });
        function deadEnd(pt) {
            var key = nodeKey(pt), here = adj[key] || [];
            if (here.length !== 1) return false;
            var id = here[0].sh.id, line = lines[id], g = line.g;
            if (id.indexOf("s:") === 0 || redEnds[key]) return true;
            return !!(line.de && (((line.de & 1) && nodeKey(g[0]) === key) || ((line.de & 2) && nodeKey(g[g.length - 1]) === key)));
        }
        // Not touching where the last leg ended: go there along highlighted streets when there's a short way
        function goTo(g) {
            if (!prevEndLL || nodeKey(prevEndLL) === nodeKey(g[0])) return;
            var path = shortestPath(adj, nodeKey(prevEndLL), nodeKey(g[0]), VIA_MAX_M);
            if (path) path.forEach(function (e) {
                var vg = lines[e.sh.id].g.slice();
                if (e.sign < 0) vg.reverse();
                addLeg(e.sh.id, vg, true);
            });
        }
        // The list: each stretch the way it's set, backing where the row says
        if (manual) manual.forEach(function (m) {
            var g = lines[m.id].g.slice();
            if (m.dir < 0) g.reverse();
            goTo(g);
            addLeg(m.id, g, false, m.back, m.row);
        });
        ids.forEach(function (id) {
            var b = lines[id], g = b.g.slice(), dir = directionOf(b);
            if (dir === -1) g.reverse();
            // Driven both ways: start from whichever end is nearer where the last block ended
            else if (dir === 2 && prevEnd) {
                var s = xy(g[0]), e = xy(g[g.length - 1]);
                if (Math.hypot(e[0] - prevEnd[0], e[1] - prevEnd[1]) < Math.hypot(s[0] - prevEnd[0], s[1] - prevEnd[1])) g.reverse();
            }
            goTo(g);
            addLeg(id, g, false);
            // Driven both ways into a dead end: in, then back out the same way
            if (dir === 2 && deadEnd(g[g.length - 1]) && !deadEnd(g[0])) addLeg(id, g.slice().reverse(), true);
        });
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
            if (manual) {
                var reversal = turn === "uturn", mturn = turn, pull = null;
                if (leg.back && !prev.back) mturn = "backup";
                else if (!leg.back && prev.back) {
                    // Backing, the truck faces opposite the way it moved; pulling out turns from there
                    mturn = "pullturn";
                    pull = turnBetween(bearingOf(prev.G, true) + 180, bearingOf(leg.G, false));
                }
                if (same && gap < 60 && !reversal && leg.back === prev.back && (leg.n || /straight|slight/.test(turn))) {
                    leg.step = steps.length - 1;
                    return;
                }
                var mside = null;
                if (gap >= 60) {
                    var mtoward = turnBetween(bearingOf(prev.G, true), Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI);
                    mside = mtoward === "straight" ? "ahead" : mtoward === "uturn" ? "behind you"
                        : /Left|left/.test(mtoward) ? "on the left" : "on the right";
                }
                steps.push({ first: i, name: leg.n, turn: gap >= 60 ? "goto" : mturn, sameStreet: same, side: mside,
                    at: nodeKey(leg.g[0]), pull: pull, manual: true });
                last.next = steps.length - 1;
                return;
            }
            var into = backsIn(i);
            // Blue: backing up starts where blue starts, and reversing out of it is pulling forward
            var blueIn = leg.c === "b" && prev.c !== "b";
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
            var at = nodeKey(leg.g[0]);
            if (gap < 60 && turn === "uturn" && !(draft.turnarounds || {})[at]) turn = backsIn(i - 1) ? "pullout" : "backup";
            if (into) turn = "backin";
            else if (gap < 60 && blueOut) turn = "pullout";
            else if (gap < 60 && blueIn) turn = "backup";
            steps.push({ first: i, name: leg.n, turn: gap >= 60 ? "goto" : turn, sameStreet: same, side: side, at: at, blue: blueIn || blueOut });
            last.next = steps.length - 1;
        });
        return { legs: legs, steps: steps, xy: xy, manual: !!manual };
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
        if (heading == null) heading = nav.heading;
        if (!nav.lastP || Math.hypot(p[0] - nav.lastP[0], p[1] - nav.lastP[1]) > 8) nav.lastP = p;
        nav.heading = heading;
        showMe(ll, Math.min(c.accuracy || 20, 200), heading);
        if (nav.follow) map.setView(ll, Math.max(map.getZoom(), 17), { animate: true });
        update(p, c.accuracy || 20, pos.timestamp || Date.now());
    }

    function update(p, accuracy, now) {
        if (!nav.plan) {
            setBanner(TURN_ICONS.none, "Showing where you are", "Turn-by-turn needs this map's driving order: Replace GPS Trail, then publish again.");
            return;
        }
        var legs = nav.plan.legs, steps = nav.plan.steps, near = Math.max(ON_ROUTE_M, Math.min(accuracy, 60));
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
            if (!nav.offSince) nav.offSince = now;
            if (!nav.started) {
                var routeStreet = nearestRouteStreet(p);
                var where = routeStreet ? streetName(routeStreet.n) + ", " + distText(routeStreet.d) : "";
                setBanner(TURN_ICONS.goto, "Head to the route", where ? "Nearest route street: " + where : "");
            } else if (now - nav.offSince > OFF_ROUTE_S * 1000) {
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
        var icon = next.turn === "pullturn" ? TURN_ICONS[next.pull] || TURN_ICONS.straight : TURN_ICONS[next.turn] || TURN_ICONS.straight;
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
        if (map && dialog.open) requestAnimationFrame(function () { map.invalidateSize(); });
    });
    mapEl.addEventListener("pointerdown", function () {
        if (nav && !topDocument().fullscreenElement) navFullscreen(true);
    });

    function setFollow(on) {
        if (!nav) return;
        nav.follow = on;
        navFollowBtn.setAttribute("aria-pressed", String(on));
        if (on && nav.me) map.setView(nav.me.getLatLng(), Math.max(map.getZoom(), 17));
    }

    function startNav() {
        if (!ed || nav) return;
        if (!navigator.geolocation) {
            say("This device can't share its location.");
            return;
        }
        finishLine();
        closeOrder();
        flushSave();
        if (routeLayer) { map.removeLayer(routeLayer); routeLayer = null; }
        routeBar.hidden = true;
        nav = {
            wasEditing: ed.editing, plan: buildPlan(ed.draft), idx: 0, follow: true,
            xy: null, me: null, ring: null, watch: null, wake: null, said: null, started: false
        };
        nav.xy = nav.plan ? nav.plan.xy : localXY(map.getCenter().lat);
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
            bx = Math.max(4, Math.min(SHEET_W - w - 4, c[0] - w / 2));
            by = Math.max(4, Math.min(SHEET_H - h - 4, c[1] - h / 2));
        } else {
            var below = y - stem - h < 4;
            bx = Math.max(4, Math.min(SHEET_W - w - 4, x - w / 2));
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

    function renderSheet(src, z, ox, oy) {
        var crs = L.CRS.EPSG3857;
        var canvas = document.createElement("canvas");
        canvas.width = SHEET_W;
        canvas.height = SHEET_H;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#f2efe9";
        ctx.fillRect(0, 0, SHEET_W, SHEET_H);
        function at(p) {
            var q = crs.latLngToPoint(L.latLng(p[0], p[1]), z);
            return [q.x - ox, q.y - oy];
        }
        var n = Math.pow(2, z), loads = [];
        for (var tx = Math.floor(ox / 256); tx <= Math.floor((ox + SHEET_W - 1) / 256); tx++) {
            for (var ty = Math.floor(oy / 256); ty <= Math.floor((oy + SHEET_H - 1) / 256); ty++) {
                if (ty < 0 || ty >= n) continue;
                (function (tx, ty) {
                    loads.push(tileImage(z, ((tx % n) + n) % n, ty).then(function (img) {
                        if (img) ctx.drawImage(img, tx * 256 - ox, ty * 256 - oy);
                    }));
                })(tx, ty);
            }
        }
        return Promise.all(loads).then(function () {
            // The highlighter, as on screen: opaque on its own layer, multiplied at partial strength
            var ink = document.createElement("canvas");
            ink.width = SHEET_W;
            ink.height = SHEET_H;
            var ictx = ink.getContext("2d");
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
            ctx.drawImage(ink, 0, 0);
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
            nameLabels(src).forEach(function (label) {
                var q = at(label.ll);
                if (q[0] < -100 || q[1] < -100 || q[0] > SHEET_W + 100 || q[1] > SHEET_H + 100) return;
                ctx.save();
                ctx.translate(q[0], q[1]);
                ctx.rotate(label.deg * Math.PI / 180);
                ctx.font = "bold 13px Helvetica, Arial, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.lineWidth = 4;
                ctx.strokeStyle = "#ffffff";
                ctx.strokeText(label.text, 0, 0);
                ctx.fillStyle = "#1a1a1a";
                ctx.fillText(label.text, 0, 0);
                ctx.restore();
            });
            if (show.markers) {
                if (src.start) drawPin(ctx, at(src.start)[0], at(src.start)[1], "Start", END_COLORS.start);
                if (src.end) drawPin(ctx, at(src.end)[0], at(src.end)[1], "End", END_COLORS.end);
            }
            var data = canvas.toDataURL("image/jpeg", 0.92);
            canvas.width = 0;
            return data;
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

    function buildPrint(src, images, logo) {
        var NAVY = [4, 57, 96], GREEN = [4, 102, 53], GRAY = [110, 118, 126], INK = [26, 26, 26];
        var PAGE_W = 1224, PAGE_H = 792, M = 18, CONTENT_W = PAGE_W - M * 2, LOGO = 40;
        var MAP_W = SHEET_W * 0.75, MAP_H = SHEET_H * 0.75; // 96 dpi → points
        var doc = new window.jspdf.jsPDF({ unit: "pt", format: "tabloid", orientation: "landscape" });
        function color(fn, c) { doc[fn](c[0], c[1], c[2]); }
        var legend = legendItems(src);
        var printed = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

        images.forEach(function (image, i) {
            if (i > 0) doc.addPage("tabloid", "landscape");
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

            doc.addImage(image, "JPEG", M + (CONTENT_W - MAP_W) / 2, y, MAP_W, MAP_H);
            color("setDrawColor", [200, 206, 212]);
            doc.setLineWidth(0.5);
            doc.rect(M + (CONTENT_W - MAP_W) / 2, y, MAP_W, MAP_H, "S");
            y += MAP_H + 9;

            var x = M;
            doc.setFontSize(10);
            legend.forEach(function (item) {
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

    function askSheets(whole, far, near) {
        return new Promise(function (resolve, reject) {
            var wholeBtn = document.getElementById("mlv-print-whole");
            wholeBtn.hidden = !whole;
            wholeBtn.textContent = "1 sheet, whole route" + (whole && whole.z < 15 ? " (smaller streets may lose their names)" : "");
            document.getElementById("mlv-print-far").textContent = sheetsText(far.sheets.length, "zoomed out");
            document.getElementById("mlv-print-near").textContent = sheetsText(near.sheets.length, "closer in");
            document.getElementById("mlv-print-near").hidden = near.sheets.length === far.sheets.length;
            printChoice = { whole: whole, far: far, near: near, resolve: resolve, reject: reject };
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

    document.getElementById("mlv-print-whole").addEventListener("click", function () { choosePrint("whole"); });
    document.getElementById("mlv-print-far").addEventListener("click", function () { choosePrint("far"); });
    document.getElementById("mlv-print-near").addEventListener("click", function () { choosePrint("near"); });
    // Closed any other way (X, Escape): nothing prints
    printDialogEl.addEventListener("close", function () { if (printChoice) choosePrint(null); });

    function printRoute(route, button) {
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
            var near = planSheets(src, 17);
            if (!near) throw { message: "Nothing is highlighted on this map yet." };
            var far = planSheets(src, 16);
            // Fits close up: no need to ask
            if (near.sheets.length === 1) return [src, near];
            var whole = far.sheets.length > 1 ? planSheets(src, fitZoom(src)) : null;
            return askSheets(whole, far, near).then(function (plan) { return [src, plan]; });
        }).then(function (picked) {
            var src = picked[0], plan = picked[1];
            var images = [];
            return plan.sheets.reduce(function (chain, sheet) {
                return chain.then(function () {
                    return renderSheet(src, plan.z, sheet.x, sheet.y).then(function (data) { images.push(data); });
                });
            }, Promise.resolve()).then(loadLogo).then(function (logo) {
                var doc = buildPrint(src, images, logo);
                var now = new Date();
                var day = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
                var name = ("Route " + src.route + " Map - " + day + ".pdf").replace(/[\\/:*?"<>|]/g, "");
                var file = new File([doc.output("blob")], name, { type: "application/pdf" });
                if (window.PdfStore) window.PdfStore.add(file.name, file).catch(function () {});
                var viewer = null;
                try { viewer = window.top.PdfViewer; } catch (e) { /* not inside the app */ }
                if (viewer) viewer.open(file);
                else doc.save(file.name);
            });
        }).catch(function (err) {
            if (err && err.cancelled) return;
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
    if (!sortEl.value) sortEl.value = "route";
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

    // Opened from a route's card on Route Sheets: map-lens.html?route=M-1-2, or, with Map Lens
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
