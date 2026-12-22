/* Trainee Roster (trainees.html, Training → Trainee Roster, 2026-11-02): one card per trainee.

   A trainee is their name, L.O.B., role, start date, mentor (stored as trainer), status
   (In training, Extended, Signed off, Released), milestones ticked off with the date, and notes.
   Kept on this tablet in localStorage (fleetMgrTrainees), so it's in backups.

   Observations aren't typed in twice: each Observation PDF made is noted in fleetMgrObservationLog
   (observation.js), and a trainee's 5 / 15 / 30 / 60 / 90 Day observation counts as done when the log
   has one for that name and training period. Each is due that many days after the start date; the
   card shows the next one due (overdue in red, today in amber), with an Observe button that opens
   Trainee Observation filled in for it. Sign-Off makes a PDF of the whole record in the house
   format, signed with My Signature, with lines for the trainer and trainee to sign by hand. */
(function () {
    "use strict";

    var KEY = "fleetMgrTrainees";
    var LOG_KEY = "fleetMgrObservationLog";
    var PERIODS = [5, 15, 30, 60, 90];
    // Observations logged under a period that's since changed still count (10 Day became 15 Day, 2026-11-03)
    var PERIOD_ALIASES = { "15 Day": ["10 Day"] };
    var AGENDA_KEY = "fleetMgrAgenda";
    var SHIRT_SIZES = ["S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];
    var DAY_MS = 86400000;
    var STATUSES = [
        { value: "training", label: "In training" },
        { value: "extended", label: "Extended" },
        { value: "signed", label: "Signed off" },
        { value: "released", label: "Released" }
    ];
    var ROLES = {
        "res-rear-driver": "Residential Rear Load Driver",
        "res-helper": "Residential Helper",
        "com-fel-driver": "Commercial FEL Driver",
        "com-roll-off-driver": "Commercial Roll-Off Driver",
        // Before 2026-11-03 (a commercial driver trainee stays this until edited)
        "driver-trainee": "Driver Trainee",
        "helper-trainee": "Helper Trainee"
    };
    // Each role's line of business, so picking one sets the other
    var ROLE_LOB = {
        "res-rear-driver": "residential",
        "res-helper": "residential",
        "com-fel-driver": "commercial",
        "com-roll-off-driver": "commercial"
    };
    var TRANSMISSIONS = { auto: "Auto", unrestricted: "Unrestricted" };
    var LOBS = { residential: "Residential", commercial: "Commercial" };
    var MILESTONES = [
        ["pretrip", "Pre-trip / post-trip inspection"],
        ["backing", "Backing and spotting"],
        ["ppe", "Safety rules"],
        ["route", "Route knowledge"],
        ["containers", "Cart / container handling"],
        ["customer", "Customer service"],
        ["defensive", "Defensive Driving"],
        ["fueling", "Fueling Procedure"],
        ["tablet", "Tablet Training"],
        ["uniforms", "PPE and Uniforms"]
    ];
    // Ticked off in the trainee's Onboarding agenda item as well as here
    var ONBOARDING = ["uniforms", "tablet", "fueling", "defensive"];
    // Only drivers train for these; a helper's card, sign-off PDF and onboarding leave them out
    // (2026-12-21, as in Route IQ Hub). A helper's ticks for them are kept, just not shown.
    var DRIVER_ONLY = ["pretrip", "route", "defensive", "fueling", "tablet"];

    function isHelper(t) {
        return t.role === "res-helper" || t.role === "helper-trainee";
    }

    function milestonesFor(t) {
        return isHelper(t) ? MILESTONES.filter(function (m) { return DRIVER_ONLY.indexOf(m[0]) === -1; }) : MILESTONES;
    }

    var listEl = document.getElementById("tr-list");
    var countEl = document.getElementById("tr-count");
    var searchEl = document.getElementById("tr-search");
    var filterEl = document.getElementById("tr-filter");
    var form = document.getElementById("tr-form");
    var titleEl = document.getElementById("tr-form-title");
    var errorEl = document.getElementById("tr-error");
    var deleteBtn = document.getElementById("tr-delete");
    var statusField = document.getElementById("tr-status-field");
    var f = {
        name: document.getElementById("tr-name"),
        lob: document.getElementById("tr-lob"),
        role: document.getElementById("tr-role"),
        start: document.getElementById("tr-start"),
        trainer: document.getElementById("tr-trainer"),
        status: document.getElementById("tr-status"),
        trans: document.getElementById("tr-trans"),
        notes: document.getElementById("tr-notes"),
        phone: document.getElementById("tr-phone"),
        email: document.getElementById("tr-email"),
        ecName: document.getElementById("tr-ec-name"),
        ecRelation: document.getElementById("tr-ec-relation"),
        ecPhone: document.getElementById("tr-ec-phone"),
        ecAddress: document.getElementById("tr-ec-address"),
        ecEmail: document.getElementById("tr-ec-email"),
        dlNumber: document.getElementById("tr-dl-number"),
        dlClass: document.getElementById("tr-dl-class"),
        dlExpires: document.getElementById("tr-dl-expires"),
        medIssued: document.getElementById("tr-med-issued"),
        medExpires: document.getElementById("tr-med-expires")
    };
    var endorseBoxes = document.querySelectorAll('input[name="dl-endorse"]');
    var DL_CLASSES = { A: "Class A CDL", B: "Class B CDL", C: "Class C CDL", "non-cdl": "Not a CDL" };

    // Endorsements are a CDL's
    function syncEndorse() {
        document.getElementById("tr-endorse-field").hidden = !/^[ABC]$/.test(f.dlClass.value);
    }
    f.dlClass.addEventListener("change", syncEndorse);

    // A role sets its line of business; a line of business that doesn't fit the role moves the
    // role to that line's first one
    f.role.addEventListener("change", function () {
        if (ROLE_LOB[f.role.value]) f.lob.value = ROLE_LOB[f.role.value];
    });
    f.lob.addEventListener("change", function () {
        if (ROLE_LOB[f.role.value] === f.lob.value) return;
        f.role.value = Object.keys(ROLE_LOB).filter(function (r) { return ROLE_LOB[r] === f.lob.value; })[0];
    });

    /* ---------- Agenda items made for each trainee ----------
       A new trainee gets an Onboarding item on their start date (the onboarding milestones as
       action items) and one per observation on its due date, each linked to them. They carry
       auto: { trainee, kind, period } so a changed start date or name moves them, and their action
       items carry a ref so ticking one here or in the Agenda ticks the other. */

    function agendaList() {
        return readList(AGENDA_KEY);
    }

    function saveAgenda(list) {
        try {
            localStorage.setItem(AGENDA_KEY, JSON.stringify(list));
        } catch (e) { /* the roster still saves; the agenda shows its own warning */ }
    }

    function agendaItemsFor(id) {
        return agendaList().filter(function (it) { return it.auto && it.auto.trainee === id; });
    }

    function milestoneName(key) {
        return MILESTONES.filter(function (m) { return m[0] === key; })[0][1];
    }

    function agendaTopic(kind, period, name) {
        return kind === "onboarding" ? "Onboarding: " + name : period + " Observation: " + name;
    }

    function agendaDate(kind, period, start) {
        return kind === "onboarding" ? start : obsDue(start, parseInt(period, 10));
    }

    function createAgendaItems(t) {
        var list = agendaList(), now = Date.now(), n = 0;
        function id(p) { return p + now.toString(36) + (n++) + Math.random().toString(36).slice(2, 5); }
        var link = [{ type: "trainee", id: t.id }];
        var steps = t.steps || {};
        list.push({
            id: id("g"), date: t.start, due: t.start, topic: agendaTopic("onboarding", "", t.name),
            objectives: isHelper(t) ? "Get " + t.name + " set up: uniforms and PPE." : "Get " + t.name + " set up: uniforms and PPE, the tablet, fueling, defensive driving.",
            actions: ONBOARDING.filter(function (k) { return !isHelper(t) || DRIVER_ONLY.indexOf(k) === -1; }).map(function (k) {
                return { id: id("x"), text: milestoneName(k), who: t.trainer || "", done: !!steps[k], ref: "step:" + k };
            }),
            notes: "", outcome: "", links: link.slice(), auto: { trainee: t.id, kind: "onboarding" }, created: now, updated: now
        });
        PERIODS.forEach(function (p) {
            var label = p + " Day", d = obsDue(t.start, p);
            list.push({
                id: id("g"), date: d, due: d, topic: agendaTopic("obs", label, t.name),
                objectives: "", actions: [{ id: id("x"), text: "Observe " + t.name + " (" + label + ")", who: "", done: false, ref: "obs:" + label }],
                notes: "", outcome: "", links: link.slice(), auto: { trainee: t.id, kind: "obs", period: label }, created: now, updated: now
            });
        });
        saveAgenda(list);
    }

    // A new start date moves the items not yet done; a new name renames the ones still titled the old way
    function refreshAgendaItems(t, before) {
        var list = agendaList(), changed = false;
        list.forEach(function (it) {
            if (!it.auto || it.auto.trainee !== t.id) return;
            var done = (it.actions || []).length && it.actions.every(function (a) { return a.done; });
            if (before.start !== t.start && !done) {
                var d = agendaDate(it.auto.kind, it.auto.period, t.start);
                if (it.date !== d) { it.date = d; it.due = d; changed = true; }
            }
            if (before.name !== t.name && it.topic === agendaTopic(it.auto.kind, it.auto.period, before.name)) {
                it.topic = agendaTopic(it.auto.kind, it.auto.period, t.name);
                (it.actions || []).forEach(function (a) {
                    if (a.ref && a.ref.indexOf("obs:") === 0) a.text = "Observe " + t.name + " (" + it.auto.period + ")";
                });
                changed = true;
            }
            if (changed) it.updated = Date.now();
        });
        if (changed) saveAgenda(list);
    }

    // A deleted trainee's items go, unless something in them was ticked or written
    function removeAgendaItems(id) {
        var list = agendaList();
        var keep = list.filter(function (it) {
            if (!it.auto || it.auto.trainee !== id) return true;
            return (it.actions || []).some(function (a) { return a.done; }) || it.notes || it.outcome;
        });
        if (keep.length !== list.length) saveAgenda(keep);
    }

    // Milestones ticked here and observations made tick their agenda action items
    function syncAgenda(trainees, log) {
        var list = agendaList(), changed = false;
        var byId = {};
        trainees.forEach(function (t) { byId[t.id] = t; });
        list.forEach(function (it) {
            var t = it.auto && byId[it.auto.trainee];
            if (!t) return;
            if (it.auto.kind === "obs" && !(it.actions || []).every(function (a) { return a.done; })) {
                var due = agendaDate("obs", it.auto.period, t.start);
                if (due && (it.date !== due || it.due !== due)) { it.date = due; it.due = due; it.updated = Date.now(); changed = true; }
            }
            var obs = null;
            (it.actions || []).forEach(function (a) {
                if (!a.ref) return;
                var want = a.done;
                if (a.ref.indexOf("step:") === 0) want = !!(t.steps || {})[a.ref.slice(5)];
                else if (a.ref.indexOf("obs:") === 0) {
                    obs = obs || observations(t, log);
                    var o = obs.filter(function (x) { return x.label === a.ref.slice(4); })[0];
                    if (o && o.made) want = true;
                }
                if (want !== !!a.done) { a.done = want; changed = true; it.updated = Date.now(); }
            });
        });
        if (changed) saveAgenda(list);
    }

    /* ---------- Uniform sizes, under PPE and Uniforms ---------- */

    function sizesRow(t) {
        var sizes = t.sizes || {};
        var row = el("div", "tr-sizes");
        function field(label, input) {
            var wrap = el("div", "tr-size" + (label === "Shirt" ? " tr-size-shirt" : ""));
            var lab = el("label", null, label);
            input.id = "tr-size-" + t.id + "-" + label.toLowerCase().replace(/\W+/g, "-");
            lab.htmlFor = input.id;
            wrap.appendChild(lab);
            wrap.appendChild(input);
            row.appendChild(wrap);
        }
        function store(key, value) {
            update(t.id, function (x) {
                x.sizes = Object.assign({}, x.sizes);
                if (value) x.sizes[key] = value; else delete x.sizes[key];
            });
        }
        var shirt = el("select");
        shirt.appendChild(new Option("—", ""));
        SHIRT_SIZES.forEach(function (s) { shirt.appendChild(new Option(s, s)); });
        if (sizes.shirt && SHIRT_SIZES.indexOf(sizes.shirt) === -1) shirt.appendChild(new Option(sizes.shirt, sizes.shirt));
        shirt.value = sizes.shirt || "";
        shirt.addEventListener("change", function () { store("shirt", shirt.value); });
        field("Shirt", shirt);
        [["waist", "Pants Waist"], ["length", "Pants Length"]].forEach(function (p) {
            var input = el("input");
            input.type = "text";
            input.inputMode = "numeric";
            input.autocomplete = "off";
            input.value = sizes[p[0]] || "";
            input.addEventListener("change", function () { store(p[0], input.value.replace(/[^\d.]/g, "")); });
            field(p[1], input);
        });
        return row;
    }

    /* ---------- Phone numbers: 555-555-5555 as they're typed ---------- */

    // Ten digits, dashed after the 3rd and 6th. No area code starts with 1, so a leading 1
    // (the country code, "1 (484) ..." or "+1 484 ...") is dropped as it's typed or pasted.
    function formatPhone(text) {
        var d = String(text || "").replace(/\D/g, "").replace(/^1/, "");
        d = d.slice(0, 10);
        if (d.length > 6) return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
        if (d.length > 3) return d.slice(0, 3) + "-" + d.slice(3);
        return d;
    }

    function phoneDigits(text) {
        return String(text || "").replace(/\D/g, "").length;
    }

    Array.prototype.forEach.call(document.querySelectorAll("input[data-phone]"), function (input) {
        input.addEventListener("input", function () {
            // Keeps the cursor after the same digit when a dash goes in or comes out
            var caret = input.selectionStart == null ? input.value.length : input.selectionStart;
            var before = input.value.slice(0, caret).replace(/\D/g, "").length;
            var formatted = formatPhone(input.value);
            if (formatted === input.value) return;
            input.value = formatted;
            var pos = 0, seen = 0;
            while (pos < formatted.length && seen < before) {
                if (/\d/.test(formatted.charAt(pos))) seen++;
                pos++;
            }
            try { input.setSelectionRange(pos, pos); } catch (e) { /* not focused */ }
        });
    });

    var editingId = null;
    var expanded = {};

    STATUSES.forEach(function (s) {
        var o = document.createElement("option");
        o.value = s.value;
        o.textContent = s.label;
        f.status.appendChild(o);
    });

    /* ---------- Storage ---------- */

    function readList(key) {
        try {
            var data = JSON.parse(localStorage.getItem(key) || "[]");
            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
    }

    function load() {
        return readList(KEY);
    }

    // The same role on Trainee Observation (an older plain driver role picks by line of business there)
    function observationRole(role) {
        return {
            "res-rear-driver": "rear-driver-trainee",
            "res-helper": "helper-trainee",
            "com-fel-driver": "fel-driver-trainee",
            "com-roll-off-driver": "ro-driver-trainee",
            "helper-trainee": "helper-trainee"
        }[role] || "driver-trainee";
    }

    // The older two roles become the specific ones where the line of business says which
    // (a residential driver is rear load; a helper is residential). Commercial drivers wait for an edit.
    (function migrateRoles() {
        var list = load(), changed = false;
        list.forEach(function (t) {
            if (t.role === "helper-trainee") { t.role = "res-helper"; t.lob = "residential"; changed = true; }
            else if (t.role === "driver-trainee" && t.lob !== "commercial") { t.role = "res-rear-driver"; changed = true; }
        });
        if (changed) save(list);
    })();

    function save(list) {
        try {
            localStorage.setItem(KEY, JSON.stringify(list));
            return true;
        } catch (e) {
            document.getElementById("tr-storage-warning").hidden = false;
            return false;
        }
    }

    function update(id, fn) {
        var list = load();
        list.forEach(function (t) {
            if (t.id === id) {
                fn(t);
                t.updated = Date.now();
            }
        });
        save(list);
        render();
    }

    /* ---------- Dates ---------- */

    function ymd(d) {
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function parse(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    }

    function addDays(v, n) {
        var d = parse(v);
        if (!d) return "";
        d.setDate(d.getDate() + n);
        return ymd(d);
    }

    // When an observation is due: n days from the start, on a work day (work-days.js: a holiday
    // moves on a day, a Saturday back to Friday unless it's a holiday week's make-up day, a Sunday
    // on to Monday)
    function obsDue(start, n) {
        var v = addDays(start, n);
        return v && window.WorkDays ? WorkDays.due(v) : v;
    }

    function pretty(v) {
        var d = parse(v);
        if (!d) return "";
        return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric",
            year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
    }

    function usDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : "";
    }

    function today() {
        return ymd(new Date());
    }

    // Day 1 is the start date
    function dayOf(t) {
        var s = parse(t.start);
        if (!s) return 0;
        return Math.floor((parse(today()) - s) / DAY_MS) + 1;
    }

    /* ---------- Observations, from the Observation log ---------- */

    function same(a, b) {
        return String(a || "").trim().toLowerCase().replace(/\s+/g, " ") === String(b || "").trim().toLowerCase().replace(/\s+/g, " ");
    }

    // Each period: when it's due and the latest observation made for it (or null)
    function observations(t, log) {
        return PERIODS.map(function (n) {
            var label = n + " Day";
            var labels = [label].concat(PERIOD_ALIASES[label] || []);
            var made = log.filter(function (o) { return labels.indexOf(o.period) !== -1 && same(o.name, t.name); })
                .sort(function (a, b) { return b.created - a.created; })[0] || null;
            // No Date of Observation on the form: the day its PDF was made
            if (made && !made.date && made.created) made = Object.assign({}, made, { date: ymd(new Date(made.created)) });
            return { n: n, label: label, due: obsDue(t.start, n), made: made };
        });
    }

    function dueState(v) {
        var t = today();
        return v < t ? "overdue" : v === t ? "today" : "upcoming";
    }

    function active(t) {
        return t.status === "training" || t.status === "extended";
    }

    /* ---------- The list ---------- */

    // Phone (tap to call) and email (tap to write), side by side
    function contactLine(phone, email) {
        if (!phone && !email) return null;
        var p = el("p", "ac-contact");
        if (phone) {
            var tel = el("a", null, phone);
            tel.href = "tel:" + phone.replace(/[^\d+]/g, "");
            p.appendChild(tel);
        }
        if (email) {
            var mail = el("a", null, email);
            mail.href = "mailto:" + email;
            p.appendChild(mail);
        }
        return p;
    }

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    function labelOf(list, value) {
        var hit = list.filter(function (s) { return s.value === value; })[0];
        return hit ? hit.label : value;
    }

    function card(t, log) {
        var obs = observations(t, log);
        var next = obs.filter(function (o) { return !o.made; })[0] || null;
        var isActive = active(t);
        var state = isActive && next ? dueState(next.due) : "";
        var open = !!expanded[t.id];
        var c = el("article", "tr-card" + (state === "overdue" ? " is-overdue" : state === "today" ? " is-today" : "") +
            (isActive ? "" : " is-closed") + (open ? " is-open" : ""));

        /* ---- Head: name, role, progress, what's next; tap to open ---- */
        var head = el("button", "tr-head");
        head.type = "button";
        head.setAttribute("aria-expanded", String(open));
        head.appendChild(el("span", "tr-name", t.name));
        head.appendChild(el("span", "tr-sub", [ROLES[t.role] || t.role, ROLE_LOB[t.role] ? "" : LOBS[t.lob] || t.lob, t.transmission === "auto" ? "Auto only" : "", t.trainer ? "Mentor: " + t.trainer : ""].filter(Boolean).join(" · ")));
        var meta = el("span", "tr-meta");
        if (isActive) {
            var day = dayOf(t), last = PERIODS[PERIODS.length - 1];
            var prog = el("span", "tr-progress");
            prog.setAttribute("role", "img");
            prog.setAttribute("aria-label", "Day " + day + " of " + last);
            var fill = el("span", "tr-progress-fill");
            fill.style.width = Math.max(0, Math.min(100, day / last * 100)).toFixed(0) + "%";
            prog.appendChild(fill);
            meta.appendChild(prog);
            meta.appendChild(el("span", "tr-day", day < 1 ? "Starts " + pretty(t.start) : day > last ? "Day " + day + " (past " + last + ")" : "Day " + day + " of " + last));
            if (next) {
                var label = state === "overdue" ? next.label + " observation overdue: " : state === "today" ? next.label + " observation today: " : next.label + " observation ";
                meta.appendChild(el("span", "note-due" + (state !== "upcoming" ? " note-due-" + state : ""), label + pretty(next.due)));
            } else {
                meta.appendChild(el("span", "mt-chip tr-chip-ready", "All observations done: ready to sign off"));
            }
            if (t.status === "extended") meta.appendChild(el("span", "mt-chip", "Extended"));
        } else {
            meta.appendChild(el("span", "mt-chip" + (t.status === "signed" ? " tr-chip-ready" : ""),
                labelOf(STATUSES, t.status) + (t.status === "signed" && t.signedOff ? " " + pretty(t.signedOff) : "")));
        }
        head.appendChild(meta);
        head.addEventListener("click", function () {
            expanded[t.id] = !expanded[t.id];
            render();
        });
        c.appendChild(head);

        if (!open) return c;

        /* ---- Open: edit and delete at the top, across from the name; then the details ---- */
        c.classList.add("has-top-tools");
        var tools = el("div", "mt-entry-tools-row tr-top-tools");
        tools.appendChild(TrackerDialog.entryTools(t.name, function () { openForm(t); }, function () { remove(t); }));
        c.appendChild(tools);
        var body = el("div", "tr-body tr-detail");
        body.appendChild(el("p", "mt-entry-meta", ["Started " + pretty(t.start), labelOf(STATUSES, t.status),
            t.transmission ? "Transmission: " + TRANSMISSIONS[t.transmission] : ""].filter(Boolean).join(" · ")));
        if (t.notes) body.appendChild(el("p", "mt-entry-notes", t.notes));

        var reach = contactLine(t.phone, t.email);
        if (reach) body.appendChild(reach);

        var ec = t.emergency || {};
        if (ec.name || ec.phone || ec.email || ec.address) {
            var ecBox = el("div", "tr-ec");
            ecBox.appendChild(el("h3", "tr-section-title tr-ec-title", "Emergency Contact"));
            ecBox.appendChild(el("p", "tr-ec-who", [ec.name, ec.relation ? "(" + ec.relation + ")" : ""].filter(Boolean).join(" ")));
            var ecReach = contactLine(ec.phone, ec.email);
            if (ecReach) ecBox.appendChild(ecReach);
            if (ec.address) ecBox.appendChild(el("p", "mt-entry-meta", ec.address));
            body.appendChild(ecBox);
        }

        body.appendChild(docsSection(t));

        body.appendChild(el("h3", "tr-section-title", "Observations"));
        var table = el("div", "tr-obs");
        obs.forEach(function (o) {
            var row = el("div", "tr-obs-row" + (o.made ? " is-done" : ""));
            row.appendChild(el("span", "tr-obs-period", o.label));
            if (o.made) {
                row.appendChild(el("span", "tr-obs-when", o.made.date ? "Done " + pretty(o.made.date) : "Done"));
                if (o.made.pdf) {
                    var view = el("button", "mt-btn tr-obs-btn", "View PDF");
                    view.type = "button";
                    view.addEventListener("click", function () { viewPdf(o.made.pdf); });
                    row.appendChild(view);
                }
            } else {
                var st = isActive ? dueState(o.due) : "";
                row.appendChild(el("span", "tr-obs-when" + (st === "overdue" ? " is-overdue" : st === "today" ? " is-today" : ""),
                    (st === "overdue" ? "Overdue, was due " : "Due ") + pretty(o.due)));
                if (isActive) {
                    var go = el("button", "mt-btn tr-obs-btn" + (o === next ? " is-next" : ""), "Observe");
                    go.type = "button";
                    go.addEventListener("click", function () { observe(t, o); });
                    row.appendChild(go);
                }
            }
            table.appendChild(row);
        });
        body.appendChild(table);

        body.appendChild(el("h3", "tr-section-title", "Training Milestones"));
        var steps = el("div", "tr-steps");
        milestonesFor(t).forEach(function (m) {
            var done = (t.steps || {})[m[0]];
            var row = el("div", "mt-entry-contacted tr-step");
            var box = el("input");
            box.type = "checkbox";
            box.id = "tr-step-" + t.id + "-" + m[0];
            box.checked = !!done;
            box.addEventListener("change", function () {
                update(t.id, function (x) {
                    x.steps = Object.assign({}, x.steps);
                    if (box.checked) x.steps[m[0]] = today();
                    else delete x.steps[m[0]];
                });
            });
            var lab = el("label", null, m[1]);
            lab.htmlFor = box.id;
            row.appendChild(box);
            row.appendChild(lab);
            if (done) row.appendChild(el("span", "tr-step-date", pretty(done)));
            steps.appendChild(row);
            if (m[0] === "uniforms") steps.appendChild(sizesRow(t));
        });
        body.appendChild(steps);

        body.appendChild(agendaSection("trainee", t.id));
        if (isActive && !agendaItemsFor(t.id).length) {
            var addRem = el("button", "mt-btn tr-add-reminders", "Add Agenda Reminders");
            addRem.type = "button";
            addRem.addEventListener("click", function () {
                createAgendaItems(t);
                render();
            });
            body.appendChild(addRem);
        }

        var actions = el("div", "form-actions tr-actions");
        var sign = el("button", "generate-pdf", "Sign-Off PDF");
        sign.type = "button";
        sign.addEventListener("click", function () { signOff(t, obs, sign); });
        actions.appendChild(sign);
        body.appendChild(actions);

        c.appendChild(body);
        return c;
    }

    function render() {
        var trainees = load();
        var log = readList(LOG_KEY);
        syncAgenda(trainees, log);
        var term = searchEl.value.trim().toLowerCase();
        var show = filterEl.value;
        var shown = trainees.filter(function (t) {
            var kind = active(t) ? "active" : t.status;
            return (!show || kind === show) &&
                (!term || (t.name + " " + (t.trainer || "")).toLowerCase().indexOf(term) !== -1);
        });
        // Soonest observation due first; the rest by name
        function nextDue(t) {
            if (!active(t)) return "9999";
            var n = observations(t, log).filter(function (o) { return !o.made; })[0];
            return n ? n.due : "9998";
        }
        shown.sort(function (a, b) {
            var x = nextDue(a), y = nextDue(b);
            return x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name);
        });

        listEl.textContent = "";
        shown.forEach(function (t) { listEl.appendChild(card(t, log)); });

        var activeCount = trainees.filter(active).length;
        var due = trainees.filter(active).filter(function (t) {
            var n = observations(t, log).filter(function (o) { return !o.made; })[0];
            return n && n.due <= today();
        }).length;
        if (!trainees.length) countEl.textContent = "No trainees yet. Tap + Add Trainee to start the roster.";
        else if (!shown.length) countEl.textContent = "No trainees match.";
        else countEl.textContent = activeCount + " in training" + (due ? ", " + due + " with an observation due today or overdue" : "") +
            (shown.length !== activeCount ? " · showing " + shown.length : "") + ".";
    }


    /* ---------- Agenda items linked to this trainee (agenda.js), soonest day first ---------- */

    function agendaSection(type, id) {
        var items = readList("fleetMgrAgenda").filter(function (it) {
            return (it.links || []).some(function (l) { return l.type === type && l.id === id; });
        }).sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); });
        var box = el("div", "ag-linked");
        box.appendChild(el("h3", "tr-section-title", "Agenda"));
        if (!items.length) {
            box.appendChild(el("p", "mt-entry-meta", "Nothing on the Agenda yet. Link an agenda item to it under Linked to."));
            return box;
        }
        items.forEach(function (it) {
            var open = (it.actions || []).filter(function (a) { return a && a.text && !a.done; }).length;
            var b = el("button", "ag-linked-item");
            b.type = "button";
            b.appendChild(el("span", "mt-prev-date", pretty(it.date)));
            b.appendChild(el("span", "ag-linked-topic", it.topic || "(no topic)"));
            if (open) b.appendChild(el("span", "ag-linked-open", open + " open"));
            b.addEventListener("click", function () {
                var href = "agenda.html?day=" + encodeURIComponent(it.date) + "&item=" + encodeURIComponent(it.id);
                var tabs = null;
                try { tabs = window.top.RouteIQTabs; } catch (e) { /* not inside the app */ }
                if (tabs) tabs.open(href);
                else location.href = href;
            });
            box.appendChild(b);
        });
        return box;
    }

    /* ---------- Add / edit ---------- */

    var dialog = TrackerDialog(document.getElementById("tr-dialog"), {
        focus: f.name,
        onClose: function () { editingId = null; }
    });

    function openForm(t) {
        editingId = t ? t.id : null;
        titleEl.textContent = t ? "Edit Trainee" : "Add Trainee";
        f.name.value = t ? t.name : "";
        f.lob.value = t ? t.lob : "residential";
        f.role.value = t && ROLE_LOB[t.role] ? t.role : "";
        // An older "Driver Trainee" opens on its line's first role, to be checked before saving
        if (!f.role.value) f.lob.dispatchEvent(new Event("change"));
        f.trans.value = t ? t.transmission || "" : "";
        f.start.value = t ? t.start : today();
        f.trainer.value = t ? t.trainer || "" : "";
        f.status.value = t ? t.status : "training";
        f.notes.value = t ? t.notes || "" : "";
        var ec = (t && t.emergency) || {};
        f.phone.value = t ? formatPhone(t.phone) : "";
        f.email.value = t ? t.email || "" : "";
        f.ecName.value = ec.name || "";
        f.ecRelation.value = ec.relation || "";
        f.ecPhone.value = formatPhone(ec.phone);
        f.ecAddress.value = ec.address || "";
        f.ecEmail.value = ec.email || "";
        var dl = (t && t.license) || {}, med = (t && t.medical) || {};
        f.dlNumber.value = dl.number || "";
        f.dlClass.value = dl.class || "";
        f.dlExpires.value = dl.expires || "";
        Array.prototype.forEach.call(endorseBoxes, function (b) { b.checked = (dl.endorsements || []).indexOf(b.value) !== -1; });
        f.medIssued.value = med.issued || "";
        f.medExpires.value = med.expires || "";
        [f.dlExpires, f.medIssued, f.medExpires].forEach(function (i) { i.dispatchEvent(new Event("change", { bubbles: true })); });
        syncEndorse();
        statusField.hidden = !t;
        deleteBtn.hidden = !t;
        errorEl.hidden = true;
        dialog.open();
    }

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        var name = f.name.value.trim().replace(/\s+/g, " ");
        if (!name || !f.start.value) {
            errorEl.textContent = "A name and a start date are needed.";
            errorEl.hidden = false;
            return;
        }
        var shortPhone = [[f.phone, "The phone number"], [f.ecPhone, "The emergency contact's phone number"]].filter(function (p) {
            var n = phoneDigits(p[0].value);
            return n > 0 && n < 10;
        })[0];
        if (shortPhone) {
            errorEl.textContent = shortPhone[1] + " needs all 10 digits (555-555-5555).";
            errorEl.hidden = false;
            shortPhone[0].focus();
            return;
        }
        var list = load();
        var t = editingId ? list.filter(function (x) { return x.id === editingId; })[0] : null;
        var isNew = !t, before = t ? { name: t.name, start: t.start } : null;
        if (!t) {
            t = { id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), steps: {}, created: Date.now(), status: "training" };
            list.push(t);
            expanded[t.id] = true;
        } else {
            t.status = f.status.value;
            if (t.status === "signed" && !t.signedOff) t.signedOff = today();
        }
        t.name = name;
        t.lob = f.lob.value;
        t.role = f.role.value;
        t.transmission = f.trans.value;
        t.start = f.start.value;
        t.trainer = f.trainer.value.trim();
        t.notes = f.notes.value.trim();
        t.phone = formatPhone(f.phone.value);
        t.email = f.email.value.trim();
        t.emergency = {
            name: f.ecName.value.trim().replace(/\s+/g, " "),
            relation: f.ecRelation.value.trim(),
            phone: formatPhone(f.ecPhone.value),
            address: f.ecAddress.value.trim().replace(/\s+/g, " "),
            email: f.ecEmail.value.trim()
        };
        t.license = {
            number: f.dlNumber.value.trim().toUpperCase(),
            class: f.dlClass.value,
            expires: f.dlExpires.value,
            endorsements: /^[ABC]$/.test(f.dlClass.value)
                ? Array.prototype.filter.call(endorseBoxes, function (b) { return b.checked; }).map(function (b) { return b.value; }) : []
        };
        t.medical = { issued: f.medIssued.value, expires: f.medExpires.value };
        t.updated = Date.now();
        if (save(list)) {
            if (isNew) createAgendaItems(t);
            else if (before.name !== t.name || before.start !== t.start) refreshAgendaItems(t, before);
            dialog.close();
            render();
            if (scanAfterSave) scanDocs(t);
        }
        scanAfterSave = false;
    });

    // Save and Scan: the trainee is saved (or the form says what's missing), then DQ Documents opens
    var scanAfterSave = false;
    document.getElementById("tr-scan-docs").addEventListener("click", function () {
        scanAfterSave = true;
        if (form.requestSubmit) form.requestSubmit();
        else form.dispatchEvent(new Event("submit", { cancelable: true }));
        scanAfterSave = false;
    });

    /* ---------- DQ Documents: the license and medical card photographed, filled in ---------- */

    function scanDocs(t) {
        var tabs = null;
        try { tabs = window.top.RouteIQTabs; } catch (e) { /* not inside the app */ }
        if (tabs && tabs.openNew) tabs.openNew("dq-docs.html", { "dq-name": t.name });
        else location.href = "dq-docs.html";
    }

    // A date with how close it is: expired, or within 30 days
    function expiryText(v) {
        if (!v) return null;
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
        if (!m) return { text: v, cls: "" };
        var days = Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(new Date().toDateString())) / 86400000);
        return {
            text: pretty(v) + (days < 0 ? " (expired)" : days <= 30 ? " (expires soon)" : ""),
            cls: days < 0 ? "tr-expired" : days <= 30 ? "tr-expiring" : ""
        };
    }

    function docsSection(t) {
        var box = el("div", "tr-docs");
        box.appendChild(el("h3", "tr-section-title", "License and Medical Card"));
        var dl = t.license || {}, med = t.medical || {};
        function line(label, parts, exp) {
            var p = el("p", "mt-entry-meta");
            p.appendChild(document.createTextNode(label + ": " + (parts.filter(Boolean).join(" · ") || "not entered")));
            if (exp) {
                p.appendChild(document.createTextNode(" · Expires "));
                p.appendChild(el("span", exp.cls, exp.text));
            }
            box.appendChild(p);
        }
        var cdl = /^[ABC]$/.test(dl.class || "");
        line("License", [DL_CLASSES[dl.class] || "", dl.number ? "No. " + dl.number : "",
            cdl ? "Endorsements: " + ((dl.endorsements || []).join(", ") || "none") : ""], expiryText(dl.expires));
        line("Medical card", [med.issued ? "Issued " + pretty(med.issued) : ""], expiryText(med.expires));
        var scan = el("button", "mt-btn tr-scan-btn", "Scan License and Med Card");
        scan.type = "button";
        scan.addEventListener("click", function () { scanDocs(t); });
        box.appendChild(scan);
        return box;
    }

    function remove(t) {
        TrackerDialog.confirmDelete({
            title: "Delete this trainee?",
            message: t.name + " comes off the roster. Their observation PDFs stay in Saved PDFs.",
            confirmLabel: "Delete Trainee"
        }, function () {
            save(load().filter(function (x) { return x.id !== t.id; }));
            removeAgendaItems(t.id);
            render();
        });
    }

    deleteBtn.addEventListener("click", function () {
        var t = load().filter(function (x) { return x.id === editingId; })[0];
        if (!t) return;
        dialog.close();
        remove(t);
    });

    /* ---------- Observe: Trainee Observation, filled in ---------- */

    function observe(t, o) {
        var prefill = { "obs-lob": t.lob, "obs-role": observationRole(t.role), "training-period": o.label, "emp-name": t.name };
        var tabs = null;
        try { tabs = window.top.RouteIQTabs; } catch (e) { /* not inside the app */ }
        if (tabs && tabs.openNew) tabs.openNew("observation.html?trainee=1", prefill);
        else location.href = "observation.html?trainee=1";
    }

    // An observation's PDF, from Saved PDFs, in the app's viewer
    function viewPdf(name) {
        if (!window.PdfStore) return;
        PdfStore.list().then(function (rows) {
            var hit = rows.filter(function (r) { return r.name === name; })[0];
            if (!hit) {
                alert("That PDF is no longer in Saved PDFs (it keeps the newest 100).");
                return null;
            }
            return PdfStore.get(hit.id).then(function (rec) {
                var file = new File([rec.blob], rec.name, { type: "application/pdf" });
                var viewer = null;
                try { viewer = window.top.PdfViewer; } catch (e) { /* not inside the app */ }
                if (viewer) viewer.open(file);
                else window.open(URL.createObjectURL(file));
            });
        });
    }

    /* ---------- Sign-Off PDF ---------- */

    var NAVY = [4, 57, 96], GREEN = [4, 102, 53], INK = [26, 26, 26], GRAY = [110, 118, 126];
    var RULE = [214, 222, 230], TINT = [244, 247, 250];
    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;
    var PDF_TITLE = "Training Sign-Off";

    function loadImage(url) {
        return fetch(url)
            .then(function (r) { return r.blob(); })
            .then(function (blob) {
                return new Promise(function (resolve, reject) {
                    var reader = new FileReader();
                    reader.onload = function () { resolve(reader.result); };
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });
            })
            .catch(function () { return null; });
    }

    function buildPdf(t, obs, logo) {
        var doc = new window.jspdf.jsPDF({ unit: "pt", format: "letter" });
        var y = M;
        function color(fn, c) { doc[fn](c[0], c[1], c[2]); }
        function font(style, size, c) {
            doc.setFont("helvetica", style);
            doc.setFontSize(size);
            color("setTextColor", c || INK);
        }
        function ensure(h) {
            if (y + h <= BOTTOM) return;
            doc.addPage();
            y = M;
        }
        function bar(title) {
            ensure(70);
            y += 6;
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, 14, "F");
            font("bold", 8, [255, 255, 255]);
            doc.text(title, M + 8, y + 10);
            y += 20;
        }
        function para(str, size, style, c) {
            font(style || "normal", size || 9, c);
            var lh = (size || 9) * 1.3;
            doc.splitTextToSize(String(str), CONTENT_W).forEach(function (line) {
                ensure(lh);
                doc.text(line, M, y + lh - 2);
                y += lh;
            });
        }
        function check(x, on) {
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.rect(x, y + 1, 9, 9, "S");
            if (on) {
                doc.setLineWidth(1.4);
                doc.line(x + 2, y + 5.5, x + 4, y + 8);
                doc.line(x + 4, y + 8, x + 7.5, y + 2.5);
            }
        }

        /* ---- Header ---- */
        var brand = window.RouteIQBrand || {};
        if (logo) doc.addImage(logo, "PNG", M - 3, y - 3, 38, 38);
        var titleX = logo ? M + 42 : M;
        font("bold", 14, NAVY);
        doc.text(PDF_TITLE, titleX, y + 16);
        if (brand.company) {
            font("normal", 7, GRAY);
            doc.text(brand.company, titleX, y + 27);
        }
        y += 38;
        color("setFillColor", GREEN);
        doc.rect(M, y, CONTENT_W, 2, "F");
        y += 8;

        /* ---- Panel ---- */
        var panelTop = y, panelH = 88;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        font("bold", 6.5, NAVY);
        doc.text("TRAINEE INFORMATION", M + 10, y + 10);
        y += 14;
        var GAP = 16, w = (CONTENT_W - 20 - GAP * 2) / 3;
        function cell(label, value, i) {
            var x = M + 10 + (w + GAP) * i;
            font("normal", 6, GRAY);
            doc.text(label.toUpperCase(), x, y + 7);
            font("bold", 9, INK);
            doc.text(doc.splitTextToSize(value || "—", w)[0], x, y + 17);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.5);
            doc.line(x, y + 20, x + w, y + 20);
        }
        cell("Trainee", t.name, 0);
        cell("Role", ROLES[t.role] || t.role, 1);
        cell("L.O.B.", LOBS[t.lob] || t.lob, 2);
        y += 24;
        cell("Start Date", usDate(t.start), 0);
        cell("Mentor", t.trainer, 1);
        cell("Sign-Off Date", usDate(today()), 2);
        y += 24;
        cell("Transmission Restriction", TRANSMISSIONS[t.transmission], 0);
        cell("Phone", t.phone, 1);
        cell("Email", t.email, 2);
        y = panelTop + panelH + 4;

        /* ---- Observations ---- */
        bar("OBSERVATIONS");
        obs.forEach(function (o) {
            ensure(16);
            check(M + 4, !!o.made);
            font("bold", 9, INK);
            doc.text(o.label + " Observation", M + 20, y + 9);
            font("normal", 9, o.made ? INK : GRAY);
            doc.text("Due " + usDate(o.due), M + 190, y + 9);
            doc.text(o.made ? "Observed " + usDate(o.made.date) : "Not done", M + 300, y + 9);
            y += 16;
        });
        y += 4;

        /* ---- Milestones ---- */
        bar("TRAINING MILESTONES");
        milestonesFor(t).forEach(function (m) {
            var done = (t.steps || {})[m[0]];
            ensure(16);
            check(M + 4, !!done);
            font(done ? "bold" : "normal", 9, done ? INK : GRAY);
            doc.text(m[1], M + 20, y + 9);
            if (done) {
                font("normal", 9, INK);
                doc.text(usDate(done), M + 300, y + 9);
            }
            y += 16;
            var sz = t.sizes || {};
            if (m[0] === "uniforms" && (sz.shirt || sz.waist || sz.length)) {
                ensure(14);
                font("normal", 8.5, INK);
                doc.text("Shirt " + (sz.shirt || "—") + "   ·   Pants " + (sz.waist || "—") + " x " + (sz.length || "—"), M + 20, y + 7);
                y += 14;
            }
        });
        y += 4;

        /* ---- Notes ---- */
        bar("NOTES");
        if (t.notes) para(t.notes);
        else {
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            for (var i = 0; i < 3; i++) {
                y += 22;
                doc.line(M, y, M + CONTENT_W, y);
            }
            y += 6;
        }

        /* ---- Signatures: the manager's drawn (My Signature), the trainer and trainee by hand ---- */
        ensure(230);
        bar("SIGNATURES");
        var sigW = CONTENT_W - 150, dateX = M + sigW + 24, dateW = CONTENT_W - sigW - 24, boxH = 36;
        var mine = window.RouteIQSignature ? window.RouteIQSignature.load() : null;
        function signLine(label, name, date, image) {
            y += 4;
            if (image) {
                var pr = doc.getImageProperties(image);
                var scale = Math.min((sigW - 10) / pr.width, (boxH - 4) / pr.height);
                doc.addImage(image, "PNG", M + 4, y + boxH - 4 - pr.height * scale, pr.width * scale, pr.height * scale, undefined, "FAST");
            }
            color("setDrawColor", NAVY);
            doc.setLineWidth(0.8);
            doc.line(M, y + boxH, M + sigW, y + boxH);
            doc.line(dateX, y + boxH, dateX + dateW, y + boxH);
            if (date) {
                font("bold", 9, INK);
                doc.text(date, dateX + 2, y + boxH - 4);
            }
            font("bold", 6.5, NAVY);
            doc.text(label.toUpperCase(), M, y + boxH + 9);
            doc.text("DATE", dateX, y + boxH + 9);
            if (name) {
                font("normal", 7.5, INK);
                doc.text(name, M + doc.getTextWidth(label.toUpperCase()) + 30, y + boxH + 9);
            }
            y += boxH + 22;
        }
        signLine("Manager Signature", mine && mine.name, mine && mine.sig ? usDate(today()) : "", mine && mine.sig);
        signLine("Mentor Signature", t.trainer, "", null);
        signLine("Trainee Signature", t.name, "", null);
        para("Signatures confirm the training above was completed.", 7.5, "italic", GRAY);

        /* ---- Footer ---- */
        var pages = doc.getNumberOfPages();
        var footer = [PDF_TITLE, t.name, usDate(today())].filter(Boolean).join("  ·  ");
        for (var pg = 1; pg <= pages; pg++) {
            doc.setPage(pg);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.5);
            doc.line(M, PAGE_H - 28, PAGE_W - M, PAGE_H - 28);
            font("normal", 6.5, GRAY);
            doc.text(footer, M, PAGE_H - 17);
            doc.text("Page " + pg + " of " + pages, PAGE_W - M, PAGE_H - 17, { align: "right" });
        }
        return doc;
    }

    function signOff(t, obs, button) {
        if (!window.jspdf) {
            alert("Sorry, the PDF could not be created.");
            return;
        }
        var missing = obs.filter(function (o) { return !o.made; }).length;
        if (missing && !confirm(t.name + " has " + missing + " observation" + (missing === 1 ? "" : "s") + " not done yet. Make the sign-off PDF anyway?")) return;
        var label = button.textContent;
        button.disabled = true;
        button.textContent = "Generating…";
        loadImage((window.RouteIQBrand || {}).logo || "assets/icons/ew-logo-192.png").then(function (logo) {
            var doc = buildPdf(t, obs, logo);
            var name = [PDF_TITLE, t.name, today()].join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
            doc.save(name);
            if (window.PdfStore) PdfStore.add(name, doc.output("blob")).catch(function () {});
            if (active(t) && confirm("Mark " + t.name + " as signed off? They move to the Signed off list.")) {
                update(t.id, function (x) {
                    x.status = "signed";
                    x.signedOff = today();
                });
            }
        }).catch(function (err) {
            console.error(err);
            alert("Sorry, the PDF could not be created.");
        }).then(function () {
            button.disabled = false;
            button.textContent = label;
        });
    }

    /* ---------- Wiring ---------- */

    document.getElementById("tr-new").addEventListener("click", function () { openForm(null); });
    searchEl.addEventListener("input", render);
    filterEl.addEventListener("change", render);
    // An observation made in another tab, or a restore
    window.addEventListener("storage", function (e) {
        if (e.key === KEY || e.key === LOG_KEY || e.key === "fleetMgrAgenda" || e.key === null) render();
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) render(); });

    render();
})();
