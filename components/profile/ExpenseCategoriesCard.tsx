"use client";

import React, { createElement, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { useWallet } from "@/context/WalletContext";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  MAX_CATEGORY_NAME_LENGTH,
  MAX_EXPENSE_CATEGORIES,
  validateExpenseCategoryDraft,
  type ExpenseCategoryDraft,
} from "@/lib/utils/categories";
import { categoryIcon } from "@/components/charts/categoryIcon";

const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()));
const toDrafts = (list: string[]): ExpenseCategoryDraft[] => list.map((name) => ({ id: newId(), name, original: name }));

/** Personalização das categorias de gasto: adicionar, renomear, reordenar e remover. */
export function ExpenseCategoriesCard({ onSaved }: { onSaved?: (message: string) => void }) {
  const { expenseCategories, saveExpenseCategories, transactions } = useWallet();
  const [drafts, setDrafts] = useState<ExpenseCategoryDraft[]>(() => toDrafts(expenseCategories));
  const [syncedFrom, setSyncedFrom] = useState(expenseCategories);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Recarrega quando a lista salva muda (ex.: perfil chegou do Firestore).
  if (syncedFrom !== expenseCategories) {
    setSyncedFrom(expenseCategories);
    setDrafts(toDrafts(expenseCategories));
  }

  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type === "despesa") counts.set(tx.category, (counts.get(tx.category) || 0) + 1);
    }
    return counts;
  }, [transactions]);

  const isDirty =
    drafts.length !== expenseCategories.length ||
    drafts.some((draft, index) => draft.name.trim() !== expenseCategories[index] || draft.original !== expenseCategories[index]);

  const update = (id: string, name: string) => {
    setError(null);
    setDrafts((list) => list.map((draft) => (draft.id === id ? { ...draft, name } : draft)));
  };
  const remove = (id: string) => {
    setError(null);
    setDrafts((list) => list.filter((draft) => draft.id !== id));
  };
  const move = (index: number, delta: number) => {
    setDrafts((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return next;
    });
  };
  const add = () => {
    const name = newName.trim();
    if (!name) return;
    if (drafts.some((draft) => draft.name.trim().toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) {
      setError(`"${name}" já está na lista.`);
      return;
    }
    if (drafts.length >= MAX_EXPENSE_CATEGORIES) {
      setError(`Use no máximo ${MAX_EXPENSE_CATEGORIES} categorias.`);
      return;
    }
    setError(null);
    setDrafts((list) => [...list, { id: newId(), name }]);
    setNewName("");
  };
  const restoreDefaults = () => {
    setError(null);
    // Mantém o vínculo com nomes que continuam iguais; os demais entram como novos.
    setDrafts(DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ id: newId(), name, original: expenseCategories.includes(name) ? name : undefined })));
  };

  const save = async () => {
    setError(null);
    try {
      validateExpenseCategoryDraft(drafts);
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : "Revise as categorias.");
      return;
    }
    setSaving(true);
    try {
      const { renamedTransactions } = await saveExpenseCategories(drafts);
      onSaved?.(
        renamedTransactions > 0
          ? `Categorias salvas. ${renamedTransactions} ${renamedTransactions === 1 ? "lançamento foi atualizado" : "lançamentos foram atualizados"}.`
          : "Categorias salvas."
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar as categorias.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="expense-categories-title" className="rounded-[26px] border border-black/[0.04] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-black/[0.05] p-5 pb-3 sm:p-6 sm:pb-3">
        <div className="min-w-0">
          <h3 id="expense-categories-title" className="text-base font-semibold tracking-tight text-[#1D1D1F]">
            Categorias de gasto
          </h3>
          <p className="text-xs text-[#86868B]">
            Aparecem ao lançar, no planejamento e nos orçamentos. Renomear atualiza os lançamentos antigos.
          </p>
        </div>
        <button
          type="button"
          onClick={restoreDefaults}
          disabled={saving}
          className="flex min-h-8 items-center gap-1.5 rounded-xl bg-[#F2F2F7] px-3 py-1.5 text-xs font-semibold text-[#1D1D1F] transition-all hover:bg-[#E5E5EA] disabled:opacity-60"
        >
          <RotateCcw size={12} />
          Restaurar padrão
        </button>
      </div>

      <ul className="divide-y divide-black/[0.05] px-3 sm:px-4">
        {drafts.map((draft, index) => {
          const count = draft.original ? usage.get(draft.original) || 0 : 0;
          const renamed = draft.original && draft.name.trim() && draft.name.trim() !== draft.original;
          return (
            <li key={draft.id} className="flex items-center gap-2 py-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#F2F2F7] text-[#6E6E73]" aria-hidden>
                {createElement(categoryIcon(draft.name || "Outros"), { size: 15, strokeWidth: 1.75 })}
              </span>
              <div className="min-w-0 flex-1">
                <input
                  value={draft.name}
                  onChange={(event) => update(draft.id, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                  maxLength={MAX_CATEGORY_NAME_LENGTH}
                  aria-label={`Nome da categoria ${draft.original || draft.name}`}
                  disabled={saving}
                  className="min-h-8 w-full rounded-lg bg-transparent px-2 py-1 text-sm text-[#1D1D1F] outline-none transition-colors hover:bg-[#F8F8FA] focus:bg-[#F2F2F7]"
                />
                <p className="px-2 text-[11px] text-[#86868B]">
                  {!draft.original
                    ? "Nova"
                    : renamed
                      ? `Era “${draft.original}”${count ? ` · ${count} ${count === 1 ? "lançamento será atualizado" : "lançamentos serão atualizados"}` : ""}`
                      : count
                        ? `${count} ${count === 1 ? "lançamento" : "lançamentos"}`
                        : "Sem lançamentos"}
                </p>
              </div>
              <div className="flex shrink-0 items-center">
                <button type="button" onClick={() => move(index, -1)} disabled={saving || index === 0} aria-label={`Subir ${draft.name}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-[#86868B] hover:bg-[#F2F2F7] disabled:opacity-30">
                  <ChevronUp size={14} />
                </button>
                <button type="button" onClick={() => move(index, 1)} disabled={saving || index === drafts.length - 1} aria-label={`Descer ${draft.name}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-[#86868B] hover:bg-[#F2F2F7] disabled:opacity-30">
                  <ChevronDown size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => remove(draft.id)}
                  disabled={saving || drafts.length <= 1}
                  aria-label={`Remover ${draft.name}`}
                  title={count ? "Os lançamentos antigos continuam com esse nome" : undefined}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#86868B] hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                >
                  <X size={14} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="space-y-3 border-t border-black/[0.05] p-4 sm:p-5">
        {/* Fica dentro do formulário do Perfil: Enter adiciona sem enviar o formulário. */}
        <div className="flex gap-2">
          <input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
            maxLength={MAX_CATEGORY_NAME_LENGTH}
            placeholder="Nova categoria, ex.: Pets"
            aria-label="Nova categoria"
            disabled={saving}
            className="min-w-0 flex-1 rounded-xl bg-[#F2F2F7] px-3 py-2 text-sm text-[#1D1D1F] outline-none placeholder:text-[#86868B] focus:ring-2 focus:ring-[#0071E3]/30"
          />
          <button
            type="button"
            onClick={add}
            disabled={saving || !newName.trim()}
            className="flex min-h-8 items-center gap-1.5 rounded-xl bg-[#F2F2F7] px-3.5 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-[#E5E5EA] disabled:opacity-50"
          >
            <Plus size={13} />
            Adicionar
          </button>
        </div>

        {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}

        {isDirty && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setDrafts(toDrafts(expenseCategories));
              }}
              disabled={saving}
              className="min-h-8 rounded-xl px-4 py-2 text-xs font-semibold text-[#1D1D1F] hover:bg-[#F2F2F7]"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="flex min-h-8 items-center gap-1.5 rounded-xl bg-[#1D1D1F] px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-black disabled:opacity-60"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              Salvar categorias
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
