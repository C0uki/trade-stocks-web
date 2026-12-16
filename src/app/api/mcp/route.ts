import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { corsJson, MCP_PATH, originOf, preflight, withCors } from "@/lib/mcp/http";
import { createMcpServer } from "@/lib/mcp/server";
import { authenticateBearer } from "@/lib/mcp/tokens";

/**
 * MCP サーバー（Streamable HTTP）。セッションを持たず、リクエストごとにサーバーを作って JSON で返す。
 * 認証は OAuth のアクセストークンか、設定画面で発行した個人用トークン（Authorization: Bearer）
 */
async function handle(req: Request): Promise<Response> {
  const origin = originOf(req);
  const who = await authenticateBearer(req.headers.get("authorization"));
  if (!who) {
    return corsJson({ error: "invalid_token", error_description: "ログインが必要です（OAuth か個人用トークン）" }, 401, {
      "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${MCP_PATH}"`,
    });
  }
  const server = createMcpServer(who.userId, origin);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return withCors(await transport.handleRequest(req));
  } finally {
    // JSON 応答は handleRequest の中で組み立て終わっている
    await server.close().catch(() => {});
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
export const OPTIONS = preflight;
