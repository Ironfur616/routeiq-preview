/* Observation (observation.html): one form for every observation. L.O.B. (Residential or
   Commercial) and Role (Driver, Helper, Driver Trainee, Helper Trainee) decide what shows:
   - the checklist sections of that role (fieldset data-role="driver" / "helper"; Material Handling
     has none, so every role gets it), with the other role's hidden and left out of the PDF;
   - Equipment Type for Commercial, Training Period for trainees (data-obs-show);
   - Commercial has no helpers, so the helper roles aren't offered there.
   The form's data-title follows along ("Commercial Driver Trainee Observation"), which the PDF and
   its file name use. Replaced the five separate forms on 2026-11-01; their drafts are moved over
   by tabs.js. */
(function () {
    "use strict";

    var form = document.getElementById("obs-form");
    if (!form) return;
    var lob = document.getElementById("obs-lob");
    var role = document.getElementById("obs-role");
    var period = document.getElementById("training-period");

    function text(select) {
        var opt = select.options[select.selectedIndex];
        return opt ? opt.textContent.trim() : "";
    }

    function sync() {
        var commercial = lob.value === "commercial";
        // No helpers on Commercial: a helper role becomes the driver one
        Array.prototype.forEach.call(role.options, function (o) {
            var helper = o.value.indexOf("helper") === 0;
            o.hidden = o.disabled = commercial && helper;
        });
        if (commercial && role.value.indexOf("helper") === 0) {
            role.value = role.value === "helper-trainee" ? "driver-trainee" : "driver";
            role.dispatchEvent(new Event("change", { bubbles: true }));
        }
        var who = role.value.indexOf("helper") === 0 ? "helper" : "driver";
        var trainee = /-trainee$/.test(role.value);

        form.querySelectorAll("fieldset[data-role]").forEach(function (fs) {
            fs.hidden = fs.getAttribute("data-role") !== who;
        });
        form.querySelectorAll("[data-obs-show]").forEach(function (node) {
            var show = node.getAttribute("data-obs-show");
            node.hidden = !(show === "commercial" ? commercial : show === "trainee" ? trainee : true);
        });
        period.required = trainee;

        var title = text(lob) + " " + text(role) + " Observation";
        form.setAttribute("data-title", title);
        document.title = title + " · Route IQ";
    }

    lob.addEventListener("change", sync);
    role.addEventListener("change", sync);
    sync();
})();
