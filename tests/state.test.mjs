import "./setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeData } from "./setup.mjs";
import { mondaysInMonth } from "../js/utils.js";
import { setAppData, amountIn, childAmt, itemActiveIn, itemTotal, monthTotals, householdTotals, accountsTotal, runningFundsAt, householdProjectedAt, outlookRows, flowItems, projectionBreakdown, firstNegative, staleBalanceDays } from "../js/state.js";

test("mondaysInMonth counts 4 or 5 Mondays", () => {
  assert.equal(mondaysInMonth("2026-12"), 4);
  assert.equal(mondaysInMonth("2027-01"), 4);
  assert.equal(mondaysInMonth("2027-03"), 5);
  assert.equal(mondaysInMonth("2027-05"), 5);
  assert.equal(mondaysInMonth("2028-02"), 4); // leap year
});

test("childAmt: plain amount, perMonday rate, and month override", () => {
  const d = makeData({ overrides: { "2027-03": { g: 9000 } } });
  setAppData(d);
  assert.equal(childAmt({ id: "x", amount: 500 }, "2026-12"), 500);

  const grocery = { id: "g", perMonday: 3000, amount: 1 };
  assert.equal(childAmt(grocery, "2026-12"), 12000);
  assert.equal(childAmt(grocery, "2027-05"), 15000);
  assert.equal(childAmt(grocery, "2027-03"), 9000, "a month override beats the per-Monday rate");
});

test("amountIn uses the override for that month only", () => {
  const it = { id: "a", amount: 100, recurring: true, start: "2026-08" };
  setAppData(makeData({ overrides: { "2026-10": { a: 250 } } }));
  assert.equal(amountIn(it, "2026-09"), 100);
  assert.equal(amountIn(it, "2026-10"), 250);
});

test("itemActiveIn: recurring range, one-time, and 'deleted this month'", () => {
  setAppData(makeData({ deleted: { "2026-10": { r: true } } }));
  const rec = { id: "r", recurring: true, start: "2026-09", end: "2026-12" };
  assert.equal(itemActiveIn(rec, "2026-08"), false);
  assert.equal(itemActiveIn(rec, "2026-09"), true);
  assert.equal(itemActiveIn(rec, "2026-10"), false, "deleted for that month");
  assert.equal(itemActiveIn(rec, "2026-12"), true);
  assert.equal(itemActiveIn(rec, "2027-01"), false);

  const once = { id: "o", recurring: false, start: "2026-11" };
  assert.equal(itemActiveIn(once, "2026-11"), true);
  assert.equal(itemActiveIn(once, "2026-12"), false);
});

test("itemTotal sums sub-expenses that are active that month", () => {
  const family = {
    id: "f", name: "Family", amount: 0, recurring: true, start: "2026-09",
    children: [
      { id: "c1", name: "Rice", amount: 1500 },
      { id: "c2", name: "Grocery", amount: 15000, end: "2026-11" },
      { id: "c3", name: "Grocery", perMonday: 3000, start: "2026-12" },
    ],
  };
  setAppData(makeData());
  assert.equal(itemTotal(family, "2026-11"), 16500);
  assert.equal(itemTotal(family, "2026-12"), 1500 + 12000);
  assert.equal(itemTotal(family, "2027-03"), 1500 + 15000);
});

test("monthTotals adds income and expenses for the month", () => {
  const d = makeData();
  d.items.charlie.income.push({ id: "i", name: "Salary", amount: 50000, recurring: true, start: "2026-08" });
  d.items.charlie.expenses.push({ id: "e", name: "Rent", amount: 12000, recurring: true, start: "2026-08" });
  setAppData(d);
  const t = monthTotals("2026-09");
  assert.equal(t.income, 50000);
  assert.equal(t.expenses, 12000);
  assert.equal(t.savings, 38000);
});

