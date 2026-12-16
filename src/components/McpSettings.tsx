"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { ja } from "@/lib/i18n/ja";

type Connections = {
  personal: { id: string; name: string; expiresAt: string | null; expired: boolean; lastUsedAt: string | null }[];
  oauth: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[];
};

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" }) : null);

/** 設定画面の「AI の接続（MCP）」：URL、個人用トークンの発行・一覧・無効化、OAuth の接続の一覧・無効化 */
export function McpSettings({ mcpUrl }: { mcpUrl: string }) {
  const t = ja.mcp;
  const [list, setList] = useState<Connections | null>(null);
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("90");
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Connections>("/api/mcp-tokens")
      .then(setList)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const revoke = async (id: string) => {
    if (!confirm(t.revokeConfirm)) return;
    try {
      await api(`/api/mcp-tokens/${id}`, { method: "DELETE" });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="mt-2 space-y-4 text-sm">
      <p className="text-muted">{t.lead}</p>
      <div>
        <div className="text-muted">{t.url}</div>
        <code className="mt-1 block break-all rounded bg-panel-2 px-2 py-1" data-testid="mcp-url">
          {mcpUrl}
        </code>
        <p className="mt-1 text-xs text-muted">{t.oauthNote}</p>
        <p className="mt-1 text-xs text-muted">{t.tokenNote}</p>
      </div>

      <div>
        <h3 className="font-semibold">{t.tokens}</h3>
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const r = await api<{ token: string }>("/api/mcp-tokens", { body: { name, expiry } });
              setIssued(r.token);
              setName("");
              load();
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <label className="text-muted">
            {t.tokenName}
            <input
              className="input mt-1"
              maxLength={40}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="token-name"
            />
          </label>
          <label className="text-muted">
            {t.expiry}
            <select className="input mt-1" value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              {Object.entries(t.expiryOptions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-primary" data-testid="token-issue">
            {t.issue}
          </button>
        </form>
        {issued && (
          <div className="mt-2 rounded border border-line p-2">
            <p className="text-up">{t.issued}</p>
            <code className="mt-1 block break-all" data-testid="token-value">
              {issued}
            </code>
          </div>
        )}
        <ul className="mt-2 space-y-1">
          {list?.personal.length === 0 && <li className="text-muted">{t.none}</li>}
          {list?.personal.map((p) => (
            <li key={p.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className={p.expired ? "text-muted line-through" : "font-medium"}>{p.name}</span>
              <span className="text-xs text-muted">
                {t.expires(fmt(p.expiresAt))} · {t.lastUsed(fmt(p.lastUsedAt))}
              </span>
              <button className="text-down hover:underline" onClick={() => revoke(p.id)}>
                {t.revoke}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="font-semibold">{t.connections}</h3>
        <ul className="mt-2 space-y-1">
          {list?.oauth.length === 0 && <li className="text-muted">{t.none}</li>}
          {list?.oauth.map((o) => (
            <li key={o.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">{o.name}</span>
              <span className="text-xs text-muted">{t.lastUsed(fmt(o.lastUsedAt))}</span>
              <button className="text-down hover:underline" onClick={() => revoke(o.id)}>
                {t.revoke}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {error && <p className="text-down">{error}</p>}
    </div>
  );
}
