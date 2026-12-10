// The app header and off-canvas menu live only in the shell (index.html); the forms open
// inside its tabs. Built here so the menu is defined in one place. This must run before the
// scripts below, which look the elements up, and before tabs.js, which reads the menu links.
(function () {
    "use strict";

    /* One menu (2026-12-10). From 2026-11-02 it had three modes (Training, Residential, Commercial),
       one showing at a time, picked by the header's mode button or Settings → Menu Side. Now every
       section shows, each page listed once, and the home screen's cards (home.js) are how the user
       narrows it down. A Training or Commercial section says so (data-mode), so its home screen
       cards wear that mode's badge; the rest are the route work (Residential). */
    function link(href, label) {
        return '<li><a href="' + href + '">' + label + "</a></li>";
    }

    // A heading and its links; sections are always open
    function section(title, content, mode) {
        return '<div class="nav-section"' + (mode ? ' data-mode="' + mode + '"' : "") + ">" +
            '<h2 class="nav-section-plain">' + title + "</h2>" +
            content + "</div>";
    }

    var html =
        '<header class="app-header">' +
            '<button type="button" class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu">' +
                '<span class="nav-toggle-bars" aria-hidden="true"></span>' +
            "</button>" +
            '<h1 class="hero-title">Route IQ</h1>' +
        "</header>" +
        '<nav class="site-nav" id="site-nav" aria-label="Route IQ navigation" aria-hidden="true">' +
            '<div class="site-nav-header">' +
                '<span class="site-nav-heading">Menu</span>' +
                '<button type="button" class="nav-close" id="nav-close" aria-label="Close menu">&times;</button>' +
            "</div>" +
            /* ---- Residential (the route work) ---- */
            section("KPI",
                '<ul class="nav-link-list">' + link("kpi-dashboard.html", "Dashboard") + "</ul>") +
            section("Performance",
                // One Observation form; its L.O.B. and Role pick the rest (five forms until 2026-11-01)
                '<ul class="nav-link-list">' +
                    link("observation.html", "Observation") +
                    link("rca.html", "Root Cause Assessment (RCA)") +
                    link("route-audit.html", "Route Audit") +
                    link("employee-writeup.html", "Employee Infraction") +
                "</ul>") +
            section("Services",
                '<ul class="nav-link-list">' +
                    link("missed-tracker.html", "Service Requests") +
                    link("new-customers.html", "New Customers") +
                    link("bulk-pickup.html", "Bulk Pickup Requests") +
                    link("service-assist.html", "Backdoor Service") +
                "</ul>") +
            section("Routing",
                '<ul class="nav-link-list">' +
                    link("route-streets.html", "Route Sheets") +
                    link("map-lens.html", "Playbook") +
                "</ul>") +
            section("Safety",
                '<ul class="nav-link-list">' +
                    link("safety-lane-ck.html", "Safety Lane") +
                    link("incident-report.html", "Incident Report") +
                "</ul>") +
            /* ---- Training ---- */
            section("Training",
                // The Observation form opened for trainees only (observation.js reads ?trainee=1)
                '<ul class="nav-link-list">' +
                    link("trainees.html", "Trainee Roster") +
                    link("observation.html?trainee=1", "Trainee Observation") +
                    link("road-test.html", "Driver Road Test") +
                    link("ride-along.html", "Ride-Along Training") +
                    link("skills-checklist.html", "Skills Checklist") +
                    link("dq-docs.html", "DQ Documents") +
                "</ul>", "training") +
            // Employee Infraction (named Employee Write-Up until 2026-12-10) is listed once, under Performance
            section("Development",
                '<ul class="nav-link-list">' +
                    link("post-accident.html", "Post Accident") +
                "</ul>", "training") +
            /* ---- Commercial ---- */
            section("Accounts",
                '<ul class="nav-link-list">' +
                    link("accounts.html", "Commercial Accounts") +
                "</ul>", "commercial") +
            // The route manager's own notes from the field (2026-11-01)
            section("Field Notes",
                '<ul class="nav-link-list">' +
                    link("crew-out.html", "Crew Out") +
                    link("agenda.html", "Agenda") +
                    link("notes.html", "Notes") +
                "</ul>") +
        "</nav>" +
        '<div class="nav-scrim" id="nav-scrim"></div>';

    document.body.insertAdjacentHTML("afterbegin", html);
})();

