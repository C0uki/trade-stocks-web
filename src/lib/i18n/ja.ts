/** 画面の文言。英語対応するときはこのファイルと同じ形の en.ts を足して切り替える */

/** 0.005% のような小さな率も桁を落とさずに出す */
const pctText = (r: number) => `${Number((r * 100).toPrecision(2))}%`;
export const ja = {
  app: {
    name: "ヒストリカル・トレード",
    tagline: "いつの相場かは、終わるまで秘密。",
    description: "いつの相場かわからない過去の1年で、日米欧の株と暗号資産を売買して腕を競う投資ゲーム",
  },
  common: { preparing: "準備中…", loading: "読み込み中…", error: "エラーが発生しました" },
  nav: { home: "ホーム", practice: "練習モード", ranking: "ランキング", rules: "ルール", login: "ログイン", logout: "ログアウト", settings: "設定" },
  market: { JP: "日本", US: "米国", EU: "欧州", CRYPTO: "暗号資産" } as Record<string, string>,
  kind: { stock: "株式", etf: "ETF", crypto: "暗号資産", future: "先物" } as Record<string, string>,
  dataset: {
    synthetic: "架空銘柄",
    real: "実データ",
    syntheticLong: "架空銘柄（数式モデルで生成した相場）",
    realLong: "実データ（実在の銘柄・招待された人のみ）",
  } as Record<string, string>,
  fictional: (a: number, b: number) => (a === b ? `架空暦 ${a}年目` : `架空暦 ${a}年目〜${b}年目`),
  home: {
    lead: "日米欧の株と暗号資産。どの年かわからない1年間で、1,000万円を運用します。誰でも遊べるのは数式モデルで生成した架空銘柄の相場、招待された人は実在の約800銘柄でも遊べます。",
    points: [
      "価格は開始日=100の指数で表示。値段の水準から時期は当てられません",
      "注文は翌営業日の始値で約定。手数料・スプレッド・税金もリアルに",
      "全銘柄を均等に買って放置した場合にどれだけ勝てたかでスコアを競います",
    ],
    startRanked: (dataset: string) => `ランク戦を始める（${dataset}）`,
    continueRanked: (dataset: string) => `ランク戦を続ける（${dataset}）`,
    practice: "練習モード（期間を選べる）",
    loginToPlay: "ログインして遊ぶ",
    myScenarios: "あなたのプレイ履歴",
    cols: { mode: "種類", dataset: "データ", status: "状態", period: "期間", day: "進行", score: "スコア" },
    dayN: (k: number) => `${k}日目`,
    noScenarios: "まだプレイしていません",
    seasonTop: "今月のランキング",
    progress: (dataset: string, n: number, req: number) =>
      `${dataset}：今月の完了 ${n} 回（ランキング入りには ${req} 回以上）`,
  },
  scenario: {
    ranked: "ランク戦",
    practice: "練習",
    status: { active: "進行中", finished: "完了", abandoned: "放棄" } as Record<string, string>,
    hiddenPeriod: "期間は終了後に公開",
    open: "開く",
    result: "結果",
  },
  play: {
    finishing: (percent: number) => `成績を計算しています…（${percent}%）`,
    day: (k: number, total: number) => `${k} / ${total} 日目`,
    next1: "1日進む",
    next5: "1週間進む",
    abandon: "放棄する",
    abandonConfirm: (mode: "ranked" | "practice", penalty: number) =>
      mode === "ranked"
        ? `放棄すると、スコアは「現時点の成績」と「${penalty}pt」の低い方で確定します。よろしいですか？`
        : "放棄すると、現時点の成績で終了します。よろしいですか？",
    equity: "評価額",
    cash: "現金",
    returnRate: "収益率",
    taxPaid: "納税済み",
    requiredMargin: "必要証拠金",
    marginLevel: "維持率",
    marginCall: (required: string, cash: string) =>
      `追証が出ています。必要証拠金 ${required} に対して現金が ${cash} です。次の営業日の終値までに、現物を売るか建玉を減らして解消しないと、その翌営業日の始値で信用・先物がすべて強制決済されます。新規建てはできません。`,
    forceClose: "証拠金が足りないため、次の営業日の始値で信用・先物の建玉をすべて強制決済します。",
    leveraged: "信用・先物の建玉",
    markets: "銘柄",
    search: "銘柄名・コードで検索",
    all: "すべて",
    holdingsOnly: "保有のみ",
    futures: "先物",
    closed: "休場",
    positions: "保有",
    orders: "注文中",
    history: "取引履歴",
    noPositions: "保有はありません",
    noOrders: "注文はありません",
    noHistory: "まだ取引はありません",
    cancel: "取消",
    chartHint: "価格は開始日の終値を100とした指数（円換算）です",
    chartHintFuture:
      "価格は開始日の終値を100とした指数です。外貨建ての先物は現地通貨の値動きを表し、損益だけをその日の為替で円に換算します",
    finishedBanner: "このシナリオは終了しました",
    toResult: "結果を見る",
    selectInstrument: "左の一覧から銘柄を選んでください",
    chart: { sma25: "25日移動平均", sma75: "75日移動平均", rsi: "中段: RSI(14)", macd: "下段: MACD(12,26,9)", start: "開始" },
    cols: {
      instrument: "銘柄",
      qty: "口数",
      avgCost: "平均取得",
      account: "区分",
      entry: "建値",
      notional: "建玉金額",
      margin: "証拠金",
      price: "現在値",
      value: "評価額",
      pnl: "損益",
      side: "売買",
      type: "種類",
      size: "数量",
      placed: "発注",
      day: "日",
      what: "内容",
      unit: "単価",
      amount: "金額",
      costs: "手数料・税",
      realized: "実現損益",
    },
  },
  order: {
    title: "注文",
    buy: "買い",
    sell: "売り",
    market: "成行",
    limit: "指値",
    amount: "金額（円）",
    sellBy: "売る量",
    byFraction: "保有の割合",
    byAmount: "金額",
    limitPrice: "指値（指数）",
    submit: (side: "buy" | "sell") => (side === "buy" ? "買い注文を出す" : "売り注文を出す"),
    accounts: { cash: "現物", margin: "信用", future: "先物" } as Record<string, string>,
    openLong: "新規買い",
    openShort: "新規売り",
    close: "返済",
    notional: "建玉の金額（円）",
    submitLeveraged: (mode: "openLong" | "openShort" | "close") =>
      mode === "openLong" ? "新規買いの注文を出す" : mode === "openShort" ? "新規売りの注文を出す" : "返済の注文を出す",
    closeBy: "返済する量",
    byPosition: "建玉の割合",
    leveragedHolding: (side: "long" | "short", v: string) => `${side === "long" ? "買い" : "売り"}建玉 ${v}`,
    noLeveraged: "この区分の建玉はありません",
    requiredFor: (rate: string, v: string) => `必要証拠金 ${v}（建玉金額の ${rate}）`,
    levelAfter: (v: string) => `注文後の維持率 ${v}`,
    freeCash: (v: string) => `使える現金 ${v}`,
    marginNote:
      "信用・先物は毎日の終値で損益を現金に反映します。現金が必要証拠金を下回ると追証になり、解消しないと強制決済されます。",
    carryNote: (long: string, short: string) => `信用の金利：買い 年${long}・売り（貸株料）年${short}`,
    note: "注文は次の営業日の始値（指値は値幅内に入ったとき）で約定します。",
    closedToday: "この銘柄は今日休場です。注文は次に取引できる日に約定します。",
    costs: (c: number, s: number, f: number) =>
      `手数料 ${pctText(c)}・スプレッド片道 ${pctText(s)}${f ? `・為替手数料 ${pctText(f)}` : ""}`,
    placed: "注文を受け付けました",
    allCash: "全額",
    all: "全部",
    holding: (q: string, v: string) => `保有 ${q} 口（${v}）`,
    notHeld: "この銘柄は保有していません",
  },
  info: {
    sector: "業種",
    market: "市場",
    dividendYield: "配当利回り（実績）",
    per: "PER",
    pbr: "PBR",
    realPrice: "実際の価格",
    marginRate: "証拠金率",
  },
  ledger: {
    buy: "買付",
    sell: "売却",
    dividend: "配当",
    tax: "譲渡益税",
    refund: "税の還付",
    cancel: "取消",
    cancelReason: {
      no_cash: "現金不足",
      no_position: "保有なし",
      margin_call: "追証中",
      opposite_position: "反対の建玉あり",
      forced_close: "強制決済",
    } as Record<string, string>,
    open: (account: string, side: "buy" | "sell") => `${account}新規${side === "buy" ? "買い" : "売り"}`,
    close: (account: string, side: "buy" | "sell") => `${account}返済${side === "buy" ? "買い" : "売り"}`,
    forced: "強制決済",
    cover: "不足金の穴埋め",
    interest: "金利・貸株料",
    dividendAdj: "配当の調整",
    futuresTax: "先物の税",
    futuresRefund: "先物の税の還付",
    marginCall: { call: "追証", emergency: "緊急ロスカット判定", unresolved: "追証の未解消" } as Record<string, string>,
  },
  result: {
    title: "結果",
    score: "スコア（ベンチマーク超過）",
    final: "最終資産（税・コスト後）",
    benchmark: "ベンチマーク（全銘柄を均等に買い持ち）",
    period: "実際の期間",
    fictionalPeriod: "架空の相場の時期",
    equityChart: "資産の推移",
    you: "あなた",
    bench: "ベンチマーク",
    trades: "取引の記録",
    again: "もう一度ランク戦",
    review: "チャートと取引を振り返る",
    abandonNote: (penalty: number) => `放棄したため、スコアは ${penalty}pt 以下に補正されています（資産額は放棄時点の実際の値）。`,
  },
  practice: {
    title: "練習モード",
    lead: "ランキングに反映されない練習です。",
    syntheticNote: "架空銘柄の練習は、期間がランダムに選ばれます。",
    realNote: "実データの練習では期間を選べて、実際の日付と価格も表示できます。",
    dataset: "データ",
    startDate: "開始日",
    random: "おまかせ（ランダム）",
    showReal: "実際の日付と価格も表示する",
    start: "練習を始める",
    range: (a: string, b: string) => `選べる範囲: ${a} 〜 ${b}`,
    noData: "市場データがまだ取り込まれていません",
  },
  ranking: {
    title: "月間ランキング",
    lead: (req: number) => `その月に終えたランク戦の平均スコアで順位を決めます（${req} 回以上）。データごとに別のランキングです。`,
    rank: "順位",
    player: "プレイヤー",
    count: "回数",
    avg: "平均スコア",
    best: "最高",
    empty: "まだランキングに載ったプレイヤーはいません",
  },
  rules: {
    title: "ルール",
    costsHeading: "取引コスト",
    costCols: { market: "市場", commission: "手数料", spread: "スプレッド（片道）", fx: "為替手数料（片道）" },
    futuresHeading: "先物の取引コストと証拠金率",
    futuresCols: { sector: "分類", margin: "証拠金率" },
    sections: (v: {
      initialCash: string;
      days: number;
      tax: string;
      minRanked: number;
      penalty: number;
      stockMargin: string;
      cryptoMargin: string;
      carryLong: string;
      carryShort: string;
      emergency: string;
    }) => [
      {
        heading: "ゲームの流れ",
        items: [
          `初期資金 ${v.initialCash} で、過去のある1年間（${v.days} 営業日）を運用します。`,
          "ランク戦では、それがいつの相場かは終わるまで明かされません。価格は開始日の終値を100とした円換算の指数で表示されます。",
          "「1日進む」「1週間進む」で時間を進めます。開始前の1年分のチャートも見られます。",
          "1日は月〜金の1営業日です。休場の市場の銘柄はその日は売買できず、暗号資産の土日の値動きは月曜にまとめて反映されます。",
        ],
      },
      {
        heading: "注文",
        items: [
          "注文は円の金額で指定します（端数の口数でも買えます）。売りは保有の割合か金額で指定します。",
          "成行注文は、次の営業日の始値で約定します。",
          "指値注文は、次の営業日以降に、スプレッド込みの値段が指値に届いたら約定します。取り消すまで有効です。",
          "現金が足りない買い注文は、残っている現金の分だけ約定します。",
        ],
      },
      {
        heading: "信用取引と先物",
        items: [
          "現物の銘柄は「信用」に切り替えると、新規買い・新規売り（空売り）ができます。先物（株価指数・商品・債券・為替）は先物取引で売買します。注文は「新規買い」「新規売り」「返済」から選び、新規は建玉の金額（円）で指定します。",
          `建玉には証拠金が必要です。証拠金率は信用の株・ETF ${v.stockMargin}、信用の暗号資産 ${v.cryptoMargin}、先物は下の表のとおりです。証拠金は現金だけで払い、現物の株は担保になりません。`,
          "1つの銘柄・区分で持てるのは、買い建玉か売り建玉のどちらか1つです（両建てはできません）。反対の注文は、先に返済してから出してください。",
          "信用・先物の損益は、毎日の終値で現金に反映します（値洗い）。外貨建ての先物は、価格を現地通貨の値動きで表示し、損益だけをその日の為替で円に換算します。",
          `信用取引には、買いは年 ${v.carryLong} の金利、売りは年 ${v.carryShort} の貸株料が、営業日ごとに日割りでかかります。権利落ちの日は、信用買いは配当相当額を受け取り、信用売りは支払います。先物には金利がかかりません。`,
          "先物は満期のない「つなぎ足」です。乗り換え（ロール）は不要で、ずっと持ち続けられます。",
        ],
      },
      {
        heading: "追証と強制決済",
        items: [
          "終値の時点で、現金が必要証拠金を下回ると「追証」になります。追証の間は、信用・先物の新規建てはできません。",
          "次の営業日の終値までに、現物を売るか建玉を減らして解消してください。解消しないと、その翌営業日の始値で信用・先物の建玉がすべて強制決済されます。",
          `現金が必要証拠金の ${v.emergency} を下回るほど損が膨らんだ場合は、猶予なしで次の営業日の始値に強制決済します。`,
          "強制決済のあとで現金がマイナスなら、現物を売って埋めます。",
        ],
      },
      {
        heading: "税金・配当",
        items: [
          `売却益には ${v.tax} の税金がかかります。シナリオ内の損益は通算され、損失が出れば納めた税金が戻ります（特定口座・源泉徴収ありのイメージ）。`,
          `「株等（現物・信用）」と「先物」は別々に通算します（どちらも ${v.tax}）。株で得をして先物で損をしても、株の税金は戻りません。信用の金利・貸株料は株等の損失として通算します。`,
          `配当は権利落ち日に、その前日に持っていた口数に応じて現金で受け取ります（${v.tax} を源泉徴収）。`,
          "外貨建ての資産は、その日の為替レートで円に換算されます。為替の動きも損益に含まれます。",
        ],
      },
      {
        heading: "スコアとランキング",
        items: [
          "終了時に全保有を最終日の終値で売ったとみなし、含み益への税金とコストを引いた最終資産で評価します。",
          "同じ期間に「現物の全銘柄を均等に買って放置した場合」（ベンチマーク、先物は含めない）と比べ、どれだけ上回ったかがスコア（%ポイント）です。終了時の信用・先物の建玉は、最終日の終値で返済したとみなします。",
          `ランク戦はデータ（架空・実データ）ごとに同時に1本まで。途中で放棄すると、スコアは「その時点の成績」と「${v.penalty}pt」の低い方になります。`,
          `月間ランキングは、その月に終えたランク戦の平均スコアで決まります（${v.minRanked} 回以上）。`,
        ],
      },
    ],
    dataNote:
      "架空銘柄の相場は、局面の切り替わり・業種ごとの連動・暴落・決算での窓開け・配当などを組み込んだ数式モデルで生成した、実在しない会社と通貨の値動きです。実データは招待された人だけが遊べます。実データの銘柄は現在の主要指数（日経225・S&P500・EURO STOXX 50）の構成銘柄なので、過去の期間では「生き残った企業」に偏っています。",
  },
  login: {
    title: "ログイン",
    google: "Google でログイン",
    github: "GitHub でログイン",
    dev: "テストログイン（開発用）",
    devName: "名前（英数字）",
    consent: ["ログインすると、", "利用規約", "と", "プライバシーポリシー", "に同意したものとみなします。"],
  },
  footer: { terms: "利用規約", privacy: "プライバシーポリシー", contact: "お問い合わせ" },
  legal: {
    contactHeading: "お問い合わせ",
    contactLead: "本サービスについてのご質問、個人情報の開示・訂正・削除のご依頼は、GitHub の Issues で受け付けています：",
    contactNote:
      "Issues は誰でも見られる場所です。メールアドレスなどの個人情報は書かず、ランキングに表示している名前などでお知らせください。本人確認が必要な場合は、こちらから別の方法をご案内します。",
    enacted: (date: string) => `${date} 制定`,
  },
  privacy: {
    title: "プライバシーポリシー",
    lead: "ヒストリカル・トレード（以下「本サービス」）の運営者は、利用者の個人情報を次のとおり取り扱います。",
    sections: [
      {
        heading: "取得する情報",
        items: [
          "Google または GitHub でログインしたときに、各社から受け取る名前・メールアドレス・プロフィール画像の URL",
          "ログインの連携に必要な情報（各社のアカウント ID と、ログイン時に発行されるトークン）",
          "利用者が設定した、ランキングに表示する名前",
          "ゲームの記録（シナリオ・注文・約定・資産の推移・スコア）と、招待コードの発行・使用の記録",
        ],
      },
      {
        heading: "利用目的",
        items: [
          "ログインと、利用者の識別のため",
          "ゲームの提供と、ランキングの作成・表示のため。ランキングには、利用者が設定した名前とスコアだけを表示し、メールアドレスは表示しません",
          "管理者の判定と、招待コードによる利用範囲の管理のため",
          "不正な利用の防止と、障害への対応のため",
        ],
      },
      {
        heading: "Cookie とアクセス解析",
        items: [
          "Cookie は、ログイン状態を保つためのものだけを使います。広告のための Cookie・ツールは使っていません。",
          "ページの表示の速さや利用状況を知るために、Cloudflare Web Analytics を使っています。このアクセス解析は Cookie や localStorage を使わず、IP アドレスなどで利用者を見分けることもしません。",
        ],
      },
      {
        heading: "第三者への提供",
        items: ["法令に基づく場合を除き、本人の同意なく個人情報を第三者に提供しません。"],
      },
      {
        heading: "外部のサービスと保存場所",
        items: [
          "本サービスは Cloudflare, Inc.（米国）のサービス（ホスティング、データベース、アクセス解析）を使っています。データベースはアジア太平洋地域に置いていますが、国は指定していません。通信は、米国を含む世界各地の Cloudflare のサーバーで処理されることがあります。米国には日本と同じ水準の個人情報保護の法律はありませんが、同社は保存時と通信時の暗号化などの安全管理措置をとっています。",
          "ログインには Google と GitHub の認証を使います。各社での情報の扱いは、各社のプライバシーポリシーをご覧ください。",
        ],
      },
      {
        heading: "開示・訂正・削除",
        items: [
          "ランキングに表示する名前は、設定画面でいつでも変えられます。",
          "登録した情報の開示・訂正・削除（アカウントの削除）をご希望の場合は、下記のお問い合わせ先からご依頼ください。",
        ],
      },
      {
        heading: "改定",
        items: [
          "このポリシーを変更するときは、このページでお知らせします。",
          "2026年12月7日改定：利用するサービスを Cloudflare に変えたことと、アクセス解析を使っていることを反映しました。",
        ],
      },
    ],
  },
  terms: {
    title: "利用規約",
    lead: "この規約は、ヒストリカル・トレード（以下「本サービス」）の利用条件を定めるものです。本サービスを利用した時点で、この規約に同意したものとみなします。",
    sections: [
      {
        heading: "本サービスについて",
        items: [
          "本サービスは、無料で遊べる投資のシミュレーションゲームです。実際のお金や金融商品の売買は行いません。",
          "表示する相場は、数式モデルで生成した架空のもの、または過去の実際のデータです。将来の値動きを示すものではなく、投資の助言でもありません。実際の投資の判断はご自身の責任で行ってください。",
        ],
      },
      {
        heading: "禁止事項",
        items: [
          "プログラムの不具合の悪用など、不正な手段でスコアや記録を操作すること",
          "自動化したプログラムで大量にアクセスするなど、本サービスの運営を妨げること",
          "他人になりすますこと、ランキングのために複数のアカウントを使うこと",
          "実データ（招待された人だけが遊べるデータ）の内容を転載・再配布すること",
          "招待コードを売買したり、誰でも見られる場所に公開したりすること",
          "法令や公序良俗に反すること",
        ],
      },
      {
        heading: "運営者の対応",
        items: [
          "禁止事項にあたる行為があった場合、運営者は予告なく、その記録の削除・ランキングからの除外・アカウントの停止や削除を行うことがあります。",
          "運営者は、本サービスの内容を予告なく変更し、または提供を中断・終了することがあります。",
        ],
      },
      {
        heading: "免責",
        items: [
          "本サービスは現状のまま提供し、データの正確さや、本サービスが常に利用できることは保証しません。",
          "本サービスの利用、または利用できなかったことによって生じた損害について、運営者の故意または重大な過失による場合を除き、責任を負いません。",
        ],
      },
      {
        heading: "規約の変更と準拠法",
        items: [
          "この規約を変更するときは、このページでお知らせします。変更後に本サービスを利用した時点で、変更後の規約に同意したものとみなします。",
          "この規約は日本法に従って解釈します。",
        ],
      },
    ],
  },
  settings: {
    title: "設定",
    nickname: "ランキングに表示する名前",
    save: "保存",
    saved: "保存しました",
    invite: "招待コード",
    inviteLead: "招待コードを入力すると、実在の銘柄（実データ）でも遊べるようになります。",
    redeem: "コードを使う",
    redeemed: "実データで遊べるようになりました",
    insider: "あなたは招待済みです。実データでも遊べます。",
    admin: "招待コードの管理",
  },
  admin: {
    title: "招待コードの管理",
    lead: "コードは1回だけ使えます。渡した相手が設定画面で入力すると、実データで遊べるようになります。",
    issue: "コードを発行する",
    revoke: "取り消す",
    cols: { code: "コード", created: "発行", status: "状態", user: "使った人" },
    status: { open: "未使用", used: "使用済み", revoked: "取消済み" },
    empty: "まだ発行していません",
  },
} as const;
