/* Agenda (agenda.html, 2026-11-02): a day planner with agenda items baked in, and a living
   document: every item can be changed at any time.

   An agenda item is its Date (the day it's planned for), Topic, Objectives, Action Items (a
   checklist, each ticked off on its own), an optional Due Date, and Notes. Kept on this tablet in
   localStorage (fleetMgrAgenda), so it's in backups.

   The page is one day at a time: ‹ and › step a day, Today comes back, Go to date opens a month to
   tap a day on (or Month / Day / Year dropdowns and Go), and the week strip shows Sunday to Saturday with a dot on days that have something. A day lists the items
   planned for it, then those due that day; viewing today also lists anything overdue (due before
   today with action items still open). Action items tick off right on the card. Searching looks
   through every item, whatever its day. Writing in an item saves as you go, like Notes; a new item
   left empty isn't kept. */
(function () {
    "use strict";

    var KEY = "fleetMgrAgenda";
    var SAVE_MS = 500;

    var dayTitle = document.getElementById("ag-day-title");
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
    var f = {
        date: document.getElementById("ag-date"),
        due: document.getElementById("ag-due"),
        topic: document.getElementById("ag-topic"),
        objectives: document.getElementById("ag-objectives"),
        notes: document.getElementById("ag-notes")
    };

    var day = today();
    var editingId = null;
    var saveTimer = null;

    /* ---------- Storage ---------- */

    function load() {
        try {
            var data = JSON.parse(localStorage.getItem(KEY) || "[]");
            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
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

    function pretty(v, long) {
        var d = parse(v);
        if (!d) return "";
        return d.toLocaleDateString(undefined, { weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric",
            year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
    }

    function dueState(item) {
        if (!item.due || allDone(item)) return "";
        var t = today();
        return item.due < t ? "overdue" : item.due === t ? "today" : "upcoming";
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

    function setAction(id, actionId, done) {
        var list = load();
        list.forEach(function (it) {
            if (it.id !== id) return;
            (it.actions || []).forEach(function (a) { if (a.id === actionId) a.done = done; });
            it.updated = Date.now();
        });
        save(list);
        render();
    }

    /* ---------- The day ---------- */

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    function card(item, showDate) {
        var state = dueState(item);
        var c = el("article", "ag-card" + (state === "overdue" ? " is-overdue" : state === "today" ? " is-today" : "") +
            (allDone(item) ? " is-done" : ""));

        var open = el("button", "ag-open");
        open.type = "button";
        open.appendChild(el("span", "ag-topic", item.topic || "(no topic)"));
        var meta = el("span", "ag-meta");
        if (showDate) meta.appendChild(el("span", "ag-when", pretty(item.date)));
        if (item.due) {
            var label = allDone(item) ? "Due " : state === "overdue" ? "Overdue: " : state === "today" ? "Due today: " : "Due ";
            meta.appendChild(el("span", "note-due" + (state === "overdue" || state === "today" ? " note-due-" + state : ""), label + pretty(item.due)));
        }
        var acts = actions(item);
        if (acts.length) meta.appendChild(el("span", "ag-progress", (acts.length - openActions(item)) + " of " + acts.length + " action items done"));
        if (meta.childNodes.length) open.appendChild(meta);
        if (item.objectives) open.appendChild(el("span", "ag-objectives", item.objectives));
        open.addEventListener("click", function () { openItem(item.id); });
        c.appendChild(open);

        // Action items tick off right here
        if (acts.length) {
            var ul = el("ul", "ag-actions");
            acts.forEach(function (a) {
                var li = el("li", "ag-action" + (a.done ? " is-done" : ""));
                var box = el("input");
                box.type = "checkbox";
                box.id = "ag-a-" + item.id + "-" + a.id;
                box.checked = !!a.done;
                box.addEventListener("change", function () { setAction(item.id, a.id, box.checked); });
                var lab = el("label", null, a.text);
                lab.htmlFor = box.id;
                li.appendChild(box);
                li.appendChild(lab);
                ul.appendChild(li);
            });
            c.appendChild(ul);
        }
        if (item.notes) {
            var notes = el("p", "ag-notes", item.notes);
            c.appendChild(notes);
        }
        return c;
    }

    function group(title, items, showDate, emptyText) {
        if (!items.length && !emptyText) return;
        var box = el("section", "ag-group");
        box.appendChild(el("h2", "ag-group-title", title));
        if (!items.length) box.appendChild(el("p", "mt-entry-meta", emptyText));
        items.forEach(function (it) { box.appendChild(card(it, showDate)); });
        groupsEl.appendChild(box);
    }

    function byUpdated(a, b) {
        return (b.updated || 0) - (a.updated || 0);
    }

    function renderWeek(items) {
        weekEl.textContent = "";
        var start = addDays(day, -parse(day).getDay());
        var t = today();
        for (var i = 0; i < 7; i++) {
            (function (d) {
                var has = items.some(function (it) { return it.date === d || (it.due === d && !allDone(it)); });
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
        renderWeek(items);
        groupsEl.textContent = "";

        var term = searchEl.value.trim().toLowerCase();
        if (term) {
            // Every item, newest day first
            var hits = items.filter(function (it) {
                var hay = [it.topic, it.objectives, it.notes].concat(actions(it).map(function (a) { return a.text; })).join(" ").toLowerCase();
                return hay.indexOf(term) !== -1;
            }).sort(function (a, b) { return (b.date || "").localeCompare(a.date || "") || byUpdated(a, b); });
            listTitle.textContent = "SEARCH";
            countEl.textContent = hits.length ? hits.length + " of " + items.length + " agenda items match." : "No agenda items match.";
            group("Matches", hits, true);
            return;
        }

        listTitle.textContent = "AGENDA";
        var planned = items.filter(function (it) { return it.date === day; }).sort(byUpdated);
        var due = items.filter(function (it) { return it.due === day && it.date !== day; }).sort(byUpdated);
        var overdue = day === t ? items.filter(function (it) { return dueState(it) === "overdue"; })
            .sort(function (a, b) { return a.due.localeCompare(b.due); }) : [];
        group("Planned", planned, false, "Nothing planned for this day. Tap + Add Agenda Item.");
        group("Due this day", due, true);
        group("Overdue", overdue, true);

        var openCount = planned.concat(due, overdue).reduce(function (s, it) { return s + openActions(it); }, 0);
        countEl.textContent = !items.length ? "No agenda items yet. Tap + Add Agenda Item to plan the day." :
            planned.length + " planned" + (due.length ? ", " + due.length + " due" : "") + (overdue.length ? ", " + overdue.length + " overdue" : "") +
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
                var has = items.some(function (it) { return it.date === d || (it.due === d && !allDone(it)); });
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
    searchEl.addEventListener("input", render);

    /* ---------- Writing an item ---------- */

    var dialog = TrackerDialog(document.getElementById("ag-dialog"), {
        focus: f.topic,
        onClose: function () { flush(); editingId = null; render(); }
    });

    function actionRow(a) {
        var row = el("div", "ag-action-edit");
        row.setAttribute("data-id", a.id);
        var box = el("input");
        box.type = "checkbox";
        box.checked = !!a.done;
        box.setAttribute("aria-label", "Done");
        var text = el("input", "ag-action-text");
        text.type = "text";
        text.value = a.text || "";
        text.setAttribute("aria-label", "Action item");
        text.placeholder = "Action item";
        var remove = el("button", "ag-action-remove", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove action item");
        remove.addEventListener("click", function () {
            row.remove();
            flush();
        });
        box.addEventListener("change", flush);
        text.addEventListener("input", later);
        // Enter adds the next one
        text.addEventListener("keydown", function (e) {
            if (e.key !== "Enter") return;
            e.preventDefault();
            addAction();
        });
        row.appendChild(box);
        row.appendChild(text);
        row.appendChild(remove);
        return row;
    }

    function addAction() {
        var row = actionRow({ id: newId("x"), text: "", done: false });
        actionsEl.appendChild(row);
        row.querySelector(".ag-action-text").focus();
    }

    function readActions() {
        return Array.prototype.map.call(actionsEl.querySelectorAll(".ag-action-edit"), function (row) {
            return { id: row.getAttribute("data-id"), text: row.querySelector(".ag-action-text").value.trim(),
                done: row.querySelector("input[type=checkbox]").checked };
        }).filter(function (a) { return a.text; });
    }

    function openItem(id) {
        var it = id ? load().filter(function (x) { return x.id === id; })[0] : null;
        editingId = it ? it.id : null;
        formTitle.textContent = it ? "Agenda Item" : "New Agenda Item";
        f.date.value = it ? it.date || day : day;
        f.due.value = it ? it.due || "" : "";
        f.topic.value = it ? it.topic || "" : "";
        f.objectives.value = it ? it.objectives || "" : "";
        f.notes.value = it ? it.notes || "" : "";
        ["date", "due"].forEach(function (k) { f[k].dispatchEvent(new Event("input")); });
        actionsEl.textContent = "";
        (it ? it.actions || [] : []).forEach(function (a) { actionsEl.appendChild(actionRow(a)); });
        deleteBtn.hidden = !it;
        messageEl.textContent = it && it.updated ? "Changed " + new Date(it.updated).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
        dialog.open();
    }

    // Saves what's in the dialog. A new item is made once something is written in it.
    function flush() {
        clearTimeout(saveTimer);
        saveTimer = null;
        var data = {
            date: f.date.value || day,
            due: f.due.value,
            topic: f.topic.value.trim(),
            objectives: f.objectives.value.replace(/\s+$/, ""),
            notes: f.notes.value.replace(/\s+$/, ""),
            actions: readActions()
        };
        var list = load(), it = null;
        if (editingId) it = list.filter(function (x) { return x.id === editingId; })[0];
        if (!it) {
            if (!data.topic && !data.objectives && !data.notes && !data.actions.length) return;
            it = { id: newId("g"), created: Date.now() };
            list.push(it);
            editingId = it.id;
            deleteBtn.hidden = false;
            formTitle.textContent = "Agenda Item";
        }
        var before = JSON.stringify([it.date, it.due || "", it.topic, it.objectives, it.notes, it.actions || []]);
        var after = JSON.stringify([data.date, data.due, data.topic, data.objectives, data.notes, data.actions]);
        if (before === after) return;
        it.date = data.date;
        if (data.due) it.due = data.due; else delete it.due;
        it.topic = data.topic;
        it.objectives = data.objectives;
        it.notes = data.notes;
        it.actions = data.actions;
        it.updated = Date.now();
        if (save(list)) messageEl.textContent = "Saved " + new Date(it.updated).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    }

    function later() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, SAVE_MS);
    }

    [f.topic, f.objectives, f.notes].forEach(function (input) { input.addEventListener("input", later); });
    [f.date, f.due].forEach(function (input) { input.addEventListener("change", flush); });
    document.getElementById("ag-add-action").addEventListener("click", addAction);

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        dialog.close();
    });

    deleteBtn.addEventListener("click", function () {
        var id = editingId;
        if (!id) return;
        TrackerDialog.confirmDelete({
            title: "Delete this agenda item?",
            message: f.topic.value.trim() || "This agenda item",
            confirmLabel: "Delete Item"
        }, function () {
            clearTimeout(saveTimer);
            save(load().filter(function (x) { return x.id !== id; }));
            editingId = null;
            f.topic.value = f.objectives.value = f.notes.value = "";
            actionsEl.textContent = "";
            dialog.close();
        });
    });

    document.getElementById("ag-new").addEventListener("click", function () { openItem(null); });
    window.addEventListener("storage", function (e) { if ((e.key === KEY || e.key === null) && !editingId) render(); });
    // A new day starts while the app sits open: today's view moves with it
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !editingId) render(); });

    render();
})();
