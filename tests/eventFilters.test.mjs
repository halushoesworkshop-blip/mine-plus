import test from "node:test";
import assert from "node:assert/strict";
import { filterEvents, readEventFilters } from "../src/utils/eventFilters.ts";
import { eventOccursOn, isUpcomingOrOngoing } from "../src/utils/eventDates.ts";

const events = [
  { id: "mine", area: "美祢地区", category: "festival", start_at: "2027-01-01T10:00:00+09:00" },
  { id: "shuho", area: "秋芳地区", category: "festival", start_at: "2026-12-30T10:00:00+09:00", end_at: "2027-01-03T16:00:00+09:00" },
  { id: "mito", area: "美東地区", category: "festival", start_at: "2027-01-01T07:00:00+09:00" },
  { id: "history", area: "美東地区", category: "workshop", start_at: "2027-01-16T13:30:00+09:00" },
  { id: "past", area: "美東地区", category: "festival", start_at: "2026-12-01T10:00:00+09:00" },
  { id: "unknown", area: null, category: "festival", start_at: null },
];

function ids(params) {
  return filterEvents(events, readEventFilters(params)).map(event => event.id);
}

test("all districts contain every event, including unspecified region", () => {
  assert.deepEqual(ids({}), events.map(event => event.id));
});
test("each of the three areas selects only the matching events", () => {
  assert.deepEqual(ids({area: "美祢地区"}), ["mine"]);
  assert.deepEqual(ids({area: "秋芳地区"}), ["shuho"]);
  assert.deepEqual(ids({area: "美東地区"}), ["mito", "history", "past"]);
});
test("category remains independently selectable", () => {
  assert.deepEqual(ids({category: "workshop"}), ["history"]);
});
test("area and category are intersected; clearing either leaves the other", () => {
  assert.deepEqual(ids({area: "美東地区", category: "festival"}), ["mito", "past"]);
  assert.deepEqual(ids({area: "美東地区", category: "workshop"}), ["history"]);
  assert.deepEqual(ids({area: "秋芳地区", category: "workshop"}), []);
  assert.deepEqual(ids({area: "", category: "workshop"}), ["history"]);
  assert.deepEqual(ids({area: "秋芳地区", category: ""}), ["shuho"]);
});
test("URL parameters resolve to strings even if repeated", () => {
  assert.deepEqual(readEventFilters({area:["秋芳地区","美東地区"], category:["festival","food"]}), {area:"秋芳地区",category:"festival"});
});
test("calendar keeps past matching events and ongoing multi-day events, timeline excludes past", () => {
  const mito = filterEvents(events, {area:"美東地区", category:"festival"});
  assert.deepEqual(mito.filter(e=>eventOccursOn(e,"2026-12-01")).map(e=>e.id), ["past"]);
  assert.deepEqual(mito.filter(e=>isUpcomingOrOngoing(e,"2027-01-01")).map(e=>e.id), ["mito"]);
  const shuho = filterEvents(events, {area:"秋芳地区"});
  assert.deepEqual(shuho.filter(e=>eventOccursOn(e,"2027-01-01")).map(e=>e.id), ["shuho"]);
});
