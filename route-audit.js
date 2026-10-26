/* Route Audit (route-audit.html): a checklist form, built a section at a time. Like the
   observation forms it's a draft in its tab (tabs.js keeps every field), not a running log.

   General Information: picking a route from Route Sheets fills in its Area and Driver (unless
   they were typed by hand); Partial asks why; the Route Manager is remembered for the next
   audit.

   Recap of Service Issues: worked out, not filled in. From the Service Requests log
   (fleetMgrMissed) and the RCA tracker (fleetMgrRCA), for the audit's route, counting back
   from the audit's date: MSW / RCY not out, yellow tags and repeat addresses over 30 / 60 / 90
   days; MSW / RCY missed over 30; all issues over 7 / 30 / 60 / 90 and their reasons over 90
   (charts); open RCA investigations (RCA cases not resolved, and requests Under RCA
   Investigation) with their reasons; closed RCA cases with reason and outcome. Requests saved
   with the older combined "Trash / RCY ..." wording count for both MSW and RCY.

   Scheduled Bulk Pickups: worked out from Bulk Pickup (fleetMgrBulkPickup) for the route:
   upcoming pickups (on or after the audit date) listed, completed ones counted over 30 / 60 / 90
   days, and bulk service failures in the last 30 days: Service Requests on the route whose
   Service is Bulk.

   Accident / Incident / Injury: filled in by hand for a chosen period. Each type is a Yes / No;
   Yes shows an entry (date, who, what happened, preventable, follow-up), and Add another shows
   more, up to ENTRY_SLOTS. Every slot is built up front (hidden until used) so the tab's draft
   can restore them; a slot shows when it has anything in it.

   Breakdown Report: the same kind of Yes / No with entries: date, truck / unit, type (Other
   asks what), resolution.

   Recognition: customers who called in to thank the crew, the same way: date, customer /
   address, who was recognized, what they said.

   Future Service Concerns: a checklist by group; ticking a concern opens a note for it. Then
   the overall risk to service, recommended actions and an optional due date. The page has
   data-restore-checks so a restored draft re-runs this for ticked boxes (tabs.js).

   Mapping Issues: route map accurate (No asks what's wrong); new customers added (Yes asks how many and the impact
   on the route, with the New Customers log's count for the route as a cross-check). */
