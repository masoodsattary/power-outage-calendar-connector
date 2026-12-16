"use strict";

const bridge = window.AndroidCalendar;
const select = id => document.getElementById(id);
const input = select("message");
const calendar = select("calendar");
const preview = select("preview");
const addButton = select("add");
const digits = value => String(value).replace(/[0-9]/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
const pad = value => String(value).padStart(2, "0");
const clock = value => digits(pad(Math.floor(value / 60)) + ":" + pad(value % 60));
const months = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const standardColors = [
    ["#1565C0", "آبی"], ["#16805B", "سبز"], ["#7952B3", "بنفش"], ["#C65319", "نارنجی"],
    ["#C4363E", "قرمز"], ["#007F86", "فیروزه‌ای"], ["#AF396D", "صورتی"], ["#516272", "خاکستری"]
];
const previousNames = JSON.parse(bridge.getPreference("places") || "{}");
const settings = JSON.parse(bridge.getPreference("placeSettings") || "{}");
for (const [bill, name] of Object.entries(previousNames)) {
    if (!settings[bill]) settings[bill] = { name, enabled: true, color: standardColors[0][0] };
}

let rows = [];
let visibleRows = [];
let existing = new Set();
let localPalette = [];
let newBills = [];
let checked = false;

function status(id, message, error = false) {
    const node = select(id);
    node.textContent = message;
    node.hidden = !message;
    node.classList.toggle("error", error);
}

function persistPlaces() {
    bridge.setPreference("placeSettings", JSON.stringify(settings));
}

function switchView(view) {
    for (const section of ["import", "places", "guide"]) {
        select(section + "-view").hidden = section !== view;
        select("open-" + section).setAttribute("aria-current", section === view ? "page" : "false");
    }
    if (view === "places") {
        if (!checked) loadCalendars();
        renderSavedPlaces();
    } else if (view === "import" && checked) {
        refreshPreview();
    }
}

function placeEditor(bill) {
    const settingsForPlace = settings[bill];
    const card = document.createElement("div");
    card.className = "place";
    const label = document.createElement("label");
    label.className = "place-title";
    label.textContent = "نام محل • شناسه منتهی به " + digits(bill.slice(-4));
    const name = document.createElement("input");
    name.type = "text";
    name.maxLength = 80;
    name.placeholder = "مثلاً خانه یا دفتر";
    name.value = settingsForPlace.name;
    name.dataset.bill = bill;
    label.append(name);
    name.addEventListener("input", () => {
        settingsForPlace.name = name.value.trim();
        persistPlaces();
        renderRows();
    });

    const choices = document.createElement("div");
    choices.className = "place-choices";
    const toggleLabel = document.createElement("label");
    toggleLabel.className = "toggle";
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.checked = settingsForPlace.enabled;
    enabled.addEventListener("change", () => {
        settingsForPlace.enabled = enabled.checked;
        persistPlaces();
        renderRows();
    });
    toggleLabel.append(enabled, "افزودن به تقویم");
    const colorTitle = document.createElement("span");
    colorTitle.className = "color-label";
    colorTitle.textContent = "رنگ رویداد";
    const colorDot = document.createElement("span");
    colorDot.className = "color-dot";
    colorDot.style.backgroundColor = settingsForPlace.color;
    colorTitle.append(colorDot);
    choices.append(toggleLabel, colorTitle);

    const swatches = document.createElement("div");
    swatches.className = "swatches";
    swatches.setAttribute("role", "group");
    swatches.setAttribute("aria-label", "انتخاب رنگ رویداد");
    const colors = localPalette.length
        ? localPalette.map((hex, index) => [hex, "رنگ " + digits(index + 1) + " تقویم"])
        : standardColors;
    for (const [hex, label] of colors) {
        const button = document.createElement("button");
        button.className = "swatch";
        button.type = "button";
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", String(settingsForPlace.color === hex));
        const sample = document.createElement("span");
        sample.style.backgroundColor = hex;
        button.append(sample);
        button.addEventListener("click", () => {
            settingsForPlace.color = hex;
            colorDot.style.backgroundColor = hex;
            for (const previous of swatches.children) previous.setAttribute("aria-pressed", String(previous === button));
            persistPlaces();
            renderRows();
        });
        swatches.append(button);
    }
    card.append(label, choices, swatches);
    return card;
}

function renderSavedPlaces() {
    const bills = Object.keys(settings);
    select("places-empty").hidden = bills.length > 0;
    select("saved-places").replaceChildren(...bills.map(placeEditor));
}

function renderRows() {
    const items = visibleRows.map(row => {
        const place = settings[row.bill];
        const item = document.createElement("div");
        item.className = "item";
        const dot = document.createElement("span");
        dot.className = "color-dot";
        dot.style.backgroundColor = place.color;
        const text = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = "خاموشی — " + (place.name || "محل " + digits(row.bill.slice(-4)));
        const time = document.createElement("small");
        time.textContent = digits(row.day) + " " + months[row.month - 1] + " " + digits(row.year)
            + "، از " + clock(row.start) + " تا " + clock(row.end)
            + (row.end < row.start ? " (روز بعد)" : "");
        text.append(title, time);
        if (!place.enabled) {
            const skipped = document.createElement("small");
            skipped.className = "disabled";
            skipped.textContent = "فقط نمایش";
            text.append(skipped);
        }
        item.append(dot, text);
        return item;
    });
    select("events").replaceChildren(...items);
    const enabledCount = visibleRows.filter(row => settings[row.bill].enabled).length;
    select("event-count").textContent = digits(visibleRows.length) + " بازه";
    addButton.hidden = !visibleRows.length;
    addButton.disabled = !enabledCount;
}

function loadCalendars() {
    localPalette = [];
    if (!bridge.permitted()) return false;
    const options = JSON.parse(bridge.calendars());
    if (!options?.length) {
        calendar.replaceChildren();
        select("calendar-field").hidden = true;
        return false;
    }
    const previous = calendar.value || bridge.getPreference("calendar");
    calendar.replaceChildren();
    for (const item of options) {
        const option = document.createElement("option");
        option.value = item.id;
        option.textContent = item.name + (item.account && item.account !== item.name ? " (" + item.account + ")" : "");
        calendar.append(option);
    }
    if (options.some(item => item.id === previous)) calendar.value = previous;
    localPalette = JSON.parse(bridge.colors(calendar.value)) || [];
    select("calendar-field").hidden = !checked;
    return true;
}

function refreshPreview() {
    existing = new Set();
    if (calendar.value && bridge.permitted()) {
        const found = JSON.parse(bridge.existing(calendar.value, JSON.stringify(rows)));
        if (found) existing = new Set(found);
    }
    visibleRows = rows.filter((_, index) => !existing.has(index));
    const visibleBills = new Set(visibleRows.map(row => row.bill));
    select("new-places").replaceChildren(...newBills.filter(bill => visibleBills.has(bill)).map(placeEditor));
    renderRows();
}

function resetPreview() {
    checked = false;
    rows = [];
    visibleRows = [];
    newBills = [];
    preview.hidden = true;
    status("input-status", "");
    status("save-status", "");
}

select("open-import").addEventListener("click", () => switchView("import"));
select("open-places").addEventListener("click", () => switchView("places"));
select("open-guide").addEventListener("click", () => switchView("guide"));
select("clear").addEventListener("click", () => {
    input.value = "";
    select("clear").disabled = true;
    resetPreview();
    input.focus();
});
input.addEventListener("input", () => {
    select("clear").disabled = !input.value;
    resetPreview();
});
calendar.addEventListener("change", () => {
    bridge.setPreference("calendar", calendar.value);
    localPalette = JSON.parse(bridge.colors(calendar.value)) || [];
    status("save-status", "");
    refreshPreview();
    if (!visibleRows.length) status("save-status", "همهٔ بازه‌ها از قبل در این تقویم ثبت شده‌اند.");
});

select("review").addEventListener("click", () => {
    resetPreview();
    const result = OutageParser.parse(input.value, (year, month, day) => bridge.validDate(year, month, day));
    rows = result.events;
    if (!rows.length) {
        status("input-status", input.value.trim() ? "بازهٔ معتبری پیدا نشد. متن کامل پیام خاموشی را وارد کنید." : "ابتدا متن پیام‌های خاموشی را وارد کنید.", true);
        return;
    }
    checked = true;
    for (const { bill } of rows) {
        if (!settings[bill]) {
            settings[bill] = { name: "", enabled: true, color: standardColors[Object.keys(settings).length % standardColors.length][0] };
            newBills.push(bill);
        } else if (!settings[bill].name) {
            if (!newBills.includes(bill)) newBills.push(bill);
        }
    }
    persistPlaces();
    preview.hidden = false;
    loadCalendars();
    refreshPreview();
    if (result.invalid) status("input-status", digits(result.invalid) + " پیام ناقص یا نامعتبر بود.", true);
    if (!visibleRows.length) status("save-status", "همهٔ بازه‌ها از قبل در این تقویم ثبت شده‌اند.");
});

window.calendarPermissionResult = allowed => {
    addButton.disabled = false;
    if (!allowed) {
        status("save-status", "برای ثبت گروهی، دسترسی تقویم لازم است. می‌توانید آن را از تنظیمات برنامه فعال کنید.", true);
    } else if (loadCalendars()) {
        refreshPreview();
        status("save-status", visibleRows.length
            ? "تقویم مقصد را انتخاب کنید و دکمهٔ افزودن را بزنید."
            : "همهٔ بازه‌ها از قبل در این تقویم ثبت شده‌اند.");
    } else {
        status("save-status", "در برنامهٔ تقویم گوشی یک تقویم قابل نوشتن فعال کنید.", true);
    }
};

addButton.addEventListener("click", () => {
    for (const row of visibleRows) {
        if (settings[row.bill].enabled && !settings[row.bill].name) {
            status("save-status", "نام محل‌های قابل ثبت را وارد کنید.", true);
            select("new-places").querySelector('[data-bill="' + row.bill + '"]')?.focus();
            return;
        }
    }
    if (!bridge.permitted()) {
        addButton.disabled = true;
        bridge.requestCalendar();
        return;
    }
    if (!calendar.value && !loadCalendars()) {
        status("save-status", "در برنامهٔ تقویم گوشی یک تقویم قابل نوشتن فعال کنید.", true);
        return;
    }
    const payload = visibleRows.filter(row => settings[row.bill].enabled)
        .map(row => ({ ...row, name: settings[row.bill].name, color: settings[row.bill].color }));
    if (!payload.length) return;
    const result = JSON.parse(bridge.save(calendar.value, JSON.stringify(payload)));
    if (result.error) {
        status("save-status", "ثبت انجام نشد. دسترسی و تقویم مقصد را بررسی کنید و دوباره تلاش کنید.", true);
        return;
    }
    bridge.setPreference("calendar", calendar.value);
    refreshPreview();
    const note = result.added ? digits(result.added) + " بازه به تقویم اضافه شد." : "همهٔ این بازه‌ها از قبل ثبت شده بودند.";
    const colorNote = result.colorFallback
        ? " رنگ " + digits(result.colorFallback) + " رویداد در تقویم مقصد تأیید نشد." : "";
    status("save-status", note + colorNote, !!result.colorFallback);
});
