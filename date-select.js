/* Dates as three dropdowns, Month / Day / Year, in place of the calendar pop-up, which is hard to
   use on the tablet (2026-11-01). Every <input type="date"> on a page gets them, including ones
   added later (RCA evidence, the Incident Report's vehicles). The date input stays as the field's
   real value, hidden: forms, drafts and PDFs read and set it as before, and setting it from code
   (today's date, a draft put back, a mirrored date) updates the dropdowns. A date counts once all
   three are picked; clearing one clears the date. Load this before the page's own scripts, so the
   dates they fill in show. */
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
        input.classList.add("date-native");
        input.tabIndex = -1;
        input.setAttribute("aria-hidden", "true");
        // A required date: the dropdowns are what get filled in, so they're what's required
        if (input.required) {
            [month, day, year].forEach(function (s) { s.required = true; });
            input.required = false;
        }
        // A copy of another date (the signature dates under an observation) can't be changed here
        if (input.readOnly || input.disabled) [month, day, year].forEach(function (s) { s.disabled = true; });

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

        // The input's value from the dropdowns, told to the page like a typed change
        function commit() {
            fillDays();
            var v = month.value && day.value && year.value ? year.value + "-" + pad(+month.value) + "-" + pad(+day.value) : "";
            if (v === valueProp.get.call(input)) return;
            valueProp.set.call(input, v);
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
        }

        [month, day, year].forEach(function (s) { s.addEventListener("change", commit); });

        // Code that sets the date (a default of today, a draft put back) updates the dropdowns
        Object.defineProperty(input, "value", {
            configurable: true,
            get: function () { return valueProp.get.call(this); },
            set: function (v) { valueProp.set.call(this, v); show(); }
        });
        if (input.form) input.form.addEventListener("reset", function () { setTimeout(show, 0); });
        input.dateSelects = { show: show };
        show();
    }

    function enhanceIn(root) {
        if (root.nodeType !== 1) return;
        if (root.matches('input[type="date"]')) enhance(root);
        root.querySelectorAll('input[type="date"]').forEach(enhance);
    }

    enhanceIn(document.documentElement);
    new MutationObserver(function (changes) {
        changes.forEach(function (c) { c.addedNodes.forEach(enhanceIn); });
    }).observe(document.documentElement, { childList: true, subtree: true });

    window.DateSelect = { enhance: enhance };
})();
