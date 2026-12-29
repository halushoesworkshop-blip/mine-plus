import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarDateFromKey, calendarDayKey, tokyoDayKey, eventDayRange,
  eventOccursOn, isUpcomingOrOngoing, formatTimelineEventDate,
  formatCalendarEventTime, parseEventDate,
} from "../src/utils/eventDates.ts";

const illumination = { start_at: "2026-12-19T07:00:00+00:00", end_at: "2027-01-07T15:00:00+00:00" };
const fantasy = { start_at: "2026-12-30T01:00:00Z", end_at: "2027-01-03T07:00:00Z" };
const recital = { start_at: "2027-01-16T05:00:00Z", end_at: null };

test("ongoing year-spanning illumination includes today's and final day", () => {
  assert.deepEqual(eventDayRange(illumination), { start: "2026-12-19", end: "2027-01-08" });
  for (const day of ["2026-12-19", "2026-12-29", "2027-01-01", "2027-01-08"]) assert.equal(eventOccursOn(illumination, day), true);
  for (const day of ["2026-12-18", "2027-01-09"]) assert.equal(eventOccursOn(illumination, day), false);
  assert.equal(isUpcomingOrOngoing(illumination, "2027-01-08"), true);
  assert.equal(isUpcomingOrOngoing(illumination, "2027-01-09"), false);
});

test("five-day fantasy and contest appear on every day, not just the first", () => {
  for (const day of ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]) assert.equal(eventOccursOn(fantasy, day), true);
  assert.equal(eventOccursOn(fantasy, "2027-01-04"), false);
  assert.equal(formatCalendarEventTime(fantasy), "期間開催・詳細参照");
  assert.match(formatTimelineEventDate(fantasy), /2026.*12月30日.*2027.*1月3日/);
});

test("single-day recital retains its time and appears only on January 16", () => {
  assert.equal(eventOccursOn(recital, "2027-01-16"), true);
  assert.equal(eventOccursOn(recital, "2027-01-17"), false);
  assert.equal(formatCalendarEventTime(recital), "14:00");
  assert.match(formatTimelineEventDate(recital), /1月16日.*14:00/);
});

test("undated event stays in timeline but not in calendar", () => {
  assert.equal(eventOccursOn({start_at:null}, "2026-12-29"), false);
  assert.equal(isUpcomingOrOngoing({start_at:null}, "2026-12-29"), true);
  assert.equal(formatTimelineEventDate({start_at:null}), "未定");
});

test("invalid or reversed end falls back to start", () => {
  for (const end of ["oops", "2027-01-01T00:00:00+09:00", null]) {
    const e = {start_at: "2027-01-02T09:00:00+09:00", end_at: end};
    assert.equal(eventOccursOn(e, "2027-01-02"), true);
    assert.equal(eventOccursOn(e, "2027-01-03"), false);
  }
});

test("Tokyo midnight and local grid cells are independent of process timezone", () => {
  assert.equal(tokyoDayKey(new Date("2026-12-31T15:00:00Z")), "2027-01-01");
  assert.equal(calendarDayKey(calendarDateFromKey("2027-01-01")), "2027-01-01");
  assert.equal(parseEventDate("2027-01-01T00:00")?.toISOString(), "2026-12-31T15:00:00.000Z");
  assert.equal(parseEventDate("2027-01-01")?.toISOString(), "2026-12-31T15:00:00.000Z");
  assert.equal(parseEventDate("2027-01-01 00:00:00+09")?.toISOString(), "2026-12-31T15:00:00.000Z");
  assert.equal(formatCalendarEventTime({start_at:"2027-01-01T00:00:00+09:00"}), "時間未定");
});
