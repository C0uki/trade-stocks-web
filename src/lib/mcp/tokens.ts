import "server-only";
import { and, desc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { GameError } from "@/lib/game/errors";

/** 個人用トークンの有効期限の選択肢（日）。null は無期限 */
export const PERSONAL_EXPIRY_DAYS = { "30": 30, "90": 90, "365": 365, never: null } as const;
export type PersonalExpiry = keyof typeof PERSONAL_EXPIRY_DAYS;

/** OAuth のアクセストークンとリフレッシュトークンの寿命 */
export const ACCESS_TTL_SEC = 3600;
const REFRESH_TTL_SEC = 30 * 24 * 3600;
/** 1人が持てる個人用トークンの数 */
const MAX_PERSONAL_TOKENS = 10;

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 推測できないランダムな値（256 ビット） */
export function randomSecret(prefix: string): string {
  return prefix + base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(value: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** PKCE（S256）：code_verifier の SHA-256 を base64url にしたもの */
export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

const addSec = (sec: number) => new Date(Date.now() + sec * 1000);

/* ───────────── 個人用トークン ───────────── */

export async function issuePersonalToken(userId: string, name: string, expiry: PersonalExpiry): Promise<string> {
  const label = name.trim().slice(0, 40);
  if (!label) throw new GameError(400, "名前を入れてください");
  const mine = await db
    .select({ id: schema.apiTokens.id })
    .from(schema.apiTokens)
    .where(and(eq(schema.apiTokens.userId, userId), eq(schema.apiTokens.kind, "personal")));
  if (mine.length >= MAX_PERSONAL_TOKENS) {
    throw new GameError(409, `個人用トークンは ${MAX_PERSONAL_TOKENS} 個までです。使わないものを無効にしてください`);
  }
  const token = randomSecret("tsw_");
  const days = PERSONAL_EXPIRY_DAYS[expiry];
  await db.insert(schema.apiTokens).values({
    userId,
    kind: "personal",
    tokenHash: await sha256Hex(token),
    name: label,
    expiresAt: days == null ? null : addSec(days * 24 * 3600),
  });
  return token;
}

/** 設定画面に出す一覧：個人用トークンと、OAuth の接続（リフレッシュトークン1本＝接続1つ） */
export async function listConnections(userId: string) {
  const rows = await db
    .select()
    .from(schema.apiTokens)
    .where(
      and(
        eq(schema.apiTokens.userId, userId),
        inArray(schema.apiTokens.kind, ["personal", "oauth_access", "oauth_refresh"]),
      ),
    )
    .orderBy(desc(schema.apiTokens.createdAt));
  const lastUsedByGrant = new Map<string, Date>();
  for (const r of rows) {
    if (r.kind === "oauth_access" && r.grantId && r.lastUsedAt) {
      const cur = lastUsedByGrant.get(r.grantId);
      if (!cur || cur < r.lastUsedAt) lastUsedByGrant.set(r.grantId, r.lastUsedAt);
    }
  }
  const now = new Date();
  return {
    personal: rows
      .filter((r) => r.kind === "personal")
      .map((r) => ({
        id: r.id,
        name: r.name,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        expired: !!r.expiresAt && r.expiresAt < now,
        lastUsedAt: r.lastUsedAt,
      })),
    oauth: rows
      .filter((r) => r.kind === "oauth_refresh" && (!r.expiresAt || r.expiresAt > now))
      .map((r) => ({
        id: r.id,
        name: r.name,
        createdAt: r.createdAt,
        lastUsedAt: (r.grantId && lastUsedByGrant.get(r.grantId)) ?? r.lastUsedAt,
      })),
  };
}

/** 個人用トークン、または OAuth の接続（同じ grant のトークンすべて）を無効にする */
export async function revokeConnection(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(schema.apiTokens)
    .where(and(eq(schema.apiTokens.id, id), eq(schema.apiTokens.userId, userId)));
  if (!row) throw new GameError(404, "見つかりません");
  await db
    .delete(schema.apiTokens)
    .where(
      row.grantId
        ? and(eq(schema.apiTokens.userId, userId), eq(schema.apiTokens.grantId, row.grantId))
        : eq(schema.apiTokens.id, row.id),
    );
}

/* ───────────── MCP のリクエストの認証 ───────────── */

/** 最後に使った日時は、これより古いときだけ書き直す */
const LAST_USED_RESOLUTION_MS = 5 * 60_000;

/** Bearer トークンからユーザーを引く。使えないトークンなら null */
export async function authenticateBearer(header: string | null): Promise<{ userId: string } | null> {
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  if (!m) return null;
  const [row] = await db
    .select()
    .from(schema.apiTokens)
    .where(
      and(
        eq(schema.apiTokens.tokenHash, await sha256Hex(m[1])),
        inArray(schema.apiTokens.kind, ["personal", "oauth_access"]),
        or(isNull(schema.apiTokens.expiresAt), gt(schema.apiTokens.expiresAt, new Date())),
      ),
    );
  if (!row) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
    await db.update(schema.apiTokens).set({ lastUsedAt: new Date() }).where(eq(schema.apiTokens.id, row.id));
  }
  return { userId: row.userId };
}

/* ───────────── OAuth ───────────── */

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
};

/** アクセストークンとリフレッシュトークンの組を発行する */
async function issuePair(userId: string, clientId: string, clientName: string, grantId: string): Promise<TokenResponse> {
  const access = randomSecret("tswa_");
  const refresh = randomSecret("tswr_");
  await db.insert(schema.apiTokens).values([
    {
      userId,
      kind: "oauth_access",
      tokenHash: await sha256Hex(access),
      name: clientName,
      clientId,
      grantId,
      expiresAt: addSec(ACCESS_TTL_SEC),
    },
    {
      userId,
      kind: "oauth_refresh",
      tokenHash: await sha256Hex(refresh),
      name: clientName,
      clientId,
      grantId,
      expiresAt: addSec(REFRESH_TTL_SEC),
    },
  ]);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_SEC, refresh_token: refresh };
}

