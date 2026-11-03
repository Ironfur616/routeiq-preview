/* Commercial Accounts (accounts.html, Commercial → Commercial Accounts, 2026-11-02): one card per
   account, with its service, container size, pickup days, contact (tap to call or email), a review
   / renewal date that turns amber on the day and red once it's passed, notes, an onboarding
   checklist, dated site visits, and the Service Requests logged at its address (read from Service
   Requests, matched the way that page groups addresses). Kept on this tablet in localStorage
   (fleetMgrAccounts), so it's in backups. */
(function () {
    "use strict";

    var KEY = "fleetMgrAccounts";
    var REQUESTS_KEY = "fleetMgrMissed";
    var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var ONBOARDING = [
        ["agreement", "Service agreement signed"],
        ["container", "Container delivered"],
        ["route", "Added to a route"],
        ["first", "First pickup confirmed"]
    ];
    var REQUEST_STATUS = { open: "Open", notified: "Customer notified", district_notified: "Collections area notified",
        rca: "Under RCA Investigation", resolved: "Resolved" };
    var SUFFIXES = {
        street: "st", avenue: "ave", road: "rd", drive: "dr", lane: "ln", court: "ct",
        boulevard: "blvd", place: "pl", circle: "cir", terrace: "ter", highway: "hwy"
    };

    var listEl = document.getElementById("ac-list");
    var countEl = document.getElementById("ac-count");
    var searchEl = document.getElementById("ac-search");
    var filterEl = document.getElementById("ac-filter");
    var form = document.getElementById("ac-form");
    var titleEl = document.getElementById("ac-form-title");
    var errorEl = document.getElementById("ac-error");
    var deleteBtn = document.getElementById("ac-delete");
    var daysEl = document.getElementById("ac-days");
    var f = {
        name: document.getElementById("ac-name"),
        address: document.getElementById("ac-address"),
        city: document.getElementById("ac-city"),
        service: document.getElementById("ac-service"),
        size: document.getElementById("ac-size"),
        contact: document.getElementById("ac-contact"),
        phone: document.getElementById("ac-phone"),
        email: document.getElementById("ac-email"),
        review: document.getElementById("ac-review"),
        status: document.getElementById("ac-status"),
        notes: document.getElementById("ac-notes")
    };

    var editingId = null;
    var expanded = {};

    DAYS.forEach(function (d) {
        var label = document.createElement("label");
        label.className = "ac-day";
        var box = document.createElement("input");
        box.type = "checkbox";
        box.value = d;
        label.appendChild(box);
        label.appendChild(document.createTextNode(" " + d));
        daysEl.appendChild(label);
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

    function save(list) {
        try {
            localStorage.setItem(KEY, JSON.stringify(list));
            return true;
        } catch (e) {
            document.getElementById("ac-storage-warning").hidden = false;
            return false;
        }
    }

    function update(id, fn) {
        var list = load();
        list.forEach(function (a) {
            if (a.id === id) {
                fn(a);
                a.updated = Date.now();
            }
        });
        save(list);
        render();
    }

    function newId(p) {
        return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }

    /* ---------- Dates and addresses ---------- */

    function today() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function pretty(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        if (!m) return "";
        var d = new Date(+m[1], +m[2] - 1, +m[3]);
        return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric",
            year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
    }

    function addressKey(text) {
        return String(text || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean)
            .map(function (w) { return SUFFIXES[w] || w; }).join(" ");
    }

    function tidy(v) {
        return window.RouteLookup && RouteLookup.tidy ? RouteLookup.tidy(v) : String(v || "").trim();
    }

    // Requests at the account's address ("450 W Chestnut St" also finds "450 W. Chestnut St Washington")
    function requestsFor(a, requests) {
        var key = addressKey(a.address);
        if (!key) return [];
        return requests.filter(function (r) {
            var k = addressKey(r.address);
            return k === key || k.indexOf(key + " ") === 0;
        }).sort(function (x, y) { return (y.date || "").localeCompare(x.date || "") || (y.created || 0) - (x.created || 0); });
    }

    /* ---------- The list ---------- */

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    function reviewState(a) {
        if (!a.review || a.status === "closed") return "";
        var t = today();
        return a.review < t ? "overdue" : a.review === t ? "today" : "upcoming";
    }

    function card(a, requests) {
        var reqs = requestsFor(a, requests);
        var openReqs = reqs.filter(function (r) { return r.status !== "resolved"; });
        var state = reviewState(a);
        var open = !!expanded[a.id];
        var c = el("article", "tr-card" + (state === "overdue" ? " is-overdue" : state === "today" ? " is-today" : "") +
            (a.status === "closed" ? " is-closed" : "") + (open ? " is-open" : ""));

        var head = el("button", "tr-head");
        head.type = "button";
        head.setAttribute("aria-expanded", String(open));
        head.appendChild(el("span", "tr-name", a.name));
        var where = [a.address, a.city].filter(Boolean).join(", ");
        if (where) head.appendChild(el("span", "tr-sub", where));
        head.appendChild(el("span", "tr-sub", [a.service, a.size, (a.days || []).join(", ")].filter(Boolean).join(" · ")));
        var meta = el("span", "tr-meta");
        if (a.review && a.status !== "closed") {
            var label = state === "overdue" ? "Review overdue: " : state === "today" ? "Review today: " : "Review ";
            meta.appendChild(el("span", "note-due" + (state !== "upcoming" ? " note-due-" + state : ""), label + pretty(a.review)));
        }
        if (openReqs.length) meta.appendChild(el("span", "mt-chip mt-chip-repeat", openReqs.length + " open service request" + (openReqs.length === 1 ? "" : "s")));
        var onboarded = ONBOARDING.filter(function (o) { return (a.onboard || {})[o[0]]; }).length;
        if (onboarded < ONBOARDING.length && a.status !== "closed") meta.appendChild(el("span", "mt-chip", "Onboarding " + onboarded + " of " + ONBOARDING.length));
        if (a.status === "closed") meta.appendChild(el("span", "mt-chip", "Closed"));
        if (meta.childNodes.length) head.appendChild(meta);
        head.addEventListener("click", function () {
            expanded[a.id] = !expanded[a.id];
            render();
        });
        c.appendChild(head);
        if (!open) return c;

        var body = el("div", "tr-body");
        var tools = el("div", "mt-entry-tools-row");
        tools.appendChild(TrackerDialog.entryTools(a.name, function () { openForm(a); }, function () { remove(a); }));
        body.appendChild(tools);

        // Contact: tap to call or email
        if (a.contact || a.phone || a.email) {
            var contact = el("p", "mt-entry-meta ac-contact");
            if (a.contact) contact.appendChild(el("span", null, a.contact));
            if (a.phone) {
                var tel = el("a", null, a.phone);
                tel.href = "tel:" + a.phone.replace(/[^\d+]/g, "");
                contact.appendChild(tel);
            }
            if (a.email) {
                var mail = el("a", null, a.email);
                mail.href = "mailto:" + a.email;
                contact.appendChild(mail);
            }
            body.appendChild(contact);
        }
        if (a.notes) body.appendChild(el("p", "mt-entry-notes", a.notes));

        body.appendChild(el("h3", "tr-section-title", "Onboarding"));
        var steps = el("div", "tr-steps");
        ONBOARDING.forEach(function (o) {
            var done = (a.onboard || {})[o[0]];
            var row = el("div", "mt-entry-contacted tr-step");
            var box = el("input");
            box.type = "checkbox";
            box.id = "ac-ob-" + a.id + "-" + o[0];
            box.checked = !!done;
            box.addEventListener("change", function () {
                update(a.id, function (x) {
                    x.onboard = Object.assign({}, x.onboard);
                    if (box.checked) x.onboard[o[0]] = today();
                    else delete x.onboard[o[0]];
                });
            });
            var lab = el("label", null, o[1]);
            lab.htmlFor = box.id;
            row.appendChild(box);
            row.appendChild(lab);
            if (done) row.appendChild(el("span", "tr-step-date", pretty(done)));
            steps.appendChild(row);
        });
        body.appendChild(steps);

        body.appendChild(el("h3", "tr-section-title", "Site Visits"));
        var visits = (a.visits || []).slice().sort(function (x, y) { return (y.date || "").localeCompare(x.date || ""); });
        if (!visits.length) body.appendChild(el("p", "mt-entry-meta", "No visits noted yet."));
        visits.forEach(function (v) {
            var item = el("div", "ac-visit");
            var top = el("p", "ac-visit-head");
            top.appendChild(el("span", "mt-prev-date", pretty(v.date)));
            var del = el("button", "ac-visit-remove", "Remove");
            del.type = "button";
            del.addEventListener("click", function () {
                TrackerDialog.confirmDelete({ title: "Remove this visit?", message: pretty(v.date), confirmLabel: "Remove Visit" }, function () {
                    update(a.id, function (x) { x.visits = (x.visits || []).filter(function (y) { return y.id !== v.id; }); });
                });
            });
            top.appendChild(del);
            item.appendChild(top);
            if (v.text) item.appendChild(el("p", "mt-entry-notes", v.text));
            body.appendChild(item);
        });
        // A new visit: its date and what happened, added in place
        var add = el("div", "ac-visit-add");
        var dateId = "ac-visit-date-" + a.id, textId = "ac-visit-text-" + a.id;
        var dField = el("div", "field");
        var dLabel = el("label", null, "Visit date");
        dLabel.htmlFor = dateId;
        var dInput = el("input");
        dInput.type = "date";
        dInput.id = dateId;
        dInput.value = today();
        dField.appendChild(dLabel);
        dField.appendChild(dInput);
        var tField = el("div", "field field-wide");
        var tLabel = el("label", null, "What happened");
        tLabel.htmlFor = textId;
        var tInput = el("textarea");
        tInput.id = textId;
        tInput.rows = 2;
        tField.appendChild(tLabel);
        tField.appendChild(tInput);
        var addBtn = el("button", "mt-btn", "Add Visit");
        addBtn.type = "button";
        addBtn.addEventListener("click", function () {
            if (!tInput.value.trim() && !dInput.value) return;
            update(a.id, function (x) {
                x.visits = (x.visits || []).concat([{ id: newId("v"), date: dInput.value || today(), text: tInput.value.trim() }]);
            });
        });
        add.appendChild(dField);
        add.appendChild(tField);
        add.appendChild(addBtn);
        body.appendChild(add);

        body.appendChild(agendaSection("account", a.id));

        body.appendChild(el("h3", "tr-section-title", "Service Requests at this address"));
        if (!a.address) body.appendChild(el("p", "mt-entry-meta", "Add the account's address to see its service requests."));
        else if (!reqs.length) body.appendChild(el("p", "mt-entry-meta", "None logged."));
        reqs.forEach(function (r) {
            var item = el("div", "ac-request mt-status-" + r.status);
            var top = el("p", "ac-visit-head");
            top.appendChild(el("span", "mt-prev-date", pretty(r.date)));
            top.appendChild(el("span", "mt-prev-status", REQUEST_STATUS[r.status] || r.status));
            item.appendChild(top);
            var what = (r.reasons || []).join(", ");
            if (what) item.appendChild(el("p", "mt-entry-meta", what));
            if (r.notes) item.appendChild(el("p", "mt-entry-notes", r.notes));
            body.appendChild(item);
        });

        c.appendChild(body);
        return c;
    }

    function render() {
        var accounts = load();
        var requests = readList(REQUESTS_KEY);
        var term = searchEl.value.trim().toLowerCase();
        var show = filterEl.value;
        var shown = accounts.filter(function (a) {
            var kind = a.status === "closed" ? "closed" : "active";
            var hay = [a.name, a.address, a.city, a.contact, a.service, a.notes].join(" ").toLowerCase();
            return (!show || kind === show) && (!term || hay.indexOf(term) !== -1);
        }).sort(function (x, y) {
            // Reviews due first (soonest first), then by name
            var rx = x.review && x.status !== "closed" ? x.review : "9999", ry = y.review && y.status !== "closed" ? y.review : "9999";
            return rx < ry ? -1 : rx > ry ? 1 : x.name.localeCompare(y.name);
        });

        listEl.textContent = "";
        shown.forEach(function (a) { listEl.appendChild(card(a, requests)); });

        var activeN = accounts.filter(function (a) { return a.status !== "closed"; }).length;
        var due = accounts.filter(function (a) { var s = reviewState(a); return s === "overdue" || s === "today"; }).length;
        if (!accounts.length) countEl.textContent = "No accounts yet. Tap + Add Account to start the list.";
        else if (!shown.length) countEl.textContent = "No accounts match.";
        else countEl.textContent = activeN + " active account" + (activeN === 1 ? "" : "s") +
            (due ? ", " + due + " with a review due today or overdue" : "") + (shown.length !== activeN ? " · showing " + shown.length : "") + ".";
    }


    /* ---------- Agenda items linked to this account (agenda.js), newest day first ---------- */

    function agendaSection(type, id) {
        var items = readList("fleetMgrAgenda").filter(function (it) {
            return (it.links || []).some(function (l) { return l.type === type && l.id === id; });
        }).sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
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

    var dialog = TrackerDialog(document.getElementById("ac-dialog"), {
        focus: f.name,
        onClose: function () { editingId = null; }
    });

    function openForm(a) {
        editingId = a ? a.id : null;
        titleEl.textContent = a ? "Edit Account" : "Add Account";
        ["name", "address", "city", "size", "contact", "phone", "email", "review", "notes"].forEach(function (k) {
            f[k].value = a ? a[k] || "" : "";
        });
        f.service.value = a ? a.service || "Front Load" : "Front Load";
        f.status.value = a ? a.status || "active" : "active";
        daysEl.querySelectorAll("input").forEach(function (box) { box.checked = !!(a && (a.days || []).indexOf(box.value) !== -1); });
        document.getElementById("ac-status-field").hidden = !a;
        deleteBtn.hidden = !a;
        errorEl.hidden = true;
        dialog.open();
    }

    [f.address, f.city].forEach(function (input) {
        input.addEventListener("change", function () { input.value = tidy(input.value); });
    });

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        var name = f.name.value.trim().replace(/\s+/g, " ");
        if (!name) {
            errorEl.textContent = "The business name is needed.";
            errorEl.hidden = false;
            return;
        }
        var list = load();
        var a = editingId ? list.filter(function (x) { return x.id === editingId; })[0] : null;
        if (!a) {
            a = { id: newId("a"), created: Date.now(), onboard: {}, visits: [] };
            list.push(a);
            expanded[a.id] = true;
        }
        a.name = name;
        a.address = tidy(f.address.value);
        a.city = tidy(f.city.value);
        a.service = f.service.value;
        a.size = f.size.value.trim();
        a.days = Array.prototype.filter.call(daysEl.querySelectorAll("input"), function (b) { return b.checked; }).map(function (b) { return b.value; });
        a.contact = f.contact.value.trim();
        a.phone = f.phone.value.trim();
        a.email = f.email.value.trim();
        a.review = f.review.value;
        a.status = editingId ? f.status.value : "active";
        a.notes = f.notes.value.trim();
        a.updated = Date.now();
        if (save(list)) {
            dialog.close();
            render();
        }
    });

    function remove(a) {
        TrackerDialog.confirmDelete({
            title: "Delete this account?",
            message: a.name + ", with its visits and checklist. Its service requests stay in Service Requests.",
            confirmLabel: "Delete Account"
        }, function () {
            save(load().filter(function (x) { return x.id !== a.id; }));
            render();
        });
    }

    deleteBtn.addEventListener("click", function () {
        var a = load().filter(function (x) { return x.id === editingId; })[0];
        if (!a) return;
        dialog.close();
        remove(a);
    });

    document.getElementById("ac-new").addEventListener("click", function () { openForm(null); });
    searchEl.addEventListener("input", render);
    filterEl.addEventListener("change", render);
    window.addEventListener("storage", function (e) {
        if (e.key === KEY || e.key === REQUESTS_KEY || e.key === "fleetMgrAgenda" || e.key === null) render();
    });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) render(); });

    render();
})();
