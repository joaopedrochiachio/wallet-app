export type FinancialPersonaId = "optimizer" | "guardian" | "scaler" | "minimalist";
export type RiskToleranceId = "low" | "moderate" | "high";
export type AIToneId = "analytical" | "direct" | "collaborative";

export interface LgpdConsentRecord {
  accepted: boolean;
  acceptedAt: string;
  version: string;
  documentTitle: string;
}

export interface UserProfile {
  name: string;
  email: string;
  role: string;
  avatarInitials: string;
  monthlyIncomeBase: number;
  currency: string;
  persona?: FinancialPersonaId;
  riskTolerance: RiskToleranceId;
  aiTone: AIToneId;
  maxCommitmentAlertPercent: number;
  primaryFocus: string;
  targetMonthEndBalance?: number;
  isOnboarded?: boolean;
  lgpdConsent?: LgpdConsentRecord;
  categoryBudgets?: CategoryBudget[];
  /** Categorias de gasto personalizadas no Perfil. Ausente = lista padrão. */
  expenseCategories?: string[];
}

export interface CategoryBudget {
  id: string;
  category: string;
  amount: number;
  alertPercent: number;
}

export interface CardItem {
  id: string;
  name: string;
  brand: string;
  type: "checking" | "credit";
  balance?: number;
  /** Saldo existente antes do primeiro lançamento. O saldo atual é derivado do livro-caixa. */
  openingBalance?: number;
  /** Versão da conciliação usada para migrar o saldo legado sem reaplicar o histórico. */
  ledgerBalanceVersion?: number;
  invoiceAmount?: number;
  limit: number;
  spent: number;
  closingDay?: number;
  dueDay?: number;
  colorScheme: {
    gradient: string;
    border: string;
    accent: string;
    badgeText: string;
    chipGradient: string;
  };
}

export interface Transaction {
  id?: string;
  amount: number;
  type: "in" | "out";
  category: string;
  date: string | Date;
  description: string;
  paymentMethod: string;
  cardId?: string | null;
  kind?: "regular" | "invoice_payment" | "invoice_settlement" | "balance_reconciliation";
  relatedCardId?: string | null;
  groupId?: string | null;
  recurringItemId?: string | null;
  periodKey?: string | null;
  occurredAt?: string | number | Date | null;
  createdAt?: string | number | Date;
  userId?: string;
}

/** Ocorrência de uma conta planejada (série + competência YYYY-MM). */
export interface GoalBillLink {
  recurringItemId: string;
  periodKey: string;
}

export interface GoalItem {
  id: string;
  title: string;
  category: string;
  current: number;
  target: number;
  deadline?: string;
  icon?: string;
  /** Conta futura que esta meta ajuda a pagar. O valor guardado abate dela no planejamento. */
  linkedBill?: GoalBillLink | null;
}

export type RecurrenceType = "business_day_5" | "fixed_day";

export interface RecurringOverride {
  title?: string;
  amount?: number;
  type?: "expense" | "income";
  account?: string;
  cardId?: string | null;
  category?: string;
  dueDay?: number;
  recurrenceType?: RecurrenceType;
  autoConfirm?: boolean;
  isDeleted?: boolean;
  [key: string]: unknown;
}

export interface RecurringItem {
  id: string;
  title: string;
  amount: number;
  type?: "expense" | "income"; // default "expense"
  account: string;
  cardId?: string | null;
  category: string;
  dueDay: number;
  recurrenceType?: RecurrenceType;
  /** Confirma débito/recebimento na data prevista apenas com autorização explícita. */
  autoConfirm?: boolean;
  installmentsCount?: number; // Total de meses/parcelas (ex: 3, 4, 5). Se ausente ou 0 = contínuo/fixo
  /** Parcelas iniciais quitadas antes do cadastro, sem movimentar o saldo atual. */
  paidInstallmentsCount?: number;
  startMonthIndex?: number; // Mês inicial (0 = Setembro, 1 = Outubro...)
  startMonth?: number; // Mês calendário inicial (0 = Janeiro, 11 = Dezembro)
  startYear?: number; // Ano de início (ex: 2026)
  realizedPeriods?: string[]; // Competências já realizadas, no formato YYYY-MM
  manualConfirmationPeriods?: string[];
  active: boolean;
  overrides?: Record<string, RecurringOverride>; // Competências customizadas individualmente, indexadas por YYYY-MM
  excludedPeriods?: string[]; // Competências excluídas individualmente, no formato YYYY-MM
  /** Primeira competência (YYYY-MM) que deixa de ser cobrada. As anteriores ficam como histórico. */
  endPeriodKey?: string | null;
}

export interface NewCardInput {
  name: string;
  brand: string;
  type: "checking" | "credit";
  balance?: number;
  limit: number;
  closingDay?: number;
  dueDay?: number;
  colorScheme: {
    gradient: string;
    border: string;
    accent: string;
    badgeText: string;
    chipGradient: string;
  };
}
