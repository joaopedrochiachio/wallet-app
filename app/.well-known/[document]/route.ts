import { INTEGRATION_SCOPES } from "../../../lib/integrations/contracts.ts";
import { errorResponse, integrationOrigin, json } from "../../../lib/integrations/http.ts";

export async function GET(request: Request, context: { params: Promise<{ document: string }> }) {
  try {
    const { document } = await context.params;
    const origin = integrationOrigin(request);
    if (document === "oauth-protected-resource") return json({ resource: `${origin}/api/mcp`, authorization_servers: [origin], scopes_supported: INTEGRATION_SCOPES, bearer_methods_supported: ["header"] });
    if (document === "oauth-authorization-server") return json({ issuer: origin, authorization_endpoint: `${origin}/oauth/authorize`, token_endpoint: `${origin}/api/oauth/token`, registration_endpoint: `${origin}/api/oauth/register`, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], scopes_supported: [...INTEGRATION_SCOPES, "offline_access"], authorization_response_iss_parameter_supported: true });
    return json({ error: "NOT_FOUND" }, 404);
  } catch (error) { return errorResponse(error, request); }
}
