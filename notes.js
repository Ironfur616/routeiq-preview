/* Notes (notes.html, Field Notes → Notes): the route manager's notepad, for reminders and
   anything else worth keeping. A note is its text (the first line shows as its title), an optional
   Remind on date and a Done tick. Kept on this tablet in localStorage (fleetMgrNotes), so it's in
   backups, where a restore adds the notes this tablet doesn't have.

   The list: notes with a reminder first, soonest first (overdue in red, today's in amber), then the
   rest, last changed first. Done notes go to the Done list below. Typing in a note saves as you go,
   so closing it any way keeps what was written; a new note that's still empty isn't kept. */
(function () {
    "use strict";

    var KEY = "fleetMgrNotes";
    var SAVE_MS = 500;

    var listEl = document.getElementById("notes-list");
    var doneListEl = document.getElementById("notes-done-list");
    var doneCountEl = document.getElementById("notes-done-count");
    var doneSection = document.getElementById("notes-done-section");
    var countEl = document.getElementById("notes-count");
    var searchEl = document.getElementById("notes-search");
    var form = document.getElementById("notes-form");
    var titleEl = document.getElementById("notes-form-title");
    var textEl = document.getElementById("notes-text");
    var dueEl = document.getElementById("notes-due");
    var doneField = document.getElementById("notes-done-field");
    var doneEl = document.getElementById("notes-done");
    var deleteBtn = document.getElementById("notes-delete");
    var messageEl = document.getElementById("notes-message");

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
            document.getElementById("notes-storage-warning").hidden = false;
            return false;
        }
    }

    function newId() {
        return "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }

    /* ---------- Dates ---------- */

    function today() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function prettyDate(ymd) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
        if (!m) return "";
        var d = new Date(+m[1], +m[2] - 1, +m[3]);
        return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
    }

    function prettyStamp(ms) {
        return new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    }

    // overdue / today / upcoming, for a note's reminder
    function dueState(n) {
        if (!n.due || n.done) return "";
        var t = today();
        return n.due < t ? "overdue" : n.due === t ? "today" : "upcoming";
    }

    /* ---------- The list ---------- */

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }

    function firstLine(text) {
        var line = String(text || "").split(/\r?\n/).filter(function (l) { return l.trim(); })[0] || "";
        return line.trim();
    }

    function rest(text) {
        var lines = String(text || "").split(/\r?\n/);
        var i = lines.findIndex(function (l) { return l.trim(); });
        return lines.slice(i + 1).join("\n").trim();
    }

    // Reminders first (soonest first), then the others, last changed first
    function byOrder(a, b) {
        if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : b.updated - a.updated;
        if (a.due) return -1;
        if (b.due) return 1;
        return b.updated - a.updated;
    }

    function card(n) {
        var state = dueState(n);
        var c = el("article", "note-card" + (n.done ? " is-done" : "") + (state ? " is-" + state : ""));

        var tick = el("input", "note-tick");
        tick.type = "checkbox";
        tick.checked = !!n.done;
        tick.setAttribute("aria-label", (n.done ? "Done: " : "Mark done: ") + firstLine(n.text));
        tick.addEventListener("change", function () { setDone(n.id, tick.checked); });

        // The rest of the card opens the note
        var open = el("button", "note-open");
        open.type = "button";
        open.appendChild(el("span", "note-title", firstLine(n.text) || "(empty note)"));
        var more = rest(n.text);
        if (more) open.appendChild(el("span", "note-preview", more));
        var meta = el("span", "note-meta");
        if (n.due) {
            var label = state === "overdue" ? "Overdue: " : state === "today" ? "Today: " : "Remind ";
            meta.appendChild(el("span", "note-due" + (state ? " note-due-" + state : ""), (n.done ? "Remind " : label) + prettyDate(n.due)));
        }
        meta.appendChild(el("span", "note-stamp", (n.done ? "Done " : "Changed ") + prettyStamp(n.updated)));
        open.appendChild(meta);
        open.addEventListener("click", function () { startEdit(n.id); });

        c.appendChild(tick);
        c.appendChild(open);
        return c;
    }

    function render() {
        var notes = load();
        var term = searchEl.value.trim().toLowerCase();
        var match = function (n) { return !term || String(n.text || "").toLowerCase().indexOf(term) !== -1; };
        var open = notes.filter(function (n) { return !n.done && match(n); }).sort(byOrder);
        var done = notes.filter(function (n) { return n.done && match(n); }).sort(function (a, b) { return b.updated - a.updated; });

        listEl.textContent = "";
        doneListEl.textContent = "";
        open.forEach(function (n) { listEl.appendChild(card(n)); });
        done.forEach(function (n) { doneListEl.appendChild(card(n)); });
        doneCountEl.textContent = String(done.length);
        doneSection.hidden = !done.length;

        var due = notes.filter(function (n) { var s = dueState(n); return s === "overdue" || s === "today"; }).length;
        if (!notes.length) countEl.textContent = "No notes yet. Tap + New Note to start one.";
        else if (term) countEl.textContent = (open.length + done.length) + " of " + notes.length + " notes match.";
        else countEl.textContent = open.length + " note" + (open.length === 1 ? "" : "s") + (due ? ", " + due + " due today or overdue" : "") + ".";
    }

    function setDone(id, on) {
        var list = load();
        list.forEach(function (n) {
            if (n.id === id) { n.done = on; n.updated = Date.now(); }
        });
        save(list);
        render();
    }

    /* ---------- The note being written ---------- */

    var dialog = TrackerDialog(document.getElementById("notes-dialog"), {
        focus: textEl,
        onClose: function () { flush(); editingId = null; render(); }
    });

    function openNote(n) {
        editingId = n ? n.id : null;
        titleEl.textContent = n ? "Note" : "New Note";
        textEl.value = n ? n.text || "" : "";
        dueEl.value = n ? n.due || "" : "";
        doneEl.checked = !!(n && n.done);
        doneField.hidden = !n;
        deleteBtn.hidden = !n;
        messageEl.textContent = n ? "Changed " + prettyStamp(n.updated) : "";
        dialog.open();
    }

    function startEdit(id) {
        var n = load().filter(function (x) { return x.id === id; })[0];
        if (n) openNote(n);
    }

    // Saves what's in the dialog. A new note is made on its first word; one emptied out is kept
    // only if it was saved before (so it can be undone by typing it back)
    function flush() {
        clearTimeout(saveTimer);
        saveTimer = null;
        var text = textEl.value.replace(/\s+$/, "");
        var list = load(), n = null;
        if (editingId) n = list.filter(function (x) { return x.id === editingId; })[0];
        if (!n) {
            if (!text.trim()) return;
            n = { id: newId(), created: Date.now() };
            list.push(n);
            editingId = n.id;
            doneField.hidden = false;
            deleteBtn.hidden = false;
            titleEl.textContent = "Note";
        }
        var changed = n.text !== text || (n.due || "") !== dueEl.value || !!n.done !== doneEl.checked;
        if (!changed) return;
        n.text = text;
        if (dueEl.value) n.due = dueEl.value; else delete n.due;
        n.done = doneEl.checked;
        n.updated = Date.now();
        if (save(list)) messageEl.textContent = "Saved " + prettyStamp(n.updated);
    }

    function later() {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(flush, SAVE_MS);
    }

    textEl.addEventListener("input", later);
    dueEl.addEventListener("change", flush);
    doneEl.addEventListener("change", flush);

    form.addEventListener("submit", function (e) {
        e.preventDefault();
        dialog.close();
    });

    deleteBtn.addEventListener("click", function () {
        var id = editingId;
        if (!id) return;
        TrackerDialog.confirmDelete({
            title: "Delete this note?",
            message: firstLine(textEl.value) || "This note",
            confirmLabel: "Delete Note"
        }, function () {
            clearTimeout(saveTimer);
            save(load().filter(function (n) { return n.id !== id; }));
            editingId = null;
            textEl.value = "";
            dialog.close();
        });
    });

    document.getElementById("notes-new").addEventListener("click", function () { openNote(null); });
    searchEl.addEventListener("input", render);
    // Another tab (or a restore) changed the notes
    window.addEventListener("storage", function (e) { if (e.key === KEY && !editingId) render(); });
    // A reminder turns "today" at midnight without anything else changing
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !editingId) render(); });

    render();
})();
