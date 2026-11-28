import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  buildCategoryRenamePlan,
  normalizeCategory,
  resolveExpenseCategories,
  validateExpenseCategoryDraft,
  withCurrentCategory,
} from "../lib/utils/categories.ts";

test("categorias padrão separam mercado, delivery e esporte", () => {
  for (const name of ["Mercado", "Delivery & Restaurantes", "Esporte & Academia"]) {
    assert.ok(DEFAULT_EXPENSE_CATEGORIES.includes(name), name);
  }
});

test("nomes antigos aparecem com o nome atual, exceto quando a pessoa escolheu o nome antigo", () => {
  assert.equal(normalizeCategory("Supermercado"), "Mercado");
  assert.equal(normalizeCategory("Alimentação & Delivery"), "Delivery & Restaurantes");
  assert.equal(normalizeCategory("Saúde & Bem-estar"), "Saúde & Farmácia");
  assert.equal(normalizeCategory("Pets"), "Pets");
  assert.equal(normalizeCategory("supermercado", ["Supermercado", "Outros"]), "Supermercado");
});

test("lista personalizada ignora vazios e duplicados; lista vazia volta ao padrão", () => {
  assert.deepEqual(resolveExpenseCategories([" Mercado ", "mercado", "", "Pets"]), ["Mercado", "Pets"]);
  assert.equal(resolveExpenseCategories([]), DEFAULT_EXPENSE_CATEGORIES);
  assert.equal(resolveExpenseCategories(undefined), DEFAULT_EXPENSE_CATEGORIES);
});

test("seletor mantém a categoria atual mesmo se ela saiu da lista", () => {
  assert.deepEqual(withCurrentCategory(["Mercado"], "Antiga"), ["Mercado", "Antiga"]);
  assert.deepEqual(withCurrentCategory(["Mercado"], "mercado"), ["Mercado"]);
});

test("validação do Perfil detecta renomeações, duplicados e nomes vazios", () => {
  const { categories, renames } = validateExpenseCategoryDraft([
    { id: "1", name: "Feira  e Mercado", original: "Mercado" },
    { id: "2", name: "Esporte & Academia", original: "Esporte & Academia" },
    { id: "3", name: "Pets" },
  ]);
  assert.deepEqual(categories, ["Feira e Mercado", "Esporte & Academia", "Pets"]);
  assert.deepEqual(renames, [{ from: "Mercado", to: "Feira e Mercado" }]);

  assert.throws(() => validateExpenseCategoryDraft([{ id: "1", name: "Pets" }, { id: "2", name: "pets" }]), /duas vezes/);
  assert.throws(() => validateExpenseCategoryDraft([{ id: "1", name: "  " }]), /nome/);
  assert.throws(() => validateExpenseCategoryDraft([]), /pelo menos uma/);
});

test("renomear atualiza só gastos, planejamento (incluindo ajustes por mês) e orçamentos da categoria", () => {
  const plan = buildCategoryRenamePlan([{ from: "Mercado", to: "Feira" }, { from: "Feira", to: "Mercado" }], {
    transactions: [
      { id: "a", type: "despesa", category: "Mercado" },
      { id: "b", type: "despesa", category: "Feira" },
      { id: "c", type: "receita", category: "Mercado" },
      { id: "d", type: "despesa", category: "Outros" },
    ],
    recurringItems: [
      { id: "r1", type: "expense", category: "Mercado", overrides: { "2026-11": { category: "Outros" }, "2026-12": { category: "Mercado", amount: 10 } } },
      { id: "r2", type: "income", category: "Mercado" },
      { id: "r3", category: "Outros", overrides: { "2026-12": { category: "Feira" } } },
    ],
    budgets: [{ id: "b1", category: "Mercado", amount: 800, alertPercent: 80 }, { id: "b2", category: "Outros", amount: 100, alertPercent: 80 }],
  });

  // Troca simultânea funciona porque tudo é calculado a partir dos nomes atuais.
  assert.deepEqual(plan.transactions, [{ id: "a", category: "Feira" }, { id: "b", category: "Mercado" }]);
  assert.deepEqual(plan.recurring, [
    { id: "r1", category: "Feira", overrides: { "2026-12": { category: "Feira", amount: 10 } } },
    { id: "r3", overrides: { "2026-12": { category: "Mercado" } } },
  ]);
  assert.deepEqual(plan.budgets.map((budget) => budget.category), ["Feira", "Outros"]);
});
