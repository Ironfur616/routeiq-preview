/* Tabbed forms for the main app shell (index.html).
   Choosing a form in the menu opens it in a new tab. Every tab is its own iframe,
   so what has been entered stays put while you switch between tabs, and the same
   form can be open more than once (for example, two different drivers).

   Each tab also autosaves what has been entered to localStorage, so a dead battery, a crash
   or an accidental reload does not lose an unsaved observation. On the next start every saved
   draft reopens as a tab. A tab's draft is deleted when its PDF is generated or the tab is closed.

   An RCA tab can be pinned (any tab could until 2026-12-10, when Open Documents made pinning the
   rest unnecessary). A pinned tab sits at the front of the bar, has no close button (unpin it
   first), and reopens every time the app starts. Pins are remembered by page (one per form);
   pins saved for other forms are dropped on the next start. */
(function () {
    "use strict";

    var bar = document.getElementById("tab-bar");
    var panels = document.getElementById("tab-panels");
    var empty = document.getElementById("tab-empty");
    var navClose = document.getElementById("nav-close");
    if (!bar || !panels) return;

    var tabs = [];
    var nextId = 1;
    var active = null;

    var DRAFT_PREFIX = "fleetMgrDraft:";
    var PINS_KEY = "fleetMgrPinnedTabs";
    var PIN_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
        '<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z" fill="currentColor"/>' +
        '<path d="M12 14v7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    var SAVE_DELAY = 400;
    // The only forms that can be pinned (2026-12-10)
    var PINNABLE = { "rca.html": true };
    function canPin(href) { return !!PINNABLE[String(href).split("?")[0]]; }
    var warnedStorage = false;

    /* ---------- Draft autosave ---------- */

    function formControls(doc) {
        return Array.prototype.filter.call(
            doc.querySelectorAll("form.emp-info input, form.emp-info textarea, form.emp-info select"),
            function (el) {
                if (el.type === "file" || el.type === "button" || el.type === "submit" || el.type === "reset") return false;
                // Read-only fields under the signatures are copies of other fields and rebuild themselves;
                // data-no-draft fields keep their own values elsewhere (Incident Report's photo captions)
                return !el.hasAttribute("data-mirror") && !el.hasAttribute("data-no-draft");
            }
        );
    }

    function fieldKey(el) {
        if (el.id) return el.id;
        return el.name + (el.type === "checkbox" || el.type === "radio" ? "|" + el.value : "");
    }

    function collect(doc) {
        var values = {};
        formControls(doc).forEach(function (el) {
            var key = fieldKey(el);
            if (el.type === "checkbox" || el.type === "radio") {
                if (el.checked) values[key] = true;
            } else if (el.value) {
                values[key] = el.value;
            }
        });
        return values;
    }

    function restore(doc, values) {
        formControls(doc).forEach(function (el) {
            var key = fieldKey(el);
            var has = Object.prototype.hasOwnProperty.call(values, key);
            if (el.type === "checkbox" || el.type === "radio") {
                el.checked = has;
                // Lets the trainee form re-lock the sections for the restored Driver / Helper choice,
                // and a page with data-restore-checks (Route Audit) re-open what a ticked box shows,
                // and a box marked data-restore-change act on it (Leave signature blank)
                if (el.type === "radio" || doc.documentElement.hasAttribute("data-restore-checks") || el.hasAttribute("data-restore-change")) {
                    el.dispatchEvent(new Event("change", { bubbles: true }));
                }
            } else if (el.type === "hidden") {
                // The draft's signature, or none: a signature filled in when the form opened (My
                // Signature) doesn't stay on a draft that didn't have it
                var pad = el.closest("[data-signature]");
                if (pad && pad.restoreSignature) pad.restoreSignature(has ? values[key] : "");
            } else if (has) {
                el.value = values[key];
                // Lets the mirrored fields under the signatures pick the value up
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
            }
        });
    }

    function saveDraft(tab) {
        clearTimeout(tab.saveTimer);
        tab.saveTimer = null;
        try {
            var doc = tab.frame.contentDocument;
            if (!doc) return;
            localStorage.setItem(DRAFT_PREFIX + tab.draftId, JSON.stringify({
                id: tab.draftId,
                href: tab.href,
                created: tab.created,
                updated: Date.now(),
                values: collect(doc)
            }));
        } catch (e) {
            if (!warnedStorage) {
                warnedStorage = true;
                console.warn("Autosave unavailable:", e);
            }
        }
    }

    function scheduleSave(tab) {
        clearTimeout(tab.saveTimer);
        tab.saveTimer = setTimeout(function () { saveDraft(tab); }, SAVE_DELAY);
    }

    function removeDraft(tab) {
        clearTimeout(tab.saveTimer);
        tab.saveTimer = null;
        try { localStorage.removeItem(DRAFT_PREFIX + tab.draftId); } catch (e) { /* storage unavailable */ }
    }

    function flushDrafts() {
        tabs.forEach(function (tab) {
            if (tab.saveTimer) saveDraft(tab);
        });
    }

    // Don't leave a pending edit behind when the app is backgrounded or closed
    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "hidden") flushDrafts();
    });
    window.addEventListener("pagehide", flushDrafts);

    function loadDrafts(allowedHrefs) {
        var found = [];
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (!key || key.indexOf(DRAFT_PREFIX) !== 0) continue;
                try {
                    var d = JSON.parse(localStorage.getItem(key));
                    if (d && d.id && d.values && allowedHrefs[d.href]) found.push(d);
                } catch (e) { /* unreadable draft: skip it */ }
            }
        } catch (e) { /* storage unavailable */ }
        return found.sort(function (a, b) { return a.created - b.created; });
    }

    /* ---------- Pinned tabs ---------- */

    function loadPins() {
        try {
            var data = JSON.parse(localStorage.getItem(PINS_KEY) || "[]");
            return Array.isArray(data) ? data.filter(function (h) { return typeof h === "string"; }) : [];
        } catch (e) {
            return [];
        }
    }

    // Saved in the order the pinned tabs sit in the bar
    function savePins() {
        try {
            localStorage.setItem(PINS_KEY, JSON.stringify(tabs.filter(function (t) { return t.pinned; })
                .map(function (t) { return t.href; })));
        } catch (e) { /* storage unavailable: pins last until the app closes */ }
    }

    // Pinned tabs first, in pin order; the rest keep their order after them
    function arrangeTabs() {
        var pinned = tabs.filter(function (t) { return t.pinned; });
        var rest = tabs.filter(function (t) { return !t.pinned; });
        tabs = pinned.concat(rest);
        tabs.forEach(function (t) { bar.appendChild(t.el); });
    }

    function setPinned(tab, on) {
        if (on && !canPin(tab.href)) return;
        if (on) {
            // One pinned tab per page: pinning this one unpins any other copy of the same form
            tabs.forEach(function (t) { if (t !== tab && t.href === tab.href) t.pinned = false; });
            // Newly pinned goes to the end of the pinned group
            tab.pinned = true;
            tabs.splice(tabs.indexOf(tab), 1);
            var lastPinned = -1;
            tabs.forEach(function (t, i) { if (t.pinned) lastPinned = i; });
            tabs.splice(lastPinned + 1, 0, tab);
        } else {
            tab.pinned = false;
        }
        arrangeTabs();
        savePins();
        refreshLabels();
        tab.el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    function baseLabel(tab) {
        var sameForm = tabs.filter(function (t) { return t.href === tab.href; });
        var n = sameForm.indexOf(tab) + 1;
        return sameForm.length > 1 ? tab.title + " " + n : tab.title;
    }

    function refreshLabels() {
        tabs.forEach(function (tab) {
            var label = baseLabel(tab);
            if (tab.person) label += ": " + tab.person;
            if (tab.detail) label += " · " + tab.detail;
            tab.selectBtn.textContent = label;
            tab.selectBtn.title = label;
            tab.closeBtn.setAttribute("aria-label", "Close " + label);
            tab.el.classList.toggle("is-pinned", !!tab.pinned);
            tab.pinBtn.setAttribute("aria-pressed", String(!!tab.pinned));
            tab.pinBtn.setAttribute("aria-label", (tab.pinned ? "Unpin " : "Pin ") + label);
            tab.pinBtn.title = tab.pinned ? "Unpin tab" : "Pin tab";
            // A pinned tab can't be closed by accident: unpin it first
            tab.closeBtn.hidden = !!tab.pinned;
            showPageTitle(tab);
        });
        // Tabs opened, closed, pinned or renamed: the home screen's Open Documents list follows
        window.dispatchEvent(new CustomEvent("routeiq-tabs"));
    }

    // The home screen (home.js, in #tab-empty) shows when no tab is open, or when the header's Home
    // button asks for it while tabs stay open in the bar (UI revamp, 2026-12-09). Tapping a tab
    // goes back to it; nothing in the open forms is touched.
    var homeShown = true;
    function setHome(on) {
        homeShown = on;
        empty.hidden = !on;
        window.dispatchEvent(new CustomEvent("routeiq-home", { detail: on }));
    }

    function showHome() {
        tabs.forEach(function (t) {
            t.el.classList.remove("is-active");
            t.selectBtn.setAttribute("aria-selected", "false");
            t.frame.hidden = true;
        });
        setHome(true);
    }

    function activate(tab, focus) {
        active = tab;
        if (homeShown) setHome(false);
        tabs.forEach(function (t) {
            var on = t === tab;
            t.el.classList.toggle("is-active", on);
            t.selectBtn.setAttribute("aria-selected", String(on));
            t.selectBtn.tabIndex = on ? 0 : -1;
            t.frame.hidden = !on;
        });
        // A frame that loaded while hidden has unsized signature pads; resizing sets them up
        try { tab.frame.contentWindow.dispatchEvent(new Event("resize")); } catch (e) { /* not loaded yet */ }
        if (focus) tab.selectBtn.focus();
        tab.el.scrollIntoView({ block: "nearest", inline: "nearest" });
        window.dispatchEvent(new CustomEvent("routeiq-tabs"));
    }

    function closeTab(tab) {
        if (tab.pinned) return;
        if (tab.dirty && !confirm("Close this tab? Anything entered on it will be lost.")) return;
        removeDraft(tab);
        var i = tabs.indexOf(tab);
        tabs.splice(i, 1);
        tab.el.remove();
        tab.frame.remove();

        if (!tabs.length) {
            active = null;
            bar.hidden = true;
            setHome(true);
            return;
        }
        refreshLabels();
        // On the home screen, closing a tab stays on the home screen
        if (active === tab) {
            if (homeShown) active = tabs[Math.min(i, tabs.length - 1)];
            else activate(tabs[Math.min(i, tabs.length - 1)], true);
        }
    }

    /* The field naming who a form is about: the tab (and Open Documents) reads "Trainee
       Observation: Anthony Butler". emp-name on Observation and the forms built like it (Employee
       Infraction, Incident Report, Safety Lane); Driver Road Test, Ride-Along Training, Skills
       Checklist, DQ Documents and Route Audit (its driver) name theirs differently (2026-12-10). */
    var PERSON_FIELDS = ["emp-name", "rt-name", "ra-name", "sk-name", "dq-name", "ra-driver"];
    function personField(doc) {
        for (var i = 0; i < PERSON_FIELDS.length; i++) {
            var f = doc.getElementById(PERSON_FIELDS[i]);
            if (f) return f;
        }
        return null;
    }

    /* What kind of work the form is about, after the name (2026-12-10): "Driver Road Test: Pat
       Lee · Rear Load". Road Test shows its Type of Power Unit; Observation (and Trainee
       Observation), Ride-Along Training and Skills Checklist show the line of business:
       Residential, CFL (commercial front load) or Roll-Off. Empty when the form doesn't say yet. */
    function val(doc, id) {
        var f = doc.getElementById(id);
        return f ? String(f.value || "").trim() : "";
    }
    var BY_TRUCK = { rear: "Residential", side: "Residential", front: "CFL", rolloff: "Roll-Off" };
    function detailFor(doc) {
        if (doc.getElementById("rt-power")) return val(doc, "rt-power");
        if (doc.getElementById("obs-lob")) {
            var lob = val(doc, "obs-lob");
            if (lob === "residential") return "Residential";
            if (lob !== "commercial") return "";
            var eq = val(doc, "equipment-type");
            return eq === "front-load" ? "CFL" : eq === "roll-off" ? "Roll-Off" : "Commercial";
        }
        if (doc.getElementById("ra-role")) {
            var role = val(doc, "ra-role");
            if (role === "res-rear-driver") return "Residential";
            if (role === "com-fel-driver") return "CFL";
            if (role === "com-roll-off-driver") return "Roll-Off";
            return BY_TRUCK[val(doc, "ra-truck")] || "";
        }
        if (doc.getElementById("sk-truck")) return BY_TRUCK[val(doc, "sk-truck")] || "";
        return "";
    }

    // The name and the kind of work, read from the form; true when either changed
    function readInfo(tab, doc) {
        var nameField = personField(doc);
        var person = nameField ? nameField.value.trim() : "";
        var detail = detailFor(doc);
        if (person === tab.person && detail === (tab.detail || "")) return false;
        tab.person = person;
        tab.detail = detail;
        return true;
    }

    /* Track edits inside the frame: keeps the tab label in step with the employee
       name and remembers whether closing would throw work away. */
    function watchFrame(tab, doc) {
        var onEdit = function () {
            tab.dirty = true;
            if (readInfo(tab, doc)) refreshLabels();
            scheduleSave(tab);
        };
        doc.addEventListener("input", onEdit);
        doc.addEventListener("change", onEdit);
        // Signature pads draw on a canvas, which fires no input event
        doc.addEventListener("pointerup", function (e) {
            if (e.target && e.target.classList && e.target.classList.contains("signature-pad")) {
                tab.dirty = true;
                scheduleSave(tab);
            }
        });
        doc.addEventListener("click", function (e) {
            if (e.target && e.target.classList && e.target.classList.contains("signature-clear")) scheduleSave(tab);
        });
        // The PDF now exists, so the backup is no longer needed. Further edits start a new draft.
        doc.addEventListener("pdf-saved", function () {
            tab.dirty = false;
            removeDraft(tab);
        });
    }

    /* The document's title at the top of its page, above the first card (UI revamp, 2026-12-09;
       it sat in the app header before). Same text as the tab label, so it follows the employee's
       name as it's typed. A page with its own main heading (the KPI Dashboard) keeps just that. */
    function showPageTitle(tab) {
        var doc;
        try { doc = tab.frame.contentDocument; } catch (e) { return; }
        if (!doc || !doc.body) return;
        var el = doc.getElementById("routeiq-doc-title");
        if (!el) {
            if (doc.querySelector("h1")) return;
            var head = doc.createElement("div");
            head.className = "doc-page-head";
            el = doc.createElement("h1");
            el.id = "routeiq-doc-title";
            el.className = "doc-page-title";
            head.appendChild(el);
            doc.body.insertBefore(head, doc.body.firstChild);
        }
        el.textContent = tab.selectBtn.textContent;
    }

    function onFrameLoad(tab) {
        var doc;
        try { doc = tab.frame.contentDocument; } catch (e) { return; }
        if (!doc) return;
        showPageTitle(tab);
        // Pages that keep their own saved data (the missed collection log) are not drafts:
        // nothing to autosave, nothing lost on close
        if (doc.documentElement.hasAttribute("data-no-draft")) return;
        // Opened from another page with fields to start from (the Trainee Roster's Observe):
        // set in order, each announced so the form adjusts to it
        if (tab.prefill) {
            Object.keys(tab.prefill).forEach(function (id) {
                var el = doc.getElementById(id);
                if (!el || tab.prefill[id] == null) return;
                el.value = tab.prefill[id];
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
            });
            tab.prefill = null;
            readInfo(tab, doc);
            refreshLabels();
        }
        if (tab.pending) {
            restore(doc, tab.pending);
            tab.pending = null;
            tab.dirty = true;
            readInfo(tab, doc);
            refreshLabels();
        }
        // A new form's own starting choices count too (Observation starts on Residential)
        if (readInfo(tab, doc)) refreshLabels();
        watchFrame(tab, doc);
    }

    /* ---------- Tool windows (UI revamp, 2026-12-09) ----------
       Service Requests, Bulk Pickup Requests, Backdoor Service, Playbook and Agenda are tools
       that keep their own saved data, not documents: they open in a window over the main screen
       instead of a tab, and stay out of Open Documents. Each page's frame is kept once loaded, so
       reopening is instant and a half-done entry is still there. Asked for with a query (Route
       Sheets opening Playbook at a route), an already-loaded page gets the same "routeiq-open"
       event a reused tab does. */
    var TOOL_PAGES = {
        "missed-tracker.html": true,
        "bulk-pickup.html": true,
        "service-assist.html": true,
        "map-lens.html": true,
        "agenda.html": true
    };
    var toolFrames = {};
    var toolModal = null, toolTitle = null, toolBody = null, toolCloseBtn = null, toolReturn = null;

    function isTool(href) {
        return !!TOOL_PAGES[String(href).split("?")[0]];
    }

    function buildToolModal() {
        toolModal = document.createElement("div");
        toolModal.className = "tool-modal";
        toolModal.hidden = true;
        toolModal.innerHTML =
            '<div class="tool-sheet" role="dialog" aria-modal="true" aria-labelledby="tool-modal-title">' +
                '<header class="tool-bar">' +
                    '<h2 class="tool-title" id="tool-modal-title"></h2>' +
                    '<button type="button" class="tool-close" aria-label="Close">' +
                        '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" ' +
                            'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>' +
                        "<span>Close</span>" +
                    "</button>" +
                "</header>" +
                '<div class="tool-frames"></div>' +
            "</div>";
        document.body.appendChild(toolModal);
        toolTitle = toolModal.querySelector(".tool-title");
        toolBody = toolModal.querySelector(".tool-frames");
        toolCloseBtn = toolModal.querySelector(".tool-close");
        toolCloseBtn.addEventListener("click", closeTool);
        // A tap on the dimmed area around the window (tablet) closes it too
        toolModal.addEventListener("click", function (e) { if (e.target === toolModal) closeTool(); });
        document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !toolModal.hidden) closeTool(); });
    }

    function openTool(href, title) {
        if (!toolModal) buildToolModal();
        var page = href.split("?")[0];
        var frame = toolFrames[page];
        if (!frame) {
            frame = document.createElement("iframe");
            frame.className = "tool-frame";
            // Playbook navigation goes full screen
            frame.allow = "fullscreen";
            frame.title = title;
            frame.src = href;
            toolBody.appendChild(frame);
            toolFrames[page] = frame;
        } else {
            try {
                frame.contentWindow.dispatchEvent(new CustomEvent("routeiq-open", { detail: href }));
            } catch (e) { /* still loading; it reads its own address when it does */ }
        }
        Object.keys(toolFrames).forEach(function (p) { toolFrames[p].hidden = toolFrames[p] !== frame; });
        toolTitle.textContent = title;
        if (toolModal.hidden) toolReturn = document.activeElement;
        toolModal.hidden = false;
        document.body.classList.add("tool-open");
        // A frame shown again re-measures (maps, signature pads)
        try { frame.contentWindow.dispatchEvent(new Event("resize")); } catch (e) { /* not loaded yet */ }
        toolCloseBtn.focus();
    }

    function closeTool() {
        if (!toolModal || toolModal.hidden) return;
        toolModal.hidden = true;
        document.body.classList.remove("tool-open");
        if (toolReturn && toolReturn.focus) try { toolReturn.focus(); } catch (e) { /* gone */ }
        toolReturn = null;
    }

    function openTab(href, title, draft, prefill) {
        if (isTool(href)) {
            openTool(href, title || titles[href.split("?")[0]] || href);
            return null;
        }
        var id = nextId++;
        var tab = {
            id: id, href: href, title: title, person: "", dirty: false, prefill: prefill || null,
            draftId: draft ? draft.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
            created: draft ? draft.created : Date.now(),
            pending: draft ? draft.values : null
        };

        tab.el = document.createElement("div");
        tab.el.className = "tab";
        tab.el.setAttribute("role", "presentation");

        tab.selectBtn = document.createElement("button");
        tab.selectBtn.type = "button";
        tab.selectBtn.className = "tab-select";
        tab.selectBtn.id = "tab-" + id;
        tab.selectBtn.setAttribute("role", "tab");
        tab.selectBtn.setAttribute("aria-controls", "panel-" + id);
        tab.selectBtn.addEventListener("click", function () { activate(tab, false); });

        tab.closeBtn = document.createElement("button");
        tab.closeBtn.type = "button";
        tab.closeBtn.className = "tab-close";
        tab.closeBtn.textContent = "×";
        tab.closeBtn.addEventListener("click", function () { closeTab(tab); });

        tab.pinBtn = document.createElement("button");
        tab.pinBtn.type = "button";
        tab.pinBtn.className = "tab-pin";
        tab.pinBtn.innerHTML = PIN_ICON;
        tab.pinBtn.addEventListener("click", function () { setPinned(tab, !tab.pinned); });
        tab.pinBtn.hidden = !canPin(href);

        tab.el.appendChild(tab.selectBtn);
        tab.el.appendChild(tab.pinBtn);
        tab.el.appendChild(tab.closeBtn);
        bar.appendChild(tab.el);

        tab.frame = document.createElement("iframe");
        tab.frame.className = "tab-frame";
        // Playbook navigation goes full screen
        tab.frame.allow = "fullscreen";
        tab.frame.id = "panel-" + id;
        tab.frame.setAttribute("role", "tabpanel");
        tab.frame.setAttribute("aria-labelledby", "tab-" + id);
        tab.frame.title = title;
        tab.frame.addEventListener("load", function () { onFrameLoad(tab); });
        tab.frame.src = href;
        panels.appendChild(tab.frame);

        tabs.push(tab);
        bar.hidden = false;
        refreshLabels();
        activate(tab, false);
        return tab;
    }

    // Arrow keys move between tabs, as a tablist is expected to
    bar.addEventListener("keydown", function (e) {
        var i = tabs.indexOf(active);
        var target = null;
        if (e.key === "ArrowRight") target = tabs[(i + 1) % tabs.length];
        else if (e.key === "ArrowLeft") target = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === "Home") target = tabs[0];
        else if (e.key === "End") target = tabs[tabs.length - 1];
        if (target) {
            e.preventDefault();
            activate(target, true);
        }
    });

    // Menu links open a new tab instead of navigating away from the open forms
    var titles = {};
    document.querySelectorAll(".nav-link-list a").forEach(function (link) {
        titles[link.getAttribute("href")] = link.textContent.trim();
        link.addEventListener("click", function (e) {
            if (e.ctrlKey || e.metaKey || e.shiftKey) return; // let "open in new window" work
            e.preventDefault();
            openTab(link.getAttribute("href"), link.textContent.trim());
            if (navClose) navClose.click();
        });
    });

    /* The five observation forms became one (observation.html, 2026-11-01). A draft or pinned tab
       from one of them moves over: its L.O.B. and Role are set to match, the trainee form's
       Driver / Helper choice becomes the role, Front Load / Roll Off becomes Equipment Type, and
       the helper form's answers take the helper sections' names (helper-general-1, ...). */
    var OLD_OBSERVATIONS = {
        "resi-driver.html": { lob: "residential", role: "driver" },
        "resi-helper.html": { lob: "residential", role: "helper" },
        "resi-trainee.html": { lob: "residential", role: "trainee" },
        "com-driver.html": { lob: "commercial", role: "driver" },
        "com-trainee.html": { lob: "commercial", role: "fel-driver-trainee" }
    };
    var HELPER_SECTIONS = /^(general|collection|backing|ppe|post-collection)-\d+\|/;

    function moveObservations() {
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (!key || key.indexOf(DRAFT_PREFIX) !== 0) continue;
                var d = JSON.parse(localStorage.getItem(key) || "null");
                var old = d && OLD_OBSERVATIONS[d.href];
                if (!old || !d.values) continue;
                var v = d.values, moved = {};
                var role = old.role === "trainee" ? (v["role|helper"] ? "helper-trainee" : "driver-trainee") : old.role;
                Object.keys(v).forEach(function (k) {
                    if (/^role\|/.test(k) || k === "fl-driver" || k === "ro-driver") return;
                    moved[old.role === "helper" && HELPER_SECTIONS.test(k) ? "helper-" + k : k] = v[k];
                });
                if (v["fl-driver"]) moved["equipment-type"] = "front-load";
                if (v["ro-driver"]) moved["equipment-type"] = "roll-off";
                moved["obs-lob"] = old.lob;
                moved["obs-role"] = role;
                d.href = "observation.html";
                d.values = moved;
                localStorage.setItem(key, JSON.stringify(d));
            }
            var pins = loadPins(), seen = {};
            var newPins = pins.map(function (h) { return OLD_OBSERVATIONS[h] ? "observation.html" : h; })
                .filter(function (h) { if (seen[h]) return false; seen[h] = true; return true; });
            if (newPins.join() !== pins.join()) localStorage.setItem(PINS_KEY, JSON.stringify(newPins));
        } catch (e) { /* storage unavailable: nothing to move */ }
    }
    moveObservations();

    // Reopen anything that was still unsaved when the app last closed, most recently edited on top
    var drafts = loadDrafts(titles).filter(function (d) { return !isTool(d.href); });
    drafts.forEach(function (d) { openTab(d.href, titles[d.href], d); });
    var latestDraft = null;
    if (drafts.length) {
        var latest = 0;
        drafts.forEach(function (d, i) { if (d.updated > drafts[latest].updated) latest = i; });
        latestDraft = tabs[latest];
    }

    // Reopen pinned tabs. A pinned form that came back with a draft is that same tab, not a second copy.
    // A tool page pinned before it became a window (2026-12-09) isn't reopened; the next save drops it
    // Only RCA can be pinned since 2026-12-10: other saved pins are dropped (their drafts still reopen)
    var pins = loadPins().filter(function (href) { return titles[href] && !isTool(href) && canPin(href); });
    pins.forEach(function (href) {
        var tab = tabs.filter(function (t) { return t.href === href && !t.pinned; })[0] || openTab(href, titles[href]);
        tab.pinned = true;
    });
    if (pins.length !== loadPins().length) savePins();
    if (pins.length) {
        // Keep the saved pin order, pinned tabs first
        var order = {};
        pins.forEach(function (href, i) { order[href] = i; });
        var pinned = tabs.filter(function (t) { return t.pinned; }).sort(function (a, b) { return order[a.href] - order[b.href]; });
        tabs = pinned.concat(tabs.filter(function (t) { return !t.pinned; }));
        arrangeTabs();
        refreshLabels();
    }
    // Land on the most recently edited draft, else the first pinned tab
    if (latestDraft) activate(latestDraft, false);
    else if (tabs.length) activate(tabs[0], false);

    // Lets a page open another one in a tab (Route Sheets' Route Map button opens Playbook at a
    // route). A tab already showing that page is reused: it gets a "routeiq-open" event with the
    // full href (query included) instead of being reloaded.
    window.RouteIQTabs = {
        open: function (href) {
            var page = href.split("?")[0];
            if (isTool(page)) {
                openTool(href, titles[page] || page);
                return;
            }
            var tab = tabs.filter(function (t) { return t.href.split("?")[0] === page; })[0];
            if (!tab) {
                openTab(href, titles[href] || titles[page] || page);
                return;
            }
            activate(tab, false);
            try {
                tab.frame.contentWindow.dispatchEvent(new CustomEvent("routeiq-open", { detail: href }));
            } catch (e) { /* still loading; it reads its own address when it does */ }
        },
        // Always a new tab of a menu page (href as in the menu), its fields started from
        // prefill ({ "element id": value }): the Trainee Roster's Observe button
        openNew: function (href, prefill) {
            openTab(href, titles[href] || href, null, prefill);
        },
        // A home screen card (2026-12-10): a new document each tap, as the menu did, so a second
        // driver's form or a Trainee Observation beside an Observation opens its own tab. A copy of
        // the same page (query included) that's open and untouched is gone back to instead, so
        // tapping a card twice doesn't stack blank copies. Pop-up pages open their window.
        openCard: function (href) {
            var page = href.split("?")[0];
            var title = titles[href] || titles[page] || page;
            if (isTool(page)) {
                openTool(href, title);
                return;
            }
            var blank = tabs.filter(function (t) { return t.href === href && !t.dirty && !t.person; })[0];
            if (blank) activate(blank, false);
            else openTab(href, title);
        },
        // The header's Home button
        home: showHome,
        isHome: function () { return homeShown; },
        // The home screen's Open Documents list: every open tab, in bar order, and going to one
        list: function () {
            return tabs.map(function (t) {
                return { id: t.id, href: t.href, label: t.selectBtn.textContent, pinned: !!t.pinned, edited: !!t.dirty, canPin: canPin(t.href) };
            });
        },
        select: function (id) {
            var tab = byId(id);
            if (tab) activate(tab, false);
        },
        // The tab bar is hidden in the revamp, so Open Documents closes and pins tabs too
        close: function (id) {
            var tab = byId(id);
            if (tab) closeTab(tab);
        },
        // A form closing its own tab once it's saved (the Observation's Save, hub-live branch)
        closeFrame: function (win) {
            var tab = tabs.filter(function (t) { try { return t.frame.contentWindow === win; } catch (e) { return false; } })[0];
            if (tab) closeTab(tab);
        },
        pin: function (id, on) {
            var tab = byId(id);
            if (tab) setPinned(tab, !!on);
        },
        // The form showing now (its tab label), or null on the home screen: the header shows it
        current: function () {
            return !homeShown && active ? active.selectBtn.textContent : null;
        }
    };

    function byId(id) {
        return tabs.filter(function (t) { return t.id === id; })[0];
    }

    // Opened by sharing spreadsheets to Route IQ: show Route Sheets, which imports them
    if (/[?&]import-shared=1/.test(location.search)) {
        try { history.replaceState(null, "", location.pathname); } catch (e) { /* cosmetic only */ }
        var SHEETS = "route-streets.html";
        var sheetsTab = tabs.filter(function (t) { return t.href === SHEETS; })[0];
        if (sheetsTab) {
            activate(sheetsTab, false);
            // Already loaded: ask it to look for the shared files (a tab still loading checks on its own)
            try { sheetsTab.frame.contentWindow.dispatchEvent(new Event("rs-check-shared")); } catch (e) { /* loading */ }
        } else if (titles[SHEETS]) {
            openTab(SHEETS, titles[SHEETS]);
        }
    }
})();
