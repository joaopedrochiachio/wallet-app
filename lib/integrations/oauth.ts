import { randomUUID } from "node:crypto";
import { getAdminFirestore } from "../firebaseAdmin.ts";
import { IntegrationError, objectInput, parseScopes, textInput } from "./contracts.ts";
import { hashSecret, matchesSecret, newCredential, parseCredential, userRef } from "./credentials.ts";
import { integrationOrigin } from "./http.ts";

const invalidGrant = () => new IntegrationError(400, "invalid_grant", "Autorização inválida, expirada ou já utilizada. Conecte novamente.");
export function validateRedirect(value: unknown): string {
  const raw = textInput(value, "redirect_uri", 2048);
  let url: URL;
  try { url = new URL(raw); } catch { throw new IntegrationError(400, "invalid_redirect_uri", "URL de retorno inválida."); }
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) || url.hash || url.username || url.password) throw new IntegrationError(400, "invalid_redirect_uri", "Use um retorno HTTPS ou localhost, sem fragmento e credenciais.");
  return raw;
}
export async function registerClient(raw: unknown) {
  const data = objectInput(raw);
  if (!Array.isArray(data.redirect_uris) || !data.redirect_uris.length || data.redirect_uris.length > 5) throw new IntegrationError(400, "invalid_client_metadata", "Informe de 1 a 5 URLs de retorno.");
  if (data.token_endpoint_auth_method && data.token_endpoint_auth_method !== "none") throw new IntegrationError(400, "invalid_client_metadata", "Este servidor usa cliente público com PKCE S256.");
  const redirectUris = data.redirect_uris.map(validateRedirect);
  const clientId = randomUUID();
  const client = { client_id: clientId, client_name: textInput(data.client_name || "Cliente de IA", "client_name", 80), redirect_uris: redirectUris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
  await getAdminFirestore().collection("integration_clients").doc(clientId).create({ ...client, createdAt: new Date().toISOString() });
  return client;
}
export async function validateAuthorization(request: Request, raw: Record<string, unknown>) {
  const clientId = textInput(raw.client_id, "client_id", 80);
  if (!/^[a-f0-9-]{36}$/.test(clientId)) throw new IntegrationError(400, "invalid_client", "Cliente não registrado.");
  const snapshot = await getAdminFirestore().collection("integration_clients").doc(clientId).get();
  const client = snapshot.data();
  const redirectUri = validateRedirect(raw.redirect_uri);
  if (!client || !client.redirect_uris.includes(redirectUri)) throw new IntegrationError(400, "invalid_client", "Cliente ou URL de retorno não registrados.");
  if (raw.response_type !== "code" || raw.code_challenge_method !== "S256" || typeof raw.code_challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(raw.code_challenge)) throw new IntegrationError(400, "invalid_request", "Use authorization_code com PKCE S256.");
  if (raw.resource !== `${integrationOrigin(request)}/api/mcp`) throw new IntegrationError(400, "invalid_target", "O recurso precisa ser a URL MCP deste Wallet.");
  const requestedScopes = typeof raw.scope === "string" ? raw.scope.split(" ").filter(Boolean) : ["wallet:read"];
  const offlineAccess = requestedScopes.includes("offline_access");
  const scopes = parseScopes(requestedScopes.filter(s => s !== "offline_access"));
  const state = raw.state === undefined ? "" : textInput(raw.state, "state", 1024);
  return { clientId, clientName: String(client.client_name), redirectUri, scopes, offlineAccess, state, challenge: raw.code_challenge, resource: String(raw.resource) };
}
export async function authorize(request: Request, uid: string, raw: Record<string, unknown>) {
  const auth = await validateAuthorization(request, raw);
  const scopes = parseScopes(raw.approvedScopes);
  if (scopes.some(s => !auth.scopes.includes(s))) throw new IntegrationError(400, "invalid_scope", "A aprovação excede as permissões solicitadas.");
  const url = new URL(auth.redirectUri);
  url.searchParams.set("iss", integrationOrigin(request));
  if (auth.state) url.searchParams.set("state", auth.state);
  if (raw.deny === true) { url.searchParams.set("error", "access_denied"); return { redirect: url.toString() }; }
  const id = randomUUID(); const code = newCredential(uid, id, "wlc");
  await userRef(uid).collection("integration_codes").doc(id).create({ codeHash: hashSecret(code), ...auth, scopes, expiresAt: new Date(Date.now() + 5 * 60000).toISOString() });
  url.searchParams.set("code", code);
  return { redirect: url.toString() };
}
export async function exchangeToken(request: Request, raw: Record<string, unknown>) {
  const clientId = textInput(raw.client_id, "client_id", 80);
  const resource = `${integrationOrigin(request)}/api/mcp`;
  if (raw.resource !== resource) throw new IntegrationError(400, "invalid_target", "Recurso OAuth inválido.");
  if (raw.grant_type === "authorization_code") {
    const code = textInput(raw.code, "code", 400); const { uid, id } = parseCredential(code, "wlc");
    const verifier = textInput(raw.code_verifier, "code_verifier", 128);
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw invalidGrant();
    const challenge = Buffer.from(hashSecret(verifier), "hex").toString("base64url");
    const codeRef = userRef(uid).collection("integration_codes").doc(id);
    const integrationId = randomUUID(); const access = newCredential(uid, integrationId); const refresh = newCredential(uid, integrationId, "wlr");
    return getAdminFirestore().runTransaction(async tx => {
      const [snapshot, owner] = await Promise.all([tx.get(codeRef), tx.get(userRef(uid))]); const data = snapshot.data();
      if (!owner.exists || !data || !matchesSecret(code, data.codeHash) || data.clientId !== clientId || data.redirectUri !== raw.redirect_uri || data.resource !== resource || data.challenge !== challenge || Date.parse(data.expiresAt) <= Date.now()) throw invalidGrant();
      const now = new Date().toISOString();
      tx.delete(codeRef);
      tx.create(userRef(uid).collection("integrations").doc(integrationId), { name: data.clientName, clientId, kind: "oauth", scopes: data.scopes, offlineAccess: data.offlineAccess, resource, createdAt: now, expiresAt: new Date(Date.now() + 90 * 86400000).toISOString(), accessExpiresAt: new Date(Date.now() + 3600000).toISOString(), tokenHash: hashSecret(access), refreshHash: hashSecret(refresh), revokedAt: null });
      return { access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: [...data.scopes, ...(data.offlineAccess ? ["offline_access"] : [])].join(" ") };
    });
  }
  if (raw.grant_type === "refresh_token") {
    const token = textInput(raw.refresh_token, "refresh_token", 400); const { uid, id } = parseCredential(token, "wlr");
    const ref = userRef(uid).collection("integrations").doc(id);
    const access = newCredential(uid, id); const refresh = newCredential(uid, id, "wlr");
    return getAdminFirestore().runTransaction(async tx => {
      const [snapshot, owner] = await Promise.all([tx.get(ref), tx.get(userRef(uid))]); const data = snapshot.data();
      if (!owner.exists || !data || data.kind !== "oauth" || data.revokedAt || data.clientId !== clientId || data.resource !== resource || Date.parse(data.expiresAt) <= Date.now() || !matchesSecret(token, data.refreshHash)) throw invalidGrant();
      tx.update(ref, { tokenHash: hashSecret(access), refreshHash: hashSecret(refresh), accessExpiresAt: new Date(Date.now() + 3600000).toISOString() });
      return { access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: [...data.scopes, ...(data.offlineAccess ? ["offline_access"] : [])].join(" ") };
    });
  }
  throw new IntegrationError(400, "unsupported_grant_type", "Use authorization_code ou refresh_token.");
}
