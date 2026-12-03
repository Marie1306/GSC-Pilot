import { describe, it, expect } from "vitest";
import { rateForType, serviceCallLaborTotals, serviceCallExpenseTotal, clockRangeMinutes, directBillableTimeTotals } from "../src/service-calls.js";

const senior = { regularRate: 128.12, overtimeRate: 153.74, extraRate: 189.63 };

describe("Tarif facturable par type de temps", () => {
  it("régulier", () => expect(rateForType(senior, "regular")).toBe(128.12));
  it("temps supplémentaire", () => expect(rateForType(senior, "overtime")).toBe(153.74));
  it("extra", () => expect(rateForType(senior, "extra")).toBe(189.63));
});

describe("Totaux main-d'œuvre d'un appel de service", () => {
  const techLevelsById = { tl1: senior };
  const entries = [
    { status: "approved", roundedMinutes: 120, costRate: 28, techLevelId: "tl1", rateType: "regular" }, // 2h
    { status: "approved", roundedMinutes: 60, costRate: 28, techLevelId: "tl1", rateType: "overtime" }, // 1h
    { status: "submitted", roundedMinutes: 999, costRate: 999, techLevelId: "tl1", rateType: "regular" }, // exclu, pas approuvé
  ];
  const totals = serviceCallLaborTotals(entries, techLevelsById);

  it("3h approuvées (le punch non approuvé est exclu)", () => expect(totals.hours).toBe(3));
  it("coût réel = 3h × 28$ (coût employé, pas le tarif facturable)", () => expect(totals.cost).toBe(84));
  it("prix de vente = 2h régulier + 1h temps sup. (128,12 + 153,74)", () => expect(totals.sale).toBeCloseTo(409.98, 2));
  it("tableau vide sans punchs", () => expect(serviceCallLaborTotals([], {}).hours).toBe(0));
});

describe("Tarif spécifique par tâche (20 août 2026)", () => {
  const techLevelsById = { tl1: senior };

  it("remplace le taux de la classe quand renseigné", () => {
    const entries = [{ status: "approved", roundedMinutes: 60, costRate: 28, techLevelId: "tl1", rateType: "regular", specificRate: 112.75 }];
    expect(serviceCallLaborTotals(entries, techLevelsById).sale).toBe(112.75);
  });

  it("coût réel reste basé sur costRate, jamais affecté par le tarif spécifique", () => {
    const entries = [{ status: "approved", roundedMinutes: 60, costRate: 28, techLevelId: "tl1", rateType: "regular", specificRate: 112.75 }];
    expect(serviceCallLaborTotals(entries, techLevelsById).cost).toBe(28);
  });

  it("retombe sur le taux de la classe quand nul", () => {
    const entries = [{ status: "approved", roundedMinutes: 60, costRate: 28, techLevelId: "tl1", rateType: "regular", specificRate: null }];
    expect(serviceCallLaborTotals(entries, techLevelsById).sale).toBe(128.12);
  });
});

describe("Frais de déplacement et repas", () => {
  const rates = { mileageRate: 0.68, breakfastRate: 15, lunchRate: 20, dinnerRate: 25 };
  const noMeals = { mealsBreakfastCount: 0, mealsLunchCount: 0, mealsDinnerCount: 0 };
  it("kilométrage seul", () => expect(serviceCallExpenseTotal(100, noMeals, rates)).toBe(68));
  it("repas réclamés, un seul de chaque type (compteur 1)", () =>
    expect(serviceCallExpenseTotal(0, { ...noMeals, mealsLunchCount: 1, mealsDinnerCount: 1 }, rates)).toBe(45));
  it("repas en quantité (16 novembre 2026) — plusieurs techniciens réclamant le même type sur un même BT", () =>
    expect(serviceCallExpenseTotal(0, { ...noMeals, mealsLunchCount: 2 }, rates)).toBe(40));
  it("kilométrage + repas combinés", () => expect(serviceCallExpenseTotal(50, { ...noMeals, mealsBreakfastCount: 1 }, rates)).toBe(49));
  it("aucun frais", () => expect(serviceCallExpenseTotal(null, noMeals, rates)).toBe(0));
});

describe("Minutes entre deux heures d'horloge (clockRangeMinutes)", () => {
  it("de 9h à 13h = 240 minutes", () => expect(clockRangeMinutes("09:00", "13:00")).toBe(240));
  it("de 8h30 à 9h05 = 35 minutes", () => expect(clockRangeMinutes("08:30", "09:05")).toBe(35));
  it("fin avant début → 0, jamais négatif", () => expect(clockRangeMinutes("13:00", "09:00")).toBe(0));
  it("l'une des deux heures absente → null", () => {
    expect(clockRangeMinutes(null, "13:00")).toBeNull();
    expect(clockRangeMinutes("09:00", undefined)).toBeNull();
  });
  it("format invalide → null", () => expect(clockRangeMinutes("9h00", "13:00")).toBeNull());
});

describe("Temps facturable direct d'un Bon de travail (2 décembre 2026) — décorrélé du punch", () => {
  const techLevelsById = { tl1: senior };

  it("transport (aller + retour, en minutes) + travail sur place, classe régulière", () => {
    const totals = directBillableTimeTotals(
      { transportOutboundMinutes: 30, transportReturnMinutes: 30, onsiteStartTime: "08:00", onsiteEndTime: "12:00", techLevelId: "tl1", rateType: "regular" },
      techLevelsById,
    );
    expect(totals.minutes).toBe(300); // 30min aller + 30min retour + 4h travail
    expect(totals.hours).toBe(5);
    expect(totals.sale).toBeCloseTo(5 * 128.12, 2);
  });

  it("transport aller/retour négatif — chaque jambe clampée à 0 individuellement", () => {
    const totals = directBillableTimeTotals({ transportOutboundMinutes: -10, transportReturnMinutes: 20 }, techLevelsById);
    expect(totals.minutes).toBe(20); // -10 → 0, jamais soustrait du retour
  });

  it("ajustement négatif retire du temps (pause non payée)", () => {
    const totals = directBillableTimeTotals(
      { onsiteStartTime: "09:00", onsiteEndTime: "13:00", adjustmentMinutes: -30, techLevelId: "tl1", rateType: "regular" },
      techLevelsById,
    );
    expect(totals.minutes).toBe(210); // 4h - 30min
    expect(totals.sale).toBeCloseTo(3.5 * 128.12, 2);
  });

  it("ajustement ne fait jamais descendre sous zéro", () => {
    const totals = directBillableTimeTotals({ onsiteStartTime: "09:00", onsiteEndTime: "09:10", adjustmentMinutes: -999 }, techLevelsById);
    expect(totals.minutes).toBe(0);
  });

  it("sans classe/taux choisi, aucun $ facturé (mais les minutes restent comptées)", () => {
    const totals = directBillableTimeTotals({ onsiteStartTime: "09:00", onsiteEndTime: "13:00" }, techLevelsById);
    expect(totals.minutes).toBe(240);
    expect(totals.sale).toBe(0);
  });

  it("jamais de coût — aucun champ cost dans le résultat, contrairement à serviceCallLaborTotals", () => {
    const totals = directBillableTimeTotals({ onsiteStartTime: "09:00", onsiteEndTime: "13:00", techLevelId: "tl1", rateType: "regular" }, techLevelsById);
    expect(totals).not.toHaveProperty("cost");
  });

  it("aucune plage renseignée → tout à zéro", () => expect(directBillableTimeTotals({}, techLevelsById).minutes).toBe(0));
});
