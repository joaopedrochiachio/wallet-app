import type { NextRequest } from "next/server.js";
import { verifyServerAuth } from "../../../lib/auth/serverAuth.ts";
import { createApiKey, publicIntegration, userRef } from "../../../lib/integrations/credentials.ts";
import { documentId } from "../../../lib/integrations/contracts.ts";
import { checkOrigin, errorResponse, json, readJson } from "../../../lib/integrations/http.ts";
import { checkRateLimit } from "../../../lib/utils/rateLimiter.ts";

export const runtime = "nodejs";
async function handle(request: NextRequest) {
  try {
    checkOrigin(request);
    const auth = await verifyServerAuth(request);
    if ("errorResponse" in auth) return auth.errorResponse;
    const uid = auth.user.uid;
    if (!checkRateLimit(`integration-management:${uid}`, 30).allowed) return json({ message: "Aguarde um minuto antes de continuar." }, 429);
    const owner = userRef(uid);
    if (request.method === "GET") {
      const [integrations, audit, notes] = await Promise.all([
        owner.collection("integrations").orderBy("createdAt", "desc").limit(100).get(),
        owner.collection("integration_audit").orderBy("createdAt", "desc").limit(30).get(),
        owner.collection("integration_notes").orderBy("createdAt", "desc").limit(20).get(),
      ]);
      return json({ integrations: integrations.docs.map(d => publicIntegration(d.id, d.data())), audit: audit.docs.map(d => ({ ...d.data(), id: d.id })), notes: notes.docs.map(d => ({ id: d.id, title: d.data().title, content: d.data().content, integrationId: d.data().integrationId, createdAt: d.data().createdAt?.toDate?.().toISOString() ?? d.data().createdAt })) });
    }
    const body = await readJson(request);
    if (request.method === "POST") return json(await createApiKey(uid, body.name, body.scopes, body.expiresInDays), 201);
    const ref = owner.collection("integrations").doc(documentId(body.id));
    await ref.update({ revokedAt: new Date().toISOString(), tokenHash: null, refreshHash: null });
    return json({ revoked: true });
  } catch (error) { return errorResponse(error, request); }
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
