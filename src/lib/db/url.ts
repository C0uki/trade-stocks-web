/** ローカルの Postgres（開発・E2E）かどうか。それ以外（Neon）は HTTPS のドライバーで繋ぐ */
export function isLocalUrl(url: string): boolean {
  const host = new URL(url).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "";
}
