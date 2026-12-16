import { corsJson, originOf, preflight, protectedResourceMetadata } from "@/lib/mcp/http";

// RFC 9728。/.well-known/oauth-protected-resource と /.well-known/oauth-protected-resource/api/mcp の両方で返す
export function GET(req: Request) {
  return corsJson(protectedResourceMetadata(originOf(req)));
}

export const OPTIONS = preflight;
