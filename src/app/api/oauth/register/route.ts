import { corsJson, preflight } from "@/lib/mcp/http";
import { OAuthError, registerClient } from "@/lib/mcp/tokens";

// 動的クライアント登録（RFC 7591）。Claude などの AI クライアントが最初に呼ぶ
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return corsJson({ error: "invalid_client_metadata", error_description: "JSON を送ってください" }, 400);
  }
  try {
    return corsJson(await registerClient(body), 201);
  } catch (e) {
    if (e instanceof OAuthError) return corsJson({ error: e.code, error_description: e.message }, 400);
    console.error(e);
    return corsJson({ error: "server_error" }, 500);
  }
}

export const OPTIONS = preflight;
