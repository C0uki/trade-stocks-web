import { createHash, randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { login, uid } from "./helpers";

type ToolResult = { content: { type: string; text: string }[]; isError?: boolean };

async function connect(baseURL: string, token: string) {
  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("/api/mcp", baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  /** ツールを呼んで JSON を返す。isError なら本文をそのまま例外にする */
  const call = async <T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const r = (await client.callTool({ name, arguments: args })) as ToolResult;
    if (r.isError) throw new Error(r.content[0]?.text);
    return JSON.parse(r.content[0].text) as T;
  };
  const callError = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as ToolResult;
    expect(r.isError).toBeTruthy();
    return r.content[0].text;
  };
  return { client, call, callError };
}

async function issueToken(page: Page, name: string): Promise<string> {
  await page.goto("/settings");
  await page.getByTestId("token-name").fill(name);
  await page.getByTestId("token-issue").click();
  const token = (await page.getByTestId("token-value").textContent())?.trim() ?? "";
  expect(token).toMatch(/^tsw_/);
  return token;
}

test("トークンなしの MCP は 401 で、OAuth のメタデータを案内する", async ({ request }) => {
  const res = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect(res.status()).toBe(401);
  const www = res.headers()["www-authenticate"];
  expect(www).toContain("/.well-known/oauth-protected-resource/api/mcp");
  const prm = await (await request.get("/.well-known/oauth-protected-resource/api/mcp")).json();
  expect(prm.resource).toMatch(/\/api\/mcp$/);
  const as = await (await request.get("/.well-known/oauth-authorization-server")).json();
  expect(as.code_challenge_methods_supported).toEqual(["S256"]);
  expect(as.registration_endpoint).toMatch(/\/api\/oauth\/register$/);
});

test("AI が個人用トークンで遊び、画面からは観戦だけできる", async ({ page, browser, baseURL }) => {
  const owner = uid("ai-owner");
  await login(page, owner);
  const token = await issueToken(page, "e2e bot");
  const { client, call, callError } = await connect(baseURL!, token);

  const tools = (await client.listTools()).tools.map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["get_rules", "start_scenario", "place_order", "advance_day", "abandon_scenario", "get_instrument"]),
  );
  const { rules } = await call<{ rules: string }>("get_rules");
  expect(rules).toContain("スコア");

  const started = await call<{ scenarioId: string; board: { day: number; agentName: string; cash: number } }>(
    "start_scenario",
    { agent_name: "E2E-Bot", mode: "ranked" },
  );
  const id = started.scenarioId;
  expect(started.board.day).toBe(0);
  expect(started.board.agentName).toBe("E2E-Bot");
  // AI のランク戦は同時に1本まで
  expect(await callError("start_scenario", { agent_name: "Other", mode: "ranked" })).toContain("進行中");

  const rows = await call<{ id: number; kind: string; tradable: boolean }[]>("list_instruments", { scenario_id: id, page: 0 });
  expect(rows.length).toBeGreaterThan(0);
  const target = rows.find((r) => r.kind !== "future") ?? rows[0];
  const inst = await call<{ bars: unknown[][]; earlier: number | null }>("get_instrument", {
    scenario_id: id,
    instrument_id: target.id,
  });
  expect(inst.bars.length).toBeGreaterThan(10);
  // 日足は開始日（0日目）までで、未来は見えない
  expect(Math.max(...inst.bars.map((b) => b[0] as number))).toBe(0);

  await call("place_order", { scenario_id: id, instrument_id: target.id, side: "buy", amount: 1_000_000 });
  let traded = false;
  for (let i = 0; i < 3; i++) {
    const r = await call<{ day: number; events: { kind: string }[] }>("advance_day", { scenario_id: id });
    expect(r.day).toBe(i + 1);
    traded ||= r.events.some((e) => e.kind === "trade");
  }
  expect(traded).toBeTruthy();

  // 画面の API からは AI のシナリオを操作できない
  const adv = await page.request.post(`/api/scenarios/${id}/advance`, { data: { steps: 1 } });
  expect(adv.status()).toBe(403);
  const ord = await page.request.post(`/api/scenarios/${id}/orders`, {
    data: { instrumentId: target.id, side: "buy", type: "market", amount: 1000 },
  });
  expect(ord.status()).toBe(403);

  // 別の人が観戦できる（操作ボタンはない）
  const ctx = await browser.newContext();
  const viewer = await ctx.newPage();
  await login(viewer, uid("viewer"));
  await viewer.goto("/ranking?dataset=ai");
  await expect(viewer.getByTestId("ai-watch").getByRole("link", { name: new RegExp(`${owner} / E2E-Bot`) })).toBeVisible();
  await viewer.goto(`/play/${id}`);
  await expect(viewer.getByTestId("ai-note")).toContainText("E2E-Bot");
  await expect(viewer.getByTestId("day")).toContainText("3 / ");
  await expect(viewer.getByTestId("next1")).toHaveCount(0);
  // 観戦者の MCP からは他人の AI シナリオは読めない
  const viewerToken = await issueToken(viewer, "viewer bot");
  const v = await connect(baseURL!, viewerToken);
  expect(await v.callError("get_scenario", { scenario_id: id })).toContain("見つかりません");
  await v.client.close();
  await ctx.close();

  // 放棄すると成績がサーバーで計算される（開発サーバーではその場で終わる）
  await call("abandon_scenario", { scenario_id: id });
  type Board = { status: string; finishing: boolean; result: { score: number } | null };
  let board: Board | null = null;
  for (let i = 0; i < 30; i++) {
    const b = await call<Board>("get_scenario", { scenario_id: id });
    board = b;
    if (b.status !== "active") break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  expect(board?.status).toBe("abandoned");
  expect(board?.result?.score).toBeLessThanOrEqual(-20);
  await client.close();
});