// Unchecked items from earlier months are carried into the current month, so tests about the current month alone settle the earlier ones first.
function settleEarlier(d) {
  const cur = currentKey();
  for (let m = d.startMonth; cmpKey(m, cur) < 0; m = addMonths(m, 1)) {
    d.paid[m] = d.paid[m] || {};
    for (const who of Object.keys(d.items)) for (const kind of ["income", "expenses"]) for (const it of d.items[who][kind] || []) d.paid[m][it.id] = true;
  }
}

test("partner items stay out of Charles' totals; household combines both", () => {
  const d = makeData();
  d.items.charlie.income.push({ id: "i", name: "Salary", amount: 50000, recurring: true, start: "2026-08" });
  d.items.charlie.expenses.push({ id: "e", name: "Rent", amount: 12000, recurring: true, start: "2026-08" });
  d.accounts = [{ id: "a1", name: "BPI", amount: 1000 }, { id: "a2", name: "GCash", amount: 400, owner: "partner" }, { id: "a3", name: "Card", amount: 99, owner: "partner", type: "credit" }];
  d.items.partner = { income: [{ id: "pi", name: "Pay", amount: 30000, recurring: true, start: "2026-08" }], expenses: [{ id: "pe", name: "Bills", amount: 5000, recurring: true, start: "2026-08" }] };
  setAppData(d);
  const t = monthTotals("2026-09");
  assert.equal(t.income, 50000);
  assert.equal(t.expenses, 12000);
  assert.equal(t.savings, 38000);
  assert.equal(t.pI, 30000);
  assert.equal(t.pE, 5000);
  const h = householdTotals("2026-09");
  assert.equal(h.income, 80000);
  assert.equal(h.expenses, 17000);
  assert.equal(h.net, 63000);
  assert.equal(h.partnerNet, 25000);
  d.items.pdebt = { income: [{ id: "pd1", name: "Lent", amount: 700, recurring: true, start: "2026-08" }], expenses: [] };
  setAppData(d);
  assert.equal(monthTotals("2026-09").pdI, 700);
  assert.equal(monthTotals("2026-09").netPending, 38000); // Charles' projection unaffected by Ynah's debts
  assert.equal(householdTotals("2026-09").partner.debtNet, 700);
  settleEarlier(d); setAppData(d);
  const cur = currentKey();
  const pj = (w) => runningFundsAt(cur, w);
  assert.equal(pj("partner"), 400 + (30000 - 5000) + 700); // her cash + her income - bills + debts owed to her
  assert.equal(householdProjectedAt(cur), pj("charlie") + pj("partner"));
  // Outlook: each month's net equals the change in projected balance, per person and for all
  const keys = [cur, addMonths(cur, 1), addMonths(cur, 2)];
  const rowsO = outlookRows(keys);
  for (const w of ["charlie", "partner", "all"]) {
    assert.equal(Math.round(rowsO[0][w].bal * 100), Math.round((w === "all" ? accountsTotal() + accountsTotal("partner") : accountsTotal(w)) * 100 + rowsO[0][w].net * 100));
    for (let i = 1; i < rowsO.length; i++) {
      assert.equal(Math.round((rowsO[i][w].bal - rowsO[i - 1][w].bal) * 100), Math.round(rowsO[i][w].net * 100));
    }
  }
  assert.equal(rowsO[1].all.bal, rowsO[1].charlie.bal + rowsO[1].partner.bal);
  // Drill-down items add up to the month's flow; recurring-only never exceeds the full inflow
  for (const w of ["charlie", "partner"]) {
    const f = flowItems(cur, w);
    assert.equal(Math.round(f.income.reduce((s, x) => s + x.amt, 0) * 100), Math.round(rowsO[0][w].inc * 100));
    assert.equal(Math.round(f.expense.reduce((s, x) => s + x.amt, 0) * 100), Math.round(rowsO[0][w].out * 100));
  }
  const cons = outlookRows(keys, { cons: true }), noI = outlookRows(keys, { noInst: true });
  assert.ok(cons[0].all.inc <= rowsO[0].all.inc);
  assert.ok(noI[0].all.out <= rowsO[0].all.out);
  const pb = projectionBreakdown(cur);
  assert.equal(Math.round((pb.cash + pb.inc - pb.out) * 100), Math.round(rowsO[0].all.bal * 100));
  assert.equal(firstNegative(rowsO).all, rowsO.find((r) => r.all.bal < 0)?.m ?? null);
  assert.equal(staleBalanceDays("charlie"), null); // no account has a date in the fixture
  assert.equal(accountsTotal(), 1000);
  assert.equal(accountsTotal("partner"), 400);
  assert.equal(h.cash, 1400);
  assert.equal(h.charlie.net + h.partner.net, h.net);
  assert.equal(h.charlie.income + h.partner.income, h.income);
});

