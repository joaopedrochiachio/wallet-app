import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { setAdminFirestoreForTesting, resetAdminForTesting } from "../lib/firebaseAdmin.ts";
import { validateWrite, isoDate, parseScopes } from "../lib/integrations/contracts.ts";
import { authenticateIntegration, createApiKey, hashSecret, newCredential, parseCredential } from "../lib/integrations/credentials.ts";
import { authorize, exchangeToken, registerClient, validateRedirect } from "../lib/integrations/oauth.ts";
import { buildMetrics, mutateResource, listResource } from "../lib/integrations/wallet.ts";
import { walletOpenApi } from "../lib/integrations/openapi.ts";
import { readJson } from "../lib/integrations/http.ts";
import { GET as restGet, POST as restPost } from "../app/api/v1/[[...path]]/route.ts";
import { POST as mcpPost } from "../app/api/mcp/route.ts";

// Adaptador transacional isolado: não usa credenciais nem dados financeiros reais.
function memoryFirestore() {
  const store = new Map(); let queue = Promise.resolve();
  const snapshot = ref => ({ ref, id: ref.id, exists: store.has(ref.path), data: () => store.get(ref.path) });
  function doc(path) {
    return { path, id: path.split("/").at(-1), collection: name => collection(`${path}/${name}`), get: async () => snapshot(doc(path)), create: async data => { assert.ok(!store.has(path)); store.set(path, data); }, update: async data => { assert.ok(store.has(path)); store.set(path, { ...store.get(path), ...data }); } };
  }
  function collection(path, options = {}) {
    return { path, isCollection: true, doc: id => doc(`${path}/${id || randomUUID()}`), orderBy: (order, direction) => collection(path, { ...options, order, direction }), limit: limit => collection(path, { ...options, limit }), startAfter: cursor => collection(path, { ...options, cursor }), get: async () => {
      let docs = [...store.keys()].filter(key => key.startsWith(path + "/") && !key.slice(path.length + 1).includes("/")).map(key => snapshot(doc(key)));
      const order = options.order || "__name__";
      const value = item => order === "__name__" ? item.id : item.data()[order]?.toDate?.().toISOString() ?? item.data()[order];
      docs.sort((a, b) => String(value(a)).localeCompare(String(value(b))) * (options.direction === "desc" ? -1 : 1));
      if (options.cursor) docs = docs.filter(d => d.id > options.cursor);
      docs = docs.slice(0, options.limit ?? Infinity);
      return { docs, size: docs.length };
    } };
  }
  return { store, collection, runTransaction: work => {
    const run = queue.then(async () => {
      const operations = []; let wrote = false;
      const tx = { get: async ref => { assert.equal(wrote, false, "Todas as leituras devem preceder escritas no Firestore"); return ref.isCollection ? ref.get() : snapshot(ref); }, create: (ref, data) => { wrote = true; operations.push(() => { assert.ok(!store.has(ref.path)); store.set(ref.path, data); }); }, update: (ref, data) => { wrote = true; operations.push(() => { assert.ok(store.has(ref.path)); store.set(ref.path, { ...store.get(ref.path), ...data }); }); }, delete: ref => { wrote = true; operations.push(() => store.delete(ref.path)); } };
      const result = await work(tx); operations.forEach(op => op()); return result;
    });
    queue = run.catch(() => {}); return run;
  } };
}
let db;
const base = "https://wallet.example";
const request = (path, token, body, extra = {}) => new Request(base + path, { method: body ? "POST" : "GET", headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
async function connect(scopes = ["wallet:read", "wallet:write", "logs:write"], uid = "alice") {
  const result = await createApiKey(uid, "Minha IA", scopes, 90);
  return { ...result, identity: await authenticateIntegration(request("/api/mcp", result.token)) };
}
const txData = { description: "Almoço", amount: 25.5, type: "out", category: "Alimentação", cardId: "checking", occurredAt: "2026-12-10T12:00:00-03:00" };
describe("Integrações REST, MCP e OAuth", () => {
test.beforeEach(() => {
  db = memoryFirestore(); setAdminFirestoreForTesting(db);
  for (const uid of ["alice", "bob"]) {
    db.store.set(`users/${uid}`, { currency: "BRL" });
    db.store.set(`users/${uid}/cards/checking`, { id: "checking", name: "Conta", type: "checking", openingBalance: 1000, ledgerBalanceVersion: 3, balance: 1000, limit: 0 });
  }
});
test.afterEach(() => resetAdminForTesting());

test("contratos rejeitam campos internos, protótipos, valores e datas inválidos", () => {
  assert.throws(() => validateWrite("transactions", { ...txData, userId: "bob" }));
  assert.throws(() => validateWrite("goals", { title: "Meta", target: 100, category: "Viagem", current: 500 }));
  assert.throws(() => validateWrite("logs", JSON.parse('{"title":"Teste","content":"Ok","__proto__":"x"}')));
  for (const amount of [NaN, Infinity, -1, 0, 1.111, "25,50"]) assert.throws(() => validateWrite("transactions", { ...txData, amount }));
  for (const date of ["2026-02-30", "2026-13-01", "2026-12-10T12:00:00", "ontem"]) assert.throws(() => isoDate(date));
  assert.equal(isoDate("2026-12-10"), "2026-12-10T15:00:00.000Z");
  assert.throws(() => parseScopes(["admin"]));
});
test("chaves são armazenadas por hash, não podem ser forjadas e não cruzam carteiras", async () => {
  const { token, identity, integration } = await connect();
  const saved = db.store.get(`users/alice/integrations/${integration.id}`);
  assert.equal(saved.tokenHash, hashSecret(token)); assert.ok(!JSON.stringify(saved).includes(token));
  assert.ok(!JSON.stringify(integration).includes(saved.tokenHash));
  db.store.set("users/bob/transactions/private", { ...txData, description: "Privado de Bob" });
  const list = await listResource(identity, "transactions"); assert.deepEqual(list.items, []);
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", newCredential("bob", integration.id))));
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", token.slice(0, -1) + (token.endsWith("a") ? "b" : "a"))));
  assert.throws(() => parseCredential("wlt_invalid"));
});
test("revogação, expiração e exclusão da conta bloqueiam tokens", async () => {
  const first = await connect();
  await first.identity.ref.update({ revokedAt: new Date().toISOString() });
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", first.token)));
  const second = await connect(); await second.identity.ref.update({ expiresAt: "2020-01-01" });
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", second.token)));
  const third = await connect(); db.store.delete("users/alice");
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", third.token)));
});
test("permissões são aplicadas no servidor em REST e MCP", async () => {
  const { token, identity } = await connect(["wallet:read"]);
  await assert.rejects(() => mutateResource(identity, "transactions", "create", txData, { idempotencyKey: "one-operation" }), err => err.status === 403);
  const listed = await mcpPost(request("/api/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" }));
  const tools = (await listed.json()).result.tools;
  assert.ok(tools.length >= 4); assert.ok(tools.every(t => t.annotations.readOnlyHint));
  const response = await restPost(request("/api/v1/transactions", token, txData, { "Idempotency-Key": "one-operation" }), { params: Promise.resolve({ path: ["transactions"] }) });
  assert.equal(response.status, 403);
  const notes = await connect(["logs:write"]);
  await mutateResource(notes.identity, "logs", "create", { title: "Preferência", content: "Evitar delivery" }, { idempotencyKey: "note-operation" });
  await assert.rejects(() => listResource(notes.identity, "transactions"), err => err.status === 403);
});
test("retries concorrentes são idempotentes; conflitos não gravam e auditoria acompanha a operação", async () => {
  const { identity } = await connect(); const options = { idempotencyKey: "same-intention" };
  const [a, b] = await Promise.all([mutateResource(identity, "transactions", "create", txData, options), mutateResource(identity, "transactions", "create", txData, options)]);
  assert.equal(a.id, b.id);
  assert.equal([...db.store.keys()].filter(k => k.startsWith("users/alice/transactions/")).length, 1);
  assert.equal([...db.store.keys()].filter(k => k.startsWith("users/alice/integration_audit/")).length, 1);
  await assert.rejects(() => mutateResource(identity, "transactions", "create", { ...txData, amount: 30 }, options), err => err.status === 409);
  await assert.rejects(() => mutateResource(identity, "transactions", "create", txData), err => err.code === "IDEMPOTENCY_REQUIRED");
});
test("rejeita cartões de outra conta e preserva transações vinculadas", async () => {
  const { identity } = await connect();
  db.store.set("users/bob/cards/bob-card", { name: "Banco de Bob", type: "checking" });
  await assert.rejects(() => mutateResource(identity, "transactions", "create", { ...txData, cardId: "bob-card" }, { idempotencyKey: "wrong-card-id" }), err => err.code === "CARD_NOT_FOUND");
  for (const [id, extras] of Object.entries({ invoice: { kind: "invoice_payment" }, goal: { groupId: "goal-deposit" }, recurring: { recurringItemId: "rent" } })) {
    db.store.set(`users/alice/transactions/${id}`, { ...txData, ...extras });
    await assert.rejects(() => mutateResource(identity, "transactions", "delete", {}, { id, idempotencyKey: `delete-${id}` }), err => err.code === "LINKED_TRANSACTION");
    assert.ok(db.store.has(`users/alice/transactions/${id}`));
  }
});
test("criação, edição e exclusão de lançamento simples mantêm formato do app e saldo", async () => {
  const { identity } = await connect();
  const created = await mutateResource(identity, "transactions", "create", txData, { idempotencyKey: "create-lunch" });
  const saved = db.store.get(`users/alice/transactions/${created.id}`);
  assert.ok(saved.occurredAt instanceof Timestamp); assert.equal(saved.paymentMethod, "Conta"); assert.equal(saved.userId, "alice");
  await mutateResource(identity, "transactions", "update", { amount: 30 }, { id: created.id, idempotencyKey: "correct-lunch" });
  const metrics = buildMetrics([db.store.get("users/alice/cards/checking")], [{ ...db.store.get(`users/alice/transactions/${created.id}`), id: created.id }], [], [], "2026-12");
  assert.equal(metrics.current.totalBalance, 970);
  await mutateResource(identity, "transactions", "delete", {}, { id: created.id, idempotencyKey: "delete-lunch" });
  assert.equal(db.store.has(`users/alice/transactions/${created.id}`), false);
});
test("primeira gravação concilia conta legada antes de aplicar a nova movimentação", async () => {
  const { identity } = await connect();
  db.store.set("users/alice/cards/checking", { id: "checking", type: "checking", name: "Conta", balance: 1000, limit: 0 });
  db.store.set("users/alice/transactions/old", { ...txData, paymentMethod: "Conta", amount: 100 });
  const created = await mutateResource(identity, "transactions", "create", txData, { idempotencyKey: "first-external" });
  const card = db.store.get("users/alice/cards/checking");
  assert.equal(card.openingBalance, 1100); assert.equal(card.ledgerBalanceVersion, 3);
  const entries = ["old", created.id].map(id => ({ ...db.store.get(`users/alice/transactions/${id}`), id }));
  assert.equal(buildMetrics([card], entries, [], [], "2026-12").current.totalBalance, 974.5);
});
test("metas começam zeradas e previsões não confirmam pagamentos automaticamente", async () => {
  const { identity } = await connect();
  const goal = await mutateResource(identity, "goals", "create", { title: "Reserva", target: 1000, category: "Reserva" }, { idempotencyKey: "create-reserve" });
  assert.equal(db.store.get(`users/alice/goals/${goal.id}`).current, 0);
  const recurring = await mutateResource(identity, "recurring", "create", { title: "Aluguel", amount: 500, type: "expense", category: "Casa", cardId: "checking", dueDay: 10, startYear: 2026, startMonth: 11 }, { idempotencyKey: "create-rent" });
  assert.equal(db.store.get(`users/alice/recurring/${recurring.id}`).autoConfirm, false);
  await assert.rejects(() => mutateResource(identity, "recurring", "update", { amount: 600 }, { id: recurring.id, idempotencyKey: "update-series" }), err => err.status === 409);
});
test("métricas evitam dupla contagem de faturas e metas e respeitam o mês no Brasil", () => {
  const cards = [db.store.get("users/alice/cards/checking"), { id: "credit", name: "Crédito", type: "credit", limit: 2000, spent: 0, closingDay: 20, dueDay: 28 }];
  const regular = { ...txData, paymentMethod: "Conta", occurredAt: Timestamp.fromDate(new Date("2026-12-10T15:00:00Z")) };
  const entries = [
    { ...regular, id: "income", type: "in", amount: 1000 },
    { ...regular, id: "purchase", cardId: "credit", paymentMethod: "Crédito", amount: 200 },
    { ...regular, id: "payment", kind: "invoice_payment", amount: 200 },
    { ...regular, id: "settlement", cardId: "credit", paymentMethod: "Crédito", type: "in", kind: "invoice_settlement", amount: 200 },
    { ...regular, id: "goal", groupId: "goal-1", amount: 100 },
    { ...regular, id: "november", amount: 50, occurredAt: Timestamp.fromDate(new Date("2026-12-01T01:00:00Z")) },
  ];
  const metrics = buildMetrics(cards, entries, [], [], "2026-12", new Date("2026-12-10T15:00:00Z"));
  assert.equal(metrics.activity.income, 1000); assert.equal(metrics.activity.expenses, 200); assert.equal(metrics.activity.count, 2);
  assert.equal(metrics.cashFlow.outflow, 300); assert.equal(metrics.current.totalBalance, 1650);
});
test("paginação e busca não pulam páginas, nem expõem campos secretos de cartões", async () => {
  const { identity } = await connect();
  for (const id of ["a", "b", "c"]) db.store.set(`users/alice/transactions/${id}`, { ...txData, description: id === "c" ? "Encontrar" : "Outro" });
  const page1 = await listResource(identity, "transactions", { limit: 2, q: "Encontrar" });
  assert.deepEqual(page1.items, []); assert.equal(page1.nextCursor, "b");
  const page2 = await listResource(identity, "transactions", { limit: 2, cursor: page1.nextCursor, q: "Encontrar" });
  assert.equal(page2.items[0].id, "c"); assert.equal(page2.nextCursor, null);
  db.store.set("users/alice/cards/checking", { ...db.store.get("users/alice/cards/checking"), cardNumber: "secret", tokenHash: "secret" });
  assert.ok(!JSON.stringify(await listResource(identity, "cards")).includes("secret"));
});
test("OAuth usa PKCE, vincula cliente/retorno/recurso, consome código uma vez e rotaciona refresh", async () => {
  const client = await registerClient({ client_name: "DOT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"], token_endpoint_auth_method: "none" });
  const verifier = "v".repeat(43); const challenge = Buffer.from(hashSecret(verifier), "hex").toString("base64url");
  const params = { client_id: client.client_id, redirect_uri: client.redirect_uris[0], response_type: "code", code_challenge_method: "S256", code_challenge: challenge, resource: base + "/api/mcp", state: "opaque-state", scope: "wallet:read wallet:write offline_access", approvedScopes: ["wallet:read"] };
  const result = await authorize(request("/api/oauth/authorize"), "alice", params);
  const callback = new URL(result.redirect); assert.equal(callback.searchParams.get("state"), "opaque-state"); assert.equal(callback.searchParams.get("iss"), base);
  const exchange = { grant_type: "authorization_code", client_id: client.client_id, redirect_uri: client.redirect_uris[0], resource: params.resource, code: callback.searchParams.get("code"), code_verifier: verifier };
  await assert.rejects(() => exchangeToken(request("/api/oauth/token"), { ...exchange, code_verifier: "x".repeat(43) }));
  await assert.rejects(() => exchangeToken(request("/api/oauth/token"), { ...exchange, redirect_uri: "https://evil.example" }));
  const tokens = await exchangeToken(request("/api/oauth/token"), exchange); assert.equal(tokens.scope, "wallet:read offline_access");
  await assert.rejects(() => exchangeToken(request("/api/oauth/token"), exchange));
  const identity = await authenticateIntegration(request("/api/mcp", tokens.access_token)); assert.deepEqual(identity.scopes, ["wallet:read"]);
  const refresh = { grant_type: "refresh_token", client_id: client.client_id, resource: params.resource, refresh_token: tokens.refresh_token };
  const renewed = await exchangeToken(request("/api/oauth/token"), refresh);
  assert.equal(renewed.scope, "wallet:read offline_access");
  await assert.rejects(() => exchangeToken(request("/api/oauth/token"), refresh));
  await identity.ref.update({ revokedAt: new Date().toISOString() });
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", renewed.access_token)));
  await assert.rejects(() => exchangeToken(request("/api/oauth/token"), { ...refresh, refresh_token: renewed.refresh_token }));
});
test("OAuth rejeita retorno inseguro, ampliação de escopo e solicitação com recurso alheio", async () => {
  for (const uri of ["http://evil.example/callback", "javascript:alert(1)", "https://a.example/#hash", "https://name:password@a.example/"]) assert.throws(() => validateRedirect(uri));
  const client = await registerClient({ redirect_uris: ["http://localhost:4000/callback"] });
  const params = { client_id: client.client_id, redirect_uri: client.redirect_uris[0], response_type: "code", code_challenge_method: "S256", code_challenge: "v".repeat(43), resource: base + "/api/mcp", scope: "wallet:read", approvedScopes: ["wallet:write"] };
  await assert.rejects(() => authorize(request("/api/oauth/authorize"), "alice", params));
  await assert.rejects(() => authorize(request("/api/oauth/authorize"), "alice", { ...params, approvedScopes: ["wallet:read"], resource: "https://evil.example/api/mcp" }));
  const denied = await authorize(request("/api/oauth/authorize"), "alice", { ...params, approvedScopes: ["wallet:read"], deny: true });
  assert.equal(new URL(denied.redirect).searchParams.get("error"), "access_denied");
});
test("MCP e REST exigem autenticação, validam origem e retornam respostas privadas", async () => {
  const unauthorized = await mcpPost(request("/api/mcp", null, { jsonrpc: "2.0", id: 1, method: "tools/list" }));
  assert.equal(unauthorized.status, 401); assert.ok(unauthorized.headers.get("www-authenticate").includes("oauth-protected-resource"));
  const { token } = await connect();
  const cross = await mcpPost(request("/api/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { Origin: "https://evil.example" })); assert.equal(cross.status, 403);
  const initialized = await mcpPost(request("/api/mcp", token, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } }));
  assert.equal((await initialized.json()).result.protocolVersion, "2025-11-25");
  const response = await restGet(request("/api/v1/cards", token), { params: Promise.resolve({ path: ["cards"] }) });
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
});
test("MCP 2026 descobre servidor e rejeita metadados HTTP divergentes", async () => {
  const { token } = await connect();
  const body = { jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } };
  const headers = { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "server/discover" };
  const discovered = await mcpPost(request("/api/mcp", token, body, headers));
  assert.ok((await discovered.json()).result.supportedVersions.includes("2026-07-28"));
  const mismatch = await mcpPost(request("/api/mcp", token, body, { ...headers, "Mcp-Method": "tools/list" }));
  assert.equal((await mismatch.json()).error.code, -32020);
  const unsupported = await mcpPost(request("/api/mcp", token, body, { "MCP-Protocol-Version": "1900-01-01" }));
  assert.equal((await unsupported.json()).error.code, -32022);
});
test("cota distribuída limita a integração e falhas não liberam consultas", async () => {
  const { token, identity } = await connect();
  await identity.ref.update({ rateWindow: Math.floor(Date.now() / 60000), rateCount: 120 });
  await assert.rejects(() => authenticateIntegration(request("/api/mcp", token)), err => err.status === 429);
});
test("OpenAPI publica operações reais com Bearer e idempotência; payloads grandes são bloqueados", async () => {
  const spec = walletOpenApi(base); assert.equal(spec.openapi, "3.1.0");
  assert.equal(spec.components.securitySchemes.walletKey.scheme, "bearer");
  assert.ok(spec.paths["/transactions"].post.parameters.some(p => p.name === "Idempotency-Key" && p.required));
  assert.equal(spec.paths["/transactions/{id}"].delete["x-openai-isConsequential"], true);
  assert.equal(spec.paths["/recurring/{id}"].patch, undefined);
  await assert.rejects(() => readJson(request("/api/mcp", null, { huge: "a".repeat(33000) })), err => err.status === 413);
});
});
