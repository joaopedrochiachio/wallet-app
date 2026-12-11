import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { getAdminFirestore } from "../firebaseAdmin.ts";
import { IntegrationError, parseScopes, textInput, type IntegrationScope } from "./contracts.ts";
import type { DocumentReference, DocumentData, Transaction } from "firebase-admin/firestore";

export const hashSecret = (value: string) => createHash("sha256").update(value).digest("hex");
export function matchesSecret(raw: string, hash: unknown) {
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) return false;
  return timingSafeEqual(Buffer.from(hashSecret(raw), "hex"), Buffer.from(hash, "hex"));
}
export function newCredential(uid: string, id: string, prefix = "wlt") {
  return `${prefix}_${Buffer.from(uid).toString("base64url")}.${id}.${randomBytes(32).toString("base64url")}`;
}
export function parseCredential(raw: string, prefix = "wlt") {
  const match = raw.match(new RegExp(`^${prefix}_([A-Za-z0-9_-]{1,172})\\.([a-f0-9-]{36})\\.([A-Za-z0-9_-]{43})$`));
  if (!match) throw new IntegrationError(401, "INVALID_TOKEN", "Credencial inválida.");
  const uid = Buffer.from(match[1], "base64url").toString("utf8");
  if (!uid || uid.includes("/") || Buffer.from(uid).toString("base64url") !== match[1]) throw new IntegrationError(401, "INVALID_TOKEN", "Credencial inválida.");
  return { uid, id: match[2] };
}
export function userRef(uid: string) { return getAdminFirestore().collection("users").doc(uid); }
export function publicIntegration(id: string, data: DocumentData) {
  return { id, name: data.name, scopes: data.scopes, kind: data.kind, createdAt: data.createdAt, expiresAt: data.expiresAt, revokedAt: data.revokedAt ?? null, lastUsedAt: data.lastUsedAt ?? null, clientId: data.clientId ?? null };
}
export async function createApiKey(uid: string, name: unknown, rawScopes: unknown, days: unknown) {
  const safeName = textInput(name, "Nome", 80); const scopes = parseScopes(rawScopes);
  if (typeof days !== "number" || ![30, 90, 365].includes(days)) throw new IntegrationError(400, "INVALID_EXPIRY", "Escolha validade de 30, 90 ou 365 dias.");
  const id = randomUUID(); const token = newCredential(uid, id);
  const data = { name: safeName, scopes, kind: "api_key", tokenHash: hashSecret(token), createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + days * 86400000).toISOString(), revokedAt: null };
  await userRef(uid).collection("integrations").doc(id).create(data);
  return { token, integration: publicIntegration(id, data) };
}
export interface IntegrationIdentity { uid: string; id: string; scopes: IntegrationScope[]; ref: DocumentReference; }
export async function authenticateIntegration(request: Request): Promise<IntegrationIdentity> {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new IntegrationError(401, "UNAUTHORIZED", "Conecte sua conta ou forneça uma chave de integração.");
  const { uid, id } = parseCredential(token);
  const ref = userRef(uid).collection("integrations").doc(id);
  const [snapshot, owner] = await Promise.all([ref.get(), userRef(uid).get()]);
  const data = snapshot.data();
  if (!owner.exists || !data || data.revokedAt || !matchesSecret(token, data.tokenHash) || Date.parse(data.accessExpiresAt ?? data.expiresAt) <= Date.now() || !Number.isFinite(Date.parse(data.accessExpiresAt ?? data.expiresAt))) throw new IntegrationError(401, "INVALID_TOKEN", "Credencial inválida, expirada ou revogada.");
  const identity = { uid, id, scopes: parseScopes(data.scopes), ref };
  // Cota distribuída e lastUsedAt persistidos de forma atômica (inclusive em serverless).
  await getAdminFirestore().runTransaction(async tx => { await checkActiveGrant(tx, identity, true); });
  return identity;
}
export function requireScope(identity: IntegrationIdentity, scope: IntegrationScope) {
  if (!identity.scopes.includes(scope)) throw new IntegrationError(403, "INSUFFICIENT_SCOPE", `A integração precisa da permissão ${scope}.`);
}
export async function checkActiveGrant(tx: Transaction, identity: IntegrationIdentity, count = false) {
  const snapshot = await tx.get(identity.ref); const data = snapshot.data();
  if (!data || data.revokedAt || Date.parse(data.expiresAt) <= Date.now()) throw new IntegrationError(401, "REVOKED", "Integração revogada ou expirada.");
  if (count) {
    const window = Math.floor(Date.now() / 60000);
    const requests = data.rateWindow === window ? Number(data.rateCount || 0) : 0;
    if (requests >= 120) throw new IntegrationError(429, "RATE_LIMITED", "Limite de 120 requisições por minuto.");
    tx.update(identity.ref, { rateWindow: window, rateCount: requests + 1, lastUsedAt: new Date().toISOString() });
  }
}