(function () {
    "use strict";

    var MANAGER_KEY = "fleetMgrAuditManager";
    var REQUESTS_KEY = "fleetMgrMissed";
    var RCA_KEY = "fleetMgrRCA";
    var NEW_CUSTOMERS_KEY = "fleetMgrNewCustomers";
    var BULK_KEY = "fleetMgrBulkPickup";
    var YELLOW_TAG = "Customer issued a yellow tag";

    var date = document.getElementById("ra-date");
    var route = document.getElementById("ra-route");
    var routeHint = document.getElementById("ra-route-hint");
    var area = document.getElementById("ra-area");
    var driver = document.getElementById("ra-driver");
    var manager = document.getElementById("ra-manager");
    var partialField = document.getElementById("ra-partial-field");
    var partialWhy = document.getElementById("ra-partial-why");
    var routesList = document.getElementById("ra-routes");
    var recapEl = document.getElementById("ra-recap");
    var bulkEl = document.getElementById("ra-bulk");

    function pad(n) {
        return n < 10 ? "0" + n : String(n);
    }

    // A new audit starts on today; a restored draft keeps its own date
    if (!date.value) {
        var now = new Date();
        date.value = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
    }

    /* ---------- Route: from Route Sheets ---------- */

    function routes() {
        return window.RouteLookup && RouteLookup.routes ? RouteLookup.routes() : [];
    }

    function fillRoutesList() {
        var seen = {};
        routesList.textContent = "";
        routes().forEach(function (r) {
            var k = String(r.route).toLowerCase();
            if (!r.route || seen[k]) return;
            seen[k] = true;
            var opt = document.createElement("option");
            opt.value = r.route;
            if (r.area || r.driver) opt.label = [r.area, r.driver].filter(Boolean).join(" · ");
            routesList.appendChild(opt);
        });
    }

    // What the route last filled in, so a later route replaces it but nothing typed by hand
    var filled = { area: "", driver: "" };

    function onRoute() {
        var k = route.value.trim().toLowerCase();
        var match = routes().filter(function (r) { return String(r.route).toLowerCase() === k; })[0];
        if (!match) {
            routeHint.textContent = k && routes().length ? "Not a route on Route Sheets." : "";
            return;
        }
        routeHint.textContent = "";
        [[area, "area", match.area], [driver, "driver", match.driver]].forEach(function (f) {
            var input = f[0], key = f[1], value = String(f[2] || "");
            if (!input.value.trim() || input.value === filled[key]) {
                input.value = value;
                filled[key] = value;
            }
        });
    }

    route.addEventListener("change", onRoute);
    route.addEventListener("input", function () {
        if (!route.value.trim()) routeHint.textContent = "";
    });

    /* ---------- Partial: why ---------- */

    function syncPartial() {
        var partial = !!document.querySelector('input[name="ra-coverage"][value="partial"]:checked');
        partialField.hidden = !partial;
        partialWhy.required = partial;
    }

    document.querySelectorAll('input[name="ra-coverage"]').forEach(function (r) {
        r.addEventListener("change", syncPartial);
    });
    syncPartial();

    /* ---------- Route Manager: remembered ---------- */

    try {
        if (!manager.value) manager.value = localStorage.getItem(MANAGER_KEY) || "";
    } catch (e) { /* storage unavailable */ }
    manager.addEventListener("change", function () {
        try { localStorage.setItem(MANAGER_KEY, manager.value.trim()); } catch (e) { /* storage unavailable */ }
    });

    /* ---------- Recap of Service Issues ---------- */

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function loadList(key) {
        try {
            var data = JSON.parse(localStorage.getItem(key) || "[]");
            return Array.isArray(data) ? data.filter(function (x) { return x && x.id; }) : [];
        } catch (e) {
            return [];
        }
    }

    function dateString(d) {
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    function prettyDate(value) {
        var p = String(value).split("-");
        if (p.length !== 3) return value;
        return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    // The first day of the last n days up to the audit date (the audit date is day 1)
    function windowStart(anchor, n) {
        var p = anchor.split("-");
        return dateString(new Date(+p[0], +p[1] - 1, +p[2] - (n - 1)));
    }

    // A request's route can name several ("12 / 9") for a street split between routes
    function onRoute(value, key) {
        return String(value || "").split("/").some(function (part) { return part.trim().toLowerCase() === key; });
    }

    // The same reading of an address as Service Requests ("Ave" = "Avenue", case and dots ignored)
    var SUFFIXES = { street: "st", avenue: "ave", road: "rd", drive: "dr", lane: "ln", court: "ct",
        boulevard: "blvd", place: "pl", circle: "cir", terrace: "ter", highway: "hwy" };
    function addressKey(text) {
        return String(text || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean)
            .map(function (w) { return SUFFIXES[w] || w; }).join(" ");
    }

    function has(e, test) {
        return (e.reasons || []).some(test);
    }
    function mswNotOut(r) { return r === "MSW not out" || r === "Trash / RCY not out"; }
    function rcyNotOut(r) { return r === "RCY not out" || r === "Trash / RCY not out"; }

    function repeatAddresses(list) {
        var counts = {};
        list.forEach(function (e) { var k = addressKey(e.address); if (k) counts[k] = (counts[k] || 0) + 1; });
        return Object.keys(counts).filter(function (k) { return counts[k] > 1; }).length;
    }

    function wentToRca(e) {
        return e.status === "rca" || !!e.rcaAt || e.statusBeforeResolved === "rca";
    }

    // Vertical bars, one per label, with the count on top
    function columnChart(items, label) {
        var max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
        var chart = el("div", "ra-columns");
        chart.setAttribute("role", "img");
        chart.setAttribute("aria-label", label + ": " + items.map(function (i) { return i.name + " " + i.value; }).join(", "));
        items.forEach(function (i) {
            var col = el("div", "ra-column");
            col.appendChild(el("span", "ra-column-value", String(i.value)));
            var bar = el("span", "ra-column-bar");
            bar.style.height = Math.round(100 * i.value / max) + "%";
            var track = el("span", "ra-column-track");
            track.appendChild(bar);
            col.appendChild(track);
            col.appendChild(el("span", "ra-column-name", i.name));
            chart.appendChild(col);
        });
        return chart;
    }

    // Horizontal bars, largest first, with the count at the tip
    function barChart(items) {
        var max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
        var list = el("ol", "ra-bars");
        items.forEach(function (i) {
            var li = el("li");
            li.appendChild(el("span", "ra-bar-name", i.name));
            var track = el("span", "ra-bar-track");
            var bar = el("span", "ra-bar");
            bar.style.width = Math.max(2, Math.round(100 * i.value / max)) + "%";
            track.appendChild(bar);
            track.appendChild(el("span", "ra-bar-value", String(i.value)));
            li.appendChild(track);
            list.appendChild(li);
        });
        return list;
    }

    function heading(text) {
        return el("h3", "ra-recap-title", text);
    }

    function renderRecap() {
        recapEl.textContent = "";
        var key = route.value.trim().toLowerCase();
        if (!key) {
            recapEl.appendChild(el("p", "mt-hint", "Pick a route above to see its service issues."));
            return;
        }
        var anchor = date.value || dateString(new Date());
        var requests = loadList(REQUESTS_KEY).filter(function (e) { return onRoute(e.route, key) && e.date && e.date <= anchor; });
        function within(n) {
            var from = windowStart(anchor, n);
            return requests.filter(function (e) { return e.date >= from; });
        }
        var w = { 7: within(7), 30: within(30), 60: within(60), 90: within(90) };

        recapEl.appendChild(el("p", "ra-recap-note", "Route " + route.value.trim() + ", counting back from " + prettyDate(anchor) +
            ". From Service Requests and the RCA tracker."));

        // 30 / 60 / 90 day counts
        var table = el("table", "ra-table");
        var thead = el("thead"), hr = el("tr");
        ["", "Last 30 days", "Last 60 days", "Last 90 days"].forEach(function (t) { hr.appendChild(el("th", null, t)); });
        thead.appendChild(hr);
        table.appendChild(thead);
        var tbody = el("tbody");
        [
            ["MSW not out for collection", function (l) { return l.filter(function (e) { return has(e, mswNotOut); }).length; }],
            ["RCY not out for collection", function (l) { return l.filter(function (e) { return has(e, rcyNotOut); }).length; }],
            ["Yellow tags issued", function (l) { return l.filter(function (e) { return has(e, function (r) { return r === YELLOW_TAG; }); }).length; }],
            ["Repeat addresses", repeatAddresses]
        ].forEach(function (row) {
            var tr = el("tr");
            tr.appendChild(el("th", null, row[0]));
            [30, 60, 90].forEach(function (n) { tr.appendChild(el("td", null, String(row[1](w[n])))); });
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        recapEl.appendChild(table);

        // Missed collections, last 30 days
        recapEl.appendChild(heading("Missed collections, last 30 days"));
        var missed = el("div", "ra-stats");
        [["MSW", "MSW missed"], ["RCY", "RCY missed"]].forEach(function (pair) {
            var stat = el("div", "ra-stat");
            stat.appendChild(el("span", "ra-stat-num", String(w[30].filter(function (e) { return has(e, function (r) { return r === pair[1]; }); }).length)));
            stat.appendChild(el("span", "ra-stat-label", pair[0] + " missed"));
            missed.appendChild(stat);
        });
        recapEl.appendChild(missed);

        // All service issues over time
        recapEl.appendChild(heading("Service issues (all)"));
        recapEl.appendChild(columnChart([7, 30, 60, 90].map(function (n) { return { name: "Last " + n + " days", value: w[n].length }; }), "Service issues"));

        // Reasons, last 90 days
        recapEl.appendChild(heading("Reasons for service issues, last 90 days"));
        var reasons = {};
        w[90].forEach(function (e) { (e.reasons || []).forEach(function (r) { reasons[r] = (reasons[r] || 0) + 1; }); });
        var reasonItems = Object.keys(reasons).map(function (r) { return { name: r, value: reasons[r] }; })
            .sort(function (a, b) { return b.value - a.value || a.name.localeCompare(b.name); });
        if (reasonItems.length) recapEl.appendChild(barChart(reasonItems));
        else recapEl.appendChild(el("p", "mt-hint", "No service issues in the last 90 days."));
        if (requests.some(function (e) { return has(e, function (r) { return /^Trash \/ RCY/.test(r); }); })) {
            recapEl.appendChild(el("p", "mt-hint", "Requests saved with the older \"Trash / RCY\" wording count for both MSW and RCY."));
        }

        // RCA investigations on this route
        var cases = loadList(RCA_KEY).filter(function (c) { return onRoute(c.route, key); });
        var openCases = cases.filter(function (c) { return c.status !== "resolved"; });
        var underRca = requests.filter(function (e) { return e.status === "rca"; });
        recapEl.appendChild(heading("Open RCA investigations on this route: " + (openCases.length || underRca.length ? "Yes" : "No")));
        if (openCases.length || underRca.length) {
            var openList = el("ul", "ra-rca-list");
            openCases.forEach(function (c) {
                var li = el("li");
                li.appendChild(el("strong", null, c.title));
                li.appendChild(el("span", "ra-rca-meta", "Opened " + prettyDate(dateString(new Date(c.created))) + (c.status === "investigating" ? " · Investigating" : " · Open")));
                if (c.description) li.appendChild(el("span", "ra-rca-line", "Reason: " + c.description));
                openList.appendChild(li);
            });
            underRca.forEach(function (e) {
                var li = el("li");
                li.appendChild(el("strong", null, e.address));
                li.appendChild(el("span", "ra-rca-meta", "Service Request " + prettyDate(e.date) + " · Under RCA Investigation"));
                li.appendChild(el("span", "ra-rca-line", "Reason: " + (e.reasons || []).filter(function (r) { return r !== YELLOW_TAG; }).join(", ")));
                openList.appendChild(li);
            });
            recapEl.appendChild(openList);
        }

        var closed = cases.filter(function (c) { return c.status === "resolved"; });
        recapEl.appendChild(heading("Closed RCA investigations on this route" + (closed.length ? "" : ": None")));
        if (closed.length) {
            var closedList = el("ul", "ra-rca-list");
            closed.forEach(function (c) {
                var li = el("li");
                li.appendChild(el("strong", null, c.title));
                li.appendChild(el("span", "ra-rca-meta", "Opened " + prettyDate(dateString(new Date(c.created)))));
                if (c.description) li.appendChild(el("span", "ra-rca-line", "Reason: " + c.description));
                var outcome = [c.rootCause ? "Root cause: " + c.rootCause : "", c.correctiveAction ? "Corrective action: " + c.correctiveAction : ""].filter(Boolean);
                li.appendChild(el("span", "ra-rca-line", "Outcome: " + (outcome.length ? outcome.join(". ") : "not recorded")));
                closedList.appendChild(li);
            });
            recapEl.appendChild(closedList);
        }
    }

    /* ---------- Accident / Incident / Injury ---------- */

    var ENTRY_SLOTS = 5;
    var AII_TYPES = [["acc", "Accidents", "accident"], ["inc", "Incidents", "incident"], ["inj", "Injuries", "injury"]];
    var aiiEl = document.getElementById("ra-aii");

    function choiceRow(name, labelId, options) {
        var row = el("div", "role-options");
        row.setAttribute("role", "radiogroup");
        row.setAttribute("aria-labelledby", labelId);
        options.forEach(function (o) {
            var label = el("label", "role-option");
            var input = el("input");
            input.type = "radio";
            input.name = name;
            input.value = o[0];
            label.appendChild(input);
            label.appendChild(document.createTextNode(" " + o[1]));
            row.appendChild(label);
        });
        return row;
    }

    function textField(id, labelText, multi) {
        var field = el("div", "field field-wide");
        var label = el("label", null, labelText);
        label.htmlFor = id;
        var input = el(multi ? "textarea" : "input");
        if (multi) input.rows = 2;
        else { input.type = "date"; }
        input.id = input.name = id;
        field.appendChild(label);
        field.appendChild(input);
        return field;
    }

    // A Yes / No question with up to ENTRY_SLOTS entries; fill(slot, prefix) adds an entry's fields
    function buildEntryGroup(container, code, title, one, fill) {
        var group = el("div", "ra-aii-type");
        var qid = "ra-" + code + "-any-label";
        var q = el("span", "field-label", "Any " + title.toLowerCase() + " on this route?");
        q.id = qid;
        group.appendChild(el("h3", "ra-recap-title", title));
        group.appendChild(q);
        group.appendChild(choiceRow("ra-" + code + "-any", qid, [["yes", "Yes"], ["no", "No"]]));

        var slots = [];
        for (var k = 1; k <= ENTRY_SLOTS; k++) {
            var p = "ra-" + code + "-" + k + "-";
            var slot = el("div", "ra-aii-entry");
            slot.hidden = true;
            var head = el("div", "ra-aii-entry-head");
            head.appendChild(el("span", "ra-aii-entry-title", title.replace(/ies$/, "y").replace(/s$/, "") + " " + k));
            if (k > 1) {
                var remove = el("button", "mt-btn ra-aii-remove", "Remove");
                remove.type = "button";
                head.appendChild(remove);
            }
            slot.appendChild(head);
            fill(slot, p);
            group.appendChild(slot);
            slots.push(slot);
        }
        var add = el("button", "mt-btn ra-aii-add", "+ Add another " + one);
        add.type = "button";
        group.appendChild(add);

        function used(slot) {
            return Array.prototype.some.call(slot.querySelectorAll("input, textarea, select"), function (f) {
                return f.type === "radio" ? f.checked : !!f.value;
            });
        }
        function yes() {
            return !!group.querySelector('input[name="ra-' + code + '-any"][value="yes"]:checked');
        }
        // Shown: the first entry once Yes is picked, any entry with something in it, and any added
        function sync() {
            var on = yes();
            slots.forEach(function (slot, i) {
                if (!on) { slot.hidden = true; return; }
                if (i === 0 || used(slot)) slot.hidden = false;
            });
            var shown = slots.filter(function (s) { return !s.hidden; }).length;
            add.hidden = !on || shown >= ENTRY_SLOTS;
        }
        add.addEventListener("click", function () {
            var next = slots.filter(function (s) { return s.hidden; })[0];
            if (next) { next.hidden = false; next.querySelector("input").focus(); }
            sync();
        });
        slots.forEach(function (slot) {
            var remove = slot.querySelector(".ra-aii-remove");
            if (remove) remove.addEventListener("click", function () {
                slot.querySelectorAll("input, textarea, select").forEach(function (f) {
                    if (f.type === "radio") f.checked = false;
                    else f.value = "";
                    f.dispatchEvent(new Event("input", { bubbles: true }));
                });
                slot.hidden = true;
                sync();
            });
        });
        group.addEventListener("change", sync);
        group.addEventListener("input", sync);
        container.appendChild(group);
        sync();
    }

    function choiceField(p, key, labelText, options) {
        var field = el("div", "field field-wide");
        var label = el("span", "field-label", labelText);
        label.id = p + key + "-label";
        field.appendChild(label);
        field.appendChild(choiceRow(p + key, p + key + "-label", options));
        return field;
    }

    function aiiFields(slot, p) {
        slot.appendChild(textField(p + "date", "Date"));
        slot.appendChild(choiceField(p, "who", "Who was involved", [["driver", "Driver"], ["helper", "Helper"], ["other", "Other"]]));
        slot.appendChild(textField(p + "what", "What happened", true));
        slot.appendChild(choiceField(p, "prev", "Preventable", [["yes", "Yes"], ["no", "No"], ["review", "Under review"]]));
        slot.appendChild(textField(p + "follow", "Follow-up / corrective action", true));
    }

    AII_TYPES.forEach(function (t) { buildEntryGroup(aiiEl, t[0], t[1], t[2], aiiFields); });

    /* ---------- Breakdown Report ---------- */

    var BREAKDOWN_TYPES = ["Engine", "Hydraulic / packer", "Tires", "Brakes", "Electrical", "Other"];

    function breakdownFields(slot, p) {
        slot.appendChild(textField(p + "date", "Date"));
        var unitField = el("div", "field field-wide");
        var unitLabel = el("label", null, "Truck / unit #");
        unitLabel.htmlFor = p + "unit";
        var unit = el("input");
        unit.type = "text";
        unit.id = unit.name = p + "unit";
        unit.autocomplete = "off";
        unitField.appendChild(unitLabel);
        unitField.appendChild(unit);
        slot.appendChild(unitField);

        var typeField = el("div", "field field-wide");
        var typeLabel = el("label", null, "Type of breakdown");
        typeLabel.htmlFor = p + "type";
        var type = el("select");
        type.id = type.name = p + "type";
        [""].concat(BREAKDOWN_TYPES).forEach(function (t) {
            var opt = el("option", null, t || "Select…");
            opt.value = t;
            type.appendChild(opt);
        });
        typeField.appendChild(typeLabel);
        typeField.appendChild(type);
        slot.appendChild(typeField);

        var otherField = el("div", "field field-wide");
        var otherLabel = el("label", null, "What kind?");
        otherLabel.htmlFor = p + "type-other";
        var other = el("input");
        other.type = "text";
        other.id = other.name = p + "type-other";
        other.autocomplete = "off";
        otherField.appendChild(otherLabel);
        otherField.appendChild(other);
        slot.appendChild(otherField);
        function syncOther() {
            otherField.hidden = type.value !== "Other";
            other.required = type.value === "Other";
        }
        type.addEventListener("change", syncOther);
        syncOther();

        slot.appendChild(textField(p + "resolution", "Resolution", true));
    }

    buildEntryGroup(document.getElementById("ra-breakdowns"), "brk", "Breakdowns", "breakdown", breakdownFields);

    /* ---------- Future Service Concerns ---------- */

    var CONCERNS = [
        ["Road and access", [
            ["construction", "Road construction, closures or detours coming up"],
            ["tight", "Tight spots: narrow streets, low branches or wires, parked cars blocking cans"],
            ["deadends", "New dead ends or turnarounds that need backing"],
            ["weight", "Weight-restricted bridges or roads"]
        ]],
        ["Growth and workload", [
            ["growth", "New homes or developments being built on the route"],
            ["capacity", "Route at or near capacity: running long, overtime, truck filling early"],
            ["resequence", "Route split or resequence needed"]
        ]],
        ["Seasonal and calendar", [
            ["seasonal", "Seasonal changes coming: leaf or yard waste season, holiday schedule shifts"],
            ["winter", "Winter concerns: hills, unplowed alleys, icy back-ups"],
            ["events", "Events or school zones that affect pickup times"]
        ]],
        ["Equipment and carts", [
            ["truck", "Truck due for service or being replaced"],
            ["carts", "Cart problems: damaged, missing or wrong-size carts in the area"]
        ]],
        ["People and customers", [
            ["crew", "Crew changes: new driver or helper, training needed, vacations coming"],
            ["customers", "Customers or areas needing attention: repeat complaints, borough or HOA requests, contract changes"]
        ]]
    ];

    function buildConcerns() {
        var box = document.getElementById("ra-concerns");
        CONCERNS.forEach(function (group) {
            box.appendChild(el("h3", "ra-recap-title", group[0]));
            group[1].forEach(function (c) {
                var id = "ra-fc-" + c[0];
                var item = el("div", "ra-concern");
                var label = el("label", "ra-concern-check");
                var check = el("input");
                check.type = "checkbox";
                check.id = check.name = id;
                label.appendChild(check);
                label.appendChild(document.createTextNode(" " + c[1]));
                item.appendChild(label);
                var noteLabel = el("label", "visually-hidden", "Details: " + c[1]);
                noteLabel.htmlFor = id + "-note";
                var note = el("textarea", "ra-concern-note");
                note.id = note.name = id + "-note";
                note.rows = 2;
                note.placeholder = "Details";
                item.appendChild(noteLabel);
                item.appendChild(note);
                // The note shows while ticked, or while it has something in it
                function sync() {
                    var open = check.checked || !!note.value;
                    note.hidden = noteLabel.hidden = !open;
                    item.classList.toggle("is-checked", check.checked);
                }
                check.addEventListener("change", function () {
                    sync();
                    if (check.checked) note.focus();
                });
                note.addEventListener("input", sync);
                sync();
                box.appendChild(item);
            });
        });
    }

    buildConcerns();

    /* ---------- Recognition ---------- */

    function recognitionFields(slot, p) {
        slot.appendChild(textField(p + "date", "Date"));
        var whoField = el("div", "field field-wide");
        var whoLabel = el("label", null, "Customer / address");
        whoLabel.htmlFor = p + "customer";
        var customer = el("input");
        customer.type = "text";
        customer.id = customer.name = p + "customer";
        customer.autocomplete = "off";
        whoField.appendChild(whoLabel);
        whoField.appendChild(customer);
        slot.appendChild(whoField);
        slot.appendChild(choiceField(p, "crew", "Who was recognized", [["driver", "Driver"], ["helper", "Helper"], ["crew", "Whole crew"]]));
        slot.appendChild(textField(p + "said", "What they said", true));
    }

    buildEntryGroup(document.getElementById("ra-recognition"), "rec", "Customer recognition", "recognition", recognitionFields);

    /* ---------- Mapping Issues: the map ---------- */

    var mapWrongField = document.getElementById("ra-map-wrong-field");
    var mapWrong = document.getElementById("ra-map-wrong");

    function syncMapWrong() {
        var no = !!document.querySelector('input[name="ra-map-accurate"][value="no"]:checked');
        mapWrongField.hidden = !no;
        mapWrong.required = no;
    }

    document.querySelectorAll('input[name="ra-map-accurate"]').forEach(function (r) {
        r.addEventListener("change", syncMapWrong);
    });
    syncMapWrong();

    /* ---------- Mapping Issues: new customers ---------- */

    var newCountField = document.getElementById("ra-newcust-count-field");
    var newCount = document.getElementById("ra-newcust-count");
    var newImpactField = document.getElementById("ra-newcust-impact-field");
    var newImpact = document.getElementById("ra-newcust-impact");
    var newLog = document.getElementById("ra-newcust-log");

    // What the New Customers log has for this route: started in the 90 days up to the audit date
    function newCustomersNote() {
        var key = route.value.trim().toLowerCase();
        if (!key) return "";
        var anchor = date.value || dateString(new Date()), from = windowStart(anchor, 90);
        var list = loadList(NEW_CUSTOMERS_KEY).filter(function (c) {
            return onRoute(c.route, key) && (!c.firstDay || (c.firstDay >= from && c.firstDay <= anchor));
        });
        if (!list.length) return "New Customers log: none on this route in the last 90 days.";
        return "New Customers log: " + list.length + " on this route in the last 90 days (" +
            list.map(function (c) { return c.address; }).join(", ") + ").";
    }

    function syncNewCustomers() {
        var yes = !!document.querySelector('input[name="ra-new-customers"][value="yes"]:checked');
        newCountField.hidden = newImpactField.hidden = !yes;
        newCount.required = newImpact.required = yes;
        newLog.textContent = yes ? newCustomersNote() : "";
    }

    document.querySelectorAll('input[name="ra-new-customers"]').forEach(function (r) {
        r.addEventListener("change", syncNewCustomers);
    });
    route.addEventListener("change", syncNewCustomers);
    date.addEventListener("change", syncNewCustomers);
    syncNewCustomers();

    /* ---------- Scheduled Bulk Pickups ---------- */

    function renderBulk() {
        bulkEl.textContent = "";
        var key = route.value.trim().toLowerCase();
        if (!key) {
            bulkEl.appendChild(el("p", "mt-hint", "Pick a route above to see its bulk pickups."));
            return;
        }
        var anchor = date.value || dateString(new Date());
        var pickups = loadList(BULK_KEY).filter(function (b) { return onRoute(b.route, key); });
        var upcoming = pickups.filter(function (b) { return !b.pickupDate || b.pickupDate >= anchor; })
            .sort(function (a, b) { return String(a.pickupDate).localeCompare(String(b.pickupDate)); });
        function completedWithin(n) {
            var from = windowStart(anchor, n);
            return pickups.filter(function (b) { return b.pickupDate && b.pickupDate < anchor && b.pickupDate >= from; }).length;
        }

        var stats = el("div", "ra-stats");
        [[String(upcoming.length), "Upcoming"], [String(completedWithin(30)), "Done, last 30 days"],
            [String(completedWithin(60)), "Done, last 60 days"], [String(completedWithin(90)), "Done, last 90 days"]].forEach(function (pair) {
            var stat = el("div", "ra-stat");
            stat.appendChild(el("span", "ra-stat-num", pair[0]));
            stat.appendChild(el("span", "ra-stat-label", pair[1]));
            stats.appendChild(stat);
        });
        bulkEl.appendChild(stats);

        bulkEl.appendChild(heading("Upcoming bulk pickups" + (upcoming.length ? "" : ": None")));
        if (upcoming.length) {
            var list = el("ul", "ra-rca-list ra-bulk-list");
            upcoming.forEach(function (b) {
                var li = el("li");
                li.appendChild(el("strong", null, (b.pickupDate ? prettyDate(b.pickupDate) : "No date") + " · " + b.address));
                if (b.items) li.appendChild(el("span", "ra-rca-line", b.items));
                list.appendChild(li);
            });
            bulkEl.appendChild(list);
        }

        // Bulk service failures: Service Requests for Bulk on this route, last 30 days
        var from30 = windowStart(anchor, 30);
        var failures = loadList(REQUESTS_KEY).filter(function (e) {
            return onRoute(e.route, key) && e.service === "Bulk" && e.date && e.date >= from30 && e.date <= anchor;
        }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
        bulkEl.appendChild(heading("Bulk service failures, last 30 days: " + (failures.length ? "Yes (" + failures.length + ")" : "No")));
        if (failures.length) {
            var failList = el("ul", "ra-rca-list");
            failures.forEach(function (e) {
                var li = el("li");
                li.appendChild(el("strong", null, prettyDate(e.date) + " · " + e.address));
                var reasons = (e.reasons || []).filter(function (r) { return r !== YELLOW_TAG; }).join(", ");
                if (reasons) li.appendChild(el("span", "ra-rca-line", reasons));
                if (e.notes) li.appendChild(el("span", "ra-rca-line", "Notes: " + e.notes));
                li.appendChild(el("span", "ra-rca-meta", e.status === "resolved" ? "Resolved" : "Not resolved"));
                failList.appendChild(li);
            });
            bulkEl.appendChild(failList);
        }
        bulkEl.appendChild(el("p", "mt-hint", "Failures are Service Requests on this route with Service set to Bulk."));
    }

    route.addEventListener("change", renderBulk);
    route.addEventListener("input", function () { if (!route.value.trim()) renderBulk(); });
    date.addEventListener("change", renderBulk);

    route.addEventListener("change", renderRecap);
    route.addEventListener("input", function () { if (!route.value.trim()) renderRecap(); });
    date.addEventListener("change", renderRecap);
    // Another tab changed the log or the RCA tracker
    window.addEventListener("storage", function (ev) {
        if (ev.key === REQUESTS_KEY || ev.key === RCA_KEY) renderRecap();
        if (ev.key === NEW_CUSTOMERS_KEY) syncNewCustomers();
        if (ev.key === BULK_KEY || ev.key === REQUESTS_KEY) renderBulk();
    });

    fillRoutesList();
    renderRecap();
    renderBulk();
    // A restored draft sets the route after this page starts; tabs.js fires change then
})();
