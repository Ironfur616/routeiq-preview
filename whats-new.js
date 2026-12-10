/* What's New (2026-12-10, version 2): a pop-up listing what changed, shown once per version the
   first time the app opens after an update (once it's unlocked and no other pop-up is up, such as
   the Phone or Tablet question), and any time from Settings → What's New. Seen is remembered in
   localStorage (fleetMgrWhatsNewSeen, the version shown). For the next version, change VERSION
   and the list below. Loaded only by the shell (index.html), after settings.js. */
(function () {
    "use strict";

    var VERSION = "2.0";
    var KEY = "fleetMgrWhatsNewSeen";
    if (!window.TrackerDialog) return;

    // [heading, [bullets]]
    var CHANGES = [
        ["A new look", [
            "Bolder design: a navy header, rounded cards, bigger text and bigger buttons that are easier to tap in the truck.",
            "The header greets you by first name (from Settings → My Signature → Printed Name) with today's date.",
            "Each form shows its name in large type at the top of the page."
        ]],
        ["A home screen made of cards", [
            "Every page is a card on the home screen. The menu button is gone.",
            "Edit Home Screen (at the bottom): tap a card to remove it or add it back, and drag the dots to put cards in any order.",
            "Saved PDFs and Recycle Days are cards now. Recycle Days shows a green dot on a recycle day.",
            "Tap Home in the header to come back here from any form. A red dot on it means a note is due."
        ]],
        ["One app for every role", [
            "Training, Residential and Commercial are together now, so there's no mode to switch.",
            "Training cards have a grad cap and Commercial cards a briefcase.",
            "The KPI Dashboard shows every card. Customize picks which ones show."
        ]],
        ["Open Documents", [
            "The big green button lists every form you have open, so you can pick up where you left off. It replaces the row of tabs.",
            "Each document shows who it's for, plus the power unit (Road Test) or Residential, CFL or Roll-Off.",
            "Each card tap starts a new document, so two drivers' forms can be open at once.",
            "Only RCA can be pinned. Everything else stays in Open Documents until you close it."
        ]],
        ["Other changes", [
            "Service Requests, Bulk Pickup Requests, Backdoor Service, Playbook and Agenda open in their own window over the home screen.",
            "Employee Write-Up is now called Employee Infraction.",
            "The Skills Checklist rating key fits on a tablet and a phone."
        ]]
    ];

    function esc(s) {
        return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
    }

    var dialog = document.createElement("dialog");
    dialog.className = "send-dialog mt-dialog whats-new-dialog";
    dialog.setAttribute("aria-labelledby", "whats-new-title");
    dialog.innerHTML =
        '<div class="mt-dialog-head">' +
            '<h2 id="whats-new-title">What’s New in Route IQ ' + esc(VERSION.replace(/\.0$/, "")) + "</h2>" +
            '<button type="button" class="mt-dialog-close" aria-label="Close" data-dialog-close>&times;</button>' +
        "</div>" +
        '<div class="whats-new-body">' +
            '<p class="whats-new-intro">Version ' + esc(VERSION) + " is a fresh start for the app's look and how you get around it. Everything you've saved is still here.</p>" +
            CHANGES.map(function (group) {
                return '<h3 class="whats-new-heading">' + esc(group[0]) + "</h3>" +
                    '<ul class="whats-new-list">' + group[1].map(function (b) { return "<li>" + esc(b) + "</li>"; }).join("") + "</ul>";
            }).join("") +
        "</div>" +
        '<div class="form-actions mt-dialog-actions">' +
            '<button type="button" class="generate-pdf" data-dialog-close>Got It</button>' +
        "</div>";
    document.body.appendChild(dialog);

    var whatsNew = window.TrackerDialog(dialog, {
        onClose: function () {
            try { localStorage.setItem(KEY, VERSION); } catch (e) { /* shows again next time */ }
        }
    });

    function open() {
        dialog.querySelector(".whats-new-body").scrollTop = 0;
        whatsNew.open();
    }

    // Settings → What's New, beside Done
    var settings = document.querySelector(".settings-dialog");
    var actions = settings && settings.querySelector(".mt-dialog-actions");
    if (actions) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "send-email whats-new-open";
        btn.textContent = "What’s New";
        btn.addEventListener("click", function () {
            var done = settings.querySelector(".mt-dialog-actions [data-dialog-close]");
            if (done) done.click();
            else settings.close();
            setTimeout(open, 50);
        });
        actions.insertBefore(btn, actions.firstChild);
    }

    // Once per version: after the PIN lock, and when nothing else is up
    function seen() {
        try { return localStorage.getItem(KEY) === VERSION; } catch (e) { return true; }
    }
    function tryShow() {
        if (seen() || dialog.open) return;
        if (document.documentElement.classList.contains("pin-locked") || document.querySelector("dialog[open]")) {
            setTimeout(tryShow, 800);
            return;
        }
        open();
    }
    window.RouteIQWhatsNew = { open: open, version: VERSION };
    setTimeout(tryShow, 600);
})();
