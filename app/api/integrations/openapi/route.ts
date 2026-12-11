import { walletOpenApi } from "../../../../lib/integrations/openapi.ts";
import { errorResponse, integrationOrigin, json } from "../../../../lib/integrations/http.ts";
export async function GET(request: Request) {
  try { return json(walletOpenApi(integrationOrigin(request))); }
  catch (error) { return errorResponse(error, request); }
}
