import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** 現在時刻（ミリ秒）。timestamp_ms の列の既定値 */
const nowMs = sql`(unixepoch() * 1000)`;

/* ───────────── 認証（Auth.js の Drizzle アダプタ形式） ───────────── */

export const users = sqliteTable("users", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: integer("emailVerified", { mode: "timestamp_ms" }),
  image: text("image"),
  /** ランキングに表示する名前 */
  nickname: text("nickname"),
  /** 招待コードで認められた身内。実データで遊べる */
  isInsider: integer("is_insider", { mode: "boolean" }).notNull().default(false),
});

/** 身内を招待するコード。使えるのは1回だけ */
export const inviteCodes = sqliteTable("invite_codes", {
  code: text("code").primaryKey(),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(nowMs),
  usedBy: text("used_by").references(() => users.id, { onDelete: "set null" }),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
});

export const accounts = sqliteTable(
  "accounts",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = sqliteTable("sessions", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: integer("expires", { mode: "timestamp_ms" }).notNull(),
});

export const verificationTokens = sqliteTable(
  "verificationTokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: integer("expires", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

/* ───────────── 市場データ（取込スクリプトが書き込む） ───────────── */

/** real＝実データ（身内のみ）、synthetic＝数式モデルで生成した架空のデータ（誰でも） */
export const DATASETS = ["real", "synthetic"] as const;
export type Dataset = (typeof DATASETS)[number];

export const instruments = sqliteTable("instruments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  dataset: text("dataset", { enum: DATASETS }).notNull().default("real"),
  /** 表示用のティッカー（例: 7203, AAPL, SAP, BTC） */
  symbol: text("symbol").notNull(),
  /** データ源でのシンボル（例: 7203.T, SAP.DE, BTC-USD） */
  providerSymbol: text("provider_symbol").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["stock", "etf", "crypto", "future"] }).notNull(),
  market: text("market", { enum: ["JP", "US", "EU", "CRYPTO"] }).notNull(),
  currency: text("currency", { enum: ["JPY", "USD", "EUR"] }).notNull(),
  sector: text("sector"),
  /** 取込済みの最初と最後の日付（シナリオの除外判定に使う） */
  firstDate: text("first_date"),
  lastDate: text("last_date"),
});

