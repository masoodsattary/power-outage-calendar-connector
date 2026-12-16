package ir.chavoosh.powercalendar;

import android.Manifest;
import android.app.Activity;
import android.content.ContentProviderOperation;
import android.content.ContentProviderResult;
import android.content.ContentValues;
import android.graphics.Color;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.icu.util.Calendar;
import android.icu.util.TimeZone;
import android.icu.util.ULocale;
import android.os.Bundle;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Events;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Colors;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public final class MainActivity extends Activity {
    private static final String ZONE = "Asia/Tehran";
    private static final String PAGE = "file:///android_asset/index.html";
    private static final int CALENDAR_PERMISSION = 100;
    private SharedPreferences settings;
    private WebView web;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        settings = getSharedPreferences("power_calendar", MODE_PRIVATE);
        getWindow().setStatusBarColor(0xff142d36);
        getWindow().setNavigationBarColor(0xff142d36);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !PAGE.equals(request.getUrl().toString());
            }
        });
        web.addJavascriptInterface(new LocalApi(), "AndroidCalendar");
        setContentView(web);
        web.loadUrl(PAGE);
    }

    private boolean hasPermission() {
        return checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED
            && checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CALENDAR_PERMISSION) {
            web.evaluateJavascript("calendarPermissionResult(" + hasPermission() + ")", null);
        }
    }

    private Calendar date(int year, int month, int day, int minute) {
        Calendar value = Calendar.getInstance(TimeZone.getTimeZone(ZONE),
            new ULocale("fa_IR@calendar=persian"));
        value.setLenient(false);
        value.clear();
        value.set(year, month - 1, day, minute / 60, minute % 60, 0);
        value.getTimeInMillis();
        return value;
    }

    private String marker(String bill, long start, long end) throws Exception {
        byte[] hashed = MessageDigest.getInstance("SHA-256")
            .digest((bill + "/" + start + "/" + end).getBytes(StandardCharsets.UTF_8));
        StringBuilder text = new StringBuilder("power-calendar:");
        for (byte value : hashed) text.append(String.format(Locale.ROOT, "%02x", value & 255));
        return text.toString();
    }

    private Set<Long> writableCalendars(JSONArray output) throws Exception {
        Set<Long> valid = new HashSet<>();
        try (Cursor cursor = getContentResolver().query(Calendars.CONTENT_URI,
            new String[]{Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME},
            Calendars.CALENDAR_ACCESS_LEVEL + ">=? AND " + Calendars.VISIBLE + "=1",
            new String[]{String.valueOf(Calendars.CAL_ACCESS_CONTRIBUTOR)},
            Calendars.IS_PRIMARY + " DESC, " + Calendars.CALENDAR_DISPLAY_NAME)) {
            if (cursor != null) while (cursor.moveToNext()) {
                long id = cursor.getLong(0);
                valid.add(id);
                output.put(new JSONObject().put("id", String.valueOf(id))
                    .put("name", cursor.getString(1)).put("account", cursor.getString(2)));
            }
        }
        return valid;
    }

    private boolean exists(long calendarId, long start, long end, String marker) {
        try (Cursor cursor = getContentResolver().query(Events.CONTENT_URI, new String[]{Events._ID},
            Events.CALENDAR_ID + "=? AND " + Events.DELETED + "=0 AND " + Events.DTSTART
                + "=? AND " + Events.DTEND + "=? AND " + Events.DESCRIPTION + "=?",
            new String[]{String.valueOf(calendarId), String.valueOf(start), String.valueOf(end), marker}, null)) {
            return cursor != null && cursor.moveToFirst();
        }
    }

    private long[] bounds(JSONObject row) throws Exception {
        int year = row.getInt("year"), month = row.getInt("month"), day = row.getInt("day");
        int start = row.getInt("start"), end = row.getInt("end");
        if (start < 0 || start >= 1440 || end < 0 || end > 1440 || start == end) {
            throw new IllegalArgumentException("Invalid time");
        }
        Calendar finish = date(year, month, day, end % 1440);
        if (end == 1440 || end < start) finish.add(Calendar.DATE, 1);
        return new long[]{date(year, month, day, start).getTimeInMillis(), finish.getTimeInMillis()};
    }

    private Map<Integer, String> palette(long calendarId) {
        Map<Integer, String> colors = new LinkedHashMap<>();
        try (Cursor account = getContentResolver().query(Calendars.CONTENT_URI,
            new String[]{Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE},
            Calendars._ID + "=?", new String[]{String.valueOf(calendarId)}, null)) {
            if (account == null || !account.moveToFirst()) return colors;
            try (Cursor rows = getContentResolver().query(Colors.CONTENT_URI,
                new String[]{Colors.COLOR, Colors.COLOR_KEY},
                Colors.ACCOUNT_NAME + "=? AND " + Colors.ACCOUNT_TYPE + "=? AND " + Colors.COLOR_TYPE + "=?",
                new String[]{account.getString(0), account.getString(1), String.valueOf(Colors.TYPE_EVENT)}, null)) {
                if (rows != null) while (rows.moveToNext()) {
                    if (rows.getString(1) != null && !rows.getString(1).isEmpty()) {
                        colors.put(rows.getInt(0) | 0xff000000, rows.getString(1));
                    }
                }
            }
        } catch (RuntimeException unavailable) {
            // Some providers do not publish event palettes.
        }
        return colors;
    }

    private int colorDistance(int first, int second) {
        int r = Color.red(first) - Color.red(second);
        int g = Color.green(first) - Color.green(second);
        int b = Color.blue(first) - Color.blue(second);
        return 2 * r * r + 4 * g * g + 3 * b * b;
    }

    private int actualColor(int requested, Map<Integer, String> palette) {
        int closest = requested;
        int distance = Integer.MAX_VALUE;
        for (int candidate : palette.keySet()) {
            int difference = colorDistance(requested, candidate);
            if (difference < distance) {
                closest = candidate;
                distance = difference;
            }
        }
        return closest;
    }

    public final class LocalApi {
        @JavascriptInterface public String getPreference(String key) {
            return settings.getString(key, "");
        }

        @JavascriptInterface public void setPreference(String key, String value) {
            settings.edit().putString(key, value).apply();
        }

        @JavascriptInterface public boolean permitted() { return hasPermission(); }

        @JavascriptInterface public void requestCalendar() {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.READ_CALENDAR,
                Manifest.permission.WRITE_CALENDAR}, CALENDAR_PERMISSION));
        }

        @JavascriptInterface public boolean validDate(int year, int month, int day) {
            try { date(year, month, day, 720); return true; }
            catch (RuntimeException invalid) { return false; }
        }

        @JavascriptInterface public String calendars() {
            JSONArray options = new JSONArray();
            try { if (hasPermission()) writableCalendars(options); }
            catch (Exception failure) { return "null"; }
            return options.toString();
        }

        @JavascriptInterface public String colors(String selectedCalendar) {
            JSONArray result = new JSONArray();
            if (hasPermission()) {
                try {
                    for (int color : palette(Long.parseLong(selectedCalendar)).keySet()) {
                        result.put(String.format(Locale.ROOT, "#%06X", color & 0xffffff));
                    }
                } catch (RuntimeException invalid) {
                    return "[]";
                }
            }
            return result.toString();
        }

        @JavascriptInterface public String existing(String selectedCalendar, String payload) {
            JSONArray result = new JSONArray();
            if (!hasPermission()) return result.toString();
            try {
                long calendarId = Long.parseLong(selectedCalendar);
                JSONArray records = new JSONArray(payload);
                for (int index = 0; index < records.length(); index++) {
                    JSONObject row = records.getJSONObject(index);
                    long[] time = bounds(row);
                    if (exists(calendarId, time[0], time[1], marker(row.getString("bill"), time[0], time[1]))) {
                        result.put(index);
                    }
                }
                return result.toString();
            } catch (Exception failure) {
                return "null";
            }
        }

        @JavascriptInterface public synchronized String save(String selectedCalendar, String payload) {
            if (!hasPermission()) return "{\"error\":\"permission\"}";
            try {
                long calendarId = Long.parseLong(selectedCalendar);
                if (!writableCalendars(new JSONArray()).contains(calendarId)) return "{\"error\":\"calendar\"}";
                JSONArray records = new JSONArray(payload);
                Map<Integer, String> colors = palette(calendarId);
                ArrayList<ContentProviderOperation> operations = new ArrayList<>();
                ArrayList<ContentProviderOperation> plain = new ArrayList<>();
                ArrayList<Integer> expectedColors = new ArrayList<>();
                Set<String> pending = new HashSet<>();
                int duplicates = 0;
                for (int index = 0; index < records.length(); index++) {
                    JSONObject row = records.getJSONObject(index);
                    String bill = row.getString("bill"), name = row.getString("name");
                    String hex = row.getString("color");
                    if (!bill.matches("[0-9]{6,20}") || name.trim().isEmpty() || name.length() > 80
                        || !hex.matches("#[0-9a-fA-F]{6}")) return "{\"error\":\"invalid\"}";
                    long[] time = bounds(row);
                    String marker = marker(bill, time[0], time[1]);
                    if (!pending.add(marker) || exists(calendarId, time[0], time[1], marker)) {
                        duplicates++;
                        continue;
                    }
                    int color = actualColor(Color.parseColor(hex), colors);
                    expectedColors.add(color);
                    ContentValues values = new ContentValues();
                    values.put(Events.CALENDAR_ID, calendarId);
                    values.put(Events.TITLE, "خاموشی — " + name);
                    values.put(Events.DTSTART, time[0]);
                    values.put(Events.DTEND, time[1]);
                    values.put(Events.EVENT_TIMEZONE, ZONE);
                    values.put(Events.EVENT_END_TIMEZONE, ZONE);
                    values.put(Events.DESCRIPTION, marker);
                    plain.add(ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(values).build());
                    String colorKey = colors.get(color);
                    if (colorKey == null) values.put(Events.EVENT_COLOR, color);
                    else values.put(Events.EVENT_COLOR_KEY, colorKey);
                    operations.add(ContentProviderOperation.newInsert(Events.CONTENT_URI).withValues(values).build());
                }
                int colorFallback = 0;
                if (!operations.isEmpty()) {
                    ContentProviderResult[] inserted;
                    if (colors.isEmpty()) {
                        try {
                            inserted = getContentResolver().applyBatch(CalendarContract.AUTHORITY, operations);
                        } catch (IllegalArgumentException | UnsupportedOperationException rejected) {
                            inserted = getContentResolver().applyBatch(CalendarContract.AUTHORITY, plain);
                        }
                    } else {
                        inserted = getContentResolver().applyBatch(CalendarContract.AUTHORITY, operations);
                    }
                    for (int index = 0; index < inserted.length; index++) {
                        if (inserted[index].uri == null) { colorFallback++; continue; }
                        try (Cursor event = getContentResolver().query(inserted[index].uri,
                            new String[]{Events.EVENT_COLOR}, null, null, null)) {
                            if (event == null || !event.moveToFirst() || event.isNull(0)
                                || (event.getInt(0) | 0xff000000) != expectedColors.get(index)) colorFallback++;
                        } catch (RuntimeException unreadableColor) {
                            colorFallback++;
                        }
                    }
                }
                return new JSONObject().put("added", operations.size()).put("duplicates", duplicates)
                    .put("colorFallback", colorFallback).toString();
            } catch (Exception failure) {
                return "{\"error\":\"save\"}";
            }
        }
    }
}
