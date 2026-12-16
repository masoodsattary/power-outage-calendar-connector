"use strict";

const OutageParser = (() => {
    const header = /^(?:برق[ \t]+من[ \t]*[:：][ \t]*)?[*_ \t]*(?:برنامه[ \t]+)?خاموشی[ \t]+برنامه[ \t]*ریزی[ \t]*شده[*_ \t]*$/;
    const field = /^[*_ \t]*(شناسه[ \t]+قبض|تاریخ[ \t]+(?:احتمالی[ \t]+قطع|قطع(?:[ \t]+احتمالی)?)[ \t]+برق|ساعت[ \t]+(?:شروع|پایان)[ \t]+قطع[ \t]+برق)[*_ \t]*[:：](.*)$/;

    function normalize(text) {
        return text.replace(/[۰-۹٠-٩]/g, digit => {
            const code = digit.charCodeAt(0);
            return String(code >= 0x6f0 ? code - 0x6f0 : code - 0x660);
        }).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
          .replace(/[\u200c\u00a0]/g, " ").replace(/ي/g, "ی").replace(/ك/g, "ک");
    }

    function minutes(text, inclusiveEnd) {
        const match = /^(\d{1,2})\s*:\s*(\d{2})$/.exec(text);
        if (!match) return -1;
        const hour = Number(match[1]), minute = Number(match[2]);
        if (inclusiveEnd && hour === 24 && minute === 0) return 1440;
        return hour < 24 && minute < 60 ? hour * 60 + minute : -1;
    }

    function parse(text, validDate) {
        let invalid = 0, duplicates = 0, order = 0;
        let bill = "", range = null, billWithoutDate = false;
        const events = [], seen = new Set();

        function finishRange() {
            if (!range) return;
            const current = range;
            range = null;
            const date = /^(\d{4})\s*[/-]\s*(\d{1,2})\s*[/-]\s*(\d{1,2})$/.exec(current.date);
            const start = minutes(current.start, false);
            const end = minutes(current.end, true);
            if (!/^\d{6,20}$/.test(bill) || !date || start < 0 || end < 0 || start === end) {
                invalid++;
                return;
            }
            const [year, month, day] = date.slice(1).map(Number);
            if (year < 1300 || year > 1499 || !validDate(year, month, day)) {
                invalid++;
                return;
            }
            const key = [bill, year, month, day, start, end].join("/");
            if (seen.has(key)) {
                duplicates++;
                return;
            }
            seen.add(key);
            events.push({ bill, year, month, day, start, end, order: order++ });
        }

        function finishBill() {
            finishRange();
            if (billWithoutDate) invalid++;
            billWithoutDate = false;
        }

        for (const raw of normalize(text).split(/\r\n|\n|\r/)) {
            const line = raw.trim();
            if (header.test(line)) {
                finishBill();
                bill = "";
                continue;
            }
            const match = field.exec(line);
            if (!match) continue;
            const label = match[1].replace(/[ \t]+/g, " ");
            const value = match[2].replace(/^[\s*_]+|[\s*_]+$/g, "");
            if (label === "شناسه قبض") {
                finishBill();
                bill = value.replace(/[ \t-]/g, "");
                billWithoutDate = true;
            } else if (label.startsWith("تاریخ")) {
                finishRange();
                range = { date: value, start: "", end: "" };
                billWithoutDate = false;
            } else if (range) {
                if (label.startsWith("ساعت شروع")) range.start = value;
                else range.end = value;
            }
        }
        finishBill();
        events.sort((a, b) => a.year - b.year || a.month - b.month || a.day - b.day || a.start - b.start);
        return { events, duplicates, invalid };
    }

    return { parse };
})();
if (typeof module !== "undefined") module.exports = OutageParser;
