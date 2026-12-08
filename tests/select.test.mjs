import "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeData } from "./setup.mjs";
import { setAppData, toggleSelecting, toggleChildSelected, setSelectedChildren, selectedSum, isSelecting, isChildSelected, clearSelecting } from "../js/state.js";

const parent = { id: "p", name: "Family", children: [{ id: "a", amount: 100 }, { id: "b", amount: 250 }, { id: "c", amount: 40 }] };

test("selectedSum totals the ticked sub-items", () => {
  setAppData(makeData({}));
  clearSelecting();
  assert.deepEqual(selectedSum(parent, "2026-12"), { count: 0, total: 0 });
  toggleSelecting("p");
  assert.ok(isSelecting("p"));
  toggleChildSelected("p", "a");
  toggleChildSelected("p", "b");
  assert.deepEqual(selectedSum(parent, "2026-12"), { count: 2, total: 350 });
  toggleChildSelected("p", "a");
  assert.equal(isChildSelected("p", "a"), false);
  assert.deepEqual(selectedSum(parent, "2026-12"), { count: 1, total: 250 });
});

test("select all, clear and leaving select mode", () => {
  setAppData(makeData({}));
  clearSelecting();
  toggleChildSelected("p", "a"); // ignored outside select mode
  assert.equal(isChildSelected("p", "a"), false);
  toggleSelecting("p");
  setSelectedChildren("p", ["a", "b", "c"]);
  assert.deepEqual(selectedSum(parent, "2026-12"), { count: 3, total: 390 });
  setSelectedChildren("p", []);
  assert.equal(selectedSum(parent, "2026-12").count, 0);
  toggleChildSelected("p", "c");
  toggleSelecting("p");
  assert.equal(isSelecting("p"), false);
  toggleSelecting("p");
  assert.equal(selectedSum(parent, "2026-12").count, 0, "selection is cleared when select mode is left");
});