import { stepKey, yearStepKey, currentKey, addMonths, cmpKey } from "../js/utils.js";
test("stepKey clamps and steps", () => {
  const tl = ["2026-10", "2026-11", "2026-12", "2027-01"];
  assert.equal(stepKey(tl, "2026-11", 1), "2026-12");
  assert.equal(stepKey(tl, "2026-12", 1), "2027-01");
  assert.equal(stepKey(tl, "2027-01", 1), "2027-01");
  assert.equal(stepKey(tl, "2026-10", -1), "2026-10");
  assert.equal(stepKey(tl, "2026-12", -2), "2026-10");
});
test("yearStepKey keeps month, clamps at ends", () => {
  const tl = ["2026-10", "2026-11", "2027-10", "2027-12"];
  assert.equal(yearStepKey(tl, "2026-10", 1), "2027-10");
  assert.equal(yearStepKey(tl, "2027-10", -1), "2026-10");
  assert.equal(yearStepKey(tl, "2026-11", 1), "2027-12");
  assert.equal(yearStepKey(tl, "2027-10", 1), "2027-12");
});

test("excluded items stay in the list but are left out of totals", () => {
  const d = makeData();
  d.items.charlie.expenses.push({ id: "x", name: "Household", amount: 1000, recurring: true, start: "2026-08" }, { id: "y", name: "Rent", amount: 500, recurring: true, start: "2026-08" });
  setAppData(d);
  assert.equal(monthTotals("2026-09").cE, 1500);
  d.items.charlie.expenses[0].excluded = true;
  setAppData(d);
  assert.equal(monthTotals("2026-09").cE, 500);
  assert.equal(monthTotals("2026-09").toPay, 500);
});

import { includedWho, setWhoIncluded } from "../js/state.js";
test("switching a person off removes them from combined numbers only", () => {
  const d = makeData({ accounts: [{ id: "a", name: "A", amount: 1000 }, { id: "b", name: "B", amount: 400, owner: "partner" }] });
  d.items.charlie.income = [{ id: "i1", name: "S", amount: 100, recurring: true, start: "2026-08" }];
  d.items.partner = { income: [{ id: "p1", name: "P", amount: 50, recurring: true, start: "2026-08" }], expenses: [] };
  d.items.pdebt = { income: [], expenses: [] };
  settleEarlier(d);
  setAppData(d);
  const cur = currentKey();
  const both = householdProjectedAt(cur), cOnly = runningFundsAt(cur, "charlie");
  assert.equal(both, runningFundsAt(cur, "charlie") + runningFundsAt(cur, "partner"));
  assert.equal(setWhoIncluded("partner", false), true);
  assert.deepEqual(includedWho(), ["charlie"]);
  assert.equal(householdProjectedAt(cur), cOnly);
  assert.equal(runningFundsAt(cur, "partner"), 400 + 50); // her own number is unchanged
  assert.equal(outlookRows([cur])[0].all.bal, cOnly);
  assert.equal(setWhoIncluded("charlie", false), true); // switching off the last one ticked ticks the other
  assert.deepEqual(includedWho(), ["partner"]);
  assert.equal(setWhoIncluded("partner", false), true);
  assert.deepEqual(includedWho(), ["charlie"]);
  assert.equal(setWhoIncluded("partner", true), true);
  assert.deepEqual(includedWho(), ["charlie", "partner"]);
});

