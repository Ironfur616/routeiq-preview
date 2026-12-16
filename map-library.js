/* Playbook library: the published route maps that ship with the app, in assets/Maps/.

   A route map is built on the tablet from a Lytx GPS export (map-live.js) and drawn on
   OpenStreetMap. Once published, its file is committed here and its name listed in LIVE:

     <route>.route.json         the highlighted streets (no GPS data), e.g. M-1-2.route.json

   Routes are named exactly as on Route Sheets (no driver name). A map can also be published on
   the tablet alone (Publish, kept in fleetMgrRouteMapsPublished); has() and traced() count those.

   Shared by map-live.js and route-streets.js (the Route Map button and map icon on a route's card). */
(function () {
    "use strict";

    // Published route maps (each has assets/Maps/<route>.route.json)
    var LIVE = ["M-1-2"];

    var DIR = "assets/Maps/";

    function key(route) {
        return String(route || "").trim().replace(/^route\s+/i, "").toLowerCase();
    }

    function findLive(route) {
        var k = key(route);
        return LIVE.filter(function (r) { return r.toLowerCase() === k; })[0] || null;
    }

    function liveUrl(route) {
        return DIR + encodeURIComponent(route) + ".route.json";
    }

    // Maps published on this tablet only (map-live.js keeps them in fleetMgrRouteMapsPublished)
    function localPublished(route) {
        try {
            var all = JSON.parse(localStorage.getItem("fleetMgrRouteMapsPublished") || "{}") || {};
            var k = key(route);
            var name = Object.keys(all).filter(function (r) { return key(r) === k; })[0];
            return name ? { name: name, map: all[name] } : null;
        } catch (e) {
            return null;
        }
    }

    // Whether a route's published map has something highlighted. Checked once per page load
    // (the service worker always asks the network first).
    var published = {};
    function traced(route) {
        var local = localPublished(route);
        if (local && local.map && ((local.map.blocks || []).length || (local.map.strokes || []).length)) return Promise.resolve(true);
        var name = findLive(route);
        if (!name) return Promise.resolve(false);
        if (!published[name]) {
            published[name] = fetch(liveUrl(name), { cache: "no-cache" })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (t) { return !!(t && ((t.blocks || []).length || (t.strokes || []).length)); })
                .catch(function () { return false; });
        }
        return published[name];
    }

    // Whether a file is an Excel workbook, by its first bytes (an .xlsx is a zip, "PK"; an old .xls
    // starts D0 CF 11 E0), so a file reads right whatever it's called. Anything else is read as CSV text.
    function isExcelBytes(b) {
        return (b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0);
    }

    /* ---------- Reading a GPS export (Lytx location history, .csv or .xlsx) ----------
       Lytx's own CSV is plain: one header row (date, time, ..., latitude, longitude, ...). The same
       export opened and saved again in Excel or Google Sheets can come back different: a title line
       above the headers, "Latitude" as "GPS Latitude", tabs or semicolons for commas, UTF-16 text,
       or the data on a later sheet. All of those are read here. */

    function columnName(h) {
        return String(h == null ? "" : h).replace(/^﻿/, "").trim().toLowerCase();
    }
    function isLatName(h) {
        h = columnName(h);
        return h === "lat" || /\blatitude\b/.test(h) || /^lat\b/.test(h);
    }
    function isLngName(h) {
        h = columnName(h);
        return h === "lng" || h === "lon" || h === "long" || /\blongitude\b/.test(h) || /^(lng|lon|long)\b/.test(h);
    }

    // Which row (among the first 30) holds the column names: the first with latitude and longitude
    function gpsHeaderRow(rows) {
        for (var i = 0; i < Math.min(rows.length, 30); i++) {
            var row = rows[i] || [];
            if (row.some(isLatName) && row.some(isLngName)) return i;
        }
        return -1;
    }

    // Text from a file's bytes, whatever Unicode form it was saved in
    function decodeText(b) {
        if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
        if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
        var text = new TextDecoder("utf-8").decode(b);
        // No marker but every other byte zero: UTF-16 all the same
        if (b.length > 3 && b[1] === 0 && b[3] === 0) text = new TextDecoder("utf-16le").decode(b);
        return text.replace(/^﻿/, "");
    }

    // The separator: whichever of comma, tab or semicolon is used most on the first lines
    function guessDelimiter(text) {
        var sample = text.slice(0, 8192).split(/\r\n|\n|\r/).slice(0, 10).join("\n");
        var best = ",", most = -1;
        [",", "\t", ";"].forEach(function (d) {
            var n = sample.split(d).length - 1;
            if (n > most) { most = n; best = d; }
        });
        return best;
    }

    function parseDelimited(text, d) {
        var rows = [], row = [], field = "", quoted = false;
        for (var i = 0; i < text.length; i++) {
            var ch = text[i];
            if (quoted) {
                if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
                else if (ch === '"') quoted = false;
                else field += ch;
            } else if (ch === '"' && field === "") {
                quoted = true;
            } else if (ch === d) {
                row.push(field); field = "";
            } else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && text[i + 1] === "\n") i++;
                row.push(field); rows.push(row); row = []; field = "";
            } else {
                field += ch;
            }
        }
        if (field || row.length) { row.push(field); rows.push(row); }
        // Blank lines (a trailing newline, an empty line under a title) are dropped
        return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
    }

    // The rows of a GPS export, starting with its header row. Excel: the first sheet that has
    // latitude and longitude columns. Resolves null when no header row is found.
    function gpsRows(buf) {
        var b = new Uint8Array(buf);
        var rows;
        if (isExcelBytes(b)) {
            if (!window.XLSX) throw new Error("The spreadsheet reader didn't load. Reload the page and try again.");
            var wb = XLSX.read(b, { type: "array" });
            for (var s = 0; s < wb.SheetNames.length; s++) {
                rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[s]], { header: 1, raw: true, defval: "" });
                var hs = gpsHeaderRow(rows);
                if (hs >= 0) return rows.slice(hs);
            }
            return null;
        }
        var text = decodeText(b);
        rows = parseDelimited(text, guessDelimiter(text));
        var h = gpsHeaderRow(rows);
        return h >= 0 ? rows.slice(h) : null;
    }

    // Whether a spreadsheet is a GPS (Lytx location history) export rather than a route sheet:
    // it has a row of column names with latitude and longitude in it
    function isGpsFile(file) {
        return file.arrayBuffer().then(function (buf) {
            return !!gpsRows(buf);
        }).catch(function () { return false; });
    }

    window.MapLibrary = {
        isGpsFile: isGpsFile,
        gpsRows: gpsRows,
        isLatName: isLatName,
        isLngName: isLngName,
        isExcelBytes: isExcelBytes,
        live: LIVE,
        findLive: findLive,
        // The route's name as the library (or this tablet) has it, or null when it has no published map
        has: function (route) {
            var local = localPublished(route);
            return findLive(route) || (local ? local.name : null);
        },
        traced: traced,
        liveUrl: liveUrl
    };
})();
