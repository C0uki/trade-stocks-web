import { auth } from "@/auth";
import { originOf } from "@/lib/mcp/http";
import { parseAuthorizeRequest, redirectWith } from "@/lib/mcp/authorize";
import { createAuthorizationCode } from "@/lib/mcp/tokens";

const found = (location: string) => new Response(null, { status: 302, headers: { Location: location } });

/** 許可画面のフォームの送り先。許可なら認可コードを作って AI クライアントに戻す */
export async function POST(req: Request) {
  // 他のサイトから勝手に送らせない（ログイン中のクッキーで許可されてしまうのを防ぐ）
  const origin = req.headers.get("origin");
  if (!origin || origin !== originOf(req)) return new Response("Forbidden", { status: 403 });
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return new Response("ログインしてください", { status: 401 });

  const form = await req.formData();
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : null;
  };
  const parsed = await parseAuthorizeRequest(get);
  if ("fatal" in parsed) return new Response(parsed.fatal, { status: 400 });
  if ("redirect" in parsed) return found(parsed.redirect);
  const r = parsed.ok;
  const iss = originOf(req);
  if (get("decision") !== "allow") {
    return found(redirectWith(r.redirectUri, { error: "access_denied", state: r.state, iss }));
  }
  const code = await createAuthorizationCode({
    clientId: r.clientId,
    userId,
    redirectUri: r.redirectUri,
    codeChallenge: r.codeChallenge,
  });
  return found(redirectWith(r.redirectUri, { code, state: r.state, iss }));
}
