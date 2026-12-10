/* Recycle calendar, opened from the Recycle Days card on the home screen (home.js; the green
   recycle button at the right of the app header until 2026-12-10, a calendar icon before
   2026-11-02, when the Agenda's planner made that confusing).
   A quick reference for which days are recycle days in each service area. Days are marked by
   hand: Edit, tap the first day and then the last day, and everything from one to the other is
   marked (tap the same day twice for a single day). Starting on a day that's already marked
   clears the range instead. Marked days are stored per area in localStorage as a sorted list
   of "YYYY-MM-DD" dates. The calendar opens view-only so a stray tap while checking it can't
   change anything.

   The card shows a small dot when today is a recycle day for the selected area, so the answer
   is visible without opening the calendar (RouteIQRecycle.today(), "routeiq-recycle" event).

   Loaded only by the shell (index.html), after nav.js has built the header. */
(function () {
    "use strict";

    var KEY = "fleetMgrRecycleCalendar";
    var BUILT_IN = [
        { id: "east-washington", name: "East Washington" },
        { id: "washington", name: "Washington" }
    ];
    var WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

    var header = document.querySelector(".app-header");
    if (!header) return;

    var viewMonth = startOfMonth(new Date());
    var editing = false;
    var addingArea = false;
    var rangeStart = null; // "YYYY-MM-DD" of the first tap, waiting for the last day

    /* ---------- Dates ---------- */

    function pad(n) {
        return n < 10 ? "0" + n : String(n);
    }

    function dateString(d) {
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    function parseDate(value) {
        var p = String(value).split("-");
        return new Date(+p[0], +p[1] - 1, +p[2]);
    }

    function startOfMonth(d) {
        return new Date(d.getFullYear(), d.getMonth(), 1);
    }

    function addDays(d, n) {
        var copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        copy.setDate(copy.getDate() + n);
        return copy;
    }

    function weekStart(d) {
        return addDays(d, -d.getDay());
    }

    function shortDay(value) {
        return parseDate(value).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    }

    // Consecutive dates grouped into runs: ["2026-10-05".."2026-10-08"] -> "Mon, Oct 5 – Thu, Oct 8"
    function describeRuns(dates) {
        var runs = [];
        dates.forEach(function (value) {
            var last = runs[runs.length - 1];
            if (last && dateString(addDays(parseDate(last.end), 1)) === value) last.end = value;
            else runs.push({ start: value, end: value });
        });
        return runs.map(function (r) {
            return r.start === r.end ? shortDay(r.start) : shortDay(r.start) + " – " + shortDay(r.end);
        }).join("; ");
    }

    /* ---------- Storage ---------- */

    // Calendars saved before single days could be marked stored whole weeks under each
    // week's Sunday; those become the seven marked days they stood for.
    function migrate(data) {
        if (!data.weeks) return false;
        Object.keys(data.weeks).forEach(function (areaId) {
            var days = data.days[areaId] || [];
            (data.weeks[areaId] || []).forEach(function (sunday) {
                for (var i = 0; i < 7; i++) {
                    var day = dateString(addDays(parseDate(sunday), i));
                    if (days.indexOf(day) === -1) days.push(day);
                }
            });
            data.days[areaId] = days.sort();
        });
        delete data.weeks;
        return true;
    }

    function load() {
        var data;
        try {
            data = JSON.parse(localStorage.getItem(KEY) || "{}");
        } catch (e) {
            data = {};
        }
        if (!data || typeof data !== "object") data = {};
        if (!Array.isArray(data.customAreas)) data.customAreas = [];
        if (!data.days || typeof data.days !== "object") data.days = {};
        if (migrate(data)) save(data);
        return data;
    }

    function save(data) {
        try {
            localStorage.setItem(KEY, JSON.stringify(data));
            return true;
        } catch (e) {
            return false;
        }
    }

    function areas(data) {
        return BUILT_IN.concat(data.customAreas);
    }

    function selectedArea(data) {
        var all = areas(data);
        for (var i = 0; i < all.length; i++) {
            if (all[i].id === data.selected) return all[i];
        }
        return all[0];
    }

    function daysFor(data, areaId) {
        return data.days[areaId] || [];
    }

    function isRecycleDay(data, areaId, value) {
        return daysFor(data, areaId).indexOf(value) !== -1;
    }

    // Marks (or unmarks) every date from `from` to `to`, in either order
    function setDays(from, to, marked) {
        var data = load();
        var area = selectedArea(data);
        var set = {};
        daysFor(data, area.id).forEach(function (d) { set[d] = true; });
        var a = from < to ? from : to;
        var b = from < to ? to : from;
        for (var d = parseDate(a); dateString(d) <= b; d = addDays(d, 1)) {
            if (marked) set[dateString(d)] = true;
            else delete set[dateString(d)];
        }
        data.days[area.id] = Object.keys(set).sort();
        save(data);
    }

    // First tap picks the first day; second tap the last day (the same day again for just one).
    // The first day's state decides: start on an unmarked day to mark, a marked one to clear.
    function tapDay(value) {
        if (!rangeStart) {
            rangeStart = value;
        } else {
            var data = load();
            setDays(rangeStart, value, !isRecycleDay(data, selectedArea(data).id, rangeStart));
            rangeStart = null;
        }
        render();
    }

    /* ---------- Small DOM helper ---------- */

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function button(className, text, onClick) {
        var b = el("button", className, text);
        b.type = "button";
        b.addEventListener("click", onClick);
        return b;
    }

    /* ---------- The opener ----------
       Not in the header any more: the home screen's Recycle Days card calls RouteIQRecycle.open(),
       which clicks this button (kept, off the page, so the opening code stays as it was). */

    var openBtn = el("button", "rc-open");
    openBtn.type = "button";
    openBtn.setAttribute("aria-label", "Recycle calendar");
    openBtn.innerHTML =
        // The recycle symbol from Material Design Icons (Apache License 2.0), as on Service Requests
        '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">' +
            '<path fill="currentColor" d="M21.82,15.42L19.32,19.75C18.83,20.61 17.92,21.06 17,21H15V23L12.5,18.5L15,14V16H17.82L15.6,12.15' +
            'L19.93,9.65L21.73,12.77C22.25,13.54 22.32,14.57 21.82,15.42M9.21,3.06H14.21C15.19,3.06 16.04,3.63 16.45,4.45L17.45,6.19' +
            'L19.18,5.19L16.54,9.6L11.39,9.69L13.12,8.69L11.71,6.24L9.5,10.09L5.16,7.59L6.96,4.47C7.37,3.64 8.22,3.06 9.21,3.06' +
            'M5.05,19.76L2.55,15.43C2.06,14.58 2.13,13.56 2.64,12.79L3.64,11.06L1.91,10.06L7.05,10.14L9.7,14.56L7.97,13.56L6.56,16' +
            'H11V21H7.4C6.5,21.08 5.56,20.63 5.05,19.76Z"/>' +
        "</svg>" +
        '<span class="rc-badge" aria-hidden="true" hidden></span>';
    var todayInfo = { on: false, area: "" };

    function updateBadge() {
        var data = load();
        var area = selectedArea(data);
        var on = isRecycleDay(data, area.id, dateString(new Date()));
        if (on !== todayInfo.on || area.name !== todayInfo.area) {
            todayInfo = { on: on, area: area.name };
            window.dispatchEvent(new CustomEvent("routeiq-recycle", { detail: todayInfo }));
        }
        openBtn.querySelector(".rc-badge").hidden = !on;
        openBtn.setAttribute("aria-label", "Recycle calendar" +
            (on ? " (today is a recycle day in " + area.name + ")" : ""));
    }

    /* ---------- Dialog ---------- */

    var dialog = el("dialog", "send-dialog mt-dialog rc-dialog");
    dialog.setAttribute("aria-labelledby", "rc-title");
    dialog.innerHTML =
        '<div class="mt-dialog-head">' +
            '<h2 id="rc-title">Recycle Days</h2>' +
            '<button type="button" class="mt-dialog-close" aria-label="Close" data-dialog-close>&times;</button>' +
        "</div>" +
        '<div class="rc-body">' +
            '<div class="rc-areas">' +
                '<label class="rc-area-label" for="rc-area-select">Area</label>' +
                '<div class="rc-area-row">' +
                    '<select class="rc-area-select" id="rc-area-select"></select>' +
                    '<button type="button" class="rc-area-add" aria-label="Add area" title="Add area">+</button>' +
                "</div>" +
            "</div>" +
            '<div class="rc-add-area" hidden>' +
                '<label for="rc-area-name">New area name</label>' +
                '<div class="rc-add-row">' +
                    '<input type="text" id="rc-area-name" autocomplete="off" maxlength="40">' +
                    '<button type="button" class="mt-btn rc-add-save">Add</button>' +
                    '<button type="button" class="mt-btn rc-add-cancel">Cancel</button>' +
                "</div>" +
                '<p class="send-error rc-add-error" hidden></p>' +
            "</div>" +
            '<div class="rc-status" aria-live="polite"></div>' +
            '<div class="rc-month-nav">' +
                '<button type="button" class="mt-btn rc-prev" aria-label="Previous month">‹</button>' +
                '<h3 class="rc-month" aria-live="polite"></h3>' +
                '<button type="button" class="mt-btn rc-next" aria-label="Next month">›</button>' +
            "</div>" +
            '<table class="rc-grid"><thead><tr></tr></thead><tbody></tbody></table>' +
            '<p class="mt-hint rc-hint" aria-live="polite"></p>' +
        "</div>" +
        '<div class="form-actions mt-dialog-actions rc-actions">' +
            '<button type="button" class="send-email rc-today">Today</button>' +
            '<button type="button" class="generate-pdf rc-edit">Edit</button>' +
        "</div>";
    document.body.appendChild(dialog);

    var areaSelect = dialog.querySelector("#rc-area-select");

    // Picking a name in the dropdown switches the calendar to it straight away
    areaSelect.addEventListener("change", function () {
        var d = load();
        d.selected = areaSelect.value;
        save(d);
        rangeStart = null;
        render();
    });

    dialog.querySelector(".rc-area-add").addEventListener("click", function () {
        addingArea = true;
        render();
        areaInput.value = "";
        areaInput.focus();
    });
    var addAreaEl = dialog.querySelector(".rc-add-area");
    var areaInput = dialog.querySelector("#rc-area-name");
    var addError = dialog.querySelector(".rc-add-error");
    var statusEl = dialog.querySelector(".rc-status");
    var monthEl = dialog.querySelector(".rc-month");
    var tbody = dialog.querySelector(".rc-grid tbody");
    var hintEl = dialog.querySelector(".rc-hint");
    var editBtn = dialog.querySelector(".rc-edit");

    WEEKDAYS.forEach(function (d) {
        dialog.querySelector(".rc-grid thead tr").appendChild(el("th", null, d)).setAttribute("scope", "col");
    });

    var calendarDialog = TrackerDialog(dialog, {
        onClose: function () {
            editing = false;
            addingArea = false;
            rangeStart = null;
            updateBadge();
        }
    });

    openBtn.addEventListener("click", function () {
        viewMonth = startOfMonth(new Date());
        editing = false;
        addingArea = false;
        rangeStart = null;
        render();
        calendarDialog.open();
    });

    /* ---------- Rendering ---------- */

    function renderAreas(data) {
        var current = selectedArea(data);
        areaSelect.textContent = "";
        areas(data).forEach(function (a) {
            var opt = el("option", null, a.name);
            opt.value = a.id;
            areaSelect.appendChild(opt);
        });
        areaSelect.value = current.id;
    }

    function renderStatus(data, area) {
        var today = dateString(new Date());
        var on = isRecycleDay(data, area.id, today);
        var sunday = dateString(weekStart(new Date()));
        var saturday = dateString(addDays(weekStart(new Date()), 6));
        var thisWeek = daysFor(data, area.id).filter(function (d) { return d >= sunday && d <= saturday; });

        statusEl.className = "rc-status" + (on ? " is-recycle" : "");
        statusEl.textContent = "";
        statusEl.appendChild(el("strong", null, on ? "♻ Today is a recycle day" : "Today is not a recycle day"));
        statusEl.appendChild(el("span", null, area.name));
        if (thisWeek.length) {
            statusEl.appendChild(el("span", null, "This week: " + describeRuns(thisWeek)));
        }
        if (!on) {
            var next = daysFor(data, area.id).filter(function (d) { return d > today; })[0];
            if (next && next > saturday) statusEl.appendChild(el("span", null, "Next recycle day: " + shortDay(next)));
            else if (!daysFor(data, area.id).length) statusEl.appendChild(el("span", null, "No recycle days marked yet for this area."));
        }
    }

    function renderGrid(data, area) {
        var today = dateString(new Date());
        var month = viewMonth.getMonth();
        monthEl.textContent = viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
        tbody.textContent = "";

        // Every week that touches this month, Sunday to Saturday
        for (var sunday = weekStart(viewMonth); sunday.getMonth() === month || sunday < viewMonth; sunday = addDays(sunday, 7)) {
            var row = el("tr", "rc-week");
            for (var i = 0; i < 7; i++) {
                var day = addDays(sunday, i);
                var value = dateString(day);
                var on = isRecycleDay(data, area.id, value);
                // Rounded ends where a run of marked days starts and stops
                var prevOn = on && i > 0 && isRecycleDay(data, area.id, dateString(addDays(day, -1)));
                var nextOn = on && i < 6 && isRecycleDay(data, area.id, dateString(addDays(day, 1)));
                var cell = el("td", "rc-day" +
                    (day.getMonth() !== month ? " is-other-month" : "") +
                    (value === today ? " is-today" : "") +
                    (on ? " is-recycle" : "") +
                    (on && !prevOn ? " run-start" : "") +
                    (on && !nextOn ? " run-end" : "") +
                    (value === rangeStart ? " is-range-start" : ""));
                cell.appendChild(el("span", "rc-day-num", String(day.getDate())));
                if (on && !prevOn) cell.appendChild(el("span", "rc-week-icon", "♻"));

                if (editing) {
                    cell.tabIndex = 0;
                    cell.setAttribute("role", "button");
                    cell.setAttribute("aria-pressed", String(on));
                    cell.setAttribute("aria-label", shortDay(value) + (on ? ", recycle day" : ""));
                    (function (v) {
                        cell.addEventListener("click", function () { tapDay(v); });
                        cell.addEventListener("keydown", function (ev) {
                            if (ev.key === "Enter" || ev.key === " ") {
                                ev.preventDefault();
                                tapDay(v);
                            }
                        });
                    })(value);
                }
                row.appendChild(cell);
            }
            tbody.appendChild(row);
        }
    }

    function hintText(area) {
        if (!editing) return "Recycle days are highlighted in green. Tap Edit to change them.";
        if (rangeStart) {
            var clearing = isRecycleDay(load(), area.id, rangeStart);
            return "First day: " + shortDay(rangeStart) + ". Now tap the last day" +
                (clearing ? " to clear" : "") + " (tap it again for just this day).";
        }
        return "Tap the first day, then the last day. Tap a day twice for just that day. " +
            "Starting on a green day clears instead. Changes apply to " + area.name + ".";
    }

    function render() {
        var data = load();
        var area = selectedArea(data);

        renderAreas(data);
        addAreaEl.hidden = !addingArea;
        renderStatus(data, area);
        renderGrid(data, area);

        dialog.classList.toggle("is-editing", editing);
        editBtn.textContent = editing ? "Done" : "Edit";
        hintEl.textContent = hintText(area);

        // Only areas you added can be removed; the two built-in ones always stay
        var removeBtn = dialog.querySelector(".rc-remove-area");
        if (removeBtn) removeBtn.remove();
        if (editing && !BUILT_IN.some(function (a) { return a.id === area.id; })) {
            var remove = button("mt-btn mt-btn-danger rc-remove-area", "Remove " + area.name, function () {
                TrackerDialog.confirmDelete({
                    title: "Remove area?",
                    message: area.name + " and all of its marked recycle days will be removed. This cannot be undone.",
                    confirmLabel: "Remove area"
                }, function () {
                    var d = load();
                    d.customAreas = d.customAreas.filter(function (a) { return a.id !== area.id; });
                    delete d.days[area.id];
                    d.selected = BUILT_IN[0].id;
                    save(d);
                    render();
                });
            });
            hintEl.insertAdjacentElement("afterend", remove);
        }
    }

    /* ---------- Controls ---------- */

    dialog.querySelector(".rc-prev").addEventListener("click", function () {
        viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
        render();
    });

    dialog.querySelector(".rc-next").addEventListener("click", function () {
        viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
        render();
    });

    dialog.querySelector(".rc-today").addEventListener("click", function () {
        viewMonth = startOfMonth(new Date());
        render();
    });

    editBtn.addEventListener("click", function () {
        editing = !editing;
        rangeStart = null;
        render();
    });

    function addArea() {
        var name = areaInput.value.trim();
        var data = load();
        var taken = areas(data).some(function (a) { return a.name.toLowerCase() === name.toLowerCase(); });
        if (!name || taken) {
            addError.textContent = name ? name + " is already in the list." : "Enter a name for the area.";
            addError.hidden = false;
            areaInput.focus();
            return;
        }
        var id = "area-" + Date.now().toString(36);
        data.customAreas.push({ id: id, name: name });
        data.selected = id;
        if (!save(data)) {
            addError.textContent = "Could not save. Storage is unavailable in this browser.";
            addError.hidden = false;
            return;
        }
        addError.hidden = true;
        addingArea = false;
        editing = true; // a new area has no days yet, so go straight to marking them
        render();
    }

    dialog.querySelector(".rc-add-save").addEventListener("click", addArea);
    areaInput.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") {
            ev.preventDefault();
            addArea();
        }
    });
    dialog.querySelector(".rc-add-cancel").addEventListener("click", function () {
        addingArea = false;
        addError.hidden = true;
        render();
    });

    /* ---------- Keep the badge current ---------- */

    window.addEventListener("storage", function (ev) {
        if (ev.key !== KEY) return;
        updateBadge();
        if (dialog.open) render();
    });
    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") updateBadge();
    });

    window.RouteIQRecycle = {
        open: function () { openBtn.click(); },
        today: function () { return todayInfo; }
    };
    updateBadge();
})();
