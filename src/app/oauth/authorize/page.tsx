import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ja } from "@/lib/i18n/ja";
import { parseAuthorizeRequest } from "@/lib/mcp/authorize";

/** OAuth の許可画面。AI クライアントがブラウザで開く */
export default async function AuthorizePage({ searchParams }: PageProps<"/oauth/authorize">) {
  const raw = await searchParams;
  const get = (k: string) => {
    const v = raw[k];
    return typeof v === "string" ? v : null;
  };
  const parsed = await parseAuthorizeRequest(get);
  if ("fatal" in parsed) {
    return (
      <div className="panel mx-auto max-w-md p-6">
        <h1 className="text-xl font-bold">{ja.oauth.invalid}</h1>
        <p className="mt-2 text-sm text-muted">{parsed.fatal}</p>
      </div>
    );
  }
  if ("redirect" in parsed) redirect(parsed.redirect);

  const session = await auth();
  if (!session?.user?.id) {
    const qs = new URLSearchParams(Object.entries(raw).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${qs}`)}`);
  }
  const r = parsed.ok;
  const host = (() => {
    try {
      const u = new URL(r.redirectUri);
      return u.host || u.protocol;
    } catch {
      return r.redirectUri;
    }
  })();
  const o = ja.oauth;
  return (
    <div className="panel mx-auto max-w-md p-6">
      <h1 className="text-xl font-bold">{o.title}</h1>
      <p className="mt-3 text-sm">{o.lead(r.clientName)}</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
        {o.can.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">{o.cannot}</p>
      <p className="mt-3 text-xs text-muted">{o.redirect(host)}</p>
      {/* 結果はリダイレクトで返すので、サーバーアクションではなく普通のフォームで送る */}
      <form method="post" action="/api/oauth/authorize" className="mt-5 flex gap-3">
        <input type="hidden" name="client_id" value={r.clientId} />
        <input type="hidden" name="redirect_uri" value={r.redirectUri} />
        <input type="hidden" name="code_challenge" value={r.codeChallenge} />
        <input type="hidden" name="code_challenge_method" value="S256" />
        <input type="hidden" name="response_type" value="code" />
        {r.state != null && <input type="hidden" name="state" value={r.state} />}
        <button name="decision" value="allow" className="btn btn-primary" data-testid="oauth-allow">
          {o.allow}
        </button>
        <button name="decision" value="deny" className="btn">
          {o.deny}
        </button>
      </form>
    </div>
  );
}
