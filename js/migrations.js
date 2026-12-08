// =============================
// One-time data migrations, applied automatically when the data loads.
// Each returns true when it changed something (the caller then saves to the cloud).
// =============================
import { cmpKey, currentKey, generateId } from "./utils.js";

const GROCERY_FROM = "2026-12";
const GROCERY_RATE = 3000;

/**
 * Grocery becomes 3,000 per Monday of each month (4 or 5 Mondays) from Dec 2026 onwards.
 * The existing Grocery sub-expense ends in Nov 2026; a copy with `perMonday` starts in Dec 2026.
 * Any per-month data (paid, overrides, spend...) from Dec 2026 on moves to the new line.
 * Safe to run on every load: it only acts once (marked in settings) and only if Grocery is found.
 */
export function migrateGroceryPerMonday(d) {
  if (!d || !d.items) return false;
  d.settings = d.settings || {};
  if (d.settings.groceryPerMondayFrom) return false;

  for (const who of ["charlie", "debt"]) {
    for (const parent of d.items[who]?.expenses || []) {
      if (!parent || !parent.recurring || !Array.isArray(parent.children)) continue;
      const kids = parent.children;
      const at = kids.findIndex(
        (c) => c && /^grocer/i.test(c.name || "") && c.perMonday == null && (!c.end || cmpKey(c.end, GROCERY_FROM) >= 0)
      );
      if (at < 0) continue;

      const old = kids[at];
      const next = JSON.parse(JSON.stringify(old));
      next.id = generateId();
      next.start = GROCERY_FROM;
      delete next.end;
      next.perMonday = GROCERY_RATE;
      old.end = "2026-11";
      if (old.start && cmpKey(old.end, old.start) < 0) {
        // the old line only existed from Dec on: replace it instead of keeping an empty one
        kids.splice(at, 1, next);
      } else {
        kids.splice(at + 1, 0, next);
      }

      for (const field of ["paid", "paidFrom", "spend", "overrides", "deleted"]) {
        const obj = d[field];
        if (!obj) continue;
        for (const m of Object.keys(obj)) {
          if (cmpKey(m, GROCERY_FROM) < 0 || !obj[m] || !(old.id in obj[m])) continue;
          obj[m][next.id] = obj[m][old.id];
          delete obj[m][old.id];
        }
      }

      d.settings.groceryPerMondayFrom = GROCERY_FROM;
      return true;
    }
  }
  return false;
}

const PC_IDS = ["uniy6tx55", "zfsz971r3"]; // duplicate "PC" and "PC Payment" lines the user asked to remove

/** Removes the PC / PC Payment lines (and their per-month data). Runs once (flag in settings). */
export function migrateRemovePcItems(d) {
  if (!d || !d.items) return false;
  d.settings = d.settings || {};
  if (d.settings.pcItemsRemoved) return false;
  const walk = (list) => (list || []).filter((it) => !PC_IDS.includes(it?.id)).map((it) => {
    if (Array.isArray(it?.children)) it.children = walk(it.children);
    return it;
  });
  for (const who of ["charlie", "debt"]) {
    for (const kind of ["income", "expenses"]) {
      if (Array.isArray(d.items[who]?.[kind])) d.items[who][kind] = walk(d.items[who][kind]);
    }
  }
  for (const field of ["paid", "paidFrom", "overrides", "spend", "deleted"]) {
    for (const m of Object.values(d[field] || {})) {
      if (m && typeof m === "object") for (const id of PC_IDS) delete m[id];
    }
  }
  d.settings.pcItemsRemoved = true;
  return true;
}

const FAMILY_NAME = "Cayno Family Expenses";

/**
 * Renames Charles' "Family Expense(s)" parent item to "Cayno Family Expenses".
 * Acts once (marked in settings) and only if the item is found, so it is safe on every load.
 */
export function migrateRenameFamilyExpense(d) {
  if (!d || !d.items) return false;
  d.settings = d.settings || {};
  if (d.settings.familyRenamed) return false;
  const it = (d.items.charlie?.expenses || []).find((x) => x && /^family\s+expenses?$/i.test((x.name || "").trim()));
  if (!it) return false;
  it.name = FAMILY_NAME;
  d.settings.familyRenamed = true;
  return true;
}

const HOUSEHOLD_NAME = "Charles + Ynah Household Expense";
/**
 * Adds a monthly "Charles + Ynah Household Expense" group (sub-expenses to be added) under Charles' card, once.
 * Skipped if an item with that name already exists.
 */
export function migrateAddHouseholdExpense(d) {
  if (!d || !d.items) return false;
  d.settings = d.settings || {};
  if (d.settings.householdAdded) return false;
  d.settings.householdAdded = true;
  d.items.charlie = d.items.charlie || { income: [], expenses: [] };
  const exists = (d.items.charlie.expenses || []).some((x) => x && (x.name || "").trim().toLowerCase() === HOUSEHOLD_NAME.toLowerCase());
  if (!exists) d.items.charlie.expenses.push({ id: generateId(), name: HOUSEHOLD_NAME, amount: 0, recurring: true, start: currentKey(), children: [] });
  return true;
}

const FAMILY_GROUPS = [
  [/^papa\b/i, "Papa"],
  [/^mama\b/i, "Mama"],
  [/^daddy\b/i, "Daddy"],
  [/^(gas|drinking water)$/i, "Utilities"],
];
/**
 * Puts the known Cayno Family Expenses sub-expenses into sub groups (Papa, Mama, Daddy, Utilities), once.
 * Only touches sub-expenses that have no group yet; anything else stays ungrouped.
 */
export function migrateGroupFamilyExpense(d) {
  if (!d || !d.items) return false;
  d.settings = d.settings || {};
  if (d.settings.familyGrouped) return false;
  const it = (d.items.charlie?.expenses || []).find((x) => x && (x.name || "").trim() === FAMILY_NAME);
  if (!it) return false;
  d.settings.familyGrouped = true;
  for (const c of it.children || []) {
    if (!c || c.group) continue;
    const hit = FAMILY_GROUPS.find(([re]) => re.test((c.name || "").trim()));
    if (hit) c.group = hit[1];
  }
  return true;
}