import { includedTotals } from "../js/state.js";
test("headline tiles follow the ticked people", () => {
  const d = makeData({ accounts: [{ id: "a", name: "A", amount: 1000 }, { id: "b", name: "B", amount: 400, owner: "partner" }] });
  d.items.charlie.income = [{ id: "i1", name: "S", amount: 100, recurring: true, start: "2026-08" }];
  d.items.charlie.expenses = [{ id: "e1", name: "R", amount: 30, recurring: true, start: "2026-08" }];
  d.items.partner = { income: [{ id: "p1", name: "P", amount: 50, recurring: true, start: "2026-08" }], expenses: [{ id: "pe", name: "Q", amount: 10, recurring: true, start: "2026-08" }] };
  d.items.pdebt = { income: [], expenses: [] };
  settleEarlier(d);
  setAppData(d);
  const k = currentKey();
  let t = includedTotals(k);
  assert.deepEqual([t.current, t.toReceive, t.toPay, t.savings], [1400, 150, 40, 110]);
  setWhoIncluded("partner", false);
  t = includedTotals(k);
  assert.deepEqual([t.current, t.toReceive, t.toPay, t.savings], [1000, 100, 30, 70]);
  setWhoIncluded("partner", true);
});

import { carriedItems } from "../js/state.js";
test("unchecked items from earlier months are carried into this month and go back when checked", () => {
  const cur = currentKey(), m1 = addMonths(cur, -1), m2 = addMonths(cur, -2), next = addMonths(cur, 1);
  const d = makeData({ startMonth: m2 });
  d.items.charlie.expenses = [{ id: "e", name: "Rent", amount: 100, recurring: true, start: m2 }];
  d.items.charlie.income = [{ id: "i", name: "Bonus", amount: 500, start: m1 }];
  d.items.partner = { income: [], expenses: [{ id: "pe", name: "Bills", amount: 40, start: m1 }] };
  d.items.debt = { income: [{ id: "di", name: "Lent", amount: 900, start: m1 }], expenses: [] };
  d.items.pdebt = { income: [], expenses: [] };
  setAppData(d);

  const exp = carriedItems("charlie", "expenses");
  assert.deepEqual(exp.map((c) => [c.it.id, c.origKey, c.amt]), [["e", m2, 100], ["e", m1, 100]]);
  assert.deepEqual(carriedItems("charlie", "income").map((c) => [c.it.id, c.origKey]), [["i", m1]]);
  assert.deepEqual(carriedItems("partner", "expenses").map((c) => c.it.id), ["pe"]);
  assert.deepEqual(carriedItems("debt", "income"), [], "debt trackers are never carried");

  // This month: its own rent (100) plus the two unchecked ones
  let t = monthTotals(cur);
  assert.equal(t.expenses, 300);
  assert.equal(t.toPay, 300);
  assert.equal(t.income, 500);
  assert.equal(t.toReceive, 500);
  assert.equal(t.pE, 40);
  // Earlier and later months keep their own numbers
  assert.equal(monthTotals(m1).expenses, 100);
  assert.equal(monthTotals(next).expenses, 100);

  // Checking the older one marks it paid in its own month; it leaves this month's list and totals
  d.paid[m2] = { e: true };
  setAppData(d);
  assert.deepEqual(carriedItems("charlie", "expenses").map((c) => c.origKey), [m1]);
  t = monthTotals(cur);
  assert.equal(t.expenses, 200);
  assert.equal(t.toPay, 200);
  assert.equal(monthTotals(m2).toPay, 0, "it shows as paid in the month it came from");

  // Deleted, switched-off and card items are not carried
  d.deleted[m1] = { e: true, i: true };
  d.items.charlie.expenses.push({ id: "x", name: "Off", amount: 77, start: m1, excluded: true });
  setAppData(d);
  assert.deepEqual(carriedItems("charlie", "expenses"), []);
  assert.deepEqual(carriedItems("charlie", "income"), []);
});
