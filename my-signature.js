/* My Signature: the route manager's own signature and printed name, saved once in Settings
   (settings.js) and put on every form where the route manager signs. A tablet is one route
   manager's, so there's one, kept in localStorage (fleetMgrMySignature, so it's in backups).

   On a form, the route manager's pad is marked data-manager="<id of its printed-name field>"
   (Observer, Inspector, Supervisor, Route Manager). A new form gets the saved signature and name
   there; a draft put back keeps whatever it had. Under the pad, Leave signature blank empties it
   and stops it filling in, for a copy someone else will sign by hand once it's printed (another
   route manager did the observation). That choice is saved with the draft. */
(function () {
    "use strict";

    var KEY = "fleetMgrMySignature";

    function load() {
        try {
            var m = JSON.parse(localStorage.getItem(KEY) || "null");
            return m && (m.sig || m.name) ? m : null;
        } catch (e) {
            return null;
        }
    }

    function save(m) {
        try {
            if (m && (m.sig || m.name)) localStorage.setItem(KEY, JSON.stringify({ name: m.name || "", sig: m.sig || "", updated: Date.now() }));
            else localStorage.removeItem(KEY);
            return true;
        } catch (e) {
            return false;
        }
    }

    var box = null;
    window.RouteIQSignature = {
        load: load,
        save: save,
        // Whether this form's route manager signature is to be left blank (the PDF's checks skip it)
        leftBlank: function () { return !!(box && box.checked); }
    };

    var field = document.querySelector("[data-signature][data-manager]");
    if (!field || !field.restoreSignature) return;
    var nameInput = document.getElementById(field.getAttribute("data-manager"));
    var hidden = field.querySelector('input[type="hidden"]');

    var label = document.createElement("label");
    label.className = "sig-blank";
    box = document.createElement("input");
    box.type = "checkbox";
    box.name = hidden.name + "-blank";
    box.value = "yes";
    // tabs.js tells it when a draft puts the box back, so the pad and name follow
    box.setAttribute("data-restore-change", "");
    var text = document.createElement("span");
    text.textContent = "Leave signature blank (signed by hand on the printed copy)";
    label.appendChild(box);
    label.appendChild(text);
    field.appendChild(label);

    function setName(value) {
        if (!nameInput) return;
        nameInput.value = value;
        nameInput.dispatchEvent(new Event("input", { bubbles: true }));
        nameInput.dispatchEvent(new Event("change", { bubbles: true }));
    }

    // The saved signature and name, where the form doesn't have its own yet
    function apply() {
        var mine = load();
        if (!mine || box.checked) return;
        if (mine.sig && !hidden.value) field.restoreSignature(mine.sig);
        if (mine.name && nameInput && !nameInput.value.trim()) setName(mine.name);
    }

    function sync() {
        field.classList.toggle("is-blank", box.checked);
        var mine = load();
        if (box.checked) {
            field.restoreSignature("");
            // The saved name goes too; a name typed for whoever will sign stays
            if (mine && mine.name && nameInput && nameInput.value.trim() === mine.name) setName("");
        } else {
            apply();
        }
    }

    box.addEventListener("change", sync);
    apply();
})();
