/* Agenda (agenda.html, 2026-11-02): a day planner with agenda items baked in, and a living
   document: every item can be changed at any time.

   An agenda item is its Date (the day it's planned for), Topic, Objectives, Action Items (a
   checklist; each can name who it's for), an optional Due Date, Notes / Discussion, Outcome /
   Decisions, and the trainees and commercial accounts it's about (it shows on their cards too).
   Kept on this tablet in localStorage (fleetMgrAgenda), so it's in backups.

   The page is one day at a time: ‹ and › step a day, Today comes back, Go to date opens a month to
   tap a day on (or Month / Day / Year dropdowns and Go), and the week strip shows Sunday to
   Saturday with a dot on days that have something. A day lists the items planned for it, then
   those due that day. Today also lists what's carried over: earlier items with action items still
   open, or past their due date; Move to today brings one forward. Action items tick off right on
   the card. Searching looks through every item, whatever its day.

   Repeating items: an item set to repeat (every weekday, week, 2 weeks or month) shows on each of
   those days after its own. Until one is touched it's only shown (nothing saved, so a week of
   untouched huddles doesn't pile up); ticking an action item or writing in it saves that day's
   copy, which then stands on its own. Its first item holds the repeat; changing that changes the
   days still to come. Deleting a day's copy leaves that day out.

   Templates fill in a new item (Driver Huddle, Safety Meeting, Account Review, Trainee Check-in,
   and any saved with Save as Template, kept in fleetMgrAgendaTemplates). Agenda PDF prints the item
   in the house format, with lines to write on where nothing's filled in yet, and a sign-in sheet if
   asked for. Writing in an item saves as you go, like Notes; a new item left empty isn't kept. */
