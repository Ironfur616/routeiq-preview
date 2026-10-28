/* Incident Report (incident-report.html): the vehicle accident report, the paper form made a form.
   This file builds the passenger and other-vehicle slots, shows a question's follow-ups only when
   they apply (data-when), puts today in Date of Report, and draws the diagram's street template
   under the drawing pad. incident-report-pdf.js lays out the report; generate-pdf.js runs the
   buttons. The slots are built before the tab's draft is put back (tabs.js does that on load),
   so every field a draft names is already there. */
(function () {
    "use strict";

    var form = document.getElementById("ir-form");
    if (!form) return;

    var MAX_PASSENGERS = 4, MAX_OTHER_VEHICLES = 3;
    // Every vehicle's Color list; Other opens a box to type one in
    var COLORS = ["White", "Black", "Silver", "Gray", "Red", "Blue", "Green", "Yellow", "Orange",
        "Brown", "Tan / Beige", "Gold", "Maroon", "Purple"];

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }

    function field(id, label, opts) {
        opts = opts || {};
        var f = el("div", "field" + (opts.wide ? " field-wide" : ""));
        var l = el("label", null, label);
        l.htmlFor = id;
        var input = el("input");
        input.type = opts.type || "text";
        input.id = id;
        input.name = id;
        input.autocomplete = "off";
        if (opts.placeholder) input.placeholder = opts.placeholder;
        f.appendChild(l);
        f.appendChild(input);
        return f;
    }

    function colorField(id) {
        var f = el("div", "field");
        var l = el("label", null, "Color");
        l.htmlFor = id;
        var sel = el("select");
        sel.id = id;
        sel.name = id;
        sel.setAttribute("data-colors", "");
        f.appendChild(l);
        f.appendChild(sel);
        return f;
    }

    // Shown when its Color list is on Other
    function otherColorField(id) {
        var f = field(id + "-other", "Other Color");
        f.setAttribute("data-when", id + "=other");
        f.hidden = true;
        return f;
    }

    // An other vehicle's scan buttons (incident-scan.js reads the photo into this slot's fields)
    function scanRow(who) {
        var row = el("div", "ir-scan-row");
        [["license", "Scan Driver's License"], ["insurance", "Scan Insurance Card"]].forEach(function (s) {
            var b = el("button", "ir-scan-btn", s[1]);
            b.type = "button";
            b.setAttribute("data-scan", s[0]);
            b.setAttribute("data-who", who);
            row.appendChild(b);
        });
        return row;
    }

    function slot(title, when, fields, top) {
        var box = el("div", "ir-slot");
        box.setAttribute("data-when", when);
        box.hidden = true;
        box.appendChild(el("p", "ir-group-title", title));
        if (top) box.appendChild(top);
        var grid = el("div", "ir-grid");
        fields.forEach(function (f) { grid.appendChild(f); });
        box.appendChild(grid);
        return box;
    }

    /* ---------- Passengers and other vehicles ---------- */

    var passengers = document.getElementById("ir-passengers");
    for (var p = 1; p <= MAX_PASSENGERS; p++) {
        var pp = "ir-p" + p + "-";
        passengers.appendChild(slot("Passenger " + p, "ir-pass-count>=" + p, [
            field(pp + "name", "Name"),
            field(pp + "address", "Address"),
            field(pp + "home", "Home Phone", { type: "tel" }),
            field(pp + "cell", "Cell Phone", { type: "tel" })
        ]));
    }

    // Yours is vehicle 1 (as on the diagram), so the others are 2, 3 and 4
    var vehicles = document.getElementById("ir-vehicles");
    for (var v = 2; v <= MAX_OTHER_VEHICLES + 1; v++) {
        var vp = "ir-v" + v + "-";
        vehicles.appendChild(slot("Vehicle " + v, "ir-veh-count>=" + v, [
            field(vp + "plate", "License Plate Number"),
            field(vp + "state", "State of Plate"),
            field(vp + "plate-exp", "Plate Expiration Date", { type: "date" }),
            field(vp + "yearmake", "Year and Make"),
            field(vp + "model", "Model (Body Type)", { placeholder: "Sedan, minivan, pickup…" }),
            colorField(vp + "color"),
            otherColorField(vp + "color"),
            field(vp + "ins", "Insurance Company"),
            field(vp + "policy", "Policy Number"),
            field(vp + "agent", "Agent's Name and Address", { wide: true }),
            field(vp + "driver", "Driver's Name"),
            field(vp + "dl", "Driver's License Number"),
            field(vp + "dl-exp", "License Expiration Date", { type: "date" }),
            field(vp + "address", "Driver's Address"),
            field(vp + "day", "Day Phone", { type: "tel" }),
            field(vp + "eve", "Evening Phone", { type: "tel" }),
            field(vp + "email", "Email", { type: "email", wide: true }),
            field(vp + "owner", "Vehicle Owner's Name (if not the driver)"),
            field(vp + "owner-address", "Owner's Address"),
            field(vp + "owner-day", "Owner's Day Phone", { type: "tel" }),
            field(vp + "owner-eve", "Owner's Evening Phone", { type: "tel" })
        ], scanRow("v" + v)));
    }

    // Fill every Color list (Vehicle 1's on the page, and the slots above)
    form.querySelectorAll("select[data-colors]").forEach(function (sel) {
        sel.appendChild(new Option("Select…", ""));
        COLORS.forEach(function (c) { sel.appendChild(new Option(c, c)); });
        sel.appendChild(new Option("Other", "other"));
    });

    /* ---------- Follow-up questions ----------
       data-when="name=value": a radio or checkbox of that name with that value is ticked
       ("name=*": any of them), or the select with that id is on that value; "id>=n": that
       select's number is at least n. "a|b": either. */

    function holds(cond) {
        var m = /^([\w-]+)(>=|=)(.+)$/.exec(cond.trim());
        if (!m) return false;
        if (m[2] === ">=") {
            var sel = document.getElementById(m[1]);
            return !!sel && Number(sel.value) >= Number(m[3]);
        }
        var list = document.getElementById(m[1]);
        if (list && list.tagName === "SELECT") return list.value === m[3];
        if (m[3] === "*") return !!form.querySelector('input[name="' + m[1] + '"]:checked');
        return !!form.querySelector('input[name="' + m[1] + '"][value="' + m[3] + '"]:checked');
    }

    function shows(node) {
        return node.getAttribute("data-when").split("|").some(holds);
    }

    function sync() {
        form.querySelectorAll("[data-when]").forEach(function (node) { node.hidden = !shows(node); });
    }

    form.addEventListener("change", sync);
    form.addEventListener("input", sync);
    sync();

    // A new report is dated today (a draft put back keeps its own date)
    var reportDate = document.getElementById("ir-report-date");
    if (!reportDate.value) {
        var d = new Date();
        reportDate.value = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    /* ---------- The diagram's street templates ----------
       Lines in a 200 x 100 box (the pad's shape): road edges solid, center lines dashed. The PDF
       draws the same lines (window.IncidentReport.template), so the drawing lands on them. */

    function arc(cx, cy, r, from, to) {
        var pts = [];
        for (var i = 0; i <= 24; i++) {
            var a = (from + (to - from) * i / 24) * Math.PI / 180;
            pts.push([cx + r * Math.cos(a), cy - r * Math.sin(a)]);
        }
        return pts;
    }

    var TEMPLATES = {
        blank: [],
        cross: [
            { pts: [[0, 36], [86, 36], [86, 0]] }, { pts: [[114, 0], [114, 36], [200, 36]] },
            { pts: [[0, 64], [86, 64], [86, 100]] }, { pts: [[114, 100], [114, 64], [200, 64]] },
            { pts: [[0, 50], [80, 50]], dash: true }, { pts: [[120, 50], [200, 50]], dash: true },
            { pts: [[100, 0], [100, 30]], dash: true }, { pts: [[100, 70], [100, 100]], dash: true }
        ],
        tee: [
            { pts: [[0, 36], [200, 36]] },
            { pts: [[0, 64], [86, 64], [86, 100]] }, { pts: [[114, 100], [114, 64], [200, 64]] },
            { pts: [[0, 50], [200, 50]], dash: true }, { pts: [[100, 70], [100, 100]], dash: true }
        ],
        straight: [
            { pts: [[0, 36], [200, 36]] }, { pts: [[0, 64], [200, 64]] },
            { pts: [[0, 50], [200, 50]], dash: true }
        ],
        curve: [
            { pts: arc(30, 110, 81, 5, 85) }, { pts: arc(30, 110, 109, 5, 85) },
            { pts: arc(30, 110, 95, 5, 85), dash: true }
        ]
    };

    var box = form.querySelector(".ir-diagram-box");
    var bg = form.querySelector(".ir-diagram-bg");
    var templateSel = document.getElementById("ir-diagram-template");

    function drawTemplate() {
        var rect = box.getBoundingClientRect();
        if (!rect.width) return;
        var ratio = window.devicePixelRatio || 1;
        bg.width = Math.round(rect.width * ratio);
        bg.height = Math.round(rect.height * ratio);
        var ctx = bg.getContext("2d");
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, rect.width, rect.height);
        var sx = rect.width / 200, sy = rect.height / 100;
        (TEMPLATES[templateSel.value] || []).forEach(function (line) {
            ctx.beginPath();
            ctx.setLineDash(line.dash ? [8, 8] : []);
            ctx.strokeStyle = line.dash ? "#B8C1CC" : "#6B7480";
            ctx.lineWidth = line.dash ? 1.5 : 2.5;
            line.pts.forEach(function (pt, i) {
                if (i) ctx.lineTo(pt[0] * sx, pt[1] * sy);
                else ctx.moveTo(pt[0] * sx, pt[1] * sy);
            });
            ctx.stroke();
        });
    }

    templateSel.addEventListener("change", drawTemplate);
    // The tab may load hidden (no size yet) or the screen may turn: redraw at the new size
    if (window.ResizeObserver) new ResizeObserver(drawTemplate).observe(box);
    window.addEventListener("resize", drawTemplate);
    drawTemplate();

    window.IncidentReport = {
        template: function () { return TEMPLATES[templateSel.value] || []; },
        shows: function (node) {
            for (var n = node; n && n !== form; n = n.parentNode) {
                if (n.hidden) return false;
            }
            return true;
        }
    };
})();
