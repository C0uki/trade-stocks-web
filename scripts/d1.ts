/**
 * 取り込み・生成スクリプトを D1 に繋ぐ。ふつうはローカル（`next dev` と同じ .wrangler/state）、`--remote` を付けると本番。
 * src/lib/db は Workers の binding から DB を開くので、同じ場所に wrangler の binding を置く。
 */
import { getPlatformProxy } from "wrangler";

export const remote = process.argv.includes("--remote");

const proxy = await getPlatformProxy({
  configPath: remote ? "wrangler.remote.jsonc" : "wrangler.jsonc",
  remoteBindings: remote,
});
(globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = proxy;
console.log(remote ? "接続先: 本番の D1" : "接続先: ローカルの D1");
