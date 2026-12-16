import { corsJson, preflight } from "@/lib/mcp/http";
import { exchangeCode, OAuthError, refreshTokens } from "@/lib/mcp/tokens";

// トークンエンドポイント。公開クライアントなので、本人確認は PKCE（とリフレッシュトークン）で行う
export async function POST(req: Request) {
  let p: URLSearchParams;
  try {
    const type = req.headers.get("content-type") ?? "";
    p = type.includes("application/json")
      ? new URLSearchParams(Object.entries((await req.json()) as Record<string, string>))
      : new URLSearchParams(await req.text());
  } catch {
    return corsJson({ error: "invalid_request" }, 400);
  }
  const need = (k: string) => {
    const v = p.get(k);
    if (!v) throw new OAuthError("invalid_request", `${k} がありません`);
    return v;
  };
  try {
    const grant = p.get("grant_type");
    if (grant === "authorization_code") {
      return corsJson(
        await exchangeCode({
          code: need("code"),
          clientId: need("client_id"),
          redirectUri: need("redirect_uri"),
          codeVerifier: need("code_verifier"),
        }),
      );
    }
    if (grant === "refresh_token") {
      return corsJson(await refreshTokens({ refreshToken: need("refresh_token"), clientId: p.get("client_id") }));
    }
    throw new OAuthError("unsupported_grant_type", "grant_type は authorization_code か refresh_token です");
  } catch (e) {
    if (e instanceof OAuthError) {
      return corsJson({ error: e.code, error_description: e.message }, e.code === "invalid_client" ? 401 : 400);
    }
    console.error(e);
    return corsJson({ error: "server_error" }, 500);
  }
}

export const OPTIONS = preflight;
