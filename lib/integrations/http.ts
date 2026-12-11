import { IntegrationError, objectInput } from "./contracts.ts";

export const PRIVATE_HEADERS = { "Cache-Control": "no-store", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff" };
export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { ...PRIVATE_HEADERS, ...headers } });
}
export function integrationOrigin(request: Request): string {
  // Configuração explícita evita confiar em Host/X-Forwarded-Host para o emissor OAuth.
  const configured = process.env.WALLET_PUBLIC_URL;
  const url = new URL(configured || request.url);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new IntegrationError(503, "HTTPS_REQUIRED", "Configure WALLET_PUBLIC_URL com o endereço HTTPS público do Wallet.");
  return url.origin;
}
export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== integrationOrigin(request)) throw new IntegrationError(403, "INVALID_ORIGIN", "Origem não permitida.");
}
export async function readJson(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new IntegrationError(415, "JSON_REQUIRED", "Use Content-Type: application/json.");
  return objectInput(await readBody(request, false));
}
export async function readBody(request: Request, form: boolean): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new IntegrationError(400, "EMPTY_BODY", "Corpo obrigatório.");
  const chunks: Uint8Array[] = []; let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32_768) { await reader.cancel(); throw new IntegrationError(413, "BODY_TOO_LARGE", "Limite de 32 KB por requisição."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const body = new TextDecoder().decode(bytes);
  if (form) return Object.fromEntries(new URLSearchParams(body));
  try { return JSON.parse(body); } catch { throw new IntegrationError(400, "INVALID_JSON", "JSON inválido."); }
}
export function errorResponse(error: unknown, request?: Request) {
  if (error instanceof IntegrationError) {
    const headers: Record<string, string> = {};
    if (error.status === 401 && request) headers["WWW-Authenticate"] = `Bearer resource_metadata="${integrationOrigin(request)}/.well-known/oauth-protected-resource"`;
    if (error.status === 429) headers["Retry-After"] = "60";
    return json({ error: error.code, message: error.message }, error.status, headers);
  }
  console.error("[wallet-integration] Falha no serviço", error instanceof Error ? error.name : "UnknownError");
  return json({ error: "SERVICE_UNAVAILABLE", message: "Não foi possível acessar o Wallet. Tente novamente." }, 503);
}