/** 指数の構成銘柄だった期間。当面は現在の構成のみ（toDate=null）を入れる */
export const indexMemberships = sqliteTable(
  "index_memberships",
  {
    instrumentId: integer("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "cascade" }),
    indexCode: text("index_code").notNull(),
    fromDate: text("from_date"),
    toDate: text("to_date"),
  },
  (t) => [primaryKey({ columns: [t.instrumentId, t.indexCode] })],
);

/**
 * 日足（現地通貨・分割補正済み）。行数が数百万になるので、容量を抑えるため値は単精度（有効桁約7桁）で持つ。
 * 読み出しは常に「銘柄 ID ＋日付の範囲」なので、主キー以外の索引は付けない
 */
export const dailyBars = sqliteTable(
  "daily_bars",
  {
    instrumentId: integer("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    open: real("open").notNull(),
    high: real("high").notNull(),
    low: real("low").notNull(),
    close: real("close").notNull(),
    volume: real("volume").notNull(),
  },
  (t) => [primaryKey({ columns: [t.instrumentId, t.date] })],
);

/** 1通貨単位あたりの円 */
export const fxRates = sqliteTable(
  "fx_rates",
  {
    dataset: text("dataset", { enum: DATASETS }).notNull().default("real"),
    currency: text("currency").notNull(),
    date: text("date").notNull(),
    jpyPerUnit: real("jpy_per_unit").notNull(),
  },
  (t) => [primaryKey({ columns: [t.dataset, t.currency, t.date] })],
);

/** 配当（1株あたり・現地通貨・分割補正済み） */
export const dividends = sqliteTable(
  "dividends",
  {
    instrumentId: integer("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "cascade" }),
    exDate: text("ex_date").notNull(),
    amount: real("amount").notNull(),
  },
  (t) => [primaryKey({ columns: [t.instrumentId, t.exDate] })],
);

export const splits = sqliteTable(
  "splits",
  {
    instrumentId: integer("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    numerator: real("numerator").notNull(),
    denominator: real("denominator").notNull(),
  },
  (t) => [primaryKey({ columns: [t.instrumentId, t.date] })],
);

/** 決算データ。reportDate（発表日）より前には見せない */
export const fundamentals = sqliteTable(
  "fundamentals",
  {
    instrumentId: integer("instrument_id")
      .notNull()
      .references(() => instruments.id, { onDelete: "cascade" }),
    reportDate: text("report_date").notNull(),
    epsTtm: real("eps_ttm"),
    bps: real("bps"),
  },
  (t) => [primaryKey({ columns: [t.instrumentId, t.reportDate] })],
);

/* ───────────── ゲーム ───────────── */

export const scenarios = sqliteTable(
  "scenarios",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode", { enum: ["ranked", "practice"] }).notNull(),
    dataset: text("dataset", { enum: DATASETS }).notNull().default("real"),
    /** 練習モードで実価格・実日付を表示するか */
    showReal: integer("show_real", { mode: "boolean" }).notNull().default(false),
    /** カレンダー0日目（開始日）の実日付。ランク戦では終了までクライアントに出さない */
    startDate: text("start_date").notNull(),
    currentDay: integer("current_day").notNull().default(0),
    status: text("status", { enum: ["active", "finished", "abandoned"] }).notNull().default("active"),
    cash: real("cash").notNull(),
    /** 株等（現物・信用）の譲渡損益の税 */
    taxRealized: real("tax_realized").notNull().default(0),
    taxPaid: real("tax_paid").notNull().default(0),
    /** 先物の損益の税（株等とは通算しない） */
    futuresTaxRealized: real("futures_tax_realized").notNull().default(0),
    futuresTaxPaid: real("futures_tax_paid").notNull().default(0),
    /** 追証が出ている（前日の終値で証拠金が足りなかった） */
    marginCall: integer("margin_call", { mode: "boolean" }).notNull().default(false),
    /** 次の営業日の始値で信用・先物をすべて強制決済する */
    forceClose: integer("force_close", { mode: "boolean" }).notNull().default(false),
    finalValue: real("final_value"),
    benchmarkValue: real("benchmark_value"),
    score: real("score"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(nowMs),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    index("scenarios_user_idx").on(t.userId),
    index("scenarios_ranking_idx").on(t.dataset, t.mode, t.status, t.finishedAt),
    // ランク戦はデータごとに同時に1本まで
    uniqueIndex("scenarios_one_active_ranked")
      .on(t.userId, t.dataset)
      .where(sql`mode = 'ranked' and status = 'active'`),
  ],
);

/** 終了処理を何回かに分けて進めるときの途中経過。行がある間は「終了処理中」で、終わったら消す */
export const finishProgress = sqliteTable("finish_progress", {
  scenarioId: text("scenario_id")
    .primaryKey()
    .references(() => scenarios.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["finished", "abandoned"] }).notNull(),
  /** 処理済みの回数。0 はまだ何もしていない */
  step: integer("step").notNull().default(0),
  data: text("data", { mode: "json" }).$type<FinishData>(),
});

export type FinishData = {
  finalValue: number;
  /** ベンチマークに入れる銘柄（先物以外） */
  spotIds: number[];
  bench: { equity: number[]; cash: number; preTax: number; cost: number } | null;
};

/** シナリオに含まれる銘柄と、指数化の基準値（開始日の円換算終値） */
export const scenarioInstruments = sqliteTable(
  "scenario_instruments",
  {
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    instrumentId: integer("instrument_id")
      .notNull()
      .references(() => instruments.id),
    basePriceJpy: real("base_price_jpy").notNull(),
    /** 開始日の為替（1通貨単位あたり円）。外貨建て先物の損益の円換算に使う */
    baseFx: real("base_fx"),
  },
  (t) => [primaryKey({ columns: [t.scenarioId, t.instrumentId] })],
);

export const positions = sqliteTable(
  "positions",
  {
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    instrumentId: integer("instrument_id").notNull(),
    qty: real("qty").notNull(),
    costBasis: real("cost_basis").notNull(),
  },
  (t) => [primaryKey({ columns: [t.scenarioId, t.instrumentId] })],
);

/** 信用・先物の建玉（1銘柄・1区分につき買いか売りのどちらか1つ） */
export const leveragedPositions = sqliteTable(
  "leveraged_positions",
  {
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    account: text("account", { enum: ["margin", "future"] }).notNull(),
    instrumentId: integer("instrument_id").notNull(),
    side: text("side", { enum: ["long", "short"] }).notNull(),
    qty: real("qty").notNull(),
    entryPrice: real("entry_price").notNull(),
    /** 最後に値洗いした価格 */
    mark: real("mark").notNull(),
    /** 建ててから現金に反映した損益の累計（返済時に譲渡損益として確定する） */
    accrued: real("accrued").notNull(),
  },
  (t) => [primaryKey({ columns: [t.scenarioId, t.account, t.instrumentId] })],
);

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    instrumentId: integer("instrument_id").notNull(),
    side: text("side", { enum: ["buy", "sell"] }).notNull(),
    account: text("account", { enum: ["cash", "margin", "future"] }).notNull().default("cash"),
    /** 信用・先物の新規（open）か返済（close）か。現物は side で決まるので null */
    action: text("action", { enum: ["open", "close"] }),
    type: text("type", { enum: ["market", "limit"] }).notNull(),
    limitPrice: real("limit_price"),
    amount: real("amount"),
    fraction: real("fraction"),
    placedDay: integer("placed_day").notNull(),
    status: text("status", { enum: ["open", "filled", "cancelled"] }).notNull().default("open"),
    closedDay: integer("closed_day"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(nowMs),
  },
  (t) => [index("orders_scenario_idx").on(t.scenarioId, t.status)],
);

/** 約定・配当・税・取消・金利・追証の記録 */
export const ledger = sqliteTable(
  "ledger",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
    kind: text("kind", {
      enum: ["trade", "dividend", "tax", "cancel", "interest", "dividend_adj", "margin_call"],
    }).notNull(),
    orderId: text("order_id"),
    instrumentId: integer("instrument_id"),
    account: text("account", { enum: ["cash", "margin", "future"] }),
    action: text("action", { enum: ["open", "close"] }),
    side: text("side"),
    qty: real("qty"),
    price: real("price"),
    gross: real("gross"),
    fees: real("fees"),
    tax: real("tax"),
    realizedPnl: real("realized_pnl"),
    note: text("note"),
  },
  (t) => [index("ledger_scenario_idx").on(t.scenarioId, t.day)],
);

/** 日ごとの資産推移（時価評価） */
export const equityHistory = sqliteTable(
  "equity_history",
  {
    scenarioId: text("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    day: integer("day").notNull(),
    equity: real("equity").notNull(),
    /** ベンチマークの時価評価（終了時にまとめて書き込む） */
    benchmarkEquity: real("benchmark_equity"),
  },
  (t) => [primaryKey({ columns: [t.scenarioId, t.day] })],
);
