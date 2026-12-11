import { authenticateIntegration } from "../../../../lib/integrations/credentials.ts";
import { IntegrationError, type WritableResource } from "../../../../lib/integrations/contracts.ts";
import { checkOrigin, errorResponse, json, readJson } from "../../../../lib/integrations/http.ts";
import { getContext, getMetrics, listResource, mutateResource, readResource } from "../../../../lib/integrations/wallet.ts";

export const runtime = "nodejs";
async function handle(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  try {
    checkOrigin(request);
    const identity = await authenticateIntegration(request);
    const { path = [] } = await context.params;
    const [resource, id] = path;
    if (path.length > 2) throw new IntegrationError(404, "NOT_FOUND", "Rota não encontrada.");
    if (request.method === "GET") {
      const params = Object.fromEntries(new URL(request.url).searchParams);
      if (resource === "context" && !id) return json(await getContext(identity));
      if (resource === "metrics" && !id) return json(await getMetrics(identity, params.month));
      if (id) return json(await readResource(identity, resource, id));
      return json(await listResource(identity, resource, params));
    }
    if (!["transactions", "goals", "recurring", "logs"].includes(resource)) throw new IntegrationError(404, "NOT_FOUND", "Recurso não encontrado.");
    const action = request.method === "POST" && !id ? "create" : request.method === "PATCH" && id ? "update" : request.method === "DELETE" && id ? "delete" : null;
    if (!action) throw new IntegrationError(405, "METHOD_NOT_ALLOWED", "Método não permitido neste caminho.");
    const body = action === "delete" ? {} : await readJson(request);
    return json(await mutateResource(identity, resource as WritableResource, action, body, { id, idempotencyKey: request.headers.get("idempotency-key") ?? undefined }), action === "create" ? 201 : 200);
  } catch (error) { return errorResponse(error, request); }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
