import "server-only";
import { getClient } from "./tokens";

export type AuthorizeRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
};

/** リダイレクト先に結果（code か error）を付けた URL */
export function redirectWith(redirectUri: string, params: Record<string, string | null>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  return u.toString();
}

/**
 * 認可リクエストを確かめる。
 * client_id と redirect_uri が正しくなければ、リダイレクトせずに画面でエラーにする（fatal）。
 * それ以外の誤りは、OAuth の決まりどおり redirect_uri にエラーを返す（redirect）
 */
export async function parseAuthorizeRequest(
  get: (k: string) => string | null,
): Promise<{ ok: AuthorizeRequest } | { fatal: string } | { redirect: string }> {
  const clientId = get("client_id") ?? "";
  const redirectUri = get("redirect_uri") ?? "";
  const client = clientId ? await getClient(clientId) : null;
  if (!client) return { fatal: "client_id が登録されていません" };
  if (!client.redirectUris.includes(redirectUri)) return { fatal: "redirect_uri が登録と違います" };
  const state = get("state");
  const fail = (error: string, description: string) => ({
    redirect: redirectWith(redirectUri, { error, error_description: description, state }),
  });
  if (get("response_type") !== "code") return fail("unsupported_response_type", "response_type は code だけです");
  const codeChallenge = get("code_challenge");
  if (!codeChallenge || get("code_challenge_method") !== "S256") {
    return fail("invalid_request", "PKCE（code_challenge_method=S256）が必要です");
  }
  return { ok: { clientId, clientName: client.clientName, redirectUri, codeChallenge, state } };
}