/** 期限切れのコードとトークンを消す（トークンの発行のついでに） */
async function sweepExpired() {
  const now = new Date();
  await db.delete(schema.oauthCodes).where(lt(schema.oauthCodes.expiresAt, now));
  await db
    .delete(schema.apiTokens)
    .where(and(inArray(schema.apiTokens.kind, ["oauth_access", "oauth_refresh"]), lt(schema.apiTokens.expiresAt, now)));
}

export class OAuthError extends Error {
  constructor(
    readonly code: "invalid_request" | "invalid_grant" | "invalid_client" | "unsupported_grant_type" | "invalid_client_metadata" | "invalid_redirect_uri",
    message: string,
  ) {
    super(message);
  }
}

/** 認可コードを作る（許可画面で「許可する」を押したとき） */
export async function createAuthorizationCode(input: {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
}): Promise<string> {
  const code = randomSecret("tswc_");
  await db.insert(schema.oauthCodes).values({
    codeHash: await sha256Hex(code),
    clientId: input.clientId,
    userId: input.userId,
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    expiresAt: addSec(300),
  });
  return code;
}

/** grant_type=authorization_code */
export async function exchangeCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<TokenResponse> {
  await sweepExpired();
  // 1回だけ使える：先に消して、消せた行だけを使う
  const [c] = await db
    .delete(schema.oauthCodes)
    .where(eq(schema.oauthCodes.codeHash, await sha256Hex(input.code)))
    .returning();
  if (!c || c.expiresAt < new Date()) throw new OAuthError("invalid_grant", "認可コードが無効か、期限切れです");
  if (c.clientId !== input.clientId) throw new OAuthError("invalid_grant", "client_id が違います");
  if (c.redirectUri !== input.redirectUri) throw new OAuthError("invalid_grant", "redirect_uri が違います");
  if ((await pkceChallenge(input.codeVerifier)) !== c.codeChallenge) {
    throw new OAuthError("invalid_grant", "code_verifier が違います");
  }
  const client = await getClient(c.clientId);
  if (!client) throw new OAuthError("invalid_client", "クライアントが見つかりません");
  return issuePair(c.userId, c.clientId, client.clientName, crypto.randomUUID());
}

/** grant_type=refresh_token：リフレッシュトークンは使うたびに作り直す */
export async function refreshTokens(input: { refreshToken: string; clientId: string | null }): Promise<TokenResponse> {
  await sweepExpired();
  const [old] = await db
    .delete(schema.apiTokens)
    .where(
      and(
        eq(schema.apiTokens.tokenHash, await sha256Hex(input.refreshToken)),
        eq(schema.apiTokens.kind, "oauth_refresh"),
      ),
    )
    .returning();
  if (!old || !old.grantId || !old.clientId || (old.expiresAt && old.expiresAt < new Date())) {
    throw new OAuthError("invalid_grant", "リフレッシュトークンが無効か、期限切れです");
  }
  if (input.clientId && input.clientId !== old.clientId) throw new OAuthError("invalid_grant", "client_id が違います");
  // 古いアクセストークンも無効にする
  await db
    .delete(schema.apiTokens)
    .where(and(eq(schema.apiTokens.grantId, old.grantId), eq(schema.apiTokens.kind, "oauth_access")));
  return issuePair(old.userId, old.clientId, old.name, old.grantId);
}

export async function getClient(clientId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return null;
  const [c] = await db.select().from(schema.oauthClients).where(eq(schema.oauthClients.clientId, clientId));
  return c ?? null;
}

/** リダイレクト先に使える URL：https、または手元（localhost）の http。AI アプリ独自のスキームも許す */
export function isAllowedRedirectUri(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  // javascript: や data: などは不可。カスタムスキーム（例：cursor://）は可
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !["javascript:", "data:", "file:", "vbscript:", "blob:"].includes(u.protocol);
}

/** 動的クライアント登録（RFC 7591）。公開クライアントだけ */
export async function registerClient(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every((u) => typeof u === "string")) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris を1〜10個指定してください");
  }
  if (!uris.every((u) => isAllowedRedirectUri(u))) {
    throw new OAuthError("invalid_redirect_uri", "使えない redirect_uri があります");
  }
  const authMethod = b.token_endpoint_auth_method ?? "none";
  if (authMethod !== "none") {
    throw new OAuthError("invalid_client_metadata", "token_endpoint_auth_method は none だけに対応しています");
  }
  const name = typeof b.client_name === "string" && b.client_name.trim() ? b.client_name.trim().slice(0, 60) : "AI";
  const clientId = crypto.randomUUID();
  await db.insert(schema.oauthClients).values({ clientId, clientName: name, redirectUris: uris as string[] });
  return {
    client_id: clientId,
    client_name: name,
    redirect_uris: uris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    client_id_issued_at: Math.floor(Date.now() / 1000),
  };
}
