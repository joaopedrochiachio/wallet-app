import type { NextRequest } from "next/server.js";
import { verifyServerAuth } from "../../../../lib/auth/serverAuth.ts";
import { authorize, exchangeToken, registerClient, validateAuthorization } from "../../../../lib/integrations/oauth.ts";
import { IntegrationError, objectInput } from "../../../../lib/integrations/contracts.ts";
import { checkOrigin, errorResponse, json, readBody, readJson } from "../../../../lib/integrations/http.ts";
import { checkRateLimit } from "../../../../lib/utils/rateLimiter.ts";

export const runtime = "nodejs";
async function handle(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  try {
    const { action } = await context.params;
    if (action === "authorize") {
      checkOrigin(request);
      const auth = await verifyServerAuth(request);
      if ("errorResponse" in auth) return auth.errorResponse;
      if (request.method === "GET") return json(await validateAuthorization(request, Object.fromEntries(new URL(request.url).searchParams)));
      if (request.method === "POST") return json(await authorize(request, auth.user.uid, await readJson(request)));
    }
    if (!checkRateLimit(`oauth:${action}:${request.headers.get("x-forwarded-for")?.split(",")[0] || "unknown"}`, action === "register" ? 10 : 60).allowed) throw new IntegrationError(429, "RATE_LIMITED", "Muitas solicitações. Tente em um minuto.");
    if (action === "register" && request.method === "POST") { checkOrigin(request); return json(await registerClient(await readJson(request)), 201); }
    if (action === "token" && request.method === "POST") {
      const isForm = request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded");
      const body = isForm ? objectInput(await readBody(request, true)) : await readJson(request);
      return json(await exchangeToken(request, body));
    }
    throw new IntegrationError(404, "NOT_FOUND", "Rota OAuth não encontrada.");
  } catch (error) { return errorResponse(error, request); }
}
export const GET = handle;
export const POST = handle;