(function () {
    "use strict";

    var KEY = "fleetMgrAgenda";
    var TEMPLATES_KEY = "fleetMgrAgendaTemplates";
    var SAVE_MS = 500;
    var REPEATS = { weekdays: "Every weekday", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month" };
    var BUILT_IN = [
        { name: "Driver Huddle", topic: "Driver Huddle",
            objectives: "Safety message of the day\nRoute changes and service issues\nRecognition",
            actions: ["Share the safety topic", "Review yesterday's service requests", "Note anyone out (Crew Out)"] },
        { name: "Safety Meeting", topic: "Safety Meeting",
            objectives: "Review incidents and near misses\nTopic of the month\nQuestions from the crew",
            actions: ["Collect the sign-in sheet", "File the meeting PDF", "Follow up on open safety items"] },
        { name: "Account Review", topic: "Account Review",
            objectives: "Service level and container needs\nOpen service requests\nRenewal and pricing",
            actions: ["Check container condition", "Confirm pickup days", "Set the next review date"] },
        { name: "Trainee Check-in", topic: "Trainee Check-in",
            objectives: "Progress since the last check-in\nObservation results\nGoals until the next check-in",
            actions: ["Review the latest observation", "Update milestones on the roster", "Set the next check-in"] }
    ];

    var dayTitle = document.getElementById("ag-day-title");
    var dayNote = document.getElementById("ag-day-note");
    var weekEl = document.getElementById("ag-week");
    var jumpEl = document.getElementById("ag-jump");
    var groupsEl = document.getElementById("ag-groups");
    var countEl = document.getElementById("ag-count");
    var listTitle = document.getElementById("ag-list-title");
    var searchEl = document.getElementById("ag-search");
    var form = document.getElementById("ag-form");
    var formTitle = document.getElementById("ag-form-title");
    var messageEl = document.getElementById("ag-message");
    var deleteBtn = document.getElementById("ag-delete");
    var actionsEl = document.getElementById("ag-actions");
    var templateField = document.getElementById("ag-template-field");
    var templateEl = document.getElementById("ag-template");
    var repeatField = document.getElementById("ag-repeat-field");
    var seriesNote = document.getElementById("ag-series-note");
    var linksEl = document.getElementById("ag-links");
    var linkEl = document.getElementById("ag-link");
    var peopleEl = document.getElementById("ag-people");
    var f = {
        date: document.getElementById("ag-date"),
        due: document.getElementById("ag-due"),
        repeat: document.getElementById("ag-repeat"),
        topic: document.getElementById("ag-topic"),
        objectives: document.getElementById("ag-objectives"),
        notes: document.getElementById("ag-notes"),
        outcome: document.getElementById("ag-outcome")
    };

    var day = today();
    var editingId = null;      // the saved item in the dialog
    var editingVirtual = null; // or a repeating item's day not saved yet
    var editLinks = [];
    var saveTimer = null;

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
            document.getElementById("ag-storage-warning").hidden = false;
            return false;
        }
    }

    // A trainee's Onboarding item (made by the Trainee Roster): ticking a milestone's action item
    // ticks that milestone on the trainee's card, and unticking clears it
    function tickMilestones(it) {
        if (!it.auto || !it.auto.trainee) return;
        var trainees = readList("fleetMgrTrainees");
        var t = trainees.filter(function (x) { return x.id === it.auto.trainee; })[0];
        if (!t) return;
        var changed = false;
        t.steps = Object.assign({}, t.steps);
        (it.actions || []).forEach(function (a) {
            if (!a.ref || a.ref.indexOf("step:") !== 0) return;
            var k = a.ref.slice(5);
            if (a.done && !t.steps[k]) { t.steps[k] = today(); changed = true; }
            else if (!a.done && t.steps[k]) { delete t.steps[k]; changed = true; }
        });
        if (!changed) return;
        try { localStorage.setItem("fleetMgrTrainees", JSON.stringify(trainees)); } catch (e) { /* storage warning shows on save */ }
    }

    function newId(p) {
        return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }

    /* ---------- Dates ---------- */

    function ymd(d) {
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function parse(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    }

    function today() {
        return ymd(new Date());
    }

    function addDays(v, n) {
        var d = parse(v);
        d.setDate(d.getDate() + n);
        return ymd(d);
    }

    function daysBetween(a, b) {
        return Math.round((parse(b) - parse(a)) / 86400000);
    }

    function pretty(v, long) {
        var d = parse(v);
        if (!d) return "";
        return d.toLocaleDateString(undefined, { weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric",
            year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
    }

    function usDate(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? m[2] + "/" + m[3] + "/" + m[1] : "";
    }

    /* ---------- Items ---------- */

    function actions(item) {
        return (item.actions || []).filter(function (a) { return a && String(a.text || "").trim(); });
    }

    function allDone(item) {
        var list = actions(item);
        return list.length > 0 && list.every(function (a) { return a.done; });
    }

    function openActions(item) {
        return actions(item).filter(function (a) { return !a.done; }).length;
    }

    function dueState(item) {
        if (!item.due || allDone(item)) return "";
        var t = today();
        return item.due < t ? "overdue" : item.due === t ? "today" : "upcoming";
    }

    /* ---------- Repeating items ---------- */

    // Whether a repeating item's pattern lands on d, before holidays
    function patternOn(src, d) {
        if (d <= src.date) return false;
        var n = daysBetween(src.date, d), wd = parse(d).getDay();
        if (src.repeat === "weekdays") return wd >= 1 && wd <= 5;
        if (src.repeat === "weekly") return n % 7 === 0;
        if (src.repeat === "biweekly") return n % 14 === 0;
        if (src.repeat === "monthly") return parse(d).getDate() === parse(src.date).getDate();
        return false;
    }

    // No repeats on a holiday (work-days.js): an every-weekday item skips it (and shows on the
    // week's make-up Saturday); any other moves on to the next day
    function occursOn(src, d) {
        if (!src.repeat || !src.date || (src.skip || []).indexOf(d) !== -1) return false;
        var W = window.WorkDays;
        if (!W) return patternOn(src, d);
        if (W.holiday(d)) return false;
        if (src.repeat === "weekdays") return d > src.date && W.isWorkDay(d);
        var prev = addDays(d, -1);
        return patternOn(src, d) || (!!W.holiday(prev) && patternOn(src, prev));
    }

    // A repeating item's day, as it would be: shown, not saved
    function virtualFrom(src, d) {
        return {
            id: "v:" + src.id + ":" + d, virtual: true, seriesId: src.id, occurs: d, date: d,
            due: src.due ? addDays(d, daysBetween(src.date, src.due)) : "",
            topic: src.topic, objectives: src.objectives || "",
            actions: actions(src).map(function (a) { return { id: a.id, text: a.text, who: a.who || "", done: false }; }),
            notes: "", outcome: "", links: (src.links || []).slice()
        };
    }

    // Repeating items' days on d that haven't been saved (or left out)
    function virtualsOn(d, items) {
        return items.filter(function (s) { return s.repeat && !s.seriesId && occursOn(s, d); })
            .filter(function (s) { return !items.some(function (x) { return x.seriesId === s.id && x.occurs === d; }); })
            .map(function (s) { return virtualFrom(s, d); });
    }

    // Saves a repeating item's day so it can be changed; returns the saved copy
    function materialize(list, v) {
        var copy = {
            id: newId("g"), seriesId: v.seriesId, occurs: v.occurs, date: v.date, topic: v.topic, objectives: v.objectives,
            actions: v.actions.map(function (a) { return Object.assign({}, a); }), notes: v.notes || "", outcome: v.outcome || "",
            links: (v.links || []).slice(), created: Date.now(), updated: Date.now()
        };
        if (v.due) copy.due = v.due;
        list.push(copy);
        return copy;
    }

    function find(list, id) {
        return list.filter(function (x) { return x.id === id; })[0] || null;
    }

    function setAction(item, actionId, done) {
        var list = load();
        var it = item.virtual ? materialize(list, item) : find(list, item.id);
        if (!it) return;
        (it.actions || []).forEach(function (a) { if (a.id === actionId) a.done = done; });
        it.updated = Date.now();
        save(list);
        tickMilestones(it);
        render();
    }

    function moveToToday(item) {
        var list = load(), it = find(list, item.id);
        if (!it) return;
        it.date = today();
        it.updated = Date.now();
        save(list);
        render();
    }

    /* ---------- Links: trainees and commercial accounts ---------- */

    function linkTargets() {
        var out = [];
        readList("fleetMgrTrainees").forEach(function (t) {
            out.push({ type: "trainee", id: t.id, name: t.name, active: t.status === "training" || t.status === "extended" });
        });
        readList("fleetMgrAccounts").forEach(function (a) {
            out.push({ type: "account", id: a.id, name: a.name, active: a.status !== "closed" });
        });
        return out;
    }

    function linkName(l, targets) {
        var hit = (targets || linkTargets()).filter(function (t) { return t.type === l.type && t.id === l.id; })[0];
        return hit ? hit.name : l.type === "trainee" ? "(removed trainee)" : "(removed account)";
    }

    function renderLinkEdit() {
        var targets = linkTargets();
        linksEl.textContent = "";
        editLinks.forEach(function (l, i) {
            var chip = el("span", "mt-chip ag-link-chip ag-link-" + l.type, (l.type === "trainee" ? "Trainee: " : "Account: ") + linkName(l, targets));
            var x = el("button", "ag-link-remove", "×");
            x.type = "button";
            x.setAttribute("aria-label", "Remove link");
            x.addEventListener("click", function () {
                editLinks.splice(i, 1);
                renderLinkEdit();
                flush();
            });
            chip.appendChild(x);
            linksEl.appendChild(chip);
        });
        linkEl.textContent = "";
        linkEl.appendChild(el("option", null, targets.length ? "Add a trainee or account…" : "No trainees or accounts yet")).value = "";
        [["trainee", "Trainees"], ["account", "Commercial Accounts"]].forEach(function (g) {
            var opts = targets.filter(function (t) {
                return t.type === g[0] && t.active && !editLinks.some(function (l) { return l.type === t.type && l.id === t.id; });
            });
            if (!opts.length) return;
            var grp = el("optgroup");
            grp.label = g[1];
            opts.forEach(function (t) {
                var o = el("option", null, t.name);
                o.value = t.type + ":" + t.id;
                grp.appendChild(o);
            });
            linkEl.appendChild(grp);
        });
        linkEl.value = "";
    }

    linkEl.addEventListener("change", function () {
        var v = linkEl.value;
        if (!v) return;
        var i = v.indexOf(":");
        editLinks.push({ type: v.slice(0, i), id: v.slice(i + 1) });
        renderLinkEdit();
        flush();
    });

    /* ---------- The day ---------- */

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    function card(item, opts) {
        opts = opts || {};
        var state = dueState(item);
        var c = el("article", "ag-card" + (state === "overdue" ? " is-overdue" : state === "today" ? " is-today" : "") +
            (allDone(item) ? " is-done" : ""));
        var targets = linkTargets();

        var open = el("button", "ag-open");
        open.type = "button";
        open.appendChild(el("span", "ag-topic", item.topic || "(no topic)"));
        var meta = el("span", "ag-meta");
        if (opts.showDate) meta.appendChild(el("span", "ag-when", pretty(item.date)));
        if (item.due) {
            var label = allDone(item) ? "Due " : state === "overdue" ? "Overdue: " : state === "today" ? "Due today: " : "Due ";
            meta.appendChild(el("span", "note-due" + (state === "overdue" || state === "today" ? " note-due-" + state : ""), label + pretty(item.due)));
        }
        var src = item.seriesId ? find(opts.items || [], item.seriesId) : item.repeat ? item : null;
        if (src && src.repeat) meta.appendChild(el("span", "mt-chip ag-repeat-chip", "↻ " + REPEATS[src.repeat]));
        var acts = actions(item);
        if (acts.length) meta.appendChild(el("span", "ag-progress", (acts.length - openActions(item)) + " of " + acts.length + " action items done"));
        if (meta.childNodes.length) open.appendChild(meta);
        if ((item.links || []).length) {
            var lk = el("span", "mt-chips ag-links");
            item.links.forEach(function (l) { lk.appendChild(el("span", "mt-chip ag-link-chip ag-link-" + l.type, linkName(l, targets))); });
            open.appendChild(lk);
        }
        if (item.objectives) open.appendChild(el("span", "ag-objectives", item.objectives));
        open.addEventListener("click", function () { openItem(item); });
        c.appendChild(open);

        // Action items tick off right here
        if (acts.length) {
            var ul = el("ul", "ag-actions");
            acts.forEach(function (a) {
                var li = el("li", "ag-action" + (a.done ? " is-done" : ""));
                var box = el("input");
                box.type = "checkbox";
                box.id = "ag-a-" + item.id.replace(/[^\w-]/g, "_") + "-" + a.id;
                box.checked = !!a.done;
                box.addEventListener("change", function () { setAction(item, a.id, box.checked); });
                var lab = el("label", null, a.text);
                lab.htmlFor = box.id;
                li.appendChild(box);
                li.appendChild(lab);
                if (a.who) li.appendChild(el("span", "ag-who", a.who));
                ul.appendChild(li);
            });
            c.appendChild(ul);
        }
        if (item.notes) c.appendChild(el("p", "ag-notes", item.notes));
        if (item.outcome) {
            var oc = el("p", "ag-outcome");
            oc.appendChild(el("strong", null, "Outcome: "));
            oc.appendChild(document.createTextNode(item.outcome));
            c.appendChild(oc);
        }
        if (opts.carry) {
            var move = el("button", "mt-btn ag-move", "Move to today");
            move.type = "button";
            move.addEventListener("click", function () { moveToToday(item); });
            c.appendChild(move);
        }
        return c;
    }

    function group(title, list, opts, emptyText) {
        if (!list.length && !emptyText) return;
        var box = el("section", "ag-group");
        box.appendChild(el("h2", "ag-group-title", title));
        if (!list.length) box.appendChild(el("p", "mt-entry-meta", emptyText));
        list.forEach(function (it) { box.appendChild(card(it, opts)); });
        groupsEl.appendChild(box);
    }

    function byUpdated(a, b) {
        return (b.updated || 0) - (a.updated || 0);
    }

    function hasOn(d, items) {
        return items.some(function (it) { return it.date === d || (it.due === d && !allDone(it)); }) || virtualsOn(d, items).length > 0;
    }

    function renderWeek(items) {
        weekEl.textContent = "";
        var start = addDays(day, -parse(day).getDay());
        var t = today();
        for (var i = 0; i < 7; i++) {
            (function (d) {
                var has = hasOn(d, items);
                var b = el("button", "ag-week-day" + (d === day ? " is-selected" : "") + (d === t ? " is-today" : ""));
                b.type = "button";
                b.setAttribute("aria-pressed", String(d === day));
                var pd = parse(d);
                b.setAttribute("aria-label", pretty(d, true) + (has ? ", has agenda items" : ""));
                b.appendChild(el("span", "ag-week-name", pd.toLocaleDateString(undefined, { weekday: "short" })));
                b.appendChild(el("span", "ag-week-num", String(pd.getDate())));
                b.appendChild(el("span", "ag-week-dot" + (has ? " is-on" : "")));
                b.addEventListener("click", function () { go(d); });
                weekEl.appendChild(b);
            })(addDays(start, i));
        }
    }

    function render() {
        var items = load();
        var t = today();
        dayTitle.textContent = (day === t ? "Today, " : day === addDays(t, 1) ? "Tomorrow, " : day === addDays(t, -1) ? "Yesterday, " : "") + pretty(day, true);
        var hol = window.WorkDays && WorkDays.holiday(day);
        var makeUp = !hol && window.WorkDays && WorkDays.makeUpSaturday(day);
        dayNote.hidden = !hol && !makeUp;
        dayNote.textContent = hol ? hol + ": no work" : makeUp ? "Make-up work day (holiday week)" : "";
        dayNote.classList.toggle("is-holiday", !!hol);
        renderWeek(items);
        groupsEl.textContent = "";
        var opts = { items: items };

        var term = searchEl.value.trim().toLowerCase();
        if (term) {
            var targets = linkTargets();
            var hits = items.filter(function (it) {
                var hay = [it.topic, it.objectives, it.notes, it.outcome]
                    .concat(actions(it).map(function (a) { return a.text + " " + (a.who || ""); }))
                    .concat((it.links || []).map(function (l) { return linkName(l, targets); })).join(" ").toLowerCase();
                return hay.indexOf(term) !== -1;
            }).sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || byUpdated(a, b); });
            listTitle.textContent = "SEARCH";
            countEl.textContent = hits.length ? hits.length + " of " + items.length + " agenda items match." : "No agenda items match.";
            group("Matches", hits, { items: items, showDate: true });
            return;
        }

        listTitle.textContent = "AGENDA";
        var planned = items.filter(function (it) { return it.date === day; }).sort(byUpdated).concat(virtualsOn(day, items));
        var due = items.filter(function (it) { return it.due === day && it.date !== day; }).sort(byUpdated);
        // Today: earlier items with action items still open, or past their due date
        var carried = day === t ? items.filter(function (it) {
            return it.date < t && it.due !== t && (openActions(it) > 0 || dueState(it) === "overdue");
        }).sort(function (a, b) { return a.date.localeCompare(b.date); }) : [];
        group("Planned", planned, opts, "Nothing planned for this day. Tap + Add Agenda Item.");
        group("Due this day", due, { items: items, showDate: true });
        group("Carried over", carried, { items: items, showDate: true, carry: true });

        var openCount = planned.concat(due, carried).reduce(function (s, it) { return s + openActions(it); }, 0);
        countEl.textContent = !items.length ? "No agenda items yet. Tap + Add Agenda Item to plan the day." :
            planned.length + " planned" + (due.length ? ", " + due.length + " due" : "") + (carried.length ? ", " + carried.length + " carried over" : "") +
            (openCount ? " · " + openCount + " action item" + (openCount === 1 ? "" : "s") + " open" : "") + ".";
    }

    function go(d) {
        if (!parse(d)) return;
        day = d;
        render();
    }

    document.getElementById("ag-prev").addEventListener("click", function () { go(addDays(day, -1)); });
    document.getElementById("ag-next").addEventListener("click", function () { go(addDays(day, 1)); });
    document.getElementById("ag-today").addEventListener("click", function () { go(today()); });
    searchEl.addEventListener("input", render);

    /* ---------- Go to date: a month to tap, or the dropdowns ---------- */

    var pick = TrackerDialog(document.getElementById("ag-pick"), {});
    var monthEl = document.getElementById("ag-month");
    var monthTitle = document.getElementById("ag-month-title");
    var viewMonth = null; // the first of the month shown

    function firstOf(v) {
        return v.slice(0, 8) + "01";
    }

    function addMonths(v, n) {
        var d = parse(v);
        return ymd(new Date(d.getFullYear(), d.getMonth() + n, 1));
    }

    function renderMonth() {
        var items = load();
        var first = parse(viewMonth), t = today(), chosen = jumpEl.value || day;
        monthTitle.textContent = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
        monthEl.textContent = "";
        ["S", "M", "T", "W", "T", "F", "S"].forEach(function (n) { monthEl.appendChild(el("span", "ag-month-head", n)); });
        for (var i = 0; i < first.getDay(); i++) monthEl.appendChild(el("span", "ag-month-blank"));
        var last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
        for (var n = 1; n <= last; n++) {
            (function (d) {
                var has = hasOn(d, items);
                var b = el("button", "ag-month-day" + (d === chosen ? " is-selected" : "") + (d === t ? " is-today" : ""));
                b.type = "button";
                b.setAttribute("aria-label", pretty(d, true) + (has ? ", has agenda items" : ""));
                b.appendChild(el("span", null, String(parse(d).getDate())));
                b.appendChild(el("span", "ag-week-dot" + (has ? " is-on" : "")));
                b.addEventListener("click", function () {
                    pick.close();
                    go(d);
                });
                monthEl.appendChild(b);
            })(ymd(new Date(first.getFullYear(), first.getMonth(), n)));
        }
    }

    document.getElementById("ag-goto").addEventListener("click", function () {
        jumpEl.value = day;
        viewMonth = firstOf(day);
        renderMonth();
        pick.open();
    });
    document.getElementById("ag-month-prev").addEventListener("click", function () { viewMonth = addMonths(viewMonth, -1); renderMonth(); });
    document.getElementById("ag-month-next").addEventListener("click", function () { viewMonth = addMonths(viewMonth, 1); renderMonth(); });
    // The dropdowns move the month shown to match; Go goes there
    jumpEl.addEventListener("change", function () {
        if (!parse(jumpEl.value)) return;
        viewMonth = firstOf(jumpEl.value);
        renderMonth();
    });
    document.getElementById("ag-jump-go").addEventListener("click", function () {
        if (!parse(jumpEl.value)) return;
        pick.close();
        go(jumpEl.value);
    });

    /* ---------- Templates ---------- */

    function templates() {
        return BUILT_IN.concat(readList(TEMPLATES_KEY));
    }

    function renderTemplates() {
        templateEl.textContent = "";
        templateEl.appendChild(el("option", null, "Blank")).value = "";
        templates().forEach(function (t, i) {
            var o = el("option", null, t.name + (i >= BUILT_IN.length ? " (saved)" : ""));
            o.value = String(i);
            templateEl.appendChild(o);
        });
        templateEl.value = "";
    }

    // Fills what's still empty; adds the template's action items
    templateEl.addEventListener("change", function () {
        var t = templates()[+templateEl.value];
        if (!templateEl.value || !t) return;
        if (!f.topic.value.trim()) f.topic.value = t.topic || t.name;
        if (!f.objectives.value.trim()) f.objectives.value = t.objectives || "";
        (t.actions || []).forEach(function (text) {
            actionsEl.appendChild(actionRow({ id: newId("x"), text: text, who: "", done: false }));
        });
        flush();
    });

    document.getElementById("ag-save-template").addEventListener("click", function () {
        var name = f.topic.value.trim();
        if (!name) {
            messageEl.textContent = "Give it a topic first; that becomes the template's name.";
            return;
        }
        var list = readList(TEMPLATES_KEY).filter(function (t) { return t.name !== name; });
        list.push({ name: name, topic: name, objectives: f.objectives.value.replace(/\s+$/, ""),
            actions: readActions().map(function (a) { return a.text; }) });
        try {
            localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list));
            messageEl.textContent = "Saved “" + name + "” as a template for new items.";
        } catch (e) {
            messageEl.textContent = "The template couldn't be saved.";
        }
        renderTemplates();
    });

    /* ---------- Writing an item ---------- */

    var dialog = TrackerDialog(document.getElementById("ag-dialog"), {
        focus: f.topic,
        onClose: function () { flush(); editingId = null; editingVirtual = null; render(); }
    });

    function renderPeople() {
        var seen = {}, names = [];
        function add(n) {
            n = String(n || "").trim();
            if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = true; names.push(n); }
        }
        readList("fleetMgrTrainees").forEach(function (t) { add(t.name); add(t.trainer); });
        readList("fleetMgrAccounts").forEach(function (a) { add(a.contact); });
        load().forEach(function (it) { actions(it).forEach(function (a) { add(a.who); }); });
        peopleEl.textContent = "";
        names.sort().forEach(function (n) { peopleEl.appendChild(el("option")).value = n; });
    }

    function actionRow(a) {
        var row = el("div", "ag-action-edit");
        row.setAttribute("data-id", a.id);
        if (a.ref) row.setAttribute("data-ref", a.ref);
        var box = el("input");
        box.type = "checkbox";
        box.checked = !!a.done;
        box.setAttribute("aria-label", "Done");
        var text = el("input", "ag-action-text");
        text.type = "text";
        text.value = a.text || "";
        text.setAttribute("aria-label", "Action item");
        text.placeholder = "Action item";
        var who = el("input", "ag-action-who");
        who.type = "text";
        who.value = a.who || "";
        who.setAttribute("aria-label", "Who it's for");
        who.placeholder = "Who";
        who.setAttribute("list", "ag-people");
        var remove = el("button", "ag-action-remove", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove action item");
        remove.addEventListener("click", function () {
            row.remove();
            flush();
        });
        box.addEventListener("change", flush);
        text.addEventListener("input", later);
        who.addEventListener("input", later);
        // Enter adds the next one
        text.addEventListener("keydown", function (e) {
            if (e.key !== "Enter") return;
            e.preventDefault();
            addAction();
        });
        row.appendChild(box);
        row.appendChild(text);
        row.appendChild(who);
        row.appendChild(remove);
        return row;
    }

    function addAction() {
        var row = actionRow({ id: newId("x"), text: "", who: "", done: false });
        actionsEl.appendChild(row);
        row.querySelector(".ag-action-text").focus();
    }

    function readActions() {
        return Array.prototype.map.call(actionsEl.querySelectorAll(".ag-action-edit"), function (row) {
            var a = { id: row.getAttribute("data-id"), text: row.querySelector(".ag-action-text").value.trim(),
                who: row.querySelector(".ag-action-who").value.trim(), done: row.querySelector("input[type=checkbox]").checked };
            if (row.getAttribute("data-ref")) a.ref = row.getAttribute("data-ref");
            return a;
        }).filter(function (a) { return a.text; });
    }

    // item: a saved item, a repeating item's unsaved day, or null for a new one
    function openItem(item) {
        var items = load();
        var it = item && !item.virtual ? find(items, item.id) : null;
        var v = item && item.virtual ? item : null;
        var base = it || v;
        editingId = it ? it.id : null;
        editingVirtual = v;
        formTitle.textContent = base ? "Agenda Item" : "New Agenda Item";
        templateField.hidden = !!base;
        renderTemplates();
        renderPeople();
        f.date.value = base ? base.date || day : day;
        f.due.value = base ? base.due || "" : "";
        f.topic.value = base ? base.topic || "" : "";
        f.objectives.value = base ? base.objectives || "" : "";
        f.notes.value = base ? base.notes || "" : "";
        f.outcome.value = base ? base.outcome || "" : "";
        // The repeat belongs to a series' first item; its days say which series they're in
        var src = base && base.seriesId ? find(items, base.seriesId) : null;
        repeatField.hidden = !!(base && base.seriesId);
        f.repeat.value = it && it.repeat ? it.repeat : "";
        seriesNote.hidden = !(base && base.seriesId);
        seriesNote.textContent = src && src.repeat ? "One day of a series that repeats " + REPEATS[src.repeat].toLowerCase() +
            " (from " + pretty(src.date) + "). Change the repeat on that first one." : "Copied from a repeating item.";
        ["date", "due"].forEach(function (k) { f[k].dispatchEvent(new Event("input")); });
        actionsEl.textContent = "";
        (base ? base.actions || [] : []).forEach(function (a) { actionsEl.appendChild(actionRow(a)); });
        editLinks = base ? (base.links || []).map(function (l) { return { type: l.type, id: l.id }; }) : [];
        renderLinkEdit();
        document.getElementById("ag-signin").checked = false;
        deleteBtn.hidden = !base;
        messageEl.textContent = it && it.updated ? "Changed " + new Date(it.updated).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
            : v ? "Not saved yet: it's saved when you change something." : "";
        dialog.open();
    }

    function formData() {
        return {
            date: f.date.value || day,
            due: f.due.value,
            repeat: f.repeat.value,
            topic: f.topic.value.trim(),
            objectives: f.objectives.value.replace(/\s+$/, ""),
            notes: f.notes.value.replace(/\s+$/, ""),
            outcome: f.outcome.value.replace(/\s+$/, ""),
            actions: readActions(),
            links: editLinks.map(function (l) { return { type: l.type, id: l.id }; })
        };
    }

    function sig(x) {
        return JSON.stringify([x.date, x.due || "", x.repeat || "", x.topic || "", x.objectives || "", x.notes || "", x.outcome || "",
            (x.actions || []).map(function (a) { return [a.id, a.text, a.who || "", !!a.done]; }), x.links || []]);
    }

    // Saves what's in the dialog. A new item is made once something is written in it; a repeating
    // item's day is saved once something in it changes.
    function flush() {
        clearTimeout(saveTimer);
        saveTimer = null;
        var data = formData();
        var list = load(), it = null;
        if (editingId) it = find(list, editingId);
        if (!it && editingVirtual) {
            if (sig(Object.assign({}, data, { repeat: "" })) === sig(editingVirtual)) return;
            it = materialize(list, editingVirtual);
            editingId = it.id;
            editingVirtual = null;
        }
        if (!it) {
            if (!data.topic && !data.objectives && !data.notes && !data.outcome && !data.actions.length) return;
            it = { id: newId("g"), created: Date.now() };
            list.push(it);
            editingId = it.id;
            deleteBtn.hidden = false;
            templateField.hidden = true;
            formTitle.textContent = "Agenda Item";
        }
        if (it.seriesId) data.repeat = "";
        if (sig(it) === sig(data)) return;
        it.date = data.date;
        if (data.due) it.due = data.due; else delete it.due;
        if (data.repeat) it.repeat = data.repeat; else delete it.repeat;
        it.topic = data.topic;
        it.objectives = data.objectives;
        it.notes = data.notes;
        it.outcome = data.outcome;
        it.actions = data.actions;
        it.links = data.links;
        it.updated = Date.now();
        tickMilestones(it);
        if (save(list)) messageEl.textContent = "Saved " + new Date(it.updated).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    }

    function later() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, SAVE_MS);
    }

    [f.topic, f.objectives, f.notes, f.outcome].forEach(function (input) { input.addEventListener("input", later); });
    [f.date, f.due, f.repeat].forEach(function (input) { input.addEventListener("change", flush); });
    document.getElementById("ag-add-action").addEventListener("click", addAction);

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        dialog.close();
    });

    deleteBtn.addEventListener("click", function () {
        var id = editingId, v = editingVirtual;
        if (!id && !v) return;
        var it = id ? find(load(), id) : null;
        var day0 = v ? v.occurs : it && it.occurs;
        var series = (v ? v.seriesId : it && it.seriesId) || null;
        TrackerDialog.confirmDelete({
            title: series ? "Delete this day's item?" : it && it.repeat ? "Delete this repeating item?" : "Delete this agenda item?",
            message: (f.topic.value.trim() || "This agenda item") + (series ? " on " + pretty(day0) + ". The other days stay." :
                it && it.repeat ? ". Days already saved stay; the rest stop showing." : ""),
            confirmLabel: "Delete Item"
        }, function () {
            clearTimeout(saveTimer);
            var list2 = load().filter(function (x) { return x.id !== id; });
            // A repeating item's day: left out from now on
            if (series && day0) {
                var src = find(list2, series);
                if (src) src.skip = (src.skip || []).concat([day0]);
            }
            save(list2);
            editingId = null;
            editingVirtual = null;
            f.topic.value = f.objectives.value = f.notes.value = f.outcome.value = "";
            actionsEl.textContent = "";
            dialog.close();
        });
    });

    /* ---------- Agenda PDF ---------- */

    var NAVY = [4, 57, 96], GREEN = [4, 102, 53], INK = [26, 26, 26], GRAY = [110, 118, 126];
    var RULE = [214, 222, 230], TINT = [244, 247, 250];
    var PAGE_W = 612, PAGE_H = 792, M = 32, CONTENT_W = PAGE_W - M * 2, BOTTOM = PAGE_H - 40;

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

    function buildPdf(data, signIn, logo) {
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
        function para(str) {
            font("normal", 9);
            doc.splitTextToSize(String(str), CONTENT_W).forEach(function (line) {
                ensure(12);
                doc.text(line, M, y + 10);
                y += 12;
            });
            y += 4;
        }
        function lines(n) {
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            for (var i = 0; i < n; i++) {
                ensure(22);
                y += 22;
                doc.line(M, y, M + CONTENT_W, y);
            }
            y += 6;
        }
        function box(x, on) {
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
        doc.text("Agenda", titleX, y + 16);
        if (brand.company) {
            font("normal", 7, GRAY);
            doc.text(brand.company, titleX, y + 27);
        }
        y += 38;
        color("setFillColor", GREEN);
        doc.rect(M, y, CONTENT_W, 2, "F");
        y += 8;

        /* ---- Panel ---- */
        var targets = linkTargets();
        var linked = data.links.map(function (l) { return linkName(l, targets); }).join(", ");
        var panelTop = y, panelH = linked ? 56 : 32;
        color("setFillColor", TINT);
        doc.roundedRect(M, y, CONTENT_W, panelH, 3, 3, "F");
        y += 4;
        var GAP = 16, w = (CONTENT_W - 20 - GAP * 2) / 3;
        function cell(label, value, i, span) {
            var x = M + 10 + (w + GAP) * i, width = span ? CONTENT_W - 20 : w;
            font("normal", 6, GRAY);
            doc.text(label.toUpperCase(), x, y + 7);
            font("bold", 9, INK);
            doc.text(doc.splitTextToSize(value || "—", width)[0], x, y + 17);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.5);
            doc.line(x, y + 20, x + width, y + 20);
        }
        cell("Topic", data.topic, 0);
        cell("Date", usDate(data.date), 1);
        cell("Due Date", usDate(data.due), 2);
        if (linked) {
            y += 24;
            cell("Linked To", linked, 0, true);
        }
        y = panelTop + panelH + 4;

        bar("OBJECTIVES");
        if (data.objectives) para(data.objectives); else lines(3);

        bar("ACTION ITEMS");
        data.actions.forEach(function (a) {
            font("normal", 9);
            var textLines = doc.splitTextToSize(a.text, CONTENT_W - 170);
            ensure(14 * textLines.length + 2);
            box(M + 4, a.done);
            font("normal", 9);
            textLines.forEach(function (line, i) { doc.text(line, M + 20, y + 9 + i * 12); });
            if (a.who) {
                font("bold", 8.5, NAVY);
                doc.text(a.who, M + CONTENT_W, y + 9, { align: "right" });
            }
            y += Math.max(16, 12 * textLines.length + 4);
        });
        // Room to add more by hand: the item, and who it's for
        for (var k = 0; k < (data.actions.length ? 2 : 4); k++) {
            ensure(20);
            box(M + 4, false);
            color("setDrawColor", RULE);
            doc.setLineWidth(0.6);
            doc.line(M + 20, y + 10, M + CONTENT_W - 120, y + 10);
            doc.line(M + CONTENT_W - 110, y + 10, M + CONTENT_W, y + 10);
            y += 20;
        }
        font("bold", 6, GRAY);
        doc.text("WHO", M + CONTENT_W - 110, y + 2);
        y += 8;

        bar("NOTES / DISCUSSION");
        if (data.notes) para(data.notes); else lines(5);

        bar("OUTCOME / DECISIONS");
        if (data.outcome) para(data.outcome); else lines(3);

        /* ---- Sign-in sheet: numbered rows for printed name and signature ---- */
        if (signIn) {
            doc.addPage();
            y = M;
            font("bold", 12, NAVY);
            doc.text("Sign-In Sheet", M, y + 12);
            font("normal", 8, GRAY);
            doc.text([data.topic, usDate(data.date)].filter(Boolean).join("  ·  "), M, y + 24);
            y += 34;
            var mid = M + 26 + (CONTENT_W - 26) / 2;
            color("setFillColor", NAVY);
            doc.rect(M, y, CONTENT_W, 14, "F");
            font("bold", 7.5, [255, 255, 255]);
            doc.text("#", M + 6, y + 10);
            doc.text("PRINTED NAME", M + 26, y + 10);
            doc.text("SIGNATURE", mid, y + 10);
            y += 14;
            for (var r = 1; y + 26 <= BOTTOM; r++) {
                y += 26;
                font("normal", 8, GRAY);
                doc.text(String(r), M + 6, y - 6);
                color("setDrawColor", RULE);
                doc.setLineWidth(0.6);
                doc.line(M, y, M + CONTENT_W, y);
                doc.line(mid - 8, y - 20, mid - 8, y);
            }
        }

        /* ---- Footer ---- */
        var pages = doc.getNumberOfPages();
        var footer = ["Agenda", data.topic, usDate(data.date)].filter(Boolean).join("  ·  ");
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

    document.getElementById("ag-pdf").addEventListener("click", function () {
        var btn = this;
        if (!window.jspdf) {
            alert("Sorry, the PDF could not be created.");
            return;
        }
        flush();
        var data = formData();
        var label = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Generating…";
        loadImage((window.RouteIQBrand || {}).logo || "assets/icons/ew-logo-192.png").then(function (logo) {
            var doc = buildPdf(data, document.getElementById("ag-signin").checked, logo);
            var name = ["Agenda", data.topic, data.date].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|]/g, "") + ".pdf";
            doc.save(name);
            if (window.PdfStore) PdfStore.add(name, doc.output("blob")).catch(function () {});
            messageEl.textContent = "PDF made; it's in Saved PDFs too.";
        }).catch(function (err) {
            console.error(err);
            alert("Sorry, the PDF could not be created.");
        }).then(function () {
            btn.disabled = false;
            btn.textContent = label;
        });
    });

    /* ---------- Opened at an item (from a trainee's or account's card) ---------- */

    function openFrom(href) {
        var q = new URLSearchParams(String(href || "").split("?")[1] || "");
        var d = q.get("day"), id = q.get("item");
        if (parse(d)) go(d);
        if (id) {
            var it = find(load(), id);
            if (it) {
                if (document.getElementById("ag-dialog").open) dialog.close();
                openItem(it);
            }
        }
    }

    document.getElementById("ag-new").addEventListener("click", function () { openItem(null); });
    window.addEventListener("storage", function (e) { if ((e.key === KEY || e.key === null) && !editingId && !editingVirtual) render(); });
    // A new day starts while the app sits open: today's view moves with it
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !editingId && !editingVirtual) render(); });
    window.addEventListener("routeiq-open", function (e) { openFrom(e.detail); });

    render();
    openFrom(location.search);
})();
