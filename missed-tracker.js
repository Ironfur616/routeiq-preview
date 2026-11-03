/* Service Requests (missed-tracker.html, formerly Missed Collections): missed services and
   customer call-ins to be resolved, by address.
    Unlike the observation forms, this is a running log, not a draft: entries are kept in
    localStorage until they are deleted. The page opts out of the shell's draft handling with
   data-no-draft on <html>. Every change re-reads storage first, so two open tabs stay in step.

   Route and driver come from Route Sheets where they can (route-lookup.js): typing the address
   fills them in unless they were typed by hand, a street split between routes gets all of them
   ("12 / 9", "Sam / Kim") with buttons to narrow it to one, and Fill from Route Sheets
   completes older entries that are missing them.

   The list is in tiers: requests open under RCA investigation first (never archived, so they
   aren't forgotten), then the other unresolved ones, then resolved; newest first in each.

   Assigned To: the route manager by default, or a driver by name (required then; names used
   before and Route Sheets drivers are suggested). A driver's name shows on the collapsed card.

   Requests at the same address (as addressKey reads it: "Ave" = "Avenue", case and dots
   ignored) are one card: the newest on top, the earlier ones under Previous Service Requests by
   date, each opening to its details. A group sorts by its most urgent request. Saving a new
   address asks first: "Did you mean ...?" when it's close to one already logged, or to confirm
   the spelling when it's new, so a repeat address isn't split by a typo.

   Bulk pickup requests (bulk-pickup.js, fleetMgrBulkPickup) at the same address show on its
   card: a chip with the upcoming (or latest) pickup date, and the list with items when open. */
