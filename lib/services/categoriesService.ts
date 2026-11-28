import { db } from "@/lib/firebase";
import { doc, writeBatch } from "firebase/firestore";
import type { RecurringOverride } from "@/types";

export type CategoryRenameWrites = {
  transactions: { id: string; category: string }[];
  recurring: { id: string; category?: string; overrides?: Record<string, RecurringOverride> }[];
};

const BATCH_LIMIT = 400;

/** Aplica a renomeação de categorias nos lançamentos e no planejamento, em lotes. */
export async function applyCategoryRenameWrites(userId: string, writes: CategoryRenameWrites): Promise<void> {
  if (!userId) throw new Error("Usuário não autenticado.");
  const ops: ((batch: ReturnType<typeof writeBatch>) => void)[] = [
    ...writes.transactions.map(({ id, category }) => (batch: ReturnType<typeof writeBatch>) =>
      batch.update(doc(db, "users", userId, "transactions", id), { category })),
    ...writes.recurring.map(({ id, ...data }) => (batch: ReturnType<typeof writeBatch>) =>
      batch.set(doc(db, "users", userId, "recurring", id), JSON.parse(JSON.stringify(data)), { merge: true })),
  ];
  for (let start = 0; start < ops.length; start += BATCH_LIMIT) {
    const batch = writeBatch(db);
    ops.slice(start, start + BATCH_LIMIT).forEach((apply) => apply(batch));
    await batch.commit();
  }
}