test("OAuth（動的登録・PKCE・リフレッシュ）でつなげる", async ({ page, baseURL }) => {
  await login(page, uid("oauth"));
  const redirectUri = "http://localhost:9/callback";
  const reg = await page.request.post("/api/oauth/register", {
    data: { client_name: "E2E Client", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" },
  });
  expect(reg.status()).toBe(201);
  const { client_id } = await reg.json();

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
  });
  // リダイレクト先には行かずに URL だけ受け取る
  let landed = "";
  await page.route("http://localhost:9/**", (route) => {
    landed = route.request().url();
    return route.fulfill({ status: 200, body: "ok" });
  });
  await page.goto(`/oauth/authorize?${q}`);
  await expect(page.getByText("E2E Client")).toBeVisible();
  await page.getByTestId("oauth-allow").click();
  await expect.poll(() => landed).not.toBe("");
  const back = new URL(landed);
  expect(back.searchParams.get("state")).toBe("xyz");
  const code = back.searchParams.get("code")!;

  const tokenUrl = "/api/oauth/token";
  const bad = await page.request.post(tokenUrl, {
    form: { grant_type: "authorization_code", code, client_id, redirect_uri: redirectUri, code_verifier: "wrong" },
  });
  expect(bad.status()).toBe(400);
  // 間違った verifier で使われたコードは、もう使えない
  const again = await page.request.post(tokenUrl, {
    form: { grant_type: "authorization_code", code, client_id, redirect_uri: redirectUri, code_verifier: verifier },
  });
  expect(again.status()).toBe(400);

  // やり直し
  landed = "";
  await page.goto(`/oauth/authorize?${q}`);
  await page.getByTestId("oauth-allow").click();
  await expect.poll(() => landed).not.toBe("");
  const code2 = new URL(landed).searchParams.get("code")!;
  const tok = await page.request.post(tokenUrl, {
    form: { grant_type: "authorization_code", code: code2, client_id, redirect_uri: redirectUri, code_verifier: verifier },
  });
  expect(tok.ok()).toBeTruthy();
  const t1 = await tok.json();
  expect(t1.token_type).toBe("Bearer");

  const c1 = await connect(baseURL!, t1.access_token);
  expect((await c1.client.listTools()).tools.length).toBeGreaterThan(5);
  await c1.client.close();

  const ref = await page.request.post(tokenUrl, { form: { grant_type: "refresh_token", refresh_token: t1.refresh_token, client_id } });
  expect(ref.ok()).toBeTruthy();
  const t2 = await ref.json();
  // 古いリフレッシュトークンとアクセストークンは使えなくなる
  const reuse = await page.request.post(tokenUrl, { form: { grant_type: "refresh_token", refresh_token: t1.refresh_token } });
  expect(reuse.status()).toBe(400);
  const old = await page.request.post("/api/mcp", {
    headers: { Authorization: `Bearer ${t1.access_token}` },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  expect(old.status()).toBe(401);
  const c2 = await connect(baseURL!, t2.access_token);
  await c2.client.listTools();
  await c2.client.close();

  // 設定画面に接続が出て、無効にできる
  await page.goto("/settings");
  await expect(page.getByText("E2E Client")).toBeVisible();
});
