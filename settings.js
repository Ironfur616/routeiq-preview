/* Settings, opened from the gear in the app header. Appearance: automatic light/dark by time of
   day (the default), or always light, or always dark (theme.js does the work). My Signature: the
   route manager's printed name and signature, put on the forms they sign (my-signature.js keeps
   it and fills the forms in; signature-pad.js draws it). Menu Side: which side of the menu shows,
   Training, Residential or Commercial (nav.js does the work; the header's mode button does the
   same). Loaded only by the shell (index.html), after nav.js has built the menu. The gear sits in
   the menu's footer, left of Saved PDFs (in the header until 2026-11-02, when the mode button took
   its place); tapping it closes the menu and opens Settings. Each section (these, and Backup from backup.js) opens with a
   tap on its title; all are closed whenever Settings opens or closes. */
(function () {
    "use strict";

    var header = document.querySelector(".app-header");
    if (!header || !window.RouteIQTheme) return;

    var OPTIONS = [
        { value: "auto", title: "Automatic", hint: "Dark from 7 PM to 8 AM, light the rest of the day." },
        { value: "light", title: "Always light", hint: "Light at any time of day." },
        { value: "dark", title: "Always dark", hint: "Dark at any time of day." }
    ];

    var openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "settings-open";
    openBtn.setAttribute("aria-label", "Settings");
    openBtn.title = "Settings";
    openBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">' +
            '<path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4z" ' +
                'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>' +
            '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
        "</svg>";
    // In the menu's footer, left of Saved PDFs; the header if there's no footer
    var savedBtn = document.getElementById("open-saved-pdfs");
    if (savedBtn) {
        openBtn.classList.add("nav-icon-btn");
        savedBtn.parentNode.insertBefore(openBtn, savedBtn);
    } else {
        header.appendChild(openBtn);
    }

    var dialog = document.createElement("dialog");
    dialog.className = "send-dialog mt-dialog settings-dialog";
    dialog.setAttribute("aria-labelledby", "settings-title");
    dialog.innerHTML =
        '<div class="mt-dialog-head">' +
            '<h2 id="settings-title">Settings</h2>' +
            '<button type="button" class="mt-dialog-close" aria-label="Close" data-dialog-close>&times;</button>' +
        "</div>" +
        '<div class="settings-body">' +
            '<fieldset class="settings-group">' +
                "<legend>Appearance</legend>" +
                '<div class="settings-options"></div>' +
                '<p class="settings-now" aria-live="polite"></p>' +
            "</fieldset>" +
            '<fieldset class="settings-group">' +
                "<legend>Device Type</legend>" +
                '<div class="settings-options settings-devices"></div>' +
            "</fieldset>" +
            '<fieldset class="settings-group">' +
                "<legend>Menu Side</legend>" +
                '<div class="settings-options settings-sides"></div>' +
            "</fieldset>" +
            '<fieldset class="settings-group settings-signature">' +
                "<legend>My Signature</legend>" +
                '<p class="settings-hint">Signs every form made on this tablet where you sign as the route manager ' +
                    "(Observer, Inspector, Supervisor, Route Manager), with your printed name. On a form, tick " +
                    "<strong>Leave signature blank</strong> when someone else will sign the printed copy by hand.</p>" +
                '<label class="settings-label" for="my-sig-name">Printed Name</label>' +
                '<input type="text" class="settings-input" id="my-sig-name" autocomplete="name">' +
                '<label class="settings-label" for="my-sig-title">Title (optional)</label>' +
                '<input type="text" class="settings-input" id="my-sig-title" autocomplete="organization-title">' +
                '<label class="settings-label" for="my-sig-org">Organization and Address (optional)</label>' +
                '<textarea class="settings-input" id="my-sig-org" rows="3" autocomplete="off"></textarea>' +
                '<p class="settings-hint">Title and organization fill in on forms that ask for them, like the Driver Road Test.</p>' +
                '<div class="signature-field" data-signature>' +
                    '<label id="my-sig-label">Signature</label>' +
                    '<canvas class="signature-pad" role="img" aria-labelledby="my-sig-label"></canvas>' +
                    '<input type="hidden" name="my-sig">' +
                    '<button type="button" class="signature-clear">Clear</button>' +
                "</div>" +
                '<p class="settings-now my-sig-status" aria-live="polite"></p>' +
            "</fieldset>" +
        "</div>" +
        '<div class="form-actions mt-dialog-actions">' +
            '<button type="button" class="generate-pdf" data-dialog-close>Done</button>' +
        "</div>";
    document.body.appendChild(dialog);

    var optionsEl = dialog.querySelector(".settings-options");
    var nowEl = dialog.querySelector(".settings-now");

    OPTIONS.forEach(function (o) {
        var label = document.createElement("label");
        label.className = "settings-option";
        var input = document.createElement("input");
        input.type = "radio";
        input.name = "theme";
        input.value = o.value;
        // Picking an option applies it straight away, everywhere in the app
        input.addEventListener("change", function () {
            if (input.checked) {
                RouteIQTheme.set(o.value);
                describe();
            }
        });
        var text = document.createElement("span");
        text.className = "settings-option-text";
        var title = document.createElement("span");
        title.className = "settings-option-title";
        title.textContent = o.title;
        var hint = document.createElement("span");
        hint.className = "settings-option-hint";
        hint.textContent = o.hint;
        text.appendChild(title);
        text.appendChild(hint);
        label.appendChild(input);
        label.appendChild(text);
        optionsEl.appendChild(label);
    });

    /* ---------- Device Type ----------
       Tablet or phone (theme.js keeps it and does the work): a phone's keyboard waits for a tap
       and the header and tabs step aside while typing. Asked the first time the app opens on a
       device, below. */

    var DEVICES = [
        ["tablet", "Tablet", "Forms can put the cursor in their first box, and the header and tabs always show."],
        ["phone", "Phone", "The keyboard waits until you tap a box, and the header and tabs step aside while you type."]
    ];
    var devicesEl = dialog.querySelector(".settings-devices");
    DEVICES.forEach(function (d) {
        var label = document.createElement("label");
        label.className = "settings-option";
        var input = document.createElement("input");
        input.type = "radio";
        input.name = "device-type";
        input.value = d[0];
        input.addEventListener("change", function () {
            if (input.checked && window.RouteIQDevice) window.RouteIQDevice.set(d[0]);
        });
        var text = document.createElement("span");
        text.className = "settings-option-text";
        var title = document.createElement("span");
        title.className = "settings-option-title";
        title.textContent = d[1];
        var hint = document.createElement("span");
        hint.className = "settings-option-hint";
        hint.textContent = d[2];
        text.appendChild(title);
        text.appendChild(hint);
        label.appendChild(input);
        label.appendChild(text);
        devicesEl.appendChild(label);
    });

    // The first time the app opens on a device (once it's unlocked): phone or tablet?
    function askDevice() {
        if (!window.RouteIQDevice || window.RouteIQDevice.get()) return;
        var ask = document.createElement("dialog");
        ask.className = "send-dialog mt-dialog device-ask";
        ask.setAttribute("aria-labelledby", "device-ask-title");
        ask.innerHTML =
            '<div class="mt-dialog-head"><h2 id="device-ask-title">Phone or Tablet?</h2></div>' +
            '<div class="settings-body">' +
                '<p class="settings-hint">Route IQ sets the keyboard up for the device it\u2019s on. Which is this?</p>' +
                '<div class="device-ask-choices">' +
                    '<button type="button" class="generate-pdf" data-device="tablet">Tablet</button>' +
                    '<button type="button" class="generate-pdf" data-device="phone">Phone</button>' +
                "</div>" +
                '<p class="settings-hint">You can change this later in Settings \u2192 Device Type.</p>' +
            "</div>";
        // It needs an answer: Escape and the back gesture don't close it
        ask.addEventListener("cancel", function (e) { e.preventDefault(); });
        Array.prototype.forEach.call(ask.querySelectorAll("[data-device]"), function (b) {
            b.addEventListener("click", function () {
                window.RouteIQDevice.set(b.getAttribute("data-device"));
                ask.close();
                ask.remove();
            });
        });
        document.body.appendChild(ask);
        ask.showModal();
    }
    var root = document.documentElement;
    if (!root.classList.contains("pin-locked")) askDevice();
    else {
        var unlockWatch = new MutationObserver(function () {
            if (root.classList.contains("pin-locked")) return;
            unlockWatch.disconnect();
            askDevice();
        });
        unlockWatch.observe(root, { attributes: true, attributeFilter: ["class"] });
    }

    /* ---------- Menu Side ---------- */

    var SIDE_HINTS = {
        ops: "Route work: KPI, Performance, Services, Routing, Safety and Field Notes.",
        training: "Trainee Roster, Trainee Observation and Development (Employee Write-Up).",
        commercial: "Commercial Accounts."
    };
    var sidesEl = dialog.querySelector(".settings-sides");
    var sideList = window.RouteIQSides ? window.RouteIQSides.list : [];

    sideList.forEach(function (s) {
        var label = document.createElement("label");
        label.className = "settings-option";
        var input = document.createElement("input");
        input.type = "radio";
        input.name = "menu-side";
        input.value = s[0];
        // Picking one changes the menu straight away
        input.addEventListener("change", function () {
            if (input.checked) window.RouteIQSides.set(s[0]);
        });
        var text = document.createElement("span");
        text.className = "settings-option-text";
        var title = document.createElement("span");
        title.className = "settings-option-title";
        title.textContent = s[1];
        var hint = document.createElement("span");
        hint.className = "settings-option-hint";
        hint.textContent = (SIDE_HINTS[s[0]] || "") + " Notes is on every side.";
        text.appendChild(title);
        text.appendChild(hint);
        label.appendChild(input);
        label.appendChild(text);
        sidesEl.appendChild(label);
    });

    function describe() {
        var pref = RouteIQTheme.preference();
        var mode = RouteIQTheme.resolved() === "dark" ? "Dark" : "Light";
        nowEl.textContent = pref === "auto"
            ? "Right now: " + mode + (mode === "Dark" ? " (7 PM – 8 AM)" : " (8 AM – 7 PM)") + "."
            : "Right now: " + mode + ", until you change it here.";
    }

    /* ---------- My Signature ---------- */

    var sigName = dialog.querySelector("#my-sig-name");
    var sigTitle = dialog.querySelector("#my-sig-title");
    var sigOrg = dialog.querySelector("#my-sig-org");
    var sigField = dialog.querySelector(".settings-signature [data-signature]");
    var sigInput = sigField.querySelector('input[type="hidden"]');
    var sigStatus = dialog.querySelector(".my-sig-status");
    var store = window.RouteIQSignature;

    function sigDescribe() {
        var mine = store && store.load();
        sigStatus.textContent = !mine ? "Nothing saved yet. Forms are signed on the tablet each time."
            : mine.sig ? "Saved. New forms come signed" + (mine.name ? " as " + mine.name : "") + "."
            : "Name saved. Sign above to have new forms signed too.";
    }

    // Just the ink, with a little room around it, so it fills a form's signature line
    function trimmed(data) {
        return new Promise(function (resolve) {
            if (!data) return resolve("");
            var img = new Image();
            img.onload = function () {
                var c = document.createElement("canvas");
                c.width = img.width;
                c.height = img.height;
                var ctx = c.getContext("2d");
                ctx.drawImage(img, 0, 0);
                var px = ctx.getImageData(0, 0, c.width, c.height).data;
                var x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
                for (var y = 0; y < c.height; y++) {
                    for (var x = 0; x < c.width; x++) {
                        if (px[(y * c.width + x) * 4 + 3] < 16) continue;
                        if (x < x0) x0 = x;
                        if (x > x1) x1 = x;
                        if (y < y0) y0 = y;
                        if (y > y1) y1 = y;
                    }
                }
                if (x1 < 0) return resolve("");
                var pad = 8;
                x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
                x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
                var out = document.createElement("canvas");
                out.width = x1 - x0 + 1;
                out.height = y1 - y0 + 1;
                out.getContext("2d").drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
                resolve(out.toDataURL("image/png"));
            };
            img.onerror = function () { resolve(""); };
            img.src = data;
        });
    }

    function sigSave(changes) {
        var mine = (store && store.load()) || { name: "", sig: "" };
        if (!store || !store.save(Object.assign({}, mine, changes))) {
            sigStatus.textContent = "This tablet's storage is full, so the signature couldn't be saved.";
            return;
        }
        sigDescribe();
    }

    if (store) {
        sigName.addEventListener("input", function () { sigSave({ name: sigName.value.trim() }); });
        sigTitle.addEventListener("input", function () { sigSave({ title: sigTitle.value.trim() }); });
        sigOrg.addEventListener("input", function () { sigSave({ org: sigOrg.value.trim() }); });
        // Signing (or Clear) saves straight away
        sigInput.addEventListener("change", function () {
            trimmed(sigInput.value).then(function (sig) { sigSave({ sig: sig }); });
        });
    } else {
        dialog.querySelector(".settings-signature").hidden = true;
    }

    var settingsDialog = TrackerDialog(dialog, {});

    // The pad is sized once its section shows, then the saved signature is drawn in it
    function showSignature() {
        if (!store || !window.SignaturePad) return;
        var mine = store.load();
        sigName.value = mine ? mine.name : "";
        sigTitle.value = mine ? mine.title || "" : "";
        sigOrg.value = mine ? mine.org || "" : "";
        window.SignaturePad.init(sigField);
        sigField.restoreSignature(mine && mine.sig ? mine.sig : "");
        sigDescribe();
    }

    /* ---------- Sections that open and close ----------
       A section's title becomes a button; what's under it shows only while it's open. Sections
       added after this runs (Backup) are set up the first time Settings opens. */

    var body = dialog.querySelector(".settings-body");

    function foldable(group) {
        if (group.foldBody) return;
        var legend = group.querySelector("legend");
        if (!legend) return;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "settings-fold";
        btn.setAttribute("aria-expanded", "false");
        btn.textContent = legend.textContent;
        legend.textContent = "";
        legend.appendChild(btn);
        var inner = document.createElement("div");
        inner.className = "settings-fold-body";
        inner.hidden = true;
        while (legend.nextSibling) inner.appendChild(legend.nextSibling);
        group.appendChild(inner);
        group.foldBody = inner;
        btn.addEventListener("click", function () {
            var open = inner.hidden;
            inner.hidden = !open;
            btn.setAttribute("aria-expanded", String(open));
            group.classList.toggle("is-open", open);
            if (open && group.classList.contains("settings-signature")) showSignature();
        });
    }

    function closeSections() {
        Array.prototype.forEach.call(body.querySelectorAll(":scope > .settings-group"), function (group) {
            foldable(group);
            if (!group.foldBody) return;
            group.foldBody.hidden = true;
            group.classList.remove("is-open");
            group.querySelector(".settings-fold").setAttribute("aria-expanded", "false");
        });
    }

    // Leaving Settings (Done, the X, Escape, the back gesture) leaves every section closed
    dialog.addEventListener("close", closeSections);

    openBtn.addEventListener("click", function () {
        // Settings opens over the app, with the menu put away
        var nav = document.getElementById("site-nav");
        var navClose = document.getElementById("nav-close");
        if (nav && nav.classList.contains("is-open") && navClose) navClose.click();
        var pref = RouteIQTheme.preference();
        Array.prototype.forEach.call(optionsEl.querySelectorAll("input"), function (i) { i.checked = i.value === pref; });
        var device = window.RouteIQDevice ? window.RouteIQDevice.get() : "";
        Array.prototype.forEach.call(devicesEl.querySelectorAll("input"), function (i) { i.checked = i.value === (device || "tablet"); });
        var side = window.RouteIQSides && window.RouteIQSides.get ? window.RouteIQSides.get() : "ops";
        Array.prototype.forEach.call(sidesEl.querySelectorAll("input"), function (i) { i.checked = i.value === side; });
        describe();
        closeSections();
        settingsDialog.open();
    });

    // Automatic switching while Settings is open keeps the "Right now" line true
    window.addEventListener("themechange", function () { if (dialog.open) describe(); });
})();
