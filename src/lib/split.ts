/**
 * Workers 無料プランは1リクエストの CPU 時間が10ミリ秒までなので、重い処理は小分けにする。
 * 1回で扱う量。CPU 時間を測って足りなければ小さくする
 */
export const MARKET_PAGE = 20; // 銘柄一覧：1回の銘柄数
export const BARS_PAGE = 126; // 銘柄詳細：1回の日足の日数
export const BENCH_PAGE = 4; // 終了処理：1回の銘柄数

export const MARKET_ORDER = ["JP", "US", "EU", "CRYPTO"];
