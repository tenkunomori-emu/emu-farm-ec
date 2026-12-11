# ADR-0012: 購入手続きをサイトに組み込む Checkout Session で作り、Stripe の知らせは合図として使う

- 日付: 2026-11-23
- ステータス: 採用
- 更新(2026-11-28): 不審請求の自動提出、証拠のページから出したときの中身、生産者のアカウントの状態の知らせを、検証のサンドボックスで確かめた(Issue #221)。「決定」の9〜12と「確認できた事実(2026-11-28 の追加、Issue #221)」を足し、「影響とリスク」を直した。
- 更新(2026-11-29): 「決定」の5の「確定した要件定義書(FR-044、FR-225)の文は、次の版で直す」を、要件定義書(FR-044、FR-225)も Link を MVP の支払い方法から外してある、という文に改めた。要件定義書は、v2.1(2026-11-25 に確定)で、Link を MVP の支払い方法から外し、リリース2に移してある(要件定義書の改訂履歴)。決定は変えていない。
- 更新(2026-11-30): メールが届かなかったことの受け方を決めた(Issue #235、IF-107)。送るときに、Resend のタグ `notification_id` に送った知らせの id を付け、Resend の知らせのタグで行を引く。届かなかったとするのは、Resend の知らせの `email.bounced`、`email.suppressed`、`email.failed` と、送るときの 422 の `validation_error` のうち、message が `to` の欄を指すとき(形の正しくない宛先に送って確かめた。message は「Invalid `to` field. ...」)である。ほかの欄の誤りは、送り直す。知らせの署名は、Resend の SDK(`resend.webhooks.verify`)で確かめる(Resend の公式ページ「Verify Webhooks Requests」)。
- 更新(2026-12-05): Stripe の知らせの形と、受ける種類を、検証のサンドボックスで確かめて決めた(Issue #223)。「決定」の13と14、「確認できた事実(2026-12-05 の追加、Issue #223)」、「影響とリスク」の1行(送信先に種類を入れ忘れたときの扱い)、「参考にした情報」の「Types of events」、「合意の記録」の議事録_2026_1205 を足し、「決定」の12と「影響とリスク」の送信先の項目を直した。
- 更新(2026-12-05): 生産者のアカウントを Stripe から読み直したときに、何を求めと数え、いつ生産者に知らせるかを、作った直後のアカウントを読んで決めた(Issue #276)。「決定」の15、「確認できた事実(2026-12-05 の追加、Issue #276)」、「影響とリスク」の1行を足した。同じ日に、ダッシュボードで送信先の範囲を1つしか選べないことを、「確認できた事実(2026-12-05 の追加、Issue #276)」に足した。
- 更新(2026-12-11): 「決定」の1の、「購入を確定する」が押されたときに計算し直す値に、運賃を足した(基本設計書([02-basic-design.md](../02-basic-design.md))の SYS-019、「注文と支払い」の節。要件定義書([01-requirements.md](../01-requirements.md))の FR-289。Issue #337)。運賃は、Checkout Session と支払いに付け(SYS-012)、額と率が同じでも、運賃が変わっていれば、Checkout Session を作り直す。運賃は購入手続きの画面に示し(FR-290)、押したときに変わっていれば、額と同じく、新しい運賃を示して購入者に確かめてもらう。送料が0円の商品(送料無料)では、明細に送料の行を作らない(IF-022)。

## 背景

- 基本設計書([02-basic-design.md](../02-basic-design.md))の「状態遷移と、決済と送金の流れ」は、購入者が「購入を確定する」を押すたびに、サイトが Stripe の支払いを直接作る形で書かれていた。
- 領収書を出すのは Stripe である(SYS-006)。税率ごとの消費税が出る領収書(FR-067)と、JCB、ダイナースクラブ、ディスカバーのカードを支払いの前に止める指定(FR-225)は、Stripe の画面へ移る形の Checkout Session で確かめてあった(ADR-0009([0009-stripe-account-onboarding-and-spike-results.md](0009-stripe-account-onboarding-and-spike-results.md)))。サイトのページに組み込む形で同じに働くかは、確かめていなかった(ADR-0009 の「影響とリスク」)。
- 購入者の操作は、できる限り少なくする。購入者を Stripe の画面へ移すと、ページが1つ増える。
- 外部のサービスのうち、メールを送るサービスと、アクセス解析は、どれを使うかが決まっていなかった(基本設計書の SYS-007、SYS-008)。
- Stripe の知らせは、重なって届くことも、順番が入れ替わることも、届かないこともある(NFR-009)。受け方の方式は、決まっていなかった(SYS-023)。
- そのため、基本設計の「外部連携と知らせ」の章を書く前に、Stripe のサンドボックスで、方式検証のコード([spikes/stripe/](../../spikes/stripe/)の embedded/、09-checkout-expire.ts、10-payment-brand.ts)を動かして確かめた(2026年11月23日)。使った API の版は 2026-11-18.endive、stripe のライブラリは 23.2.0 である。確かめた記録は、議事録と同じく、このリポジトリの外に置いている。

## 検討した選択肢

### 購入手続きの作り方

| 選択肢 | 確かめた結果 | 判断 |
|---|---|---|
| サイトが、Stripe の支払いを直接作る | Stripe の公式ページ「Receipts」は、明細と税が載る領収書を、請求書とサブスクリプションの支払いのものとしている(動かしては、確かめていない)。ブランドを止める指定も、Checkout Session の機能である | 採らない。税率ごとの消費税が出る領収書を、サイトが作ることになる |
| Stripe の画面へ移る形の Checkout Session | ADR-0009 で確かめてある | 採らない。購入者のページが1つ増える。組み込む形が通らなかったときの、控えの案とした |
| **サイトのページに組み込む形の Checkout Session** | 下の「確認できた事実」のとおり、通った | **採用**。ボタンは、サイトの「購入を確定する」のままで、ページが増えない |

### 購入手続きの途中で、額か、アプリケーション手数料の率が変わったとき

| 選択肢 | 確かめた結果 | 判断 |
|---|---|---|
| Checkout Session の明細を書き換える | 明細は書き換えられるが、アプリケーション手数料の額は、書き換えられる項目にない(stripe のライブラリの型で確かめた。動かしてはいない) | 採らない。手数料が、古い額のまま残る |
| **Checkout Session を終わらせて、作り直す** | 終わっていない Checkout Session を終わらせると、その支払いは、Stripe が取り消した。仮押さえに成功した Checkout Session は、終わらせられず、仮押さえは残った | **採用**。終わらせる求めの結果で、作り直すか、注文を作る処理に進むかが、決まる |

### Stripe の知らせの扱い

| 選択肢 | 判断 |
|---|---|
| 知らせに入っている中身で、状態を決める。受けた知らせを記録して、重なりを見分ける | 採らない。順番が入れ替わったときに、古い中身で状態を戻すことがある。知らせには、購入者の個人情報が入っており、写しをサイトが持つことになる |
| **知らせを合図として使い、知らせが指すものを Stripe から読み直す** | **採用**。どの順で、何回届いても、読み直した今の状態で決まる。受けた知らせを記録する実体は、要らない |

### メールを送るサービスと、アクセス解析

| 選ぶもの | 選んだもの | 理由 |
|---|---|---|
| メールを送るサービス | Resend | 同じ鍵を付けたメールを、二重に送らない仕組みがある。宛先に届かなかったことを、知らせで受けられる(NFR-022) |
| アクセス解析 | Vercel の Web Analytics と Speed Insights | Cookie を使わず、訪問者を、届いた求めから作るハッシュで見分ける(NFR-016)。送る前に中身を変えるか、送らないかを決める指定がある(NFR-015)。サイトを動かす Vercel の機能で、個人情報を渡す先が増えない |

専用のファネルの画面を持つ、ほかの解析のサービスは、仕様を確かめておらず、比べていない。購入までの進み具合(FR-259)は、段ごとの数で確かめる形にした(基本設計書の IF-007)。

## 決定

1. 購入手続きは、サイトのページに組み込む形の Checkout Session で作る。送り先が入り、額が決まったところで、サーバーが、生産者の Stripe のアカウントの上に作る。「購入を確定する」が押されたら、サーバーが額と率を計算し直し、変わっていなければ、ブラウザが Stripe に支払いを送る(基本設計書の SYS-027、IF-016、IF-021〜IF-029、「注文と支払い」の節)。
2. 額か率が変わっていたら、Checkout Session を終わらせてから、作り直す。期限の処理も、終わらせる求めを出し、その結果で分ける(SYS-019、TRN-061)。
3. カードのブランドは、画面の止める指定と、サーバーの確かめの2段で確かめる。サーバーは、Visa、Mastercard、American Express と読めたときだけ、注文にする(「注文を受け付ける条件」、IF-025、ADR-0008([0008-jcb-acceptance.md](0008-jcb-acceptance.md)))。
4. 購入者のメールアドレスは、Stripe の入力欄で入れてもらい、サイトは、仮押さえに成功したあと、Checkout Session から読む。ログインしている会員には、登録のメールアドレスを、前もって入れて示す(IF-026)。
5. Link は、MVP では使わない指定にする(IF-024)。要件定義書(FR-044、FR-225)も、Link を MVP の支払い方法から外してある。MVP の完了のあとに、Link を足す。
6. 領収書は、注文の画面から、Stripe の領収書のページを開く形で届ける。Stripe が領収書をメールで送ることには、頼らない(IF-018)。
7. Stripe の知らせは、合図として使い、知らせが指すものを Stripe から読み直して、データベースを合わせる。受けた知らせを記録する実体は、持たない。届かない知らせは、Stripe の送り直しと、定期の突き合わせで拾う(IF-042〜IF-053)。
8. メールを送るサービスは Resend、アクセス解析は Vercel の Web Analytics と Speed Insights を使う(IF-002〜IF-008)。
9. 不審請求の自動提出(Smart Disputes の自動対応)は、開発、CI、検証のサンドボックスと本番のすべてで、Connect の不審請求の設定でオフにし、連結アカウントによる変更を許可しない。本番の設定は、リリースのときに行う。オンだと、生産者が何もしなくても、Stripe が期限に反証資料を出し(IF-035 と食い違う)、生産者が足した反証資料に、Stripe が作ったデータを合わせて出す(IF-038 と食い違う)。勝つと、不審請求の額の30%の Smart Disputes の手数料もかかる。連結アカウントごとの設定は、公開プレビューの API でしか使えないため、使わない。
10. サイトは、不審請求か照会を Stripe から読み直すたびに、提出方法(intended_submission_method)を確かめる。状態が応答待ち(warning_needs_response か needs_response)で、提出方法が manual でなければ、提出しない指定(submit: false)を付けて manual にする(IF-035、TRN-027、TRN-030)。読み直すのは、知らせ(IF-052)、突き合わせ(IF-047)、復旧の突き合わせ(OPS-023)のときで、照会が不審請求に進んだとき(TRN-029)も含む。失敗したときは、次の突き合わせ(OPS-040)で、もう一度行う。照会で manual にできないときは、不審請求に進んでから行う。既定の prefer_manual は、反証資料を上げていなければ Smart Disputes を使う、という意味である。
11. 証拠のページ(IF-038)から出すときは、ページで入力しなかった反証資料の項目を、すべて空("")にして出す。部品で入れかけた中身は、出さなくても、Stripe の反証資料に残るためである。
12. 生産者のアカウントの状態の知らせ(IF-053)は、v2 の thin のイベントの v2.core.account[configuration.merchant].capability_status_updated と v2.core.account[requirements].updated で受け、v1 の account.updated は受けない。v2 のイベントは、プラットフォームのアカウントの範囲(Your account)の送信先で受ける。Stripe が、Accounts v2 のアカウントには v2 のイベントを、新しい作りには thin の形を勧めているためである。IF-049〜IF-052 の形と、送信先の数は、13 のとおりである。IF-053 の種類には、14 で、v2.core.account[future_requirements].updated を足した。
13. 生産者のアカウントで起きた出来事の知らせ(IF-049〜IF-052)も、thin の形で受ける。種類の名前は、v1. で始まる(v1.payment_intent.succeeded など)。知らせを合図として使い、指すものを読み直す方式(7)は、中身の入らない thin の形で足りる。thin の形の知らせには、購入者の個人情報は入らない(「検討した選択肢」の「Stripe の知らせの扱い」の表の、個人情報の写しをサイトが持つという理由は、中身の入る形についてのものである)。送信先は、環境ごとに1つとし、プラットフォームのアカウントの範囲と、連結アカウントの範囲の両方を受ける。署名の鍵は、環境ごとに1つである(IF-042、OPS-009)。送信先には、IF-049〜IF-053 の種類だけを入れ、ほかの記録される種類は受けない(「確認できた事実(2026-12-05 の追加、Issue #223)」)。そのうち、IF-051 と IF-052 と同じ返金と不審請求を指す v1.charge.refund.updated と v1.charge.dispute.under_review も受けない。同じ返金と不審請求について、v1.refund.updated と v1.charge.dispute.updated が届き、読み直した状態で扱いが決まるためである。
14. Stripe が、これから必要になる情報(future_requirements)を求めたときも、生産者に知らせる(FR-260、IF-083)。IF-053 に、v2.core.account[future_requirements].updated を足す。これから必要になる情報の変化は、公式ページ「Types of events」で、v2.core.account[requirements].updated とは別の種類になっているためである。この種類を送信先に入れて作れることは、開発のサンドボックスで確かめた(「確認できた事実(2026-12-05 の追加、Issue #223)」)。この種類の知らせは、サンドボックスでは起こしていない。
15. 生産者のアカウントを Stripe から読み直したとき(IF-053、IF-047)、次のとおりに扱う(TRN-035、TRN-036、IF-083)。作った直後のアカウントを読んで決めた(「確認できた事実(2026-12-05 の追加、Issue #276)」)。
    - 求めがあるのは、今の求め(requirements)と、これから必要になる情報(future_requirements)の項目に、生産者の入力を待つもの(awaiting_action_from が user)が1つ以上あるときとする。Stripe の確認を待つもの(stripe)は数えない。生産者にできることのない知らせを送らないためである。要約(summary)の期限があるかでは決めない。要約の時刻は空になることがあり、Stripe の確認を待つ求めを含むかが分からないためである。
    - 期限は、今の求めの要約の時刻と、これから必要になる情報の期限(要約の時刻、なければ有効になる日時 minimum_transition_date)のうち、近いほうとする。項目ごとの期限は状態だけで、時刻を持たないためである。生産者の入力を待つ求めがない側の期限は使わない。値がなければ、期限なしとし、知らせに期限を書かない。
    - 支払いの受け付けは、カード決済(card_payments)が active のときだけ有効とする。入金は、active のときだけ有効とし、Stripe が処理している間(pending)は、止まったと数えず、前の値のままにする。
    - 知らせるのは、読み直した中身を、最後に読み直した中身(基本設計書の ENT-005)と比べて、求めが新しく付いたとき、期限が新しく付いたか早まったとき、入金か支払いの受け付けが止まったときとし、重なっても1通にする。期限が遅くなったときと、なくなったときは、記録だけを書き換える。生産者が期限の近い情報を出すたびに、残りの求めの期限が遅くなり、知らせが届くのを避けるためである。この決め方では、アカウントを作った直後に、期限のない知らせが1通届き(受け取りの登録を促す)、登録を終えた直後の Stripe の確認待ちでは届かない。条件は、データベースのテスト([producer_stripe_account_state.test.sql](../../supabase/tests/database/producer_stripe_account_state.test.sql))で確かめる。

## 確認できた事実(サンドボックスと公式ページ、2026-11-23時点)

テストは、ADR-0009 と同じ、日本の個人のテスト用の生産者のアカウントで行った。購入手続きは、軽減税率 8% の商品 1,080円と、標準税率 10% の送料 1,100円で、アプリケーション手数料は 162円である。

| 確かめたこと | 結果 |
|---|---|
| 組み込む形の Checkout Session を、生産者のアカウントの上に、仮押さえの指定で作る | 作れた。期限を、作ってから1時間に指定できた。仮押さえに成功すると、Checkout Session は完了になり、支払いは、アプリケーション手数料が付いた、仮押さえの状態になった |
| カードのブランドを止める指定 | JCB、ダイナースクラブ、ディスカバーのテスト用のカードは、カード番号を入れた時点で、使えないと表示された。Visa は、支払えた |
| 領収書 | 代金を確定すると、Stripe の領収書のページに、税率ごとの消費税が、別の行で出た。見出しは、英語だった。Checkout Session に言語 ja を付けても、見出しは英語のままだった(商品の名前と税の名前は、付けた日本語のまま出る) |
| メールアドレス | 組み込む形では、必須だった。空のときは、「購入を確定する」を押せなかった |
| Link の登録の枠 | カードの欄の下に、携帯電話番号と氏名の欄が出た。触らなければ、支払えた。一度入力してから消すと、支払えなかった |
| カードが通らなかったあと、本人認証に失敗したあとのやり直し | Checkout Session は終わらず、同じ画面でカードを替えて、支払えた。支払いは、同じ1つが使われ、失敗した回に、仮押さえは残らなかった |
| 本人認証の途中で、別のタブから支払う | 仮押さえは、1つだけだった。あとから本人認証を済ませても、二重にならなかった |
| 終わっていない Checkout Session を終わらせる | Checkout Session は終わり、その支払いは、Stripe が取り消した。本人認証の途中でも、同じだった。そのあと本人認証を済ませても、仮押さえは成功しなかった |
| 仮押さえに成功した Checkout Session を終わらせる | Stripe が断り、仮押さえは残った |
| Checkout Session の期限が来る | サイトが何もしなくても、Checkout Session は終わり、その支払いは、Stripe が取り消していた(期限のおよそ20分あとに読んだ) |
| サーバーが、支払いからカードのブランドを読む | 読めた(JCB のカードは jcb、Visa のカードは visa) |
| Link に保存されたカードが、止める指定で止まるか | 確かめられなかった。このページでは、Link が、保存したカードを出さなかった |

公式ページで確かめたこと:

- Checkout Session の期限は、作ってから30分より短くできない(「Create a Checkout Session」)。
- 受け取れなかった知らせは、Stripe が、あとで送り直す(「Process undelivered webhook events」)。
- Accounts v2 で作ったアカウントは、v1 の形の知らせと、v2 の形の知らせの両方を出す(「Use the Accounts v2 API in your existing integration」)。

## 確認できた事実(2026-11-28 の追加、Issue #221)

検証のサンドボックスで、確かめ用の生産者のアカウントを2つ登録して使った(ADR-0009 の「確認できた事実(2026-11-28 の追加、Issue #221)」)。方式検証のコードは、[spikes/stripe/](../../spikes/stripe/) の 11-account-events.ts、12-funding-and-disputes.ts、13-dispute-evidence.ts、embedded/dispute-evidence-server.ts である。

| 確かめたこと | 結果 |
|---|---|
| Connect の不審請求の設定の、最初の値 | 検証のサンドボックスでは、「自動対応を有効にする」がオン、「連結アカウントが Smart Disputes の自動応答を有効または無効にする」が「許可する」だった。開発、CI、検証のサンドボックスを、「決定」の9のとおりに変えた |
| 不審請求が作られたときの提出方法 | 1つ目の確かめ用のアカウントで起こした2件の不審請求は、どちらも、提出方法(intended_submission_method)が prefer_manual、反証資料の提出の方法(evidence_details.submission_method)が not_submitted だった。1件を、API で submit: false を付けて manual に変えられた。stripe のライブラリ 23.2.0 では、submit の既定は true で、付けないとすぐに出される |
| 部品で入れかけた反証資料 | 不審請求の部品で入力した中身(顧客の名前、商品の説明)は、出さなくても、Stripe の反証資料に保存された。そのあと API で別の項目を足しても(submit: false)、部品で入れた項目は残った |
| ページで入力しなかった項目を空にして出す | 空("")にした項目は出されず、API で送った項目だけが出された(提出の方法は manual、提出の回数は1)。テスト用の値で勝った。ファイルの項目は確かめていない |
| 生産者のアカウントの状態の知らせ | 登録から有効になるまでに、v1 の account.updated と、v2 の capability_status_updated と requirements.updated が記録された。v1 は v2 より7〜16秒早かった。v1 の知らせには、アカウント全体の写し(メールアドレス、電話番号、住所、口座の名義と下4桁)が入っていた。v2 の changes には、カード決済が restricted から active に変わったことと、要件の変化が入っていた。ウェブサイトの変更では、v1 は出たが、v2 の2つの種類は出なかった |
| 送信先がないときの v2 の知らせ | 送信先がなくても記録され、Events v2 API で読めた。capability_status_updated は、カード決済と入金のほかに、jcb_payments でも出た |

公式ページで確かめたこと:

- 自動対応をオフにすると、期限までに応じなかった不審請求は、受け入れたことになり、負ける(「Configure auto-respond settings for Smart Disputes」)。
- Smart Disputes の手数料は、勝ったときだけ、不審請求の額の30%かかる(Stripe の料金のページ)。
- 提出方法の manual は、Smart Disputes を使わない。prefer_manual は、反証資料を上げていなければ Smart Disputes を使う(「Adds the ability to choose how you submit a dispute response」)。プラットフォームの設定をオフにしたときとの組み合わせは、書かれていない。
- Accounts v2 のアカウントの v2 の知らせは、プラットフォームのアカウントの範囲(Your account)に、v1 の知らせは、連結アカウントの範囲(Connected accounts)に届く。Stripe は、v2 の知らせを受ける新しい送信先を勧め、v1 の account.updated を受けないように書いている(「Use the Accounts v2 API in your existing integration」「Charge SaaS fees to your connected accounts」)。
- 送信先は、thin か snapshot のどちらか1つの形で受ける。Stripe は、新しい作りには thin を勧めている(「How events work」)。v1 のリソースの thin の知らせは、2026年9月30日から正式に使える(「Makes thin events for API v1 resources generally available」)。

## 確認できた事実(2026-12-05 の追加、Issue #223)

検証のサンドボックスで、確かめ用の送信先を1つと、確かめ用の生産者のアカウントを1つ作って使い、確かめのあとに、送信先を消し、アカウントを閉じた。方式検証のコードは、[spikes/stripe/](../../spikes/stripe/) の 20-thin-destination.ts と 21-thin-events-v1.ts である。使った API の版は 2026-11-18.endive、stripe のライブラリは 23.2.0 である。

| 確かめたこと | 結果 |
|---|---|
| thin の形の送信先に、v1 のリソースの種類を入れて作る | 作れた。IF-049〜IF-052 の14の種類(v1. で始まる名前)と、IF-053 の種類を、1つの送信先に入れられた。IF-053 の v2.core.account[future_requirements].updated は、決定の14で足したあとに、開発のサンドボックスで、同じ送信先の形に入れて作れることを確かめた |
| 1つの送信先で、プラットフォームのアカウントの範囲(@self)と、連結アカウントの範囲(@accounts)の両方を受ける | 受けられた。送信先の events_from に両方を入れて作れ、同じ送信先に、生産者のアカウントの登録で起きた v2 のイベント(プラットフォームのアカウントの範囲)と、支払いの v1 のイベント(連結アカウントの範囲)の両方が届けられた。ダッシュボードの送信先の一覧の「イベントの送信元」には、「連結アカウント」とだけ表示される |
| 生産者のアカウントの上の支払い、返金、不審請求、Checkout Session で、v1 の thin のイベントが記録されるか | 記録された。IF-049〜IF-052 の14の種類は、すべて起こせた。v1.checkout.session.completed は、ブラウザーで支払って起こした。v1.refund.failed は、返金が失敗するテスト用のカードで、返金の約2分後に起きた |
| イベントの、連結アカウント(context)と、指すもの(related_object) | context には、生産者のアカウントの ID が入り、related_object には、指すものの ID、種類、URL が入った。イベントは、Events v2 API を、連結アカウントの範囲(Stripe-Context)で読むと出た。プラットフォームのアカウントの範囲で読んで出た v1 のイベントは、v1.application_fee.created だけだった |
| 指すものを読み直す(fetchRelatedObject) | 読み直せた。返るのは、今の状態である(不審請求が作られたイベントから読み直すと、すでに勝った状態の不審請求が返った) |
| 受けると決めていない種類 | v1.payment_intent.created、v1.charge.succeeded、v1.charge.captured、v1.charge.updated、v1.charge.refund.updated、v1.charge.dispute.under_review も記録された |
| 届けられなかった知らせ | 送信先が受け取りを返さないと、Stripe は、間をおいて自動で送り直した(IF-045 の前提) |

公式ページで確かめたこと:

- v1 のリソースの thin のイベントは、2026年9月30日から正式に使える。種類の名前は、v1. で始まる(「Makes thin events for API v1 resources generally available」「Types of events」)。検証のサンドボックスで、申し込みなしに使えた。公式ページ「How events work」も、API v1 と API v2 のどちらのリソースも thin のイベントを作るとしている。

## 確認できた事実(2026-12-05 の追加、Issue #276)

検証のサンドボックスで、Issue #270 の確かめで作った生産者のアカウント(作った直後で、生産者が何も入力していないもの)を、方式検証のコード([spikes/stripe/](../../spikes/stripe/) の 03-account-status.ts)で読んだ。stripe のライブラリは 23.2.0 である。

| 確かめたこと | 結果 |
|---|---|
| 今の求め(requirements)の項目 | 27件で、どれも生産者の入力を待つもの(awaiting_action_from が user)だった。状態は past_due だった。Stripe の確認を待つもの(stripe)はなかった |
| 今の求めの要約の期限(summary.minimum_deadline) | 状態は past_due で、時刻は空(null)だった |
| カード決済と入金 | どちらも restricted(requirements_past_due)だった |
| これから必要になる情報(future_requirements) | 要約、有効になる日時、項目のどれもなかった |

stripe のライブラリ 23.2.0 の型では、項目ごとの期限(entries の minimum_deadline)は状態だけを持ち、時刻を持つのは要約の期限(summary.minimum_deadline.time)だけである。

検証のサンドボックスのダッシュボード(Workbench の Webhooks の送信先の作成)では、イベント宛先スコープを、「お客様のアカウント」と「連結アカウント」のどちらか1つしか選べず、両方を受けるには送信先を2つ作るよう表示された。そのため、1つの送信先で両方の範囲を受ける送信先(「決定」の13)は、API で作る(開発の進め方の「Stripe の知らせ(Webhook)」)。

## 影響とリスク

- 状態遷移の章の、仮押さえの「回」ごとの扱い(前の回の支払いを取り消してから、新しい回を始める)は、なくなった。1つの Checkout Session が持つ支払いは1つで、やり直しは、Stripe の中で行われる。支払いの操作の試み(ENT-015)は、Checkout Session を作る試みを記録する形に変えた。
- 購入者が、サイトの確かめを通さずに支払いを送ると、額が変わる前の Checkout Session で、仮押さえに成功することがある。払えるのは、サーバーが決めて本人に示した額だけで、注文にするかどうかは、仮押さえのあとに、サーバーが決める(「注文と支払い」の節の注記)。
- 領収書は、代金を確定する前には、開けない。税率ごとの消費税は、注文の確認にも出す(FR-067、IF-059)。
- 管理者(オーナー)は、アクセス解析を、Vercel の画面で見る。管理者には、読むだけの役割を渡す(IF-008)。
- メールを送るサービスが、二重に送らないための鍵を覚えているのは、24時間である。結果が分からなかった送信を、24時間を過ぎてから送り直すと、同じメールが2通届くことがある。届かないよりも害が小さいため、送り直しを続ける(IF-105)。
- 生産者の役割が外れた生産者にも、Stripe が情報を求めていることと、入金が止まったことを知らせる(IF-083、FR-260)。ただし、役割が外れた生産者には、Stripe の部品を使う許可を出さないため、サイトの中で情報を出す手段がない。退会できるのは、最後の発送から120日がたったあとで(NFR-003)、入金が残っている例は少ない。手段を作るかは、MVP のあとに決める。
- 実装のテストで確かめること:
  - ボタンを続けて押したときに、仮押さえが二重にならないか。
  - 終わらせる求めと、仮押さえの成功が、ほぼ同時に起きたときに、どちらか一方に決まるか。
  - どの種類の Stripe の知らせが、どの順で届くか(仮押さえの成功、失敗、Checkout Session の終わり、返金、不審請求、アカウントの状態)。生産者のアカウントの状態の知らせを、v1 の形と v2 の形のどちらで受けるか(IF-053)。「決定」の12で、v2 の形で受けると決めた。
  - Link を使わない指定を付けたときに、登録の枠が出なくなるか。
  - 領収書の見出しを、言語を ja にした Customer を付けると、日本語にできるか(MVP は、英語の見出しのままでよいとした)。
  - 残高の部品に、入金の一覧が出るか(IF-015)。入金を待つ必要があるため、Issue #222 で確かめる。
  - 生産者が何もしないとき、Stripe が、不審請求の証拠を自動でまとめて出すことがあるか(IF-035)。自動対応をオフにした設定で、提出方法が prefer_manual のままの不審請求が、期限に出されるかと、照会で提出方法を manual にできるか(「決定」の10)を、Issue #222 で確かめる。証拠のページ(IF-038)から出したときの中身は、「確認できた事実(2026-11-28 の追加、Issue #221)」のとおり確かめた。ファイルの項目を空にできるかも、Issue #222 で確かめる。
  - 証拠を出す期限を過ぎたあと、前から開いていた部品からの操作を、Stripe が断るか(IF-040)。期限を待つ必要があるため、Issue #222 で確かめる。
  - Speed Insights が、Cookie も、端末に残る識別子も書かないか(NFR-016)。サーバーから出来事を送ったときに、注文の完了が数えられるか(IF-007)。
  - 読むだけの役割で、Vercel の画面の、秘密の鍵の値が見えないか(IF-008)。
  - 運送会社の追跡のページを、伝票番号を付けたリンクで、直接開けるか(SCR-005)。開けない運送会社は、設定の値を、追跡の入口のページにする。
- 本番で確かめること(サンドボックスでは、確かめられない):
  - Apple Pay と Google Pay に入った JCB、ダイナースクラブ、ディスカバーのカードが、止める指定で止まるか。その支払いから、サーバーがカードのブランドを読めるか。
  - 日本の携帯電話会社のメールアドレスに、サイトのメールが届くか。
  - Checkout Session の期限の時刻から、Stripe が終わらせるまでの時間。設計は、サイトの期限の処理からも終わらせるため、この時間に頼っていない。
- 本番の Connect の不審請求の設定は、リリースのときに、検証のサンドボックスと同じにする(「決定」の9)。オフにすると、生産者が期限までに応じなかった不審請求は、負ける。
- 生産者のアカウントの状態の知らせ(「決定」の12)は、IF-049〜IF-052 の知らせと届く範囲が違うが、1つの送信先で両方の範囲を受けられるため、送信先と署名の鍵は、環境ごとに1つである(「決定」の13、IF-042、OPS-009)。
- 時刻の入った期限と、Stripe の確認を待つ求めは、サンドボックスで起こせず、確かめていない。要約の時刻が、Stripe の確認を待つ求めの期限を含むときは、その期限を生産者に示すことがある(「決定」の15)。期限がある場合と変わる場合は、置き換えた Stripe(基本設計書の TST-014)の単体テストで確かめる。
- 送信先に種類を入れ忘れると、その知らせは届かない。届かない知らせは、突き合わせ(IF-047)が拾う。送信先に入れた種類は、検証の環境で、人が確かめる(TST-020)。
- MVP のあとに足すもの(Issue に残す): Link(足す前に、Link に保存されたカードで、止める指定が働くことと、サーバーがブランドを読めることを確かめる)。

## 合意の記録

議事録_2026_1123、議事録_2026_1128、議事録_2026_1205

## 参考にした情報

- [Stripe: Create a Checkout Session](https://docs.stripe.com/api/checkout/sessions/create)
- [Stripe: Customize card brands](https://docs.stripe.com/payments/checkout/customization/card-brands)
- [Stripe: Process undelivered webhook events](https://docs.stripe.com/webhooks/process-undelivered-events)
- [Stripe: Use the Accounts v2 API in your existing integration](https://docs.stripe.com/connect/accounts-v2/migrate-integration)
- [Stripe: Account event types](https://docs.stripe.com/api/v2/core/accounts/event-types)
- [Vercel: Vercel Web Analytics](https://vercel.com/docs/analytics)
- [Vercel: Redacting Sensitive Data from Web Analytics Events](https://vercel.com/docs/analytics/redacting-sensitive-data)
- [Vercel: Speed Insights Configuration](https://vercel.com/docs/speed-insights/package)
- [Vercel: Access Roles](https://vercel.com/docs/rbac/access-roles)
- [Resend: Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys)
- [Resend: Event Types](https://resend.com/docs/dashboard/webhooks/event-types)
- [Stripe: Configure auto-respond settings for Smart Disputes](https://docs.stripe.com/disputes/smart-disputes/auto-respond)
- [Stripe: Smart Disputes](https://docs.stripe.com/disputes/smart-disputes)
- [Stripe: Adds the ability to choose how you submit a dispute response(変更の記録、2025-09-30)](https://docs.stripe.com/changelog/clover/2025-09-30/dispute-submission-method)
- [Stripe: 料金体系 & 手数料](https://stripe.com/jp/pricing)
- [Stripe: How events work](https://docs.stripe.com/event-destinations)
- [Stripe: Makes thin events for API v1 resources generally available(変更の記録、2026-09-30)](https://docs.stripe.com/changelog/endive/2026-09-30/thin-events-for-api-v1-resources-generally-available)
- [Stripe: Types of events](https://docs.stripe.com/api/v2/core/events/event-types)
- [Stripe: Charge SaaS fees to your connected accounts](https://docs.stripe.com/connect/integrate-billing-connect)