// Agenda from anywhere: a button in the header (the KPI Dashboard's gauge sat left of it until the
// UI revamp, 2026-12-09, when the Dashboard moved to the home screen's big green button).
(function () {
    "use strict";

    var header = document.querySelector(".app-header");
    if (!header) {
        return;
    }

    // Home (UI revamp, 2026-12-09), beside the menu button: back to the home screen's tiles with
    // the open tabs left as they are (tabs.js). Lit while the home screen is showing.
    var home = document.createElement("button");
    home.type = "button";
    home.className = "home-open";
    home.setAttribute("aria-label", "Home");
    home.title = "Home";
    home.innerHTML =
        '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
            'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M3 11l9-7 9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>' +
        "</svg>";
    home.addEventListener("click", function () {
        if (window.RouteIQTabs) window.RouteIQTabs.home();
    });
    var toggle = header.querySelector(".nav-toggle");
    header.insertBefore(home, toggle ? toggle.nextSibling : header.firstChild);
    window.addEventListener("routeiq-home", function (e) {
        home.setAttribute("aria-pressed", String(!!e.detail));
    });
    home.setAttribute("aria-pressed", "true");
    // (The open form's name sat here beside Home for a day; it's at the top of the form now, tabs.js.)

    // Agenda: Tabler's hexagon-asterisk icon (tabler.io/icons, MIT license)
    var agenda = document.createElement("button");
    agenda.type = "button";
    agenda.className = "agenda-open";
    agenda.setAttribute("aria-label", "Agenda");
    agenda.title = "Agenda";
    agenda.innerHTML =
        '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
            'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M19.875 6.27c.7 .398 1.13 1.143 1.125 1.948v7.284c0 .809 -.443 1.555 -1.158 1.948l-6.75 4.27a2.269 2.269 0 0 1 -2.184 0' +
                'l-6.75 -4.27a2.225 2.225 0 0 1 -1.158 -1.948v-7.285c0 -.809 .443 -1.554 1.158 -1.947l6.75 -3.98a2.33 2.33 0 0 1 2.25 0l6.75 3.98h-.033z"/>' +
            '<path d="M12 8.5v7"/><path d="M9 10l6 4"/><path d="M9 14l6 -4"/>' +
        "</svg>";
    agenda.addEventListener("click", function () {
        if (window.RouteIQTabs) window.RouteIQTabs.open("agenda.html");
    });
    header.appendChild(agenda);
})();

// Opens/closes the off-canvas hamburger nav drawer.
(function () {
    "use strict";

    var toggle = document.getElementById("nav-toggle");
    var nav = document.getElementById("site-nav");
    var closeBtn = document.getElementById("nav-close");
    var scrim = document.getElementById("nav-scrim");

    if (!toggle || !nav) {
        return;
    }

    function onKeydown(event) {
        if (event.key === "Escape") {
            closeNav();
        }
    }

    function openNav() {
        nav.classList.add("is-open");
        nav.removeAttribute("aria-hidden");
        if (scrim) {
            scrim.classList.add("is-visible");
        }
        toggle.setAttribute("aria-expanded", "true");
        document.body.classList.add("nav-open");
        document.addEventListener("keydown", onKeydown);

        var firstLink = nav.querySelector("a");
        (closeBtn || firstLink || nav).focus();
    }

    function closeNav() {
        nav.classList.remove("is-open");
        nav.setAttribute("aria-hidden", "true");
        if (scrim) {
            scrim.classList.remove("is-visible");
        }
        toggle.setAttribute("aria-expanded", "false");
        document.body.classList.remove("nav-open");
        document.removeEventListener("keydown", onKeydown);
        toggle.focus();
    }

    toggle.addEventListener("click", function () {
        if (nav.classList.contains("is-open")) {
            closeNav();
        } else {
            openNav();
        }
    });

    if (closeBtn) {
        closeBtn.addEventListener("click", closeNav);
    }

    if (scrim) {
        scrim.addEventListener("click", closeNav);
    }
})();

// (The menu's modes and the header's mode switch were here until 2026-12-10: the menu shows
// everything now, and the home screen's cards are picked in Edit Home Screen.)

// A red dot on the Notes link, and on the hamburger while the menu is closed, when a note's
// Remind on date is today or has passed (and it isn't done). Notes are written in another tab,
// so this rechecks when they change, when the app comes back into view, and each minute (for midnight).
(function () {
    "use strict";

    var toggle = document.getElementById("nav-toggle");
    var link = document.querySelector('#site-nav a[href="notes.html"]');
    if (!toggle || !link) {
        return;
    }

    function today() {
        var d = new Date();
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function dueCount() {
        try {
            var notes = JSON.parse(localStorage.getItem("fleetMgrNotes") || "[]");
            var t = today();
            return Array.isArray(notes) ? notes.filter(function (n) { return n && !n.done && n.due && n.due <= t; }).length : 0;
        } catch (e) {
            return 0;
        }
    }

    function update() {
        var due = dueCount();
        link.classList.toggle("has-due", due > 0);
        link.title = due ? due + (due === 1 ? " note" : " notes") + " due" : "";
        toggle.classList.toggle("has-due", due > 0);
        toggle.setAttribute("aria-label", due ? "Open menu (" + due + (due === 1 ? " note" : " notes") + " due)" : "Open menu");
    }

    window.addEventListener("storage", function (e) { if (e.key === "fleetMgrNotes" || e.key === null) update(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) update(); });
    setInterval(update, 60000);
    update();
})();

// Saved PDFs: an icon button pinned to the bottom right of the menu. What it opens (the
// in-app list of PDFs the app has created) lives in saved-pdfs.js.
(function () {
    "use strict";

    var nav = document.getElementById("site-nav");
    if (!nav) {
        return;
    }

    var footer = document.createElement("div");
    footer.className = "site-nav-footer";
    footer.innerHTML =
        '<button type="button" class="nav-icon-btn" id="open-saved-pdfs" ' +
            'aria-label="Saved PDFs" title="Saved PDFs">' +
            '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">' +
                '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" ' +
                    'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' +
                '<path d="M8 13h8M8 16h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
            "</svg>" +
        "</button>";
    nav.appendChild(footer);
})();
