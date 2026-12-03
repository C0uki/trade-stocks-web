import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// ponytail: 増分キャッシュなし。画面はすべてリクエスト時にセッションを読む（cacheComponents なし）。
export default defineCloudflareConfig();
