/* Dates and times entered right on the form, in place of the tablet's pop-ups (2026-11-01).
   - Dates: three dropdowns, Month / Day / Year, instead of the calendar, which is hard to use. A
     date counts once all three are picked; clearing one clears the date.
   - Times: hour and minute boxes (the number keypad) with an AM / PM switch and a Now button (which
     also sets today on the field's date, the input named the same with "date" for "time"): the
     clock pop-up's keyboard screen, compact and without the pop-up, which a web page can't set.
   Every <input type="date"> and <input type="time"> gets them, including ones added later (RCA
   evidence, the Incident Report's vehicles). The input stays as the field's real value, hidden:
   forms, drafts and PDFs read and set it as before, and setting it from code (today's date, a
   draft put back, a mirrored date) updates what shows. Tapping the field's title goes to the first
   box instead of opening the pop-up. Load this before the page's own scripts, so the dates they
   fill in show. */
(function () {
    "use strict";

    var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var YEARS_BACK = 10, YEARS_AHEAD = 10;
    var valueProp = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

    function pad(n) {
        return (n < 10 ? "0" : "") + n;
    }

    // Days in a month (1-12); without a year, February allows 29
    function daysIn(year, month) {
        return new Date(year || 2000, month, 0).getDate();
    }

    function select(cls, label, placeholder) {
        var s = document.createElement("select");
        s.className = cls;
        s.setAttribute("aria-label", label);
        // The date input is what the draft keeps
        s.setAttribute("data-no-draft", "");
        s.appendChild(new Option(placeholder, ""));
        return s;
    }

    // Tapping a field's title goes to its first box; on the hidden input it opened the pop-up
    function labelGoesTo(input, first) {
        var label = input.id && document.querySelector('label[for="' + input.id + '"]');
        if (!label) return;
        label.addEventListener("click", function (e) {
            e.preventDefault();
            if (!first.disabled) first.focus();
        });
    }

    // Keeps the hidden input out of sight and out of reach; a required one passes that to the boxes
    function hideInput(input, boxes) {
        input.classList.add("date-native");
        input.tabIndex = -1;
        input.setAttribute("aria-hidden", "true");
        if (input.required) {
            boxes.forEach(function (b) { b.required = true; });
            input.required = false;
        }
        // A copy of another field (the signature dates and times under an observation) can't be changed here
        if (input.readOnly || input.disabled) boxes.forEach(function (b) { b.disabled = true; });
    }

    // Setting the value from code (a default, a draft put back, a copy) updates what shows
    function watchValue(input, show) {
        Object.defineProperty(input, "value", {
            configurable: true,
            get: function () { return valueProp.get.call(this); },
            set: function (v) { valueProp.set.call(this, v); show(); }
        });
        if (input.form) input.form.addEventListener("reset", function () { setTimeout(show, 0); });
    }

    // The value from the boxes, told to the page like a typed change
    function setValue(input, v) {
        if (v === valueProp.get.call(input)) return;
        valueProp.set.call(input, v);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    /* ---------- Dates ---------- */

    function enhance(input) {
        if (input.dateSelects || input.type !== "date") return;
        var label = input.id && document.querySelector('label[for="' + input.id + '"]');
        var name = (label ? label.textContent.trim() : input.getAttribute("aria-label")) || "Date";
        var wrap = document.createElement("div");
        wrap.className = "date-selects";
        var month = select("date-month", name + ": month", "Month");
        var day = select("date-day", name + ": day", "Day");
        var year = select("date-year", name + ": year", "Year");
        MONTHS.forEach(function (m, i) { month.appendChild(new Option(m, String(i + 1))); });
        wrap.appendChild(month);
        wrap.appendChild(day);
        wrap.appendChild(year);
        input.parentNode.insertBefore(wrap, input.nextSibling);

        // The calendar input stays, out of sight, holding the value
        hideInput(input, [month, day, year]);
        labelGoesTo(input, month);

        function fillDays() {
            var keep = day.value, max = month.value ? daysIn(+year.value, +month.value) : 31;
            while (day.options.length > 1) day.remove(1);
            for (var d = 1; d <= max; d++) day.appendChild(new Option(String(d), String(d)));
            if (keep) day.value = String(Math.min(+keep, max));
        }

        function fillYears(include) {
            var keep = year.value, now = new Date().getFullYear();
            var from = now - YEARS_BACK, to = now + YEARS_AHEAD;
            if (include) { from = Math.min(from, include); to = Math.max(to, include); }
            while (year.options.length > 1) year.remove(1);
            for (var y = to; y >= from; y--) year.appendChild(new Option(String(y), String(y)));
            if (keep) year.value = keep;
        }

        // The dropdowns from the input's value
        function show() {
            var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valueProp.get.call(input));
            fillYears(m ? +m[1] : null);
            year.value = m ? String(+m[1]) : "";
            month.value = m ? String(+m[2]) : "";
            fillDays();
            day.value = m ? String(+m[3]) : "";
        }

        function commit() {
            fillDays();
            setValue(input, month.value && day.value && year.value ? year.value + "-" + pad(+month.value) + "-" + pad(+day.value) : "");
        }

        [month, day, year].forEach(function (s) { s.addEventListener("change", commit); });
        watchValue(input, show);
        input.dateSelects = { show: show };
        show();
    }

    /* ---------- Times ---------- */

    function box(cls, label, placeholder) {
        var b = document.createElement("input");
        b.type = "text";
        b.className = cls;
        b.inputMode = "numeric";
        b.maxLength = 2;
        b.placeholder = placeholder;
        b.autocomplete = "off";
        b.setAttribute("aria-label", label);
        b.setAttribute("data-no-draft", "");
        return b;
    }

    function enhanceTime(input) {
        if (input.dateSelects || input.type !== "time") return;
        var label = input.id && document.querySelector('label[for="' + input.id + '"]');
        var name = (label ? label.textContent.trim() : input.getAttribute("aria-label")) || "Time";
        var wrap = document.createElement("div");
        wrap.className = "time-entry";
        var hour = box("time-hour", name + ": hour", "hh");
        var minute = box("time-minute", name + ": minute", "mm");
        var sep = document.createElement("span");
        sep.className = "time-sep";
        sep.textContent = ":";
        sep.setAttribute("aria-hidden", "true");
        var ampm = document.createElement("div");
        ampm.className = "time-ampm";
        ampm.setAttribute("role", "group");
        ampm.setAttribute("aria-label", name + ": AM or PM");
        var am = document.createElement("button"), pm = document.createElement("button");
        [am, pm].forEach(function (b, i) {
            b.type = "button";
            b.textContent = i ? "PM" : "AM";
            ampm.appendChild(b);
        });
        var now = document.createElement("button");
        now.type = "button";
        now.className = "time-now";
        now.textContent = "Now";
        now.setAttribute("aria-label", name + ": now");
        wrap.appendChild(hour);
        wrap.appendChild(sep);
        wrap.appendChild(minute);
        wrap.appendChild(ampm);
        wrap.appendChild(now);
        input.parentNode.insertBefore(wrap, input.nextSibling);
        hideInput(input, [hour, minute, am, pm, now]);
        labelGoesTo(input, hour);

        // AM or PM before a time is typed: whichever it is now
        var isPm = new Date().getHours() >= 12;
        function showHalf() {
            am.setAttribute("aria-pressed", String(!isPm));
            pm.setAttribute("aria-pressed", String(isPm));
        }

        function show() {
            var m = /^(\d{2}):(\d{2})/.exec(valueProp.get.call(input));
            if (m) {
                var h = +m[1];
                isPm = h >= 12;
                hour.value = String(h % 12 || 12);
                minute.value = m[2];
            } else {
                hour.value = minute.value = "";
            }
            showHalf();
        }

        function commit() {
            var h = +hour.value, mi = minute.value;
            var ok = hour.value !== "" && h >= 1 && h <= 12 && mi !== "" && +mi <= 59;
            setValue(input, ok ? pad((h % 12) + (isPm ? 12 : 0)) + ":" + pad(+mi) : "");
        }

        // Digits only; a full hour moves on to the minutes
        hour.addEventListener("input", function () {
            hour.value = hour.value.replace(/\D/g, "").slice(0, 2);
            commit();
            if (hour.value.length === 2 || +hour.value > 1) minute.focus();
        });
        minute.addEventListener("input", function () {
            minute.value = minute.value.replace(/\D/g, "").slice(0, 2);
            commit();
        });
        minute.addEventListener("blur", function () {
            if (minute.value.length === 1) { minute.value = "0" + minute.value; commit(); }
        });
        // Tapping a box selects what's in it, so typing replaces it
        [hour, minute].forEach(function (b) { b.addEventListener("focus", function () { b.select(); }); });
        am.addEventListener("click", function () { isPm = false; showHalf(); commit(); });
        pm.addEventListener("click", function () { isPm = true; showHalf(); commit(); });
        // Now sets the time, and today on the date beside it (obs-time -> obs-date, ir-time -> ir-date)
        now.addEventListener("click", function () {
            var d = new Date();
            var date = input.id && /time$/.test(input.id) ? document.getElementById(input.id.replace(/time$/, "date")) : null;
            var stamps = [[input, pad(d.getHours()) + ":" + pad(d.getMinutes())]];
            if (date && date.type === "date" && !date.readOnly && !date.disabled) {
                stamps.push([date, d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())]);
            }
            stamps.forEach(function (s) {
                s[0].value = s[1];
                s[0].dispatchEvent(new Event("input", { bubbles: true }));
                s[0].dispatchEvent(new Event("change", { bubbles: true }));
            });
        });

        watchValue(input, show);
        input.dateSelects = { show: show };
        show();
    }

    function enhanceIn(root) {
        if (root.nodeType !== 1) return;
        if (root.matches('input[type="date"]')) enhance(root);
        if (root.matches('input[type="time"]')) enhanceTime(root);
        root.querySelectorAll('input[type="date"]').forEach(enhance);
        root.querySelectorAll('input[type="time"]').forEach(enhanceTime);
    }

    enhanceIn(document.documentElement);
    new MutationObserver(function (changes) {
        changes.forEach(function (c) { c.addedNodes.forEach(enhanceIn); });
    }).observe(document.documentElement, { childList: true, subtree: true });

    window.DateSelect = { enhance: enhance, enhanceTime: enhanceTime };
})();
