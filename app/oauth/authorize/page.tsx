"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SCOPE_LABELS, type IntegrationScope } from "@/lib/integrations/contracts";

type Authorization = { clientName: string; redirectUri: string; scopes: IntegrationScope[] };
export default function AuthorizePage() {
  const { user, loading, signIn, signInWithGoogle } = useAuth();
  const [details, setDetails] = useState<Authorization | null>(null);
  const [scopes, setScopes] = useState<IntegrationScope[]>([]);
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const fetchDetails = useCallback(async () => {
    if (!user) return;
    try {
      const response = await fetch(`/api/oauth/authorize${window.location.search}`, { cache: "no-store", headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Solicitação inválida.");
      setDetails(result); setScopes(result.scopes);
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao consultar autorização."); }
  }, [user]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchDetails(); }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchDetails]);
  async function decide(deny = false) {
    if (!user || !details) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ ...Object.fromEntries(new URLSearchParams(window.location.search)), approvedScopes: deny ? details.scopes : scopes, deny }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Não foi possível autorizar.");
      window.location.assign(result.redirect);
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao autorizar."); setBusy(false); }
  }
  async function login(google = false) {
    setBusy(true); setError("");
    try { if (google) await signInWithGoogle(); else await signIn(email, password); }
    catch { setError("Não foi possível entrar. Confira sua conta e tente novamente."); }
    finally { setBusy(false); setPassword(""); }
  }
  const field = "w-full rounded-xl border border-black/10 px-3 py-3 text-sm";
  return <main className="flex min-h-screen items-center justify-center bg-[#F2F2F7] p-4 text-[#1D1D1F]">
    <section className="w-full max-w-md rounded-3xl border border-black/5 bg-white p-6 shadow-sm space-y-5">
      <div className="inline-flex rounded-2xl bg-blue-50 p-3 text-blue-600"><KeyRound size={24} /></div>
      <div><p className="text-xs font-semibold uppercase tracking-wider text-[#86868B]">Wallet · Conexão segura</p><h1 className="mt-1 text-2xl font-semibold">Autorizar sua IA</h1></div>
      {loading ? <Loader2 className="animate-spin" aria-label="Carregando sessão" /> : !user ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void login(); }}><p className="text-sm text-[#86868B]">Entre na sua conta Wallet para revisar esta conexão.</p><label className="block text-xs space-y-1"><span>E-mail</span><input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} className={field} /></label><label className="block text-xs space-y-1"><span>Senha</span><input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className={field} /></label><button disabled={busy} className="w-full rounded-xl bg-[#1D1D1F] p-3 text-sm font-semibold text-white disabled:opacity-50">Entrar</button><button type="button" disabled={busy} onClick={() => login(true)} className="w-full rounded-xl bg-[#F2F2F7] p-3 text-sm font-medium disabled:opacity-50">Entrar com Google</button></form> : details ? <>
        <p className="text-sm leading-6"><strong>{details.clientName}</strong> solicita acesso ao seu Wallet como <strong className="break-all">{user.email}</strong>.</p>
        <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">O nome do cliente é informado por ele. Autorize somente se você iniciou esta conexão. O retorno será para <span className="break-all font-medium">{new URL(details.redirectUri).origin}</span>.</p>
        <fieldset className="space-y-3"><legend className="mb-3 text-sm font-semibold">Escolha o que compartilhar</legend>{details.scopes.map(scope => <label key={scope} className="flex items-start gap-2 text-sm leading-5"><input type="checkbox" checked={scopes.includes(scope)} onChange={e => setScopes(e.target.checked ? [...scopes, scope] : scopes.filter(s => s !== scope))} className="mt-0.5 h-4 w-4 accent-blue-600" />{SCOPE_LABELS[scope]}</label>)}</fieldset>
        <p className="flex gap-2 text-xs leading-5 text-[#86868B]"><ShieldCheck size={17} className="shrink-0" />Você pode revogar a conexão em Perfil → Integrações com IA. A autorização dura até 90 dias.</p>
        <div className="flex gap-3"><button disabled={busy} onClick={() => decide(true)} className="flex-1 rounded-xl bg-[#F2F2F7] p-3 text-sm font-medium disabled:opacity-50">Cancelar</button><button disabled={busy || !scopes.length} onClick={() => decide()} className="flex-1 rounded-xl bg-[#1D1D1F] p-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Conectando…" : "Autorizar"}</button></div>
      </> : !error ? <p className="text-sm text-[#86868B]">Verificando solicitação…</p> : null}
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    </section>
  </main>;
}
