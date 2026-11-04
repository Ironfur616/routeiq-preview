/* Work days: the holidays the crews don't work, and the make-up Saturday in a holiday's week.
   Holidays: New Year's Day, Memorial Day, the 4th of July, Labor Day, Thanksgiving, Christmas Day.
   A holiday that lands Monday to Friday makes that week's Saturday a work day.
   window.WorkDays:
     holiday("2026-11-26")   -> "Thanksgiving" or null
     makeUpSaturday(ymd)     -> true for the Saturday of a week with a weekday holiday
     isWorkDay(ymd)          -> Monday to Friday that isn't a holiday, or a make-up Saturday
     due(ymd)                -> the work day a due date lands on: a holiday moves on a day,
                                a Saturday (not a make-up one) back to Friday, a Sunday on to Monday
     shift(ymd)              -> a holiday moves on a day (for agenda items); anything else stays */
(function () {
    "use strict";

    function parse(v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
        return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    }

    function ymd(d) {
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    function addDays(v, n) {
        var d = parse(v);
        d.setDate(d.getDate() + n);
        return ymd(d);
    }

    // The nth given weekday of a month (n = -1 for the last)
    function nthWeekday(year, month, weekday, n) {
        if (n > 0) {
            var first = new Date(year, month, 1);
            return new Date(year, month, 1 + (weekday - first.getDay() + 7) % 7 + (n - 1) * 7);
        }
        var last = new Date(year, month + 1, 0);
        return new Date(year, month, last.getDate() - (last.getDay() - weekday + 7) % 7);
    }

    var cache = {};
    function holidaysOf(year) {
        if (cache[year]) return cache[year];
        var h = {};
        h[ymd(new Date(year, 0, 1))] = "New Year's Day";
        h[ymd(nthWeekday(year, 4, 1, -1))] = "Memorial Day";
        h[ymd(new Date(year, 6, 4))] = "4th of July";
        h[ymd(nthWeekday(year, 8, 1, 1))] = "Labor Day";
        h[ymd(nthWeekday(year, 10, 4, 4))] = "Thanksgiving";
        h[ymd(new Date(year, 11, 25))] = "Christmas Day";
        return (cache[year] = h);
    }

    function holiday(v) {
        var d = parse(v);
        return d ? holidaysOf(d.getFullYear())[v] || null : null;
    }

    function makeUpSaturday(v) {
        var d = parse(v);
        if (!d || d.getDay() !== 6) return false;
        for (var i = 1; i <= 5; i++) if (holiday(addDays(v, -i))) return true;
        return false;
    }

    function isWorkDay(v) {
        var d = parse(v);
        if (!d || holiday(v)) return false;
        var wd = d.getDay();
        return (wd >= 1 && wd <= 5) || makeUpSaturday(v);
    }

    function due(v) {
        if (!parse(v)) return v;
        for (var i = 0; i < 10; i++) {
            var wd = parse(v).getDay();
            if (holiday(v)) v = addDays(v, 1);
            else if (wd === 6 && !makeUpSaturday(v)) v = addDays(v, -1);
            else if (wd === 0) v = addDays(v, 1);
            else return v;
        }
        return v;
    }

    function shift(v) {
        return holiday(v) ? addDays(v, 1) : v;
    }

    window.WorkDays = { holiday: holiday, makeUpSaturday: makeUpSaturday, isWorkDay: isWorkDay, due: due, shift: shift };
})();
