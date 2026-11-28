/** Categorias de gasto padrão. Cada pessoa pode personalizar a lista no Perfil. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Mercado", "Delivery & Restaurantes", "Esporte & Academia", "Transporte & Combustível",
  "Moradia & Contas", "Assinaturas & Lazer", "Saúde & Farmácia",
  "Compras & Roupas", "Educação", "Investimentos & Metas", "Outros",
];

/** Compatibilidade: lista padrão para quem ainda não personalizou. */
export const EXPENSE_CATEGORIES = DEFAULT_EXPENSE_CATEGORIES;

export const INCOME_CATEGORIES = [
  "Salário / Pró-labore", "Freelance & Projetos", "Rendimentos & Dividendos",
  "Resgate de Metas & Investimentos", "Venda & Desapego", "Reembolso & Cashback",
  "Bônus & 13º", "Outros",
];

export const MAX_EXPENSE_CATEGORIES = 30;
export const MAX_CATEGORY_NAME_LENGTH = 40;

const key = (value: string) => value.trim().toLocaleLowerCase("pt-BR");
/** Nomes antigos que viram os nomes atuais ao carregar os lançamentos. */
const aliases = new Map([
  ...[...DEFAULT_EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].map((name) => [key(name), name] as const),
  ["alimentação", "Delivery & Restaurantes"],
  ["alimentação & delivery", "Delivery & Restaurantes"],
  ["supermercado", "Mercado"],
  ["esporte", "Esporte & Academia"],
  ["transporte", "Transporte & Combustível"],
  ["moradia", "Moradia & Contas"],
  ["lazer", "Assinaturas & Lazer"],
  ["saúde", "Saúde & Farmácia"],
  ["saúde & bem-estar", "Saúde & Farmácia"],
  ["compras", "Compras & Roupas"],
]);

/** Compatibilidade com os nomes usados pelos lançamentos anteriores. */
export function normalizeCategory(category: string | null | undefined, known?: string[]): string {
  const name = category?.trim() || "Outros";
  // Um nome que a pessoa escolheu de propósito (ex.: "Supermercado") não é convertido.
  const exact = known?.find((candidate) => key(candidate) === key(name));
  if (exact) return exact;
  return aliases.get(key(name)) || name;
}

/** Lista efetiva de categorias de gasto da pessoa (personalizada ou padrão). */
export function resolveExpenseCategories(custom: string[] | null | undefined): string[] {
  if (!Array.isArray(custom) || custom.length === 0) return DEFAULT_EXPENSE_CATEGORIES;
  const seen = new Set<string>();
  const list: string[] = [];
  for (const raw of custom) {
    const name = typeof raw === "string" ? raw.trim().slice(0, MAX_CATEGORY_NAME_LENGTH) : "";
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    list.push(name);
  }
  return list.length ? list : DEFAULT_EXPENSE_CATEGORIES;
}

/** Garante que o valor atual apareça no seletor, mesmo que tenha saído da lista. */
export function withCurrentCategory(list: string[], current: string | null | undefined): string[] {
  if (!current || list.some((name) => key(name) === key(current))) return list;
  return [...list, current];
}

export type CategoryRename = { from: string; to: string };

type RenameableTransaction = { id: string; type: string; category: string };
type RenameableRecurring = { id: string; type?: string; category: string; overrides?: Record<string, { category?: string; [key: string]: unknown }> };
type RenameableBudget = { category: string };

/** Calcula o que muda nos dados existentes quando categorias são renomeadas. */
export function buildCategoryRenamePlan<B extends RenameableBudget, O extends { category?: string; [key: string]: unknown }>(
  renames: CategoryRename[],
  data: {
    transactions: RenameableTransaction[];
    recurringItems: (Omit<RenameableRecurring, "overrides"> & { overrides?: Record<string, O> })[];
    budgets: B[];
  }
) {
  const target = new Map(renames.map(({ from, to }) => [key(from), to]));
  const renamed = (category: string | undefined) => (category ? target.get(key(category)) : undefined);

  const transactions = data.transactions
    .filter((tx) => tx.type === "despesa" && renamed(tx.category))
    .map((tx) => ({ id: tx.id, category: renamed(tx.category)! }));

  const recurring: { id: string; category?: string; overrides?: Record<string, O> }[] = [];
  for (const item of data.recurringItems) {
    if (item.type === "income") continue;
    const category = renamed(item.category);
    let overrides: Record<string, O> | undefined;
    for (const [period, override] of Object.entries(item.overrides || {})) {
      const next = renamed(override.category);
      if (!next) continue;
      overrides = { ...(overrides || {}), [period]: { ...override, category: next } };
    }
    if (category || overrides) recurring.push({ id: item.id, ...(category ? { category } : {}), ...(overrides ? { overrides } : {}) });
  }

  const budgets = data.budgets.map((budget) => {
    const next = renamed(budget.category);
    return next ? { ...budget, category: next } : budget;
  });

  return { transactions, recurring, budgets };
}

export type ExpenseCategoryDraft = { id: string; name: string; original?: string };

/**
 * Valida a lista editada no Perfil e devolve a lista final e as renomeações
 * que precisam ser aplicadas aos lançamentos já existentes.
 */
export function validateExpenseCategoryDraft(drafts: ExpenseCategoryDraft[]): {
  categories: string[];
  renames: CategoryRename[];
} {
  const categories: string[] = [];
  const renames: CategoryRename[] = [];
  const seen = new Set<string>();
  for (const draft of drafts) {
    const name = draft.name.trim().replace(/\s+/g, " ");
    if (!name) throw new Error("Dê um nome para todas as categorias.");
    if (name.length > MAX_CATEGORY_NAME_LENGTH) throw new Error(`Use até ${MAX_CATEGORY_NAME_LENGTH} caracteres no nome.`);
    if (seen.has(key(name))) throw new Error(`A categoria "${name}" aparece duas vezes.`);
    seen.add(key(name));
    categories.push(name);
    if (draft.original && draft.original !== name) renames.push({ from: draft.original, to: name });
  }
  if (categories.length === 0) throw new Error("Mantenha pelo menos uma categoria.");
  if (categories.length > MAX_EXPENSE_CATEGORIES) throw new Error(`Use no máximo ${MAX_EXPENSE_CATEGORIES} categorias.`);
  return { categories, renames };
}
