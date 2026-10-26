/* Route Audit (route-audit.html): a checklist form, built a section at a time. Like the
   observation forms it's a draft in its tab (tabs.js keeps every field), not a running log.

   General Information: picking a route from Route Sheets fills in its Area and Driver (unless
   they were typed by hand); Partial asks why; the Route Manager is remembered for the next
   audit. */
(function () {
    "use strict";

    var MANAGER_KEY = "fleetMgrAuditManager";

    var date = document.getElementById("ra-date");
    var route = document.getElementById("ra-route");
    var routeHint = document.getElementById("ra-route-hint");
    var area = document.getElementById("ra-area");
    var driver = document.getElementById("ra-driver");
    var manager = document.getElementById("ra-manager");
    var partialField = document.getElementById("ra-partial-field");
    var partialWhy = document.getElementById("ra-partial-why");
    var routesList = document.getElementById("ra-routes");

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

    fillRoutesList();
})();