(function () {
    "use strict";

    var KEY = "fleetMgrMissed";
    var BULK_KEY = "fleetMgrBulkPickup";

    var SERVICES = ["Residential", "Recycling", "Yard Waste", "Bulk", "Commercial", "Other"];
    // MSW (trash) and RCY (recycling) reasons are separate so each gets its own icon on the pill.
    // Requests saved earlier with the combined "Trash / RCY ..." wording keep it.
    var REASONS = [
        "MSW missed",
        "RCY missed",
        "MSW not out",
        "RCY not out",
        "Trash / RCY out late",
        "Customer called in request for service",
        "Trash / RCY blocked / no access",
        "Can contaminated (trash mixed with recycle)",
        "Move out pile",
        "Overloaded / too heavy",
        "Wrong can out",
        "Mattress not properly wrapped",
        "Items not part of trash program",
        "Not properly contained / bundled",
        "No electronic devices",
        "Yard Waste mixed with garbage",
        "Construction material",
        "Hazardous waste",
        "Bio-Waste",
        "Items not included in recycling program",
        "Recyclables in bags",
        "No batteries or lithium batteries",
        "Recycle contains (hangers, hoses, wire, cords, rope, or chains)",
        "Other (see notes)"
    ];
    var STATUSES = [
        { value: "open", label: "Open" },
        { value: "notified", label: "Customer notified" },
        { value: "district_notified", label: "Collections area notified"},
        // Being looked into as a Root Cause Assessment: flagged orange with a cone, not counted as Open
        { value: "rca", label: "Under RCA Investigation" },
        { value: "resolved", label: "Resolved" }
    ];
    var CONE_ICON = '<svg class="mt-cone" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">' +
        '<path d="M10.1 2.5h3.8l5 15.5H5.1z" fill="currentColor"/>' +
        '<path d="M8.5 8h7l1 3h-9zM6.9 13h10.2l1 3H5.9z" fill="#C2410C"/>' +
        '<rect x="2.5" y="18" width="19" height="3.5" rx="1.2" fill="currentColor"/></svg>';
    var YELLOW_TAG_REASON = "Customer issued a yellow tag";
    var TRASH_ICON = '<svg class="mt-reason-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">' +
        '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" fill="none" stroke="currentColor" stroke-width="2.2" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg>';
    // The recycle symbol from Material Design Icons (Apache License 2.0)
    var RECYCLE_ICON = '<svg class="mt-reason-icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">' +
        '<path fill="currentColor" d="M21.82,15.42L19.32,19.75C18.83,20.61 17.92,21.06 17,21H15V23L12.5,18.5L15,14V16H17.82L15.6,12.15' +
        'L19.93,9.65L21.73,12.77C22.25,13.54 22.32,14.57 21.82,15.42M9.21,3.06H14.21C15.19,3.06 16.04,3.63 16.45,4.45L17.45,6.19' +
        'L19.18,5.19L16.54,9.6L11.39,9.69L13.12,8.69L11.71,6.24L9.5,10.09L5.16,7.59L6.96,4.47C7.37,3.64 8.22,3.06 9.21,3.06' +
        'M5.05,19.76L2.55,15.43C2.06,14.58 2.13,13.56 2.64,12.79L3.64,11.06L1.91,10.06L7.05,10.14L9.7,14.56L7.97,13.56L6.56,16' +
        'H11V21H7.4C6.5,21.08 5.56,20.63 5.05,19.76Z"/></svg>';

    // The biohazard symbol: three rings, each cut by a circle further out, around a center hole
    // Drawn inside a circle, a little larger than the other icons (2026-11-02)
    var BIO_ICON = '<svg class="mt-reason-icon mt-bio-icon" viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" focusable="false">' +
        '<circle cx="12" cy="12" r="11" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
        '<g transform="translate(12 12) scale(1.1) translate(-12 -12.2)">' +
        '<defs><mask id="mt-bio-cut"><rect width="24" height="24" fill="#fff"/>' +
        '<circle cx="12.0" cy="6.3" r="3.3" fill="#000"/><circle cx="17.46" cy="15.75" r="3.3" fill="#000"/><circle cx="6.54" cy="15.75" r="3.3" fill="#000"/>' +
        '<circle cx="12" cy="12.6" r="2" fill="#000"/><line x1="12.0" y1="12.6" x2="12.0" y2="17.8" stroke="#000" stroke-width="1"/><line x1="12.0" y1="12.6" x2="7.5" y2="10.0" stroke="#000" stroke-width="1"/><line x1="12.0" y1="12.6" x2="16.5" y2="10.0" stroke="#000" stroke-width="1"/></mask></defs>' +
        '<g fill="currentColor" mask="url(#mt-bio-cut)"><circle cx="12.0" cy="8.3" r="4.4"/><circle cx="15.72" cy="14.75" r="4.4"/><circle cx="8.28" cy="14.75" r="4.4"/>' +
        '<circle cx="12" cy="12.6" r="4" fill="none" stroke="currentColor" stroke-width="1.2"/></g></g></svg>';

    // Hazardous waste: a red HM badge, the trash can's size (2026-11-02)
    var HM_ICON = '<svg class="mt-reason-icon mt-hm-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">' +
        '<rect x="0.5" y="2.5" width="23" height="19" rx="4" fill="#DC2626"/>' +
        '<text x="12" y="16.6" text-anchor="middle" font-family="Arial, sans-serif" font-size="12.5" font-weight="800" fill="#FFFFFF">HM</text></svg>';

    // Which kinds a request is about, from its reasons: MSW (Move out pile is trash too), RCY, both
    // (the older combined "Trash / RCY ..." wording), and Bio-Waste
    function streams(e) {
        var s = { msw: false, rcy: false, bio: false, hm: false };
        (e.reasons || []).forEach(function (r) {
            if (/^MSW\b|^Move out pile/.test(r)) s.msw = true;
            else if (/^RCY\b/.test(r)) s.rcy = true;
            else if (/^Trash \/ RCY\b/.test(r)) s.msw = s.rcy = true;
            else if (/^Bio-Waste/.test(r)) s.bio = true;
            else if (/^Hazardous waste/.test(r)) s.hm = true;
        });
        return s;
    }

    // A reason pill: a trash can for MSW reasons (and Move out pile), the recycle symbol for RCY
    // ones, the biohazard symbol for Bio-Waste
    function reasonChip(r) {
        var chip = el("span", "mt-chip mt-chip-reason");
        if (/^MSW\b|^Move out pile/.test(r)) chip.innerHTML = TRASH_ICON;
        else if (/^RCY\b/.test(r)) chip.innerHTML = RECYCLE_ICON;
        else if (/^Bio-Waste/.test(r)) chip.innerHTML = BIO_ICON;
        else if (/^Hazardous waste/.test(r)) chip.innerHTML = HM_ICON;
        chip.appendChild(document.createTextNode(r));
        return chip;
    }

    // Street and town names capitalized as they're saved (route-lookup.js)
    function tidyText(v) {
        return window.RouteLookup && RouteLookup.tidy ? RouteLookup.tidy(v) : String(v || "").trim();
    }

    var form = document.getElementById("mt-form");
    var fields = {
        date: document.getElementById("mt-date"),
        route: document.getElementById("mt-route"),
        address: document.getElementById("mt-address"),
        service: document.getElementById("mt-service"),
        driver: document.getElementById("mt-driver"),
        unit: document.getElementById("mt-unit"),
        status: document.getElementById("mt-status"),
        notes: document.getElementById("mt-notes"),
        city: document.getElementById("mt-city"),
        assignedTo: document.getElementById("mt-assigned"),
        assignee: document.getElementById("mt-assignee")
    };
    var reasonsSelect = document.getElementById("mt-reasons");
    var reasonsCount = document.getElementById("mt-reasons-count");
    var reasonsError = document.getElementById("mt-reasons-error");
    var yellowTagCheckbox = document.getElementById("mt-yellow-tag");
    var byDriverCheckbox = document.getElementById("mt-by-driver");
    var submitBtn = document.getElementById("mt-submit");
    var formTitle = document.getElementById("mt-form-title");
    var message = document.getElementById("mt-message");
    var addressHint = document.getElementById("mt-address-hint");
    var routeMatchEl = document.getElementById("mt-route-match");
    var listEl = document.getElementById("mt-list");
    var archiveEl = document.getElementById("mt-archive");
    var archiveListEl = document.getElementById("mt-archive-list");
    var archiveCountEl = document.getElementById("mt-archive-count");
    var countEl = document.getElementById("mt-count");
    var searchEl = document.getElementById("mt-search");
    var filterStatus = document.getElementById("mt-filter-status");
    var filterYellow = document.getElementById("mt-filter-yellow");
    var filterNoRoute = document.getElementById("mt-filter-noroute");
    var filterSource = document.getElementById("mt-filter-source");

    var editingId = null;

    /* ---------- Helpers ---------- */

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function pad(n) {
        return n < 10 ? "0" + n : String(n);
    }

    function dateString(d) {
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    // "2026-09-25" -> "Sep 25, 2026". Built from parts so the date never shifts with the time zone.
    function prettyDate(value) {
        var p = String(value).split("-");
        if (p.length !== 3) return value;
        return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString(undefined, {
            month: "short", day: "numeric", year: "numeric"
        });
    }

    var SUFFIXES = {
        street: "st", avenue: "ave", road: "rd", drive: "dr", lane: "ln", court: "ct",
        boulevard: "blvd", place: "pl", circle: "cir", terrace: "ter", highway: "hwy"
    };

    // So "123 Main Street" and "123 main st." count as the same address
    function addressKey(text) {
        return String(text).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean)
            .map(function (w) { return SUFFIXES[w] || w; }).join(" ");
    }

    // "Oct 9, 2026, 8:15 AM"
    function prettyStamp(ms) {
        return new Date(ms).toLocaleString(undefined, {
            month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"
        });
    }

    // Stamps the moment an entry becomes Resolved, and clears it if it's reopened. Entries resolved
    // before this was recorded have no resolvedAt, so no resolved time is shown for them.
    function applyStatus(e, status) {
        if (status === "rca" && !e.rcaAt) e.rcaAt = Date.now();
        if (status === "resolved" && e.status !== "resolved") e.resolvedAt = Date.now();
        if (status !== "resolved") e.resolvedAt = null;
        e.status = status;
    }

    // Who's handling it: "manager" (also requests saved before this existed) or "driver"
    function assignedToDriver(e) {
        return e.assignedTo === "driver" && !!String(e.assignee || "").trim();
    }

    function assignedText(e) {
        return assignedToDriver(e) ? e.assignee : "Route Manager";
    }

    function wentToRca(e) {
        return e.status === "rca" || !!e.rcaAt || e.statusBeforeResolved === "rca";
    }

    // Found and reported by a driver rather than called in by a customer (entries from before the
    // box existed count as customers'); the KPI keeps the two apart
    function reportedByDriver(e) {
        return !!e.byDriver;
    }

    function hasYellowTag(e) {
        return (e.reasons || []).indexOf(YELLOW_TAG_REASON) !== -1;
    }

    function labelFor(list, value) {
        for (var i = 0; i < list.length; i++) {
            if (list[i].value === value) return list[i].label;
        }
        return value;
    }

    function fillSelect(select, options, placeholder) {
        select.textContent = "";
        if (placeholder) {
            var first = el("option", null, placeholder);
            first.value = "";
            select.appendChild(first);
        }
        options.forEach(function (o) {
            var opt = el("option", null, typeof o === "string" ? o : o.label);
            opt.value = typeof o === "string" ? o : o.value;
            select.appendChild(opt);
        });
    }

    function say(text) {
        message.textContent = text;
    }

    /* ---------- Reasons: multi-select dropdown + a separate yellow-tag checkbox ---------- */
    /* Yellow tag has its own checkbox (not an option in the dropdown) so it's quick to find
       instead of buried in a long scrolling list. It still ends up in the same "reasons" array
       under the hood, so hasYellowTag() and everything downstream needs no special-casing. */

    function getCheckedReasons() {
        var picked = Array.prototype.filter.call(reasonsSelect.options, function (o) {
            return o.selected;
        }).map(function (o) { return o.value; });
        if (yellowTagCheckbox.checked) picked.push(YELLOW_TAG_REASON);
        return picked;
    }

    function setCheckedReasons(reasons) {
        var picked = {};
        (reasons || []).forEach(function (r) { picked[r] = true; });
        Array.prototype.forEach.call(reasonsSelect.options, function (o) {
            o.selected = !!picked[o.value];
        });
        yellowTagCheckbox.checked = !!picked[YELLOW_TAG_REASON];
    }

    function updateReasonsCount() {
        var n = getCheckedReasons().length;
        reasonsCount.textContent = n ? n + " selected" : "Tap to select all that apply.";
        if (n) reasonsError.hidden = true;
    }

    reasonsSelect.addEventListener("change", updateReasonsCount);
    yellowTagCheckbox.addEventListener("change", updateReasonsCount);

    /* ---------- Storage ---------- */

    function load() {
        try {
            var data = JSON.parse(localStorage.getItem(KEY) || "[]");
            if (!Array.isArray(data)) return [];
            return data.filter(function (e) { return e && e.id; }).map(function (e) {
                // Entries saved before reasons could be multi-select had a single "reason" string
                if (!e.reasons) {
                    var legacy = e.reason
                        ? e.reason.replace(/^Cart /, "Can ").replace("Wrong cart out", "Wrong can out")
                        : "";
                    e.reasons = legacy ? [legacy] : [];
                    delete e.reason;
                }
                return e;
            });
        } catch (e) {
            return [];
        }
    }

    // Bulk pickup requests by address (addressKey), latest pickup date first
    var bulkByAddress = {};

    function loadBulk() {
        bulkByAddress = {};
        var list = [];
        try {
            list = JSON.parse(localStorage.getItem(BULK_KEY) || "[]");
        } catch (e) { /* unreadable: no bulk pickups shown */ }
        (Array.isArray(list) ? list : []).forEach(function (b) {
            if (!b || !b.address) return;
            var k = addressKey(b.address);
            (bulkByAddress[k] = bulkByAddress[k] || []).push(b);
        });
        Object.keys(bulkByAddress).forEach(function (k) {
            bulkByAddress[k].sort(function (a, b) { return a.pickupDate < b.pickupDate ? 1 : a.pickupDate > b.pickupDate ? -1 : 0; });
        });
    }

    // Through its pickup date a bulk pickup is upcoming, the same as on Bulk Pickup
    function bulkUpcoming(b) {
        return !b.pickupDate || b.pickupDate >= dateString(new Date());
    }

    function save(list) {
        try {
            localStorage.setItem(KEY, JSON.stringify(list));
            document.getElementById("mt-storage-warning").hidden = true;
            return true;
        } catch (e) {
            document.getElementById("mt-storage-warning").hidden = false;
            return false;
        }
    }

    function newest(a, b) {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return (b.created || 0) - (a.created || 0);
    }

    // 0: open under RCA investigation, 1: otherwise not resolved, 2: resolved
    function tier(e) {
        return e.status === "rca" ? 0 : e.status !== "resolved" ? 1 : 2;
    }

    function byTier(a, b) {
        return tier(a) - tier(b) || newest(a, b);
    }

    // Requests at one address, newest first; groups in order of their most urgent request
    function groupByAddress(entries) {
        var byKey = {}, groups = [];
        entries.forEach(function (e) {
            var k = addressKey(e.address) || e.id;
            if (!byKey[k]) {
                byKey[k] = [];
                groups.push(byKey[k]);
            }
            byKey[k].push(e);
        });
        groups.forEach(function (g) { g.sort(newest); });
        return groups.sort(function (a, b) { return groupTier(a) - groupTier(b) || newest(a[0], b[0]); });
    }

    function groupTier(g) {
        return Math.min.apply(null, g.map(tier));
    }

    /* ---------- Rendering ---------- */

    function addressCounts(entries) {
        var counts = {};
        entries.forEach(function (e) {
            var k = addressKey(e.address);
            counts[k] = (counts[k] || 0) + 1;
        });
        return counts;
    }

    // First date of the "Last 7 days" window (today and the six days before it). Anything dated
    // earlier is archived: listed in the Archived section instead of the main list. That's only
    // how it's displayed; archived entries stay in the log, in the counts, in search and in exports.
    function recentCutoff() {
        var cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 6);
        return dateString(cutoff);
    }

    // An open RCA stays in the main list however old it is
    function isArchived(e) {
        return e.date < recentCutoff() && e.status !== "rca";
    }

    function renderStats(entries, counts) {
        var cutoffStr = recentCutoff();
        var repeats = Object.keys(counts).filter(function (k) { return k && counts[k] > 1; }).length;

        // Misses under RCA investigation are being handled, so they aren't counted as Open
        document.getElementById("stat-open").textContent =
            entries.filter(function (e) { return e.status !== "resolved" && e.status !== "rca"; }).length;
        document.getElementById("stat-week").textContent =
            entries.filter(function (e) { return e.date >= cutoffStr; }).length;
        document.getElementById("stat-repeat").textContent = repeats;
        document.getElementById("stat-yellow").textContent = entries.filter(hasYellowTag).length;
    }

    function renderDatalists(entries) {
        [["dl-route", "route"], ["dl-address", "address"], ["dl-driver", "driver"], ["dl-unit", "unit"]]
            .forEach(function (pair) {
                var seen = {};
                var list = document.getElementById(pair[0]);
                list.textContent = "";
                entries.forEach(function (e) {
                    var v = (e[pair[1]] || "").trim();
                    if (v && !seen[v.toLowerCase()]) {
                        seen[v.toLowerCase()] = true;
                        list.appendChild(el("option")).value = v;
                    }
                });
            });
        var nameSeen = {};
        var names = document.getElementById("dl-assignee");
        names.textContent = "";
        entries.map(function (e) { return assignedToDriver(e) ? e.assignee.trim() : ""; })
            .concat(entries.map(function (e) { return (e.driver || "").trim(); }))
            .concat(window.RouteLookup && RouteLookup.drivers ? RouteLookup.drivers() : [])
            .forEach(function (n) {
                // "Sam / Kim" (a split street) isn't one person
                if (!n || n.indexOf("/") >= 0 || nameSeen[n.toLowerCase()]) return;
                nameSeen[n.toLowerCase()] = true;
                names.appendChild(el("option")).value = n;
            });
        var townSeen = {};
        var towns = document.getElementById("dl-city");
        towns.textContent = "";
        (window.RouteLookup ? RouteLookup.cities() : []).concat(entries.map(function (e) { return (e.city || "").trim(); }))
            .forEach(function (c) {
                if (c && !townSeen[c.toLowerCase()]) {
                    townSeen[c.toLowerCase()] = true;
                    towns.appendChild(el("option")).value = c;
                }
            });
    }

    // A search that's the start of a reason ("move out pile", "move", "msw", "bio") finds the
    // requests given that reason, not ones whose notes only use the words ("hard to move", or
    // "Overloaded" with "move out pile" in its notes, 2026-11-02). Any other search looks everywhere.
    function reasonsSearched(term) {
        if (term.length < 3) return null;
        var hits = REASONS.concat([YELLOW_TAG_REASON]).filter(function (r) { return r.toLowerCase().indexOf(term) === 0; });
        return hits.length ? hits : null;
    }

    function matchesSearch(e, term) {
        if (!term) return true;
        var named = reasonsSearched(term);
        if (named) {
            return (e.reasons || []).some(function (r) { return named.indexOf(r) !== -1; }) ||
                String(e.service || "").toLowerCase().indexOf(term) === 0;
        }
        return [e.address, e.city, e.route, e.driver, e.unit, e.notes, e.service, assignedToDriver(e) ? e.assignee : ""].concat(e.reasons || []).join(" ")
            .toLowerCase().indexOf(term) !== -1;
    }

    // Cards start collapsed: the address, one summary line, the flags that need attention and the
    // Resolved checkbox. Tapping the card's top opens the rest. Open cards stay open through redraws.
    var expanded = {};

    function checkRow(id, labelText, checked, extraClass, onChange) {
        var row = el("div", "mt-entry-contacted" + (extraClass ? " " + extraClass : ""));
        var box = el("input");
        box.type = "checkbox";
        box.id = id;
        box.checked = checked;
        box.addEventListener("change", function () { onChange(box.checked); });
        var label = el("label", null, labelText);
        label.htmlFor = id;
        row.appendChild(box);
        row.appendChild(label);
        return row;
    }

    function buildCard(e, counts, previous) {
        previous = previous || [];
        var isYellow = hasYellowTag(e);
        var open = !!expanded[e.id];
        var card = el("article", "mt-entry mt-status-" + e.status + (isYellow ? " mt-yellow-tag" : "") + (open ? " is-open" : ""));
        var detailsId = "mt-details-" + e.id;

        // Top: the toggle (address and summary) with the Resolved checkbox beside it
        var head = el("div", "mt-entry-top");
        var toggle = el("button", "mt-entry-toggle");
        toggle.type = "button";
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute("aria-controls", detailsId);
        toggle.appendChild(el("span", "mt-entry-caret"));
        var title = el("span", "mt-entry-titles");
        title.appendChild(el("span", "mt-entry-address", e.address));
        // Date \u00B7 Route \u00B7 status, each kept whole so a narrow card only wraps between them
        // (Under RCA shows as its flag below instead)
        var summary = [prettyDate(e.date)];
        if (e.route) summary.push("Route " + e.route);
        if (e.status !== "rca") summary.push(labelFor(STATUSES, e.status));
        var summaryEl = el("span", "mt-entry-summary");
        summary.forEach(function (part, i) {
            if (i) summaryEl.appendChild(document.createTextNode(" \u00B7 "));
            summaryEl.appendChild(el("span", "mt-entry-summary-part", part));
        });
        title.appendChild(summaryEl);
        toggle.appendChild(title);
        toggle.addEventListener("click", function () {
            expanded[e.id] = !expanded[e.id];
            var now = !!expanded[e.id];
            card.classList.toggle("is-open", now);
            toggle.setAttribute("aria-expanded", String(now));
            details.hidden = !now;
        });
        head.appendChild(toggle);
        // MSW / RCY / Bio-Waste / HM icons just left of the Resolved checkbox
        var kinds = streams(e);
        if (kinds.msw || kinds.rcy || kinds.bio || kinds.hm) {
            var icons = el("span", "mt-entry-kinds");
            icons.setAttribute("role", "img");
            icons.setAttribute("aria-label", [kinds.msw ? "MSW" : "", kinds.rcy ? "RCY" : "", kinds.bio ? "Bio-Waste" : "", kinds.hm ? "Hazardous waste" : ""].filter(Boolean).join(" and "));
            icons.innerHTML = (kinds.msw ? TRASH_ICON : "") + (kinds.rcy ? RECYCLE_ICON : "") + (kinds.bio ? BIO_ICON : "") + (kinds.hm ? HM_ICON : "");
            head.appendChild(icons);
        }
        // One tap to Resolved without opening the status list; unticking puts the status back
        head.appendChild(checkRow("mt-resolved-" + e.id, "Resolved", e.status === "resolved", "mt-entry-resolved",
            function (on) { setResolved(e.id, on); }));
        card.appendChild(head);

        // Flags worth seeing without opening the card
        var flags = el("div", "mt-chips mt-entry-flags");
        // Yellow tag, Reported by driver and Boro / Twp contacted are small dots of their color while the
        // card is closed (styles.css), the full pill once it's open; the title names a dot
        function dotChip(cls, text) {
            var chip = el("span", "mt-chip mt-chip-dot " + cls, text);
            chip.title = text.replace(/^\W+\s*/, "");
            return chip;
        }
        if (isYellow) flags.appendChild(dotChip("mt-chip-yellow-tag", "🏷 Yellow Tag"));
        if (reportedByDriver(e)) flags.appendChild(dotChip("mt-chip-by-driver", "Reported by driver"));
        if (e.status === "rca") {
            var rcaFlag = el("span", "mt-chip mt-chip-rca");
            rcaFlag.innerHTML = CONE_ICON;
            rcaFlag.appendChild(document.createTextNode("Under RCA Investigation"));
            flags.appendChild(rcaFlag);
        }
        if (assignedToDriver(e)) flags.appendChild(el("span", "mt-chip mt-chip-assignee", "Assigned: " + e.assignee));
        var bulk = bulkByAddress[addressKey(e.address)] || [];
        if (bulk.length) {
            var upcoming = bulk.filter(bulkUpcoming);
            var shownBulk = upcoming.length ? upcoming[upcoming.length - 1] : bulk[0];
            flags.appendChild(el("span", "mt-chip mt-chip-bulk",
                (upcoming.length ? "Bulk pickup " : "Past bulk pickup ") + (shownBulk.pickupDate ? prettyDate(shownBulk.pickupDate) : "(no date)")));
        }
        if (e.contactedBoro) flags.appendChild(dotChip("mt-chip-boro", "⚑ Boro / Twp contacted"));
        var times = counts[addressKey(e.address)];
        if (times > 1) flags.appendChild(el("span", "mt-chip mt-chip-repeat", times + " requests at this address"));
        // An earlier request here that still needs something, so it isn't missed under a newer one
        var olderRca = previous.filter(function (p) { return p.status === "rca"; }).length;
        var olderOpen = previous.filter(function (p) { return tier(p) === 1; }).length;
        if (olderRca) {
            var olderFlag = el("span", "mt-chip mt-chip-rca");
            olderFlag.innerHTML = CONE_ICON;
            olderFlag.appendChild(document.createTextNode(olderRca === 1 ? "Earlier request under RCA" : olderRca + " earlier requests under RCA"));
            flags.appendChild(olderFlag);
        }
        if (olderOpen) flags.appendChild(el("span", "mt-chip mt-chip-repeat", olderOpen + " earlier still open"));
        if (flags.children.length) card.appendChild(flags);

        // Everything else, when open
        var details = el("div", "mt-entry-details");
        details.id = detailsId;
        details.hidden = !open;

        var chips = el("div", "mt-chips");
        // The yellow tag reason already gets its own badge above, so it's left out here to avoid repeating it
        (e.reasons || []).filter(function (r) { return r !== YELLOW_TAG_REASON; }).forEach(function (r) {
            chips.appendChild(reasonChip(r));
        });
        chips.appendChild(el("span", "mt-chip", e.service));
        // From the route's county house list: where the cans go, or a house that isn't on the list.
        // Only an alley confirmed to be used shows; an unchecked one ("backs onto ... (alley?)")
        // stays off the card (2026-11-02)
        var house = window.RouteLookup ? RouteLookup.house(e.address, e.city) : null;
        if (house && house.status === "on" && house.alley && house.use === true) {
            chips.appendChild(el("span", "mt-chip mt-chip-alley", "Alley: " + house.alley));
        } else if (house && house.status === "off") {
            chips.appendChild(el("span", "mt-chip mt-chip-repeat", "Not on Route " + house.route + "'s house list"));
        }
        details.appendChild(chips);
        // Edit and Delete as icons under the pills, on the right
        var toolsRow = el("div", "mt-entry-tools-row");
        toolsRow.appendChild(TrackerDialog.entryTools(e.address, function () { startEdit(e.id); }, function () { remove(e.id); }));
        details.appendChild(toolsRow);

        var meta = [];
        if (e.city) meta.push(e.city);
        if (e.driver) meta.push(e.driver);
        if (e.unit) meta.push("Unit " + e.unit);
        if (meta.length) details.appendChild(el("p", "mt-entry-meta", meta.join(" \u00B7 ")));
        if (!assignedToDriver(e)) details.appendChild(el("p", "mt-entry-meta", "Assigned to Route Manager"));
        if (e.notes) details.appendChild(el("p", "mt-entry-notes", e.notes));

        var stamps = [];
        if (e.created) stamps.push("Added " + prettyStamp(e.created));
        if (e.status === "resolved" && e.resolvedAt) stamps.push("Resolved " + prettyStamp(e.resolvedAt));
        if (stamps.length) {
            var stampsEl = el("p", "mt-entry-stamps");
            stamps.forEach(function (t) { stampsEl.appendChild(el("span", null, t)); });
            details.appendChild(stampsEl);
        }

        var actions = el("div", "mt-entry-actions");
        actions.appendChild(checkRow("mt-boro-" + e.id, "Contacted Boro / Twp", !!e.contactedBoro, "",
            function (on) { setFlag(e.id, "contactedBoro", on); }));
        actions.appendChild(checkRow("mt-bydriver-" + e.id, "Reported by Driver", reportedByDriver(e), "",
            function (on) { setFlag(e.id, "byDriver", on); }));
        var status = el("select", "mt-entry-status");
        status.setAttribute("aria-label", "Status for " + e.address);
        fillSelect(status, STATUSES);
        status.value = e.status;
        status.addEventListener("change", function () { setStatus(e.id, status.value); });
        actions.appendChild(status);
        details.appendChild(actions);
        if (bulk.length) details.appendChild(buildBulk(bulk));
        if (previous.length) details.appendChild(buildPrevious(previous));
        card.appendChild(details);

        return card;
    }

    // Bulk pickup requests at the address, from Bulk Pickup (edited there)
    function buildBulk(list) {
        var box = el("section", "mt-prev mt-bulk");
        box.appendChild(el("h3", "mt-prev-title", "Bulk Pickup Requests"));
        list.forEach(function (b) {
            var item = el("div", "mt-bulk-item");
            var head = el("p", "mt-bulk-head");
            head.appendChild(el("span", "mt-prev-date", b.pickupDate ? prettyDate(b.pickupDate) : "No date"));
            head.appendChild(el("span", "mt-prev-status", bulkUpcoming(b) ? "Upcoming" : "Completed"));
            item.appendChild(head);
            if (b.items) item.appendChild(el("p", "mt-entry-notes", b.items));
            var who = [];
            if (b.route) who.push("Route " + b.route);
            if (b.driver) who.push(b.driver);
            if (who.length) item.appendChild(el("p", "mt-entry-meta", who.join(" \u00B7 ")));
            box.appendChild(item);
        });
        return box;
    }

    // Earlier requests at the address: a date each, tapped open for what happened that time
    function buildPrevious(list) {
        var box = el("section", "mt-prev");
        box.appendChild(el("h3", "mt-prev-title", "Previous Service Requests"));
        list.forEach(function (p) {
            var open = !!expanded[p.id];
            var bodyId = "mt-prev-" + p.id;
            var item = el("div", "mt-prev-item mt-status-" + p.status + (open ? " is-open" : ""));
            var toggle = el("button", "mt-prev-toggle");
            toggle.type = "button";
            toggle.setAttribute("aria-expanded", String(open));
            toggle.setAttribute("aria-controls", bodyId);
            toggle.appendChild(el("span", "mt-entry-caret"));
            toggle.appendChild(el("span", "mt-prev-date", prettyDate(p.date)));
            toggle.appendChild(el("span", "mt-prev-status", labelFor(STATUSES, p.status)));
            item.appendChild(toggle);

            var body = el("div", "mt-prev-body");
            body.id = bodyId;
            body.hidden = !open;
            toggle.addEventListener("click", function () {
                expanded[p.id] = !expanded[p.id];
                body.hidden = !expanded[p.id];
                item.classList.toggle("is-open", !!expanded[p.id]);
                toggle.setAttribute("aria-expanded", String(!!expanded[p.id]));
            });

            var chips = el("div", "mt-chips");
            (p.reasons || []).filter(function (r) { return r !== YELLOW_TAG_REASON; }).forEach(function (r) {
                chips.appendChild(reasonChip(r));
            });
            chips.appendChild(el("span", "mt-chip", p.service));
            if (hasYellowTag(p)) chips.appendChild(el("span", "mt-chip mt-chip-yellow-tag", "🏷 Yellow Tag"));
            if (wentToRca(p)) {
                var rca = el("span", "mt-chip mt-chip-rca");
                rca.innerHTML = CONE_ICON;
                rca.appendChild(document.createTextNode(p.status === "rca" ? "Under RCA Investigation" : "RCA" + (p.rcaAt ? " " + prettyDate(dateString(new Date(p.rcaAt))) : "")));
                chips.appendChild(rca);
            }
            body.appendChild(chips);

            var lines = [];
            lines.push(p.status === "resolved"
                ? "Resolved" + (p.resolvedAt ? " " + prettyStamp(p.resolvedAt) : "")
                : "Not resolved \u00B7 " + labelFor(STATUSES, p.status));
            lines.push("Assigned to " + assignedText(p));
            var who = [];
            if (p.route) who.push("Route " + p.route);
            if (p.driver) who.push(p.driver);
            if (p.unit) who.push("Unit " + p.unit);
            if (who.length) lines.push(who.join(" \u00B7 "));
            if (p.created) lines.push("Added " + prettyStamp(p.created));
            lines.forEach(function (t) { body.appendChild(el("p", "mt-entry-meta", t)); });
            if (p.notes) body.appendChild(el("p", "mt-entry-notes", p.notes));
            var tools = el("div", "mt-entry-actions");
            tools.appendChild(TrackerDialog.entryTools(p.address + ", " + prettyDate(p.date), function () { startEdit(p.id); }, function () { remove(p.id); }));
            body.appendChild(tools);
            item.appendChild(body);
            box.appendChild(item);
        });
        return box;
    }

    function render() {
        loadBulk();
        var entries = load().sort(newest);
        var counts = addressCounts(entries);
        var term = searchEl.value.trim().toLowerCase();
        var status = filterStatus.value;
        var yellowOnly = filterYellow.checked;
        var noRouteOnly = filterNoRoute.checked;
        var source = filterSource.value;

        renderStats(entries, counts);
        renderDatalists(entries);
        renderBackfill(entries);
        updateAddressHint();

        var filtering = !!(term || status || yellowOnly || noRouteOnly || source);
        var shown = entries.filter(function (e) {
            return (!status || e.status === status) && (!yellowOnly || hasYellowTag(e)) &&
                (!source || (source === "driver") === reportedByDriver(e)) &&
                (!noRouteOnly || !String(e.route || "").trim()) && matchesSearch(e, term);
        }).sort(byTier);
        // An address is archived once every request there is
        var groups = groupByAddress(shown);
        var recentGroups = groups.filter(function (g) { return !g.every(isArchived); });
        var archivedGroups = groups.filter(function (g) { return g.every(isArchived); });
        function flat(gs) { return gs.reduce(function (all, g) { return all.concat(g); }, []); }
        var recent = flat(recentGroups);
        var archived = flat(archivedGroups);

        listEl.textContent = "";
        recentGroups.forEach(function (g) { listEl.appendChild(buildCard(g[0], counts, g.slice(1))); });

        archiveListEl.textContent = "";
        archivedGroups.forEach(function (g) { archiveListEl.appendChild(buildCard(g[0], counts, g.slice(1))); });
        archiveCountEl.textContent = archived.length;
        archiveEl.hidden = !archived.length;
        // A search or filter that finds archived entries opens the section so they're seen
        if (filtering && archived.length) archiveEl.open = true;

        if (!entries.length) {
            countEl.textContent = "No service requests logged yet. Tap Log Service Request to add the first one.";
        } else if (!shown.length) {
            countEl.textContent = "Nothing matches the current search or filter.";
        } else if (!recent.length) {
            countEl.textContent = filtering
                ? "No matches in the last 7 days. " + archived.length + " in Archived below."
                : "Nothing logged in the last 7 days. Older requests are in Archived below.";
        } else {
            // Addresses with a request in the last 7 days or still under RCA, each a card
            var plural = function (n, word) { return n + " " + word + (n === 1 ? "" : word === "address" ? "es" : "s"); };
            countEl.textContent = "Showing " + plural(recentGroups.length, "address") +
                (recent.length > recentGroups.length ? " (" + plural(recent.length, "request") + ")" : "") +
                (archived.length ? ", " + archived.length + " archived" : "") +
                (filtering ? " (" + shown.length + " of " + entries.length + " match)" : "") + ".";
        }
        document.getElementById("mt-export").disabled = !entries.length;
    }

    /* ---------- Form ---------- */

    /* ---------- Route Sheets lookup ---------- */

    // Typing the address fills Route and Driver from Route Sheets (see RouteLookup.attach)
    var routeFill = window.RouteLookup
        ? RouteLookup.attach({ address: fields.address, city: fields.city, route: fields.route, driver: fields.driver, note: routeMatchEl })
        : { reset: function () {}, editing: function () {} };

    /* ---------- Fill older entries from Route Sheets ---------- */

    // Entries missing a route (or a driver) whose street is in Route Sheets. A street split
    // between routes gets them all ("12 / 9"). Only empty fields are ever filled; nothing
    // already entered is changed.
    function backfillCandidates(entries) {
        if (!window.RouteLookup || !RouteLookup.hasRoutes()) return [];
        return entries.map(function (e) {
            if (e.route && e.driver) return null;
            var matches = RouteLookup.find(e.address, e.city);
            if (!matches.length) return null;
            var m = matches.length === 1 ? matches[0] : RouteLookup.combine(matches);
            var patch = {};
            if (!e.route) patch.route = m.route;
            // A driver only comes along when the route agrees with Route Sheets
            if (!e.driver && m.driver && (!e.route || String(e.route).toLowerCase() === String(m.route).toLowerCase())) patch.driver = m.driver;
            return Object.keys(patch).length ? { id: e.id, patch: patch } : null;
        }).filter(Boolean);
    }

    function renderBackfill(entries) {
        var box = document.getElementById("mt-backfill");
        var todo = backfillCandidates(entries);
        box.hidden = !todo.length;
        if (!todo.length) return;
        var routes = todo.filter(function (t) { return t.patch.route; }).length;
        var drivers = todo.length - routes;
        document.getElementById("mt-backfill-text").textContent =
            (routes ? routes + " request" + (routes === 1 ? " is" : "s are") + " missing a route" : "") +
            (routes && drivers ? " and " : "") +
            (drivers ? drivers + " " + (routes ? "more " : "") + "missing a driver" : "") +
            " that Route Sheets can fill in.";
    }

    document.getElementById("mt-backfill-btn").addEventListener("click", function () {
        var list = load();
        var todo = backfillCandidates(list);
        var byId = {};
        todo.forEach(function (t) { byId[t.id] = t.patch; });
        list.forEach(function (e) {
            if (!byId[e.id]) return;
            Object.keys(byId[e.id]).forEach(function (k) { e[k] = byId[e.id][k]; });
            e.updated = Date.now();
        });
        if (save(list)) {
            document.getElementById("mt-backfill-done").textContent =
                "Filled in " + todo.length + " request" + (todo.length === 1 ? "" : "s") + " from Route Sheets.";
        }
        render();
    });

    function updateAddressHint() {
        var key = addressKey(fields.address.value);
        if (!key) {
            addressHint.textContent = "";
            return;
        }
        var n = load().filter(function (e) { return e.id !== editingId && addressKey(e.address) === key; }).length;
        addressHint.textContent = n
            ? "Heads up: " + n + " earlier request" + (n === 1 ? "" : "s") + " logged at this address."
            : "";
    }

    function readForm() {
        return {
            date: fields.date.value,
            route: fields.route.value.trim(),
            address: tidyText(fields.address.value),
            service: fields.service.value,
            reasons: getCheckedReasons(),
            driver: fields.driver.value.trim(),
            unit: fields.unit.value.trim(),
            status: fields.status.value,
            notes: fields.notes.value.trim(),
            city: tidyText(fields.city.value),
            assignedTo: fields.assignedTo.value === "driver" ? "driver" : "manager",
            assignee: fields.assignedTo.value === "driver" ? fields.assignee.value.trim().replace(/\s+/g, " ") : "",
            byDriver: byDriverCheckbox.checked
        };
    }

    // Driver: the name box shows and must be filled in (it starts with the route's driver, if any)
    function syncAssign() {
        var driver = fields.assignedTo.value === "driver";
        assignRow.classList.toggle("is-driver", driver);
        fields.assignee.hidden = !driver;
        fields.assignee.required = driver;
        if (driver && !fields.assignee.value.trim()) {
            var routeDriver = fields.driver.value.trim();
            if (routeDriver && routeDriver.indexOf("/") < 0) fields.assignee.value = routeDriver;
        }
    }
    var assignRow = document.getElementById("mt-assign-row");
    fields.assignedTo.addEventListener("change", function () {
        syncAssign();
        if (fields.assignedTo.value === "driver") fields.assignee.focus();
    });

    // After saving, the day's route/driver/unit stay filled in: a manager usually logs several
    // misses from the same route in a row. Only the parts that differ per stop are cleared.
    function resetForm(keepContext) {
        editingId = null;
        formTitle.textContent = "Log a Service Request";
        submitBtn.textContent = "Save Entry";

        var keep = keepContext ? readForm() : {};
        form.reset();
        fields.date.value = keep.date || dateString(new Date());
        if (keep.route) fields.route.value = keep.route;
        if (keep.driver) fields.driver.value = keep.driver;
        if (keep.unit) fields.unit.value = keep.unit;
        if (keep.city) fields.city.value = keep.city;
        fields.service.value = keep.service || SERVICES[0];
        fields.status.value = "open";
        fields.assignedTo.value = "manager";
        fields.assignee.value = "";
        // A driver's list of problems is usually logged one after another, so it stays ticked
        byDriverCheckbox.checked = !!keep.byDriver;
        syncAssign();
        updateReasonsCount();
        reasonsError.hidden = true;
        updateAddressHint();
        routeFill.reset();
    }

    function startEdit(id) {
        var entry = load().filter(function (e) { return e.id === id; })[0];
        if (!entry) return;
        editingId = id;
        Object.keys(fields).forEach(function (k) { fields[k].value = entry[k] || ""; });
        fields.assignedTo.value = assignedToDriver(entry) ? "driver" : "manager";
        syncAssign();
        routeFill.editing(entry);
        setCheckedReasons(entry.reasons);
        byDriverCheckbox.checked = reportedByDriver(entry);
        updateReasonsCount();
        reasonsError.hidden = true;
        formTitle.textContent = "Edit Entry";
        submitBtn.textContent = "Save Changes";
        say("");
        updateAddressHint();
        openDialog();
    }

    /* ---------- Address check before saving ---------- */
    /* A repeat address only groups when it's written the same way (as addressKey reads it), so a
       typo would start a new one. Before a save: an address already logged goes straight through;
       one close to a logged address (same house number, the street a letter or two off, or one
       missing the "Ave") asks "Did you mean ...?"; a new one asks to confirm the spelling. */

    var addrDialog = document.getElementById("mt-addr-check");
    var addrMessage = document.getElementById("mt-addr-message");
    var addrUse = addrDialog.querySelector('[data-addr="use"]');
    var addrKeep = addrDialog.querySelector('[data-addr="keep"]');
    var addrNext = null;

    function editDistance(a, b) {
        var prev = [], cur, i, j;
        for (j = 0; j <= b.length; j++) prev[j] = j;
        for (i = 1; i <= a.length; i++) {
            cur = [i];
            for (j = 1; j <= b.length; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            }
            prev = cur;
        }
        return prev[b.length];
    }

    // The logged address (as first written) closest to this one, or null
    function nearAddress(key, list) {
        var parts = key.split(" "), num = /^\d/.test(parts[0]) ? parts[0] : null;
        var street = (num ? parts.slice(1) : parts).join(" ");
        if (street.length < 3) return null;
        var best = null, bestD = Infinity;
        list.forEach(function (e) {
            var k = addressKey(e.address), p = k.split(" ");
            if (!k || k === key) return;
            var n = /^\d/.test(p[0]) ? p[0] : null;
            if (n !== num) return;
            var s = (n ? p.slice(1) : p).join(" ");
            // One written without the street type ("260 Jefferson" / "260 Jefferson Ave")
            var d = s.indexOf(street + " ") === 0 || street.indexOf(s + " ") === 0 ? 1 : editDistance(s, street);
            if (d <= (street.length > 8 ? 2 : 1) && d < bestD) {
                bestD = d;
                best = e.address;
            }
        });
        return best;
    }

    // Runs next(address) with the address to save, once it's settled
    function checkAddress(data, list, existing, next) {
        var key = addressKey(data.address);
        if (existing && addressKey(existing.address) === key) return next(data.address);
        var others = list.filter(function (e) { return !existing || e.id !== existing.id; });
        if (others.some(function (e) { return addressKey(e.address) === key; })) return next(data.address);
        var near = nearAddress(key, others);
        addrNext = next;
        addrDialog.dataset.typed = data.address;
        addrDialog.dataset.near = near || "";
        document.getElementById("mt-addr-title").textContent = near ? "Did you mean " + near + "?" : "Is this address spelled right?";
        addrMessage.textContent = near
            ? "Service requests are logged at " + near + ". Using that address keeps this request with them."
            : data.address + (data.city ? ", " + data.city : "") + " hasn't been logged before. Check the spelling so later requests here group with it.";
        addrUse.textContent = near ? "Use " + near : "Yes, it's right";
        addrKeep.hidden = !near;
        addrKeep.textContent = "Keep " + data.address;
        addrDialog.showModal();
        addrUse.focus();
    }

    addrDialog.addEventListener("click", function (ev) {
        var choice = ev.target.getAttribute && ev.target.getAttribute("data-addr");
        if (ev.target === addrDialog) choice = "fix";
        if (!choice) return;
        var next = addrNext, near = addrDialog.dataset.near, typed = addrDialog.dataset.typed;
        addrNext = null;
        addrDialog.close();
        if (choice === "fix") {
            fields.address.focus();
            fields.address.select();
            return;
        }
        if (next) next(choice === "use" && near ? near : typed);
    });
    addrDialog.addEventListener("close", function () { addrNext = null; });

    /* ---------- Dialog ---------- */

    // Close, the X and Escape all close it. A half-typed new entry is dropped, but the
    // date/route/driver/unit stay filled in for the next one; an unsaved edit is discarded.
    var entryDialog = TrackerDialog(document.getElementById("mt-dialog"), {
        focus: fields.address,
        onClose: function () {
            resetForm(!editingId);
            say("");
        }
    });

    function openDialog() {
        entryDialog.open();
    }

    document.getElementById("mt-open").addEventListener("click", function () {
        say("");
        openDialog();
    });

    function newId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var data = readForm();
        if (!data.reasons.length) {
            reasonsError.hidden = false;
            reasonsSelect.focus();
            return;
        }
        if (data.assignedTo === "driver" && !data.assignee) {
            fields.assignee.focus();
            return;
        }
        var list = load();
        var existing = editingId ? list.filter(function (e) { return e.id === editingId; })[0] : null;
        checkAddress(data, list, existing, function (address) {
            data.address = address;
            fields.address.value = address;
            saveEntry(data, list, existing);
        });
    });

    function saveEntry(data, list, existing) {
        if (existing) {
            applyStatus(existing, data.status);
            Object.keys(data).forEach(function (k) { if (k !== "status") existing[k] = data[k]; });
            existing.updated = Date.now();
        } else {
            data.id = newId();
            data.created = Date.now();
            data.resolvedAt = data.status === "resolved" ? data.created : null;
            list.push(data);
        }
        if (!save(list)) {
            say("Could not save. Storage is unavailable in this browser.");
            return;
        }

        render();
        // An edit is done once saved. A new entry leaves the dialog open: a manager usually
        // logs several misses from the same route in a row.
        if (existing) {
            entryDialog.close();
            return;
        }
        resetForm(true);
        say("Entry saved. Route and driver" + (data.byDriver ? ", and Reported by Driver," : "") + " kept for the next stop.");
        entryDialog.scrollToTop();
        fields.address.focus();
    }

    fields.address.addEventListener("input", updateAddressHint);

    /* ---------- List actions ---------- */

    function setStatus(id, value) {
        var list = load();
        list.forEach(function (e) {
            if (e.id === id) {
                // Kept in step with the Resolved checkbox, which can put this status back
                if (value === "resolved" && e.status !== "resolved") e.statusBeforeResolved = e.status;
                else if (value !== "resolved") delete e.statusBeforeResolved;
                applyStatus(e, value);
                e.updated = Date.now();
            }
        });
        save(list);
        render();
    }

    // The Resolved checkbox: remembers the status it replaced, so unticking puts that back
    // (Open when there's nothing to go back to)
    function setResolved(id, on) {
        var list = load();
        list.forEach(function (e) {
            if (e.id !== id) return;
            if (on && e.status !== "resolved") {
                e.statusBeforeResolved = e.status;
                applyStatus(e, "resolved");
            } else if (!on && e.status === "resolved") {
                applyStatus(e, e.statusBeforeResolved || "open");
                delete e.statusBeforeResolved;
            }
            e.updated = Date.now();
        });
        save(list);
        render();
    }

    // Contacted Boro / Twp and Reported by Driver, ticked on the entry in the list: one tap,
    // without opening the edit form
    function setFlag(id, key, value) {
        var list = load();
        list.forEach(function (e) {
            if (e.id === id) {
                e[key] = value;
                e.updated = Date.now();
            }
        });
        save(list);
        render();
    }

    function remove(id) {
        var entry = load().filter(function (e) { return e.id === id; })[0];
        if (!entry) return;
        TrackerDialog.confirmDelete({
            title: "Delete entry?",
            message: "The service request at " + entry.address + " on " + prettyDate(entry.date) +
                " will be deleted. This cannot be undone.",
            confirmLabel: "Delete entry"
        }, function () {
            save(load().filter(function (e) { return e.id !== id; }));
            if (editingId === id) resetForm(false);
            render();
        });
    }

    // Redraw once typing pauses, not on every keystroke
    var searchTimer = null;
    searchEl.addEventListener("input", function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(render, 200);
    });
    filterStatus.addEventListener("change", render);
    filterYellow.addEventListener("change", render);
    filterNoRoute.addEventListener("change", render);
    filterSource.addEventListener("change", render);

    /* ---------- CSV export ---------- */

    // A leading = + - @ would be run as a formula by Excel, so those cells get a quote prefix
    function csvCell(value) {
        var text = String(value == null ? "" : value);
        if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }

    document.getElementById("mt-export").addEventListener("click", function () {
        var entries = load().sort(newest);
        var counts = addressCounts(entries);
        var rows = [["Date", "Route", "Address", "City", "Service", "Reasons", "Reported By", "Driver", "Unit", "Status",
            "Contacted Boro / Twp", "Assigned To", "Requests at address", "Added At", "Resolved At", "Notes"]];
        entries.forEach(function (e) {
            rows.push([e.date, e.route, e.address, e.city, e.service, (e.reasons || []).join("; "),
                reportedByDriver(e) ? "Driver" : "Customer", e.driver, e.unit,
                labelFor(STATUSES, e.status), e.contactedBoro ? "Yes" : "No", assignedText(e), counts[addressKey(e.address)],
                e.created ? prettyStamp(e.created) : "", e.status === "resolved" && e.resolvedAt ? prettyStamp(e.resolvedAt) : "",
                e.notes]);
        });
        var csv = "﻿" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");

        var url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        var link = document.createElement("a");
        link.href = url;
        link.download = "service-requests-" + dateString(new Date()) + ".csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    });

    // Another open copy of this page changed the log
    window.addEventListener("storage", function (ev) {
        if (ev.key === KEY || ev.key === BULK_KEY) render();
    });

    /* ---------- Start ---------- */

    fillSelect(fields.service, SERVICES);
    fillSelect(reasonsSelect, REASONS);
    fillSelect(fields.status, STATUSES);
    fillSelect(filterStatus, STATUSES, "All statuses");
    resetForm(false);
    render();
    // The county house lists load a moment later; redraw so the cards get their alley chips
    if (window.RouteLookup && RouteLookup.onHouses) RouteLookup.onHouses(function () { render(); });
})();
