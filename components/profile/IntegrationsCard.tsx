"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Loader2, Plug, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { INTEGRATION_SCOPES, SCOPE_LABELS, type IntegrationScope } from "@/lib/integrations/contracts";

type Connection = { id: string; name: string; scopes: IntegrationScope[]; kind: string; createdAt: string; expiresAt: string; revokedAt: string | null; lastUsedAt: string | null };
type Audit = { id: string; integrationId: string; resource: string; action: string; createdAt: string };
type Note = { id: string; title: string; content: string; createdAt: string; integrationId: string };
const button = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#F2F2F7] px-3 py-2 text-xs font-semibold hover:bg-[#E5E5EA] disabled:opacity-50 cursor-pointer";
const input = "w-full min-w-0 rounded-xl border border-black/10 bg-[#F9F9FB] px-3 py-2.5 text-sm outline-none focus:border-blue-500";

export function IntegrationsCard() {
  const { user } = useAuth();
  const [data, setData] = useState<{ integrations: Connection[]; audit: Audit[]; notes: Note[] }>({ integrations: [], audit: [], notes: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<IntegrationScope[]>(["wallet:read"]);
  const [days, setDays] = useState(90);
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  const [now, setNow] = useState(0);
  const request = useCallback(async (method = "GET", body?: unknown) => {
    if (!user) throw new Error("Entre na sua conta para gerenciar integrações.");
    const response = await fetch("/api/integrations", { method, cache: "no-store", headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || result.error || "Não foi possível carregar as integrações.");
    return result;
  }, [user]);
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { setData(await request()); setNow(Date.now()); } catch (err) { setError(err instanceof Error ? err.message : "Falha ao carregar integrações."); }
    finally { setLoading(false); }
  }, [request]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setOrigin(window.location.origin); setToken(""); void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setNotice("Copiado."); }
    catch { setError("Não foi possível copiar. Selecione e copie o texto manualmente."); }
  }
  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setToken("");
    try { const result = await request("POST", { name, scopes, expiresInDays: days }); setToken(result.token); setName(""); await refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Falha ao criar chave."); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    setBusy(true); setError("");
    try { await request("DELETE", { id }); setToken(""); setNotice("Acesso revogado."); await refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Falha ao revogar acesso."); }
    finally { setBusy(false); }
  }
  const endpoints = [["Servidor MCP", `${origin}/api/mcp`], ["API REST", `${origin}/api/v1`], ["Esquema OpenAPI", `${origin}/api/integrations/openapi`]];
  const date = (value: string) => new Date(value).toLocaleString("pt-BR");
  return <div className="space-y-5">
    <section className="rounded-[26px] border border-black/[0.04] bg-white p-5 sm:p-6 shadow-sm space-y-5">
      <div className="flex items-start gap-3"><div className="rounded-2xl bg-blue-50 p-3 text-blue-600"><Plug size={22} /></div><div><h2 className="text-lg font-semibold">Integrações com IA</h2><p className="mt-1 text-sm leading-relaxed text-[#86868B]">Conecte seu DOT, ChatGPT, Codex ou outra IA. Seu Wallet vira uma fonte de contexto financeiro e de registros que você autoriza a IA a consultar e atualizar.</p></div></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-[#F2F2F7] p-4"><h3 className="text-sm font-semibold">Conectar pelo ChatGPT</h3><ol className="mt-2 list-decimal pl-4 text-xs leading-6 text-[#6E6E73]"><li>Adicione um servidor MCP personalizado no ChatGPT.</li><li>Cole a URL do servidor abaixo e escolha OAuth.</li><li>Entre no Wallet e autorize as permissões desejadas.</li></ol><p className="mt-2 text-xs text-[#86868B]">A disponibilidade de MCP personalizado depende da sua conta e das configurações do ChatGPT.</p></div>
        <div className="rounded-2xl bg-[#F2F2F7] p-4"><h3 className="text-sm font-semibold">Conectar por chave</h3><p className="mt-2 text-xs leading-6 text-[#6E6E73]">Crie uma chave abaixo para uma IA ou servidor que aceite Bearer token. Em um GPT com Actions, importe o esquema OpenAPI e configure autenticação por chave de API, tipo Bearer.</p></div>
      </div>
      <div className="space-y-3">{endpoints.map(([label, url]) => <div key={label}><span className="text-xs font-medium text-[#86868B]">{label}</span><div className="mt-1 flex min-w-0 items-center gap-2"><input aria-label={label} readOnly value={origin ? url : ""} className={`${input} font-mono text-xs`} /><button type="button" className={button} disabled={!origin} onClick={() => copy(url)} aria-label={`Copiar ${label}`}><Copy size={14} /></button></div></div>)}</div>
      <div className="flex gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-3 text-xs leading-5 text-emerald-800"><ShieldCheck size={17} className="shrink-0 mt-0.5" /><p>Cada conexão acessa apenas a sua carteira. Você escolhe as permissões e pode revogar o acesso aqui. Alterações feitas pela IA ficam no histórico abaixo.</p></div>
    </section>
    <section className="rounded-[26px] border border-black/[0.04] bg-white p-5 sm:p-6 space-y-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><KeyRound size={17} />Criar chave de acesso</h3>
      <form onSubmit={create} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_160px]"><label className="space-y-1 text-xs font-medium">Nome da conexão<input required maxLength={80} placeholder="Ex.: Meu DOT" className={input} value={name} onChange={e => setName(e.target.value)} /></label><label className="space-y-1 text-xs font-medium">Validade<select className={input} value={days} onChange={e => setDays(Number(e.target.value))}><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>1 ano</option></select></label></div>
        <fieldset className="space-y-2"><legend className="mb-2 text-xs font-medium">Permissões</legend>{INTEGRATION_SCOPES.map(scope => <label key={scope} className="flex items-center gap-2 text-xs leading-5"><input type="checkbox" checked={scopes.includes(scope)} onChange={e => setScopes(e.target.checked ? [...scopes, scope] : scopes.filter(s => s !== scope))} className="h-4 w-4 accent-blue-600" />{SCOPE_LABELS[scope]}</label>)}</fieldset>
        <button disabled={busy || !scopes.length || !user} className={`${button} !bg-[#1D1D1F] text-white hover:!bg-black`} type="submit">{busy ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}Gerar chave</button>
      </form>
      {token && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-3"><p className="text-xs font-medium text-amber-900">Copie agora. Esta chave só aparece uma vez. Guarde como segredo no cliente que fará a conexão.</p><textarea aria-label="Nova chave de acesso" readOnly value={token} rows={3} className={`${input} break-all font-mono text-xs`} /><div className="flex gap-2"><button type="button" className={button} onClick={() => copy(token)}><Copy size={14} />Copiar chave</button><button type="button" className={button} onClick={() => setToken("")}>Já guardei</button></div></div>}
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      {notice && <p role="status" className="flex items-center gap-1 text-xs text-emerald-700"><Check size={14} />{notice}</p>}
    </section>
    <section className="rounded-[26px] border border-black/[0.04] bg-white p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Conexões autorizadas</h3><button type="button" disabled={loading || busy} className={button} onClick={() => refresh()} aria-label="Atualizar conexões"><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button></div>
      {loading && <p className="text-xs text-[#86868B]">Carregando conexões…</p>}
      {!loading && !data.integrations.length && <p className="text-xs text-[#86868B]">Nenhuma conexão autorizada. Conecte pelo MCP ou gere sua primeira chave.</p>}
      {data.integrations.map(connection => {
        const inactive = !!connection.revokedAt || Date.parse(connection.expiresAt) <= now;
        return <div key={connection.id} className="flex items-start justify-between gap-3 border-t border-black/5 pt-4"><div className="min-w-0 space-y-1"><p className="break-words text-sm font-medium">{connection.name} <span className="text-xs text-[#86868B]">· {connection.kind === "oauth" ? "OAuth" : "Chave"}</span></p><p className="text-xs text-[#86868B]">{connection.revokedAt ? "Revogada" : inactive ? "Expirada" : `Válida até ${date(connection.expiresAt)}`}</p><p className="text-xs text-[#86868B]">{connection.scopes.map(s => SCOPE_LABELS[s]).join(" · ")}</p>{connection.lastUsedAt && <p className="text-xs text-[#86868B]">Último uso: {date(connection.lastUsedAt)}</p>}</div>{!inactive && <button type="button" disabled={busy} onClick={() => revoke(connection.id)} className={`${button} shrink-0 text-rose-600`} aria-label={`Revogar ${connection.name}`}><Trash2 size={14} /><span>Revogar</span></button>}</div>;
      })}
    </section>
    <section className="rounded-[26px] border border-black/[0.04] bg-white p-5 sm:p-6 space-y-4"><h3 className="text-sm font-semibold">Notas da IA</h3><p className="text-xs text-[#86868B]">Últimas 20 notas salvas pelas suas conexões. Atualize as conexões para ver novos registros.</p>{!data.notes.length && <p className="text-xs text-[#86868B]">As notas e os registros da sua IA aparecerão aqui.</p>}{data.notes.map(note => <article key={note.id} className="rounded-2xl bg-[#F2F2F7] p-4"><h4 className="break-words text-sm font-medium">{note.title}</h4><p className="mt-1 text-xs text-[#86868B]">{date(note.createdAt)}</p><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5">{note.content}</p></article>)}</section>
    <section className="rounded-[26px] border border-black/[0.04] bg-white p-5 sm:p-6 space-y-3"><h3 className="text-sm font-semibold">Histórico de alterações</h3><p className="text-xs text-[#86868B]">Últimas 30 operações realizadas pelas integrações.</p>{!data.audit.length && <p className="text-xs text-[#86868B]">Nenhuma alteração registrada.</p>}{data.audit.map(event => <div key={event.id} className="border-t border-black/5 pt-3 text-xs"><p>{({ create: "Criação", update: "Edição", delete: "Exclusão" })[event.action]} · {({ transactions: "Lançamento", goals: "Meta", recurring: "Previsão", logs: "Nota" })[event.resource]}</p><p className="mt-1 text-[#86868B]">{date(event.createdAt)} · {data.integrations.find(c => c.id === event.integrationId)?.name ?? "Integração"}</p></div>)}</section>
    <details className="rounded-2xl border border-black/5 bg-white p-5"><summary className="cursor-pointer text-sm font-semibold">Exemplo para clientes REST</summary><p className="mt-3 text-xs leading-5 text-[#86868B]">Faça a chamada no servidor da sua IA e configure a chave como variável de ambiente.</p><pre className="mt-3 overflow-x-auto rounded-xl bg-[#F2F2F7] p-3 text-xs"><code>{`curl "${origin}/api/v1/context" \\\n  -H "Authorization: Bearer $WALLET_API_KEY"`}</code></pre><p className="mt-3 text-xs leading-5 text-[#86868B]">Gravações exigem Idempotency-Key. Valores são em reais. Faturas, transferências, aportes e alterações de séries continuam nos fluxos próprios do aplicativo.</p></details>
  </div>;
}
