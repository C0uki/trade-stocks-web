import { authorizationServerMetadata, corsJson, originOf, preflight } from "@/lib/mcp/http";

// RFC 8414
export function GET(req: Request) {
  return corsJson(authorizationServerMetadata(originOf(req)));
}

export const OPTIONS = preflight;
