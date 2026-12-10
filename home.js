// Home screen (UI revamp, 2026-12-09, after RouteIQ Go): what shows in the shell while no form is
// open (or the header's Home button is pressed). A greeting, Open Documents as the big green button
// (lists the forms open in tabs: pick one to keep editing, pin or close it; the tab bar itself is
// hidden in the revamp), then big icon tiles for the menu's pages, picked and ordered by the user
// (Edit Home Screen), so the tiles never drift from the menu. Incident Report is the red button
// at the bottom. One home screen for every mode (2026-12-10): Training and Commercial cards wear
// a small badge in the top-left corner (a grad cap, a briefcase).
// Tapping a tile opens that form's tab, exactly like choosing it in the menu.
(function () {
    "use strict";

    var empty = document.getElementById("tab-empty");
    var nav = document.getElementById("site-nav");
    if (!empty || !nav) return;

    // Bold stroke icons on a 24 grid, matched to each menu link by page
    var ICONS = {
        "kpi-dashboard.html": '<path d="M3.5 17.5a8.5 8.5 0 1 1 17 0"/><path d="M12 17.5l3.6-5.9"/><circle cx="12" cy="17.5" r="1.4"/>',
        "observation.html": '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M8.5 12.5l2.5 2.5 4.5-5"/>',
        "rca.html": '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M10.5 7.5v3.5M10.5 13.5v.01"/>',
        "route-audit.html": '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>',
        "employee-writeup.html": '<path d="M5 3h10l4 4v14H5z"/><path d="M8 17l1-3 6-6 2 2-6 6z"/>',
        "missed-tracker.html": '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
        "new-customers.html": '<circle cx="10" cy="8" r="4"/><path d="M3 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
        "bulk-pickup.html": '<path d="M4 18v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6M4 15h16M6 10V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3M5 18v2M19 18v2"/>',
        "service-assist.html": '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><path d="M14.5 12.5v.01"/>',
        "route-streets.html": '<path d="M4 5h16M4 10h16M4 15h10M4 20h7"/>',
        "map-lens.html": '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
        "safety-lane-ck.html": '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
        "incident-report.html": '<path d="M12 3L2 20h20L12 3z"/><path d="M12 10v4.5M12 17.5v.01"/>',
        "trainees.html": '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14.5a5 5 0 0 1 4.5 5"/>',
        "observation.html?trainee=1": '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><circle cx="12" cy="11" r="2.2"/><path d="M8.5 17.5a3.5 3.5 0 0 1 7 0"/>',
        "road-test.html": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M3.5 10.5h6M14.5 10.5h6M12 14.5V21"/>',
        "ride-along.html": '<path d="M2 16V7a1 1 0 0 1 1-1h11v10M14 9h4l3 4v3h-7"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="17.5" cy="17.5" r="2"/>',
        "skills-checklist.html": '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8l1.5 1.5L12 7M8 14l1.5 1.5L12 13M14.5 8.5H17M14.5 14.5H17"/>',
        "dq-docs.html": '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><path d="M8 13h8M8 16h5"/>',
        "post-accident.html": '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M12 8v5M12 16v.01"/>',
        "accounts.html": '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M2 21h20"/><path d="M8 8h3M8 12h3M8 16h3"/>',
        "crew-out.html": '<circle cx="10" cy="8" r="4"/><path d="M3 21a7 7 0 0 1 14 0M16 9l5 5M21 9l-5 5"/>',
        "agenda.html": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7.5 14h3M7.5 17.5h6"/>',
        "notes.html": '<path d="M5 3h10l4 4v14H5z"/><path d="M8 11h8M8 15h8M8 7h5"/>',
        "#saved-pdfs": '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><path d="M8 13h8M8 16h5"/>',
        // The recycle symbol from Material Design Icons (Apache License 2.0), filled
        "#recycle-days": '<path fill="currentColor" stroke="none" d="M21.82,15.42L19.32,19.75C18.83,20.61 17.92,21.06 17,21H15V23L12.5,18.5L15,14V16H17.82L15.6,12.15' +
            'L19.93,9.65L21.73,12.77C22.25,13.54 22.32,14.57 21.82,15.42M9.21,3.06H14.21C15.19,3.06 16.04,3.63 16.45,4.45L17.45,6.19' +
            'L19.18,5.19L16.54,9.6L11.39,9.69L13.12,8.69L11.71,6.24L9.5,10.09L5.16,7.59L6.96,4.47C7.37,3.64 8.22,3.06 9.21,3.06' +
            'M5.05,19.76L2.55,15.43C2.06,14.58 2.13,13.56 2.64,12.79L3.64,11.06L1.91,10.06L7.05,10.14L9.7,14.56L7.97,13.56L6.56,16' +
            'H11V21H7.4C6.5,21.08 5.56,20.63 5.05,19.76Z"/>'
    };

    // Cards that open a pop-up instead of a page (their menu link starts with "#"; 2026-12-10,
    // when Saved PDFs and the Recycle calendar left the header)
    var ACTIONS = {
        "#saved-pdfs": function () { if (window.RouteIQSavedPdfs) window.RouteIQSavedPdfs.open(); },
        "#recycle-days": function () { if (window.RouteIQRecycle) window.RouteIQRecycle.open(); }
    };

    function recycleToday() {
        return window.RouteIQRecycle ? window.RouteIQRecycle.today() : { on: false };
    }
    // Whether the Open Documents list is showing under its button
    var listOpen = false;

    // Which cards show and in what order (2026-12-10), picked in Edit Home Screen. Kept as the
    // cards taken off, so a page added to the menu later shows up on its own, and the order the
    // user dragged them into. Saved under fleetMgr keys, so Backup carries them. Each mode had its
    // own set for a day; they're one set now ("all"), starting from what Residential ("ops") had,
    // and a home screen never edited shows every card but the Dashboard (menu only, 2026-12-09).
    var CARDS_KEY = "fleetMgrHomeCards";
    var ORDER_KEY = "fleetMgrHomeOrder";
    var SCOPE = "all";
    var DEFAULT_HIDDEN = ["kpi-dashboard.html"];
    var editing = false;

    function loadList(key, fallback) {
        try {
            var all = JSON.parse(localStorage.getItem(key) || "{}");
            if (all && Array.isArray(all[SCOPE])) return all[SCOPE];
            if (all && Array.isArray(all.ops)) return all.ops;
        } catch (e) { /* the default */ }
        return fallback.slice();
    }

    function saveList(key, list) {
        try {
            var all = JSON.parse(localStorage.getItem(key) || "{}");
            if (!all || typeof all !== "object") all = {};
            all[SCOPE] = list;
            localStorage.setItem(key, JSON.stringify(all));
        } catch (e) { /* just this visit */ }
    }

    function loadHidden() { return loadList(CARDS_KEY, DEFAULT_HIDDEN); }
    function saveHidden(list) { saveList(CARDS_KEY, list); }
    function loadOrder() { return loadList(ORDER_KEY, []); }
    function saveOrder(list) { saveList(ORDER_KEY, list); }

    // Training and Commercial cards say so with a small badge (from the menu section's data-mode)
    var MODES = {
        training: { name: "Training", svg: '<path d="M2 9.5L12 5l10 4.5-10 4.5z"/><path d="M6 11.5v4.5c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.5"/><path d="M22 9.5v5"/>' },
        commercial: { name: "Commercial", svg: '<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2M3 13h18"/>' }
    };

    function modeBadge(mode) {
        var m = MODES[mode];
        return m ? '<span class="home-mode home-mode-' + mode + '" title="' + m.name + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + m.svg + "</svg>" +
            '<span class="visually-hidden">' + m.name + "</span></span>" : "";
    }
    var FALLBACK ='<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12h8"/>';

    function icon(href) {
        return '<svg class="home-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
            (ICONS[href] || ICONS[href.split("?")[0]] || FALLBACK) + "</svg>";
    }

    function esc(s) {
        return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
    }

    function greeting() {
        var h = new Date().getHours();
        return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    }

    function dueNotes() {
        try {
            var d = new Date();
            var t = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
            var notes = JSON.parse(localStorage.getItem("fleetMgrNotes") || "[]");
            return Array.isArray(notes) ? notes.filter(function (n) { return n && !n.done && n.due && n.due <= t; }).length : 0;
        } catch (e) {
            return 0;
        }
    }

    function render() {
        var seen = {};
        var hidden = loadHidden();
        var incident = null;
        var links = [];
        var spare = [];

        // Menu order, one grid; Incident Report is the red button at the bottom. Cards the user
        // took off go to "spare", offered back while editing.
        // Each page once, even if the menu ever lists it twice
        nav.querySelectorAll(".nav-section").forEach(function (sec) {
            var mode = sec.getAttribute("data-mode") || "";
            sec.querySelectorAll(".nav-link-list a").forEach(function (a) {
                var href = a.getAttribute("href");
                if (seen[href]) return;
                seen[href] = true;
                var card = { href: href, label: a.textContent, mode: mode };
                if (hidden.indexOf(href) !== -1) spare.push(card);
                else if (href === "incident-report.html") incident = a.textContent;
                else links.push(card);
            });
        });

        // The user's own order (dragged in Edit Home Screen); cards never placed keep menu order
        // after the placed ones
        var order = loadOrder();
        if (order.length) {
            links.forEach(function (l, i) {
                var at = order.indexOf(l.href);
                l.rank = at === -1 ? 10000 + i : at;
            });
            links.sort(function (a, b) { return a.rank - b.rank; });
        }

        if (editing) {
            empty.innerHTML = editHtml(links, incident, spare);
            return;
        }

        // Open Documents: the big green button on top (like Go's "next thing to do"). It lists
        // the forms open in tabs; picking one goes back to it to keep editing.
        var open = window.RouteIQTabs && window.RouteIQTabs.list ? window.RouteIQTabs.list() : [];
        if (!open.length) listOpen = false;
        var docs =
            '<button type="button" class="home-hero" data-docs aria-expanded="' + listOpen + '"' + (open.length ? "" : " disabled") + ">" +
                '<svg class="home-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
                    '<path d="M8 3h8l4 4v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M4 7v13a1 1 0 0 0 1 1h10"/><path d="M10.5 10h6M10.5 13.5h6"/>' +
                "</svg>" +
                "<span><strong>Open Documents</strong><small>" +
                    (open.length ? open.length + " open · tap to pick one to edit" : "Nothing open right now") +
                "</small></span>" +
                (open.length ? '<span class="home-hero-count" aria-hidden="true">' + open.length + "</span>" : "") +
            "</button>" +
            // Each row: the form (tap to edit), then Pin and Close. These replace the tab bar's
            // own buttons, which the revamp hides. A pinned form can't be closed: unpin it first.
            (listOpen ? '<ul class="home-docs">' + open.map(function (t) {
                return '<li class="home-doc-row' + (t.pinned ? " is-pinned" : "") + '">' +
                    '<button type="button" class="home-doc" data-tab="' + t.id + '">' +
                        icon(t.href) +
                        "<span><strong>" + esc(t.label) + "</strong>" +
                            "<small>" + (t.edited ? "Has changes" : "Opened") + (t.pinned ? " · Pinned" : "") + "</small></span>" +
                    "</button>" +
                    '<button type="button" class="home-doc-act home-doc-pin" data-pin="' + t.id + '" aria-pressed="' + t.pinned + '"' +
                        ' aria-label="' + (t.pinned ? "Unpin " : "Pin ") + esc(t.label) + '" title="' + (t.pinned ? "Unpin" : "Pin") + '">' +
                        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z" fill="currentColor"/>' +
                        '<path d="M12 14v7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
                    "</button>" +
                    (t.pinned ? "" :
                    '<button type="button" class="home-doc-act home-doc-close" data-close="' + t.id + '" aria-label="Close ' + esc(t.label) + '" title="Close">' +
                        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>' +
                    "</button>") +
                "</li>";
            }).join("") + "</ul>" : "");

        var due = dueNotes();
        var d = new Date();
        var html =
            '<div class="home">' +
                '<div class="home-hello">' +
                    "<strong>" + greeting() + "</strong>" +
                    "<span>" + esc(d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })) +
                        "</span>" +
                "</div>" +
                docs +
                '<div class="home-tiles">' +
                    links.map(function (l) {
                        var badge = l.href === "notes.html" && due ? '<span class="home-badge" aria-label="' + due + ' due">' + due + "</span>" : "";
                        // Today is a recycle day in the chosen area: a green dot (on the header button until 2026-12-10)
                        var rc = l.href === "#recycle-days" ? recycleToday() : null;
                        if (rc && rc.on) badge = '<span class="home-badge home-badge-recycle" title="Recycle day in ' + esc(rc.area) + '">' +
                            '<span class="visually-hidden">Today is a recycle day in ' + esc(rc.area) + "</span></span>";
                        return '<button type="button" class="home-tile" data-href="' + esc(l.href) + '">' +
                            modeBadge(l.mode) + icon(l.href) + "<span>" + esc(l.label) + "</span>" + badge + "</button>";
                    }).join("") +
                "</div>" +
                (incident ? '<button type="button" class="home-incident" data-href="incident-report.html">' +
                    icon("incident-report.html") + "<span>" + esc(incident) + "</span></button>" : "") +
                (!links.length && !incident ? '<p class="home-none">No cards on your home screen. Tap Edit Home Screen to add some.</p>' : "") +
                '<button type="button" class="home-edit" data-edit>' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
                    "Edit Home Screen</button>" +
            "</div>";
        empty.innerHTML = html;
    }

    // Edit Home Screen: the cards showing (tap one to take it off, drag its grip to move it) and
    // the ones that aren't (tap to put it back). Incident Report keeps
    // its place as the red button at the bottom, so it's on or off but not dragged.
    var GRIP = '<span class="home-card-grip" data-grip aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">' +
        '<circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/>' +
        '<circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg></span>';
    function editHtml(links, incident, spare) {
        var MINUS = '<span class="home-card-act" aria-hidden="true">−</span>';
        var PLUS = '<span class="home-card-act" aria-hidden="true">+</span>';
        function card(l, on) {
            return '<button type="button" class="home-tile is-editing' + (on ? "" : " is-spare") +
                (l.href === "incident-report.html" ? " is-incident" : "") + '" data-' + (on ? "remove" : "add") + '="' + esc(l.href) + '"' +
                ' aria-label="' + (on ? "Remove " : "Add ") + esc(l.label) + (MODES[l.mode] ? " (" + MODES[l.mode].name + ")" : "") + '">' +
                (on ? GRIP : "") + modeBadge(l.mode) + icon(l.href) + "<span>" + esc(l.label) + "</span>" + (on ? MINUS : PLUS) + "</button>";
        }
        return '<div class="home is-editing">' +
            '<div class="home-edit-head">' +
                "<div><strong>Edit Home Screen</strong>" +
                    "<span>Drag the dots to move a card, tap a card to remove or add it</span></div>" +
                '<button type="button" class="home-edit-done" data-done>Done</button>' +
            "</div>" +
            '<h2 class="home-edit-label">On your home screen</h2>' +
            (links.length ? '<div class="home-tiles" data-sortable>' + links.map(function (l) { return card(l, true); }).join("") + "</div>" : "") +
            (incident ? '<button type="button" class="home-incident is-editing" data-remove="incident-report.html" aria-label="Remove ' + esc(incident) + '">' +
                icon("incident-report.html") + "<span>" + esc(incident) + "</span>" + MINUS + "</button>" : "") +
            (!links.length && !incident ? '<p class="home-none">Nothing yet. Add cards from below.</p>' : "") +
            '<h2 class="home-edit-label">More cards</h2>' +
            (spare.length ? '<div class="home-tiles">' + spare.map(function (l) { return card(l, false); }).join("") + "</div>"
                : '<p class="home-none">Every card is on your home screen.</p>') +
            '<p class="home-edit-note">A card taken off waits here under More cards. A grad cap marks a Training card, a briefcase a Commercial one.</p>' +
        "</div>";
    }

    function toggleCard(href, on) {
        var hidden = loadHidden().filter(function (h) { return h !== href; });
        if (!on) hidden.push(href);
        saveHidden(hidden);
        // Redraw without the screen moving: keep the scroll where it was, and focus the card in
        // its new spot (for keyboards) without scrolling to it
        var page = document.scrollingElement || document.documentElement;
        var top = empty.scrollTop, pageTop = page.scrollTop;
        render();
        empty.scrollTop = top;
        page.scrollTop = pageTop;
        var again = empty.querySelector('[data-' + (on ? "remove" : "add") + '="' + href.replace(/"/g, "") + '"]');
        if (again) {
            try { again.focus({ preventScroll: true }); } catch (e) { /* older browsers: skip the focus */ }
        }
    }

    /* Dragging a card by its grip (edit mode). The card follows the finger and the others make
       room as it passes over them; near the top or bottom of the screen the page scrolls along.
       Letting go saves the order. The grip takes the touch (touch-action: none),
       so swiping anywhere else on the page still scrolls it. */
    var drag = null;
    var swallowClick = false;

    function scroller() {
        return empty.scrollHeight > empty.clientHeight + 1 ? empty : (document.scrollingElement || document.documentElement);
    }

    function placeDragged() {
        var el = drag.el;
        el.style.transform = "none";
        var r = el.getBoundingClientRect();
        el.style.transform = "translate(" + (drag.x - drag.offX - r.left) + "px," + (drag.y - drag.offY - r.top) + "px)";
    }

    function moveOver() {
        // Look past the card being carried, which sits under the finger
        drag.el.style.pointerEvents = "none";
        var under = document.elementFromPoint(drag.x, drag.y);
        drag.el.style.pointerEvents = "";
        var target = under && under.closest("[data-sortable] > .home-tile");
        if (!target || target === drag.el || target.parentNode !== drag.grid) return;
        var tiles = Array.prototype.slice.call(drag.grid.children);
        if (tiles.indexOf(drag.el) < tiles.indexOf(target)) drag.grid.insertBefore(drag.el, target.nextSibling);
        else drag.grid.insertBefore(drag.el, target);
    }

    function autoScroll() {
        if (!drag) return;
        var edge = 90, step = 0;
        if (drag.y < edge) step = -Math.ceil((edge - drag.y) / 6);
        else if (drag.y > window.innerHeight - edge) step = Math.ceil((drag.y - (window.innerHeight - edge)) / 6);
        if (step) {
            scroller().scrollTop += step;
            moveOver();
            placeDragged();
        }
        drag.raf = requestAnimationFrame(autoScroll);
    }

    empty.addEventListener("pointerdown", function (e) {
        var grip = e.target.closest("[data-grip]");
        if (!grip || drag) return;
        var el = grip.closest(".home-tile");
        var r = el.getBoundingClientRect();
        e.preventDefault();
        drag = { el: el, grid: el.parentNode, id: e.pointerId, x: e.clientX, y: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top };
        try { grip.setPointerCapture(e.pointerId); } catch (err) { /* still works without */ }
        el.classList.add("is-dragging");
        drag.grid.classList.add("is-sorting");
        drag.raf = requestAnimationFrame(autoScroll);
    });

    empty.addEventListener("pointermove", function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        drag.x = e.clientX;
        drag.y = e.clientY;
        // Make room first, then draw the card under the finger from its new spot
        moveOver();
        placeDragged();
    });

    function endDrag(e) {
        if (!drag || e.pointerId !== drag.id) return;
        cancelAnimationFrame(drag.raf);
        drag.el.classList.remove("is-dragging");
        drag.el.style.transform = "";
        drag.grid.classList.remove("is-sorting");
        var list = Array.prototype.map.call(drag.grid.children, function (t) { return t.getAttribute("data-remove"); });
        drag = null;
        saveOrder(list);
        // The click that follows letting go isn't a tap on the card
        swallowClick = true;
        setTimeout(function () { swallowClick = false; }, 400);
    }
    empty.addEventListener("pointerup", endDrag);
    empty.addEventListener("pointercancel", endDrag);

    empty.addEventListener("click", function (e) {
        var t;
        if (swallowClick || e.target.closest("[data-grip]")) {
            swallowClick = false;
            e.preventDefault();
            return;
        }
        if (e.target.closest("[data-edit]")) {
            editing = true;
            listOpen = false;
            render();
            empty.scrollTop = 0;
            window.scrollTo(0, 0);
            return;
        }
        if (e.target.closest("[data-done]")) {
            editing = false;
            render();
            return;
        }
        if ((t = e.target.closest("[data-remove]"))) { toggleCard(t.getAttribute("data-remove"), false); return; }
        if ((t = e.target.closest("[data-add]"))) { toggleCard(t.getAttribute("data-add"), true); return; }
        if (!window.RouteIQTabs) return;
        var docsBtn = e.target.closest("[data-docs]");
        if (docsBtn) {
            listOpen = !listOpen;
            render();
            var first = empty.querySelector(".home-doc");
            if (listOpen && first) first.focus();
            return;
        }
        var pin = e.target.closest("[data-pin]");
        if (pin) {
            window.RouteIQTabs.pin(Number(pin.getAttribute("data-pin")), pin.getAttribute("aria-pressed") !== "true");
            return;
        }
        var close = e.target.closest("[data-close]");
        if (close) {
            // Asks first if the form has anything entered (tabs.js); the list redraws itself after
            window.RouteIQTabs.close(Number(close.getAttribute("data-close")));
            return;
        }
        var doc = e.target.closest("[data-tab]");
        if (doc) {
            listOpen = false;
            window.RouteIQTabs.select(Number(doc.getAttribute("data-tab")));
            return;
        }
        var b = e.target.closest("[data-href]");
        if (!b) return;
        var href = b.getAttribute("data-href");
        if (ACTIONS[href]) ACTIONS[href]();
        else window.RouteIQTabs.open(href);
    });

    empty.classList.add("has-home");
    render();
    // Shown again by the header's Home button: fresh greeting and due notes
    window.addEventListener("routeiq-home", function (e) { if (e.detail) render(); });
    window.addEventListener("routeiq-tabs", function () { if (!empty.hidden) render(); });
    window.addEventListener("storage", function (e) { if (e.key === "fleetMgrNotes" || e.key === CARDS_KEY || e.key === ORDER_KEY || e.key === null) render(); });
    window.addEventListener("routeiq-recycle", function () { if (!empty.hidden && !editing) render(); });
    // Leaving the home screen ends editing
    window.addEventListener("routeiq-home", function (e) { if (!e.detail && editing) { editing = false; render(); } });
    // The greeting and due notes follow the clock; redrawn when the app comes back into view
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !empty.hidden) render(); });
})();
