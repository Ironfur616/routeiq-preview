// The app header and the list of pages live only in the shell (index.html); the forms open
// inside its tabs. Built here so the pages are defined in one place. This must run before the
// scripts below, which look the elements up, and before tabs.js and home.js, which read the links.
//
// No hamburger menu since 2026-12-10: the home screen's cards (home.js) are how every page is
// reached. The list below is still the one place pages are named: it's hidden, and home.js makes a
// card for each link, so a new page only needs a link() line here to get its card.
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
            '<h1 class="hero-title">Route IQ</h1>' +
        "</header>" +
        '<nav class="site-nav" id="site-nav" aria-label="Route IQ pages" hidden>' +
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
            // Pop-ups rather than pages (2026-12-10, from the header): a link starting with "#"
            // names a pop-up the home screen card opens (home.js ACTIONS), not a tab
            section("Tools",
                '<ul class="nav-link-list">' +
                    link("#saved-pdfs", "Saved PDFs") +
                    link("#recycle-days", "Recycle Days") +
                "</ul>") +
        "</nav>";

    document.body.insertAdjacentHTML("afterbegin", html);
})();

// The header's Home button. (Agenda had a button here too, until 2026-12-10.)
(function () {
    "use strict";

    var header = document.querySelector(".app-header");
    if (!header) {
        return;
    }

    // Home (UI revamp, 2026-12-09), first in the header: back to the home screen's tiles with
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
    header.insertBefore(home, header.firstChild);
    window.addEventListener("routeiq-home", function (e) {
        home.setAttribute("aria-pressed", String(!!e.detail));
    });
    home.setAttribute("aria-pressed", "true");

    // Greeting and date beside Home (on the home screen until 2026-12-10), white on the navy bar:
    // "Good afternoon, Shawn", the first word of Settings → My Signature → Printed Name
    // (fleetMgrMySignature). No name saved: just "Good afternoon".
    var hello = document.createElement("div");
    hello.className = "app-greeting";
    hello.innerHTML = '<strong class="app-greeting-text"></strong><span class="app-greeting-date"></span>';
    home.parentNode.insertBefore(hello, home.nextSibling);

    function firstName() {
        try {
            var m = JSON.parse(localStorage.getItem("fleetMgrMySignature") || "null");
            return m && m.name ? String(m.name).trim().split(/\s+/)[0] : "";
        } catch (e) {
            return "";
        }
    }

    function greet() {
        var d = new Date(), h = d.getHours();
        var name = firstName();
        hello.querySelector(".app-greeting-text").textContent =
            (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + (name ? ", " + name : "");
        hello.querySelector(".app-greeting-date").textContent =
            d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
    }
    greet();
    window.addEventListener("routeiq-signature", greet);
    window.addEventListener("storage", function (e) { if (e.key === "fleetMgrMySignature" || e.key === null) greet(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) greet(); });
    setInterval(greet, 60000);
    // (The open form's name sat here beside Home for a day; it's at the top of the form now, tabs.js.)

    // (An Agenda button sat here until 2026-12-10; Agenda is a home screen card.)
})();

// (The hamburger's drawer opened and closed here until 2026-12-10.)

// (The menu's modes and the header's mode switch were here until 2026-12-10: the menu shows
// everything now, and the home screen's cards are picked in Edit Home Screen.)

// A red dot on the header's Home button (on the hamburger until 2026-12-10) when a note's
// Remind on date is today or has passed (and it isn't done); the Notes card shows the count. Notes are written in another tab,
// so this rechecks when they change, when the app comes back into view, and each minute (for midnight).
(function () {
    "use strict";

    var home = document.querySelector(".app-header .home-open");
    if (!home) {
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
        home.classList.toggle("has-due", due > 0);
        home.setAttribute("aria-label", due ? "Home (" + due + (due === 1 ? " note" : " notes") + " due)" : "Home");
    }

    window.addEventListener("storage", function (e) { if (e.key === "fleetMgrNotes" || e.key === null) update(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) update(); });
    setInterval(update, 60000);
    update();
})();

// (Saved PDFs had a header button here until 2026-12-10; it's a home screen card now.)
