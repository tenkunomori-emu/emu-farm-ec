# 要件から設計、テストへの対応表

要件定義書([01-requirements.md](01-requirements.md))で、フェーズが MVP の要件(機能要件と非機能要件)を、要件定義書と同じ順に並べ、設計のどこに対応しているかを示す。削除にした要件は入れない。

- 基本設計の列には、その要件に対応する基本設計書(02-basic-design.md)の ID か、ADR([adr/](adr/))の ID を書く。
- 単体テスト、結合テスト、E2E テストの列には、その要件を確かめるテストを、テストのファイルとテストの名前で書く。1つの要件に複数のテストがあるときは、`<br>` で区切る(基本設計書の TST-012)。
- 列の足し方と、列を埋める工程は、開発の進め方([CONTRIBUTING.md](../CONTRIBUTING.md#工程とゲート))の「工程とゲート」のとおりにする。検証方法と受入条件は、要件定義書の要件の表にだけ書き、この表には写さない。

| 要件 | 基本設計 | 単体テスト | 結合テスト | E2E テスト |
|---|---|---|---|---|
| FR-001 | SYS-034、ENT-006、IF-090、SCR-047 | `src/modules/producer/invitations.test.ts`「招待を送ると、招待されたメールアドレスに、招待を受ける画面のリンクを入れたメールが届く(FR-001、IF-090)」<br>`supabase/tests/database/producer_invitations.test.sql`「ログインを終えた管理者は、招待を送れる(FR-001)」 |  | `tests/e2e/producer-invitation.spec.ts`「生産者の一覧から招待を送り、送り直し、取り消す(FR-001、FR-004、FR-219、FR-230、FR-231)」 |
| FR-002 | SYS-034、TRN-034、ENT-005、SCR-032 | `src/modules/producer/consent.test.ts`「同意すると生産者の役割が付き、率は15%で、その会員のログインの状態をすべて終わらせる(FR-002、FR-253)」<br>`src/modules/producer/consent.test.ts`「生産者向けの利用規約に同意しないと、役割は付かない(FR-002)」<br>`supabase/tests/database/producer_consent.test.sql`「会員が同意すると、accepted」 |  | `tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」 |
| FR-003 | SYS-034、TRN-034、AUTH-014、AUTH-019、SCR-032 | `src/modules/producer/consent.test.ts`「パスワードを決めて同意すると、会員のアカウントが作られ、生産者の役割が付く(FR-003、FR-212、FR-255)」<br>`supabase/tests/database/producer_consent.test.sql`「会員でない人が同意すると、accepted」 |  | `tests/e2e/producer-consent.spec.ts`「会員でない人は、パスワードを決め、規約に同意すると、会員のアカウントが作られて生産者になり、Stripe のアカウントが作られる(FR-003、FR-005、FR-212、FR-255)」 |
| FR-004 | SYS-034 | `src/modules/producer/invitations.test.ts`「管理者のアカウントのメールアドレスには、招待を作らず、知らせも記録しない(FR-004)」<br>`supabase/tests/database/producer_invitations.test.sql`「管理者のアカウントのメールアドレスには、招待を送らない(FR-004)」<br>`supabase/tests/database/producer_invitations.test.sql`「管理者のメールアドレスのときは、招待もリンクも知らせも作らない(FR-004)」 |  | `tests/e2e/producer-invitation.spec.ts`「生産者の一覧から招待を送り、送り直し、取り消す(FR-001、FR-004、FR-219、FR-230、FR-231)」 |
| FR-005 | SYS-034、TRN-034、ENT-005、IF-009 | `src/modules/producer/stripe-account.serial.test.ts`「アカウントがない生産者に、生産者のページの URL を入れて作り、ID を記録する(IF-009、FR-005)」<br>`src/modules/producer/stripe-account.serial.test.ts`「同意の確定のあとは、同意した生産者だけを作る(ほかの生産者は、1時間ごとの処理に任せる)」<br>`src/modules/producer/stripe-account.serial.test.ts`「作れなかった生産者は ID を空のまま残し、5分を過ぎた次の回に作り直す(OPS-032)」<br>`supabase/tests/database/producer_stripe_account.test.sql`「ID が空の生産者には、記録する」 |  | `tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」<br>`tests/e2e/producer-consent.spec.ts`「会員でない人は、パスワードを決め、規約に同意すると、会員のアカウントが作られて生産者になり、Stripe のアカウントが作られる(FR-003、FR-005、FR-212、FR-255)」 |
| FR-006 | SYS-006、SYS-020、SYS-036、TRN-002、IF-001、IF-021、ADR-0004 |  |  |  |
| FR-007 | SYS-034、TRN-034、IF-009、ADR-0009 | `src/modules/stripe/producer-account.test.ts`「ダッシュボードなし、Stripe の手数料は生産者、マイナス残高の責任は Stripe の設定で作り、作ったアカウントの ID を返す(IF-009、FR-007〜FR-009)」 |  | `tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」 |
| FR-008 | SYS-034、TRN-034、IF-009、ADR-0009 | `src/modules/stripe/producer-account.test.ts`「ダッシュボードなし、Stripe の手数料は生産者、マイナス残高の責任は Stripe の設定で作り、作ったアカウントの ID を返す(IF-009、FR-007〜FR-009)」 |  | `tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」 |
| FR-009 | SYS-034、TRN-034、IF-009、ADR-0009 | `src/modules/stripe/producer-account.test.ts`「ダッシュボードなし、Stripe の手数料は生産者、マイナス残高の責任は Stripe の設定で作り、作ったアカウントの ID を返す(IF-009、FR-007〜FR-009)」 |  | `tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」 |
| FR-010 | SYS-034、TRN-035、IF-010、IF-011、IF-012、IF-020、IF-102、SCR-040、SCR-041、ADR-0009 | `src/modules/stripe/account-session.test.ts`「受け取りの登録(SCR-040)には、お知らせのバナーと登録の部品だけを入れ、銀行口座の入力を有効にする(IF-010、IF-020、FR-010)」<br>`src/modules/stripe/account-session.test.ts`「受け取りの設定(SCR-041)には、お知らせのバナーと、アカウントの管理の部品と、書類の部品だけを入れる(IF-011、IF-013、IF-020)」<br>`src/modules/stripe/account-session.test.ts`「入口(/producer)には、お知らせのバナーだけを入れる(IF-012、IF-020)」<br>`src/modules/producer/screen.test.ts`「生産者の Stripe のアカウントに、指定した画面の許可を作り、client_secret を返す(IF-020)」<br>`src/modules/producer/screen.test.ts`「生産者の役割が外れた生産者には、Stripe を呼ばずに not_producer を返す(IF-020)」<br>`src/modules/producer/screen.test.ts`「Stripe のアカウントがまだない生産者には、Stripe を呼ばずに no_stripe_account を返す」<br>`src/app/producer/actions.test.ts`「ログインしている生産者には、その画面の部品を使う許可の client_secret を返す」 |  | `tests/e2e/producer-screen.spec.ts`「Stripe のアカウントがまだない生産者は、注文の履歴から生産者の画面に移れ、受け取りの登録が準備中と示される(FR-148、TRN-034 の下の注記)」<br>`tests/e2e/producer-screen.spec.ts`「Stripe が情報を求めている生産者には、生産者の画面の入口に、期限と、注文できないことと、受け取りの登録へ進む案内を示す(IF-012、FR-260)」<br>`tests/e2e/producer-screen.spec.ts`「Stripe の部品のスクリプトが読み込めないときは、部品の場所に、読み込めないことを示す(IF-102、TST-039)」<br>`tests/e2e/producer-screen.spec.ts`「部品を使う許可を作れないときは、部品の場所に、読み込めないことを示す(IF-102、IF-020)」 |
| FR-011 | SYS-034、SYS-036、TRN-005、TRN-016、TRN-035、TRN-036、TRN-042、IF-012 | `src/modules/stripe/producer-account-status.test.ts`「登録を終えたアカウント(求めがなく、カード決済と入金が active)は、支払いの受け付けと入金が有効」<br>`src/modules/stripe/producer-account-status.test.ts`「カード決済が pending のときは、支払いの受け付けを有効にしない」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「役割を付けたときは、支払いの受け付けは無効で、求めも入金もない状態から始まる(「生産者のアカウント」の節)」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「支払いの受け付けが止まったときは、状態と、比べる記録を、同じ書き込みで書く(TRN-036)」<br>`src/modules/producer/stripe-account-state.serial.test.ts`「Stripe を読んでいる間に、ほかの処理が先に書いたときは、記録と Stripe を読み直して書く(古い状態で上書きしない)」 | `tests/integration/stripe-webhook.test.ts`「生産者のアカウントの状態の知らせを受けると、そのアカウントを読み直し、支払いの受け付けと入金を書く(IF-053、TRN-035)」 |  |
| FR-012 | SYS-034、ENT-005、SCR-039 |  |  |  |
| FR-013 | SYS-034、SCR-009、SCR-010、SCR-011 |  |  |  |
| FR-014 | SYS-034、ENT-005、SCR-039 |  |  |  |
| FR-015 | SYS-034、ENT-005、AUTH-039、SCR-048 | `supabase/tests/database/producer_fee_rate.test.sql`「オーナーは、率を変えられる(FR-015)」<br>`supabase/tests/database/producer_fee_rate.test.sql`「スタッフは、率を変えられない(FR-015)」<br>`supabase/tests/database/producer_fee_rate.test.sql`「2段階目を終えた生産者は、自分の率も変えられない(FR-015)」<br>`supabase/tests/database/producer_fee_rate.test.sql`「記録にないログインの状態(ログインしていない人)からは、率を変えられない(FR-015)」<br>`src/modules/producer/management.test.ts`「その人のログインの状態で読んだ詳細が、オーナーでないときは、書き込みの関数を呼ばずに断る(FR-015)」<br>`src/modules/producer/management.test.ts`「データベースの関数が断ったとき(オーナーでない)は、not_owner を返す(FR-015)」 |  | `tests/e2e/producer-detail.serial.spec.ts`「オーナーは、生産者の一覧から詳細を開き、率を変え、変えた記録を見られる(FR-015、FR-196、FR-279)」<br>`tests/e2e/producer-detail.serial.spec.ts`「スタッフは、生産者の詳細を見られるが、率を変える欄は出ない(FR-015、FR-196)」 |
| FR-018 | SYS-034、TRN-037、TRN-043、TRN-044、AUTH-039、SCR-048 |  |  |  |
| FR-019 | SYS-034、TRN-038、SCR-048 |  |  |  |
| FR-020 | SYS-005、SYS-025、SYS-035、ENT-009、SCR-037、SCR-038 |  |  |  |
| FR-021 | SYS-035、SCR-009、SCR-018 |  |  |  |
| FR-022 | SYS-035、ENT-009、SCR-038 |  |  |  |
| FR-023 | SYS-035、SCR-009 |  |  |  |
| FR-024 | SYS-035、ENT-009、SCR-038 |  |  |  |
| FR-025 | SYS-035、ENT-009、SCR-038 |  |  |  |
| FR-026 | SYS-035、TRN-002、SCR-018 |  |  |  |
| FR-027 | SYS-035、SCR-038 |  |  |  |
| FR-028 | SYS-035、ENT-005、SCR-039 |  |  |  |
| FR-029 | SYS-035、ENT-010、ENT-011、AUTH-039、SCR-050 |  |  |  |
| FR-030 | SYS-035、SCR-012 |  |  |  |
| FR-031 | SYS-035、SCR-008、SCR-009 |  |  |  |
| FR-032 | SYS-035、SCR-009 |  |  |  |
| FR-033 | SYS-035、TRN-047、ENT-009、SCR-037、SCR-038 |  |  |  |
| FR-034 | SYS-035、TRN-042、TRN-043、TRN-044、TRN-047、TRN-049、SCR-009 |  |  |  |
| FR-035 | SYS-035、TRN-042、TRN-043、TRN-044、TRN-047、TRN-049、SCR-018 |  |  |  |
| FR-036 | SYS-035、TRN-046、SCR-038 |  |  |  |
| FR-037 | SYS-035、ENT-009、SCR-038 |  |  |  |
| FR-038 | SYS-036、SCR-018 |  |  |  |
| FR-039 | SYS-036、ENT-013、SCR-009、SCR-018 |  |  |  |
| FR-040 | SYS-019、SYS-036、ENT-013、ENT-014、SCR-018 |  |  |  |
| FR-041 | SYS-036、SCR-018 |  |  |  |
| FR-042 | SYS-019、SYS-036、TRN-002、ENT-014 |  |  |  |
| FR-043 | SYS-019、SYS-036、TRN-002、ENT-014 |  |  |  |
| FR-044 | SYS-036、IF-016、IF-023、IF-024、SCR-018、ADR-0012 |  |  |  |
| FR-045 | SYS-036、IF-016、IF-023、SCR-018 |  |  |  |
| FR-046 | SYS-006、SYS-036、IF-001、IF-016、SCR-018 |  |  |  |
| FR-047 | SYS-036、TRN-002、IF-016、IF-021 |  |  |  |
| FR-048 | SYS-036、IF-059、SCR-018 |  |  |  |
| FR-049 | SYS-036、TRN-002、ENT-014 |  |  |  |
| FR-050 | SYS-022、SYS-036、TRN-002、TRN-049、SCR-018、ADR-0010 |  |  |  |
| FR-051 | SYS-022、SYS-036、TRN-002、ADR-0010 |  |  |  |
| FR-052 | SYS-022、SYS-036、TRN-005、TRN-008、TRN-009、TRN-010、TRN-012、TRN-013、ADR-0010 |  |  |  |
| FR-053 | SYS-036、TRN-001、IF-099、IF-100 |  |  |  |
| FR-054 | SYS-036、TRN-004、IF-017、SCR-034 |  |  |  |
| FR-055 | SYS-036、TRN-004、TRN-007、SCR-034 |  |  |  |
| FR-056 | SYS-036、TRN-005、TRN-008、SCR-034 |  |  |  |
| FR-057 | SYS-036、TRN-005、TRN-008 |  |  |  |
| FR-058 | SYS-036、SCR-034 |  |  |  |
| FR-059 | SYS-036、SCR-034 |  |  |  |
| FR-060 | SYS-036、SCR-034 |  |  |  |
| FR-061 | SYS-036、TRN-011、SCR-005、SCR-035 |  |  |  |
| FR-062 | SYS-036、TRN-010 |  |  |  |
| FR-063 | SYS-019、SYS-036、TRN-002、ENT-014 |  |  |  |
| FR-064 | SYS-036、TRN-004、TRN-007、ENT-014 |  |  |  |
| FR-065 | SYS-036、SCR-020、SCR-029 |  |  |  |
| FR-066 | SYS-036、ENT-014、AUTH-009、AUTH-015、AUTH-032、IF-004、IF-018、IF-056、IF-059、SCR-019、SCR-020 |  |  |  |
| FR-067 | SYS-036、IF-018、IF-022、IF-059、SCR-020、ADR-0012 |  |  |  |
| FR-068 | SYS-036、IF-018、IF-022 |  |  |  |
| FR-069 | SYS-036、TRN-006、TRN-007、TRN-008、IF-098、SCR-034 |  |  |  |
| FR-070 | SYS-036、TRN-011 |  |  |  |
| FR-071 | SYS-036、TRN-011、ENT-014、SCR-005 |  |  |  |
| FR-072 | SYS-036、TRN-009、SCR-020 |  |  |  |
| FR-073 | SYS-039、SCR-020 |  |  |  |
| FR-074 | SYS-036、SCR-018 |  |  |  |
| FR-075 | SYS-036、TRN-009、SCR-034 |  |  |  |
| FR-076 | SYS-036、TRN-009 |  |  |  |
| FR-077 | SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-078 | SYS-037、TRN-022、SCR-020、SCR-021 |  |  |  |
| FR-079 | SYS-037、TRN-022、TRN-056、SCR-020 |  |  |  |
| FR-080 | SYS-037、TRN-022、ENT-018、SCR-021 |  |  |  |
| FR-081 | SYS-037、TRN-022 |  |  |  |
| FR-082 | SYS-037、TRN-022、ENT-018、SCR-021 |  |  |  |
| FR-083 | SYS-005、SYS-025、SYS-037、TRN-022、ENT-018、ENT-019、SCR-021 |  |  |  |
| FR-084 | SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-086 | SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-087 | SYS-037、TRN-014、TRN-016、ENT-016、IF-017、SCR-036 |  |  |  |
| FR-088 | SYS-037、TRN-016、TRN-019、TRN-020、TRN-021、ENT-016、ENT-017、SCR-036 |  |  |  |
| FR-089 | SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-090 | SYS-019、SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-091 | SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-092 | SYS-037、TRN-012、TRN-015、ENT-016、SCR-036 |  |  |  |
| FR-093 | SYS-019、SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-094 | SYS-037、SYS-038、TRN-014 |  |  |  |
| FR-095 | SYS-037、TRN-012、TRN-017、TRN-018、TRN-019、ENT-016 |  |  |  |
| FR-096 | SYS-038、TRN-026、TRN-027、TRN-029、TRN-030、ENT-020 |  |  |  |
| FR-097 | SYS-038、SYS-040、TRN-027、TRN-029、TRN-030、IF-078、IF-095 |  |  |  |
| FR-098 | SYS-038、AUTH-039、IF-019、IF-030、SCR-003、SCR-034、ADR-0009 |  |  |  |
| FR-099 | SYS-038、TRN-028、TRN-031、TRN-032、TRN-033、ENT-020 |  |  |  |
| FR-100 | SYS-038、TRN-020、TRN-031、TRN-032、TRN-033、SCR-036 |  |  |  |
| FR-101 | SYS-036、SYS-037、TRN-012、SCR-034 |  |  |  |
| FR-102 | SYS-037、TRN-025、SCR-020 |  |  |  |
| FR-103 | SYS-037、TRN-014、SCR-035、SCR-036 |  |  |  |
| FR-104 | SYS-019、SYS-037、TRN-014、SCR-036 |  |  |  |
| FR-111 | SYS-037、TRN-014、TRN-015、TRN-017、ENT-016 |  |  |  |
| FR-112 | SYS-037、ENT-016 |  |  |  |
| FR-113 | SYS-037、TRN-024、ENT-018、SCR-034 |  |  |  |
| FR-114 | SYS-037、TRN-023、TRN-024、TRN-025、TRN-026、ENT-018 |  |  |  |
| FR-115 | SYS-034、SYS-037、TRN-039、TRN-040、TRN-044、TRN-058 |  |  |  |
| FR-116 | SYS-007、SYS-026、SYS-040、ENT-023、IF-002、IF-054、IF-105、IF-107、SCR-046、ADR-0012 | `src/modules/notification/send.test.ts`「登録の確認のメールを、知らせの id を鍵にして送り、送った日時を入れる」<br>`src/modules/notification/send.test.ts`「宛先を受け付けられなかったときは、届かなかった日時を入れ、送った日時は入れない(IF-107)」<br>`src/modules/notification/send.serial.test.ts`「届かなかった知らせは、送り直さない(IF-107)」<br>`src/modules/notification/mail-sender.test.ts`「422 の validation_error は、宛先を受け付けなかったとする(IF-107)」<br>`src/modules/notification/mail-sender.test.ts`「422 の validation_error でも、宛先のほかの欄の誤りは、送り直す(IF-105)」<br>`src/modules/notification/delivery-events.test.ts`「email.bounced を受けたら、届かなかった日時を入れる」<br>`src/modules/notification/delivery-events.test.ts`「email.suppressed を受けたら、届かなかった日時を入れる」<br>`src/modules/notification/delivery-events.test.ts`「email.failed を受けたら、届かなかった日時を入れる」<br>`src/modules/notification/delivery-events.test.ts`「同じ知らせを2回受けても、最初の日時が残る」<br>`src/lib/resend-webhook.test.ts`「署名のない知らせは、受け付けない」<br>`src/lib/resend-webhook.test.ts`「本文を変えた知らせは、受け付けない」<br>`src/app/api/webhooks/resend/route.test.ts`「署名の合わない知らせは、400 を返し、何も記録しない」<br>`supabase/tests/database/notification_undelivered.test.sql`「届かなかった知らせは、送り直す知らせに入らない」 | `tests/integration/undelivered-mail.test.ts`「署名を付けた email.bounced を入口に渡すと、送った知らせに届かなかった日時が入る」<br>`tests/integration/undelivered-mail.test.ts`「署名の合わない知らせは、入口で止まり、記録は変わらない」 | `tests/e2e/signup.spec.ts`「入力が正しければ、「確認のメールを送りました。」を示し、メールを送る(FR-139、FR-140、FR-142)」 |
| FR-117 | SYS-039、SCR-020、SCR-034 |  |  |  |
| FR-118 | SYS-005、SYS-025、SYS-039、ENT-021、ENT-022、SCR-020、SCR-034 |  |  |  |
| FR-119 | SYS-039、ENT-021、SCR-020、SCR-034 |  |  |  |
| FR-120 | SYS-039、SCR-020 |  |  |  |
| FR-121 | SYS-039、TRN-050、TRN-057、SCR-020、SCR-034 |  |  |  |
| FR-122 | SYS-039、TRN-052、TRN-057、SCR-020、SCR-034 |  |  |  |
| FR-123 | SYS-039、TRN-051、TRN-057、SCR-020、SCR-034 |  |  |  |
| FR-124 | SYS-036、SYS-040、TRN-002、IF-059 |  |  |  |
| FR-125 | SYS-036、SYS-040、TRN-011、IF-063、SCR-005 |  |  |  |
| FR-126 | SYS-037、SYS-040、TRN-014、TRN-015、TRN-017、TRN-020、IF-064 |  |  |  |
| FR-127 | SYS-039、SYS-040、TRN-024、IF-068、IF-075 |  |  |  |
| FR-128 | SYS-036、SYS-040、TRN-005、TRN-008、IF-061 |  |  |  |
| FR-129 | SYS-036、SYS-040、TRN-010、IF-061、IF-072 |  |  |  |
| FR-130 | SYS-036、SYS-040、TRN-002、IF-069 |  |  |  |
| FR-131 | SYS-037、SYS-040、TRN-022、IF-073 |  |  |  |
| FR-132 | SYS-036、SYS-040、IF-070 |  |  |  |
| FR-133 | SYS-036、SYS-040、IF-071 |  |  |  |
| FR-134 | SYS-036、SCR-033 |  |  |  |
| FR-135 | SYS-034、SYS-037、SYS-040、TRN-039、TRN-044、IF-080 |  |  |  |
| FR-136 | SYS-040、TRN-027、TRN-029、TRN-030、TRN-039、TRN-044、ENT-024、IF-094、IF-095、IF-096、SCR-046 |  |  |  |
| FR-137 | SYS-040、SYS-041、TRN-039、TRN-040、ENT-008、AUTH-039、IF-094、IF-095、IF-096、SCR-051、SCR-052、SCR-053、SCR-054 |  |  |  |
| FR-138 | SYS-037、SYS-041、TRN-039、AUTH-039、SCR-054 |  |  |  |
| FR-139 | SYS-033、AUTH-019、AUTH-044、SCR-022 | `src/modules/account/registration.test.ts`「新しいメールアドレスでは、アカウントを作り、1時間の期限のリンクと、登録の確認の知らせを記録する(FR-139、FR-140)」 | `tests/integration/member-registration.test.ts`「申し込み、メールのリンクで「登録を完了する」を押すと、会員になり、Supabase の認証で、申し込んだパスワードが使える(FR-139〜FR-141)」 | `tests/e2e/signup.spec.ts`「入力が正しければ、「確認のメールを送りました。」を示し、メールを送る(FR-139、FR-140、FR-142)」 |
| FR-140 | SYS-033、SYS-040、AUTH-003、IF-084 | `src/modules/account/registration.test.ts`「新しいメールアドレスでは、アカウントを作り、1時間の期限のリンクと、登録の確認の知らせを記録する(FR-139、FR-140)」<br>`src/modules/notification/send.test.ts`「登録の確認のメールを、知らせの id を鍵にして送り、送った日時を入れる」 | `tests/integration/member-registration.test.ts`「申し込み、メールのリンクで「登録を完了する」を押すと、会員になり、Supabase の認証で、申し込んだパスワードが使える(FR-139〜FR-141)」 | `tests/e2e/signup.spec.ts`「入力が正しければ、「確認のメールを送りました。」を示し、メールを送る(FR-139、FR-140、FR-142)」 |
| FR-141 | SYS-033、ENT-001、AUTH-017、AUTH-019、SCR-023 | `src/modules/account/registration.test.ts`「期限の中のリンクで、会員にし、同意した日時に、申し込んだ日時を入れる(FR-141、FR-212)」 | `tests/integration/member-registration.test.ts`「申し込み、メールのリンクで「登録を完了する」を押すと、会員になり、Supabase の認証で、申し込んだパスワードが使える(FR-139〜FR-141)」<br>`tests/integration/member-registration.test.ts`「「登録を完了する」を押す前は、サイトにログインできず、押したあとは、ログインでき、ログアウトできる(FR-141、FR-145、AUTH-012)」 |  |
| FR-142 | SYS-033、AUTH-003、SCR-022 | `src/app/(shop)/signup/actions.test.ts`「受け付けた応答を返してから、申し込みを処理し、メールを送る(FR-142)」 |  | `tests/e2e/signup.spec.ts`「入力が正しければ、「確認のメールを送りました。」を示し、メールを送る(FR-139、FR-140、FR-142)」 |
| FR-143 | SYS-033、SYS-040、AUTH-003、AUTH-019、IF-085 | `src/modules/account/registration.test.ts`「管理者のメールアドレスでは、アカウントを作らず、管理者のアカウントも消さず、会員に登録できない知らせを記録する(FR-143、IF-085)」 | `tests/integration/admin-entrance.test.ts`「管理者のメールアドレスで会員の登録を申し込むと、会員に登録できないメールが届き、管理者のアカウントとパスワードは変わらない(FR-143、IF-085)」 |  |
| FR-144 | SYS-033、SYS-040、AUTH-003、AUTH-019、IF-086 | `src/modules/account/registration.test.ts`「会員のメールアドレスでは、アカウントを作らず、すでに登録されている知らせを記録する(FR-144)」<br>`src/modules/notification/send.test.ts`「すでに登録されている知らせには、ログインのページへのリンクを入れる」 | `tests/integration/member-registration.test.ts`「会員のメールアドレスで申し込むと、登録の確認のリンクではなく、ログインのページへのリンクのメールが届く(FR-144)」 |  |
| FR-145 | SYS-033、AUTH-002、AUTH-006、AUTH-007、AUTH-033、AUTH-046、AUTH-047、SCR-024、SCR-025、SCR-028 | `src/modules/account/login.test.ts`「会員は、ログインでき、ログインの状態が記録される(FR-145、AUTH-029)」<br>`src/modules/account/login-cookie.test.ts`「このサイトの中のパスは、そのまま返す」<br>`src/modules/account/login-cookie.test.ts`「ほかのサイトへ移るものは、注文の履歴にする(オープンリダイレクトを防ぐ)」<br>`src/modules/account/login-cookie.test.ts`「ログインのページ自身は、注文の履歴にする」<br>`src/app/(shop)/login/actions.test.ts`「ほかのサイトへ移る戻り先は、受け付けず、注文の履歴へ移る」<br>`src/app/second-factor/actions.test.ts`「会員は、2段階目を終えたら、戻るページへ移る」<br>`src/modules/account/login-cookie.test.ts`「戻るページを、URL のクエリ next に付ける」<br>`src/modules/account/login-cookie.test.ts`「戻るページがないときは、何も付けない」<br>`src/lib/current-member.test.ts`「ログインを終えた会員には、会員の id を返す」<br>`src/lib/current-member.test.ts`「ログインしていない人は、開いたページを戻るページとして渡して、会員の入口へ移す」<br>`src/lib/current-member.test.ts`「ログインの途中の会員は、開いたページを戻るページとして渡して、2段階認証の確認へ移す(AUTH-013)」<br>`src/lib/current-member.test.ts`「管理者のログインの状態(%s)の人は、開いたページを戻るページとして渡して、会員の入口へ移す(AUTH-008)」<br>`src/lib/current-member.test.ts`「受け付けないログインの状態の人は、開いたページを戻るページとして渡して、会員の入口へ移す」<br>`src/lib/current-login.test.ts`「ログインの途中の人を通し、その段階を返す」<br>`src/lib/current-login.test.ts`「ログインしていない人は、戻るページを引き継いで、会員の入口へ移す」<br>`src/lib/current-login.test.ts`「ログインの途中が期限を過ぎている人は、戻るページを引き継いで、会員の入口へ移す」<br>`src/lib/current-login.test.ts`「戻るページがないときは、何も付けずに、会員の入口へ移す」<br>`src/lib/current-login.test.ts`「ログインを終えた会員は、戻るページへ移す」<br>`src/lib/current-login.test.ts`「ログインを終えた会員は、戻るページが受け付けないパスのとき、注文の履歴へ移す」<br>`src/lib/current-login.test.ts`「ログインを終えた管理者は、戻るページを使わず、管理者の画面へ移す」<br>`src/lib/current-login.test.ts`「ログインを終えた人(%s)を通し、アクセストークンとアカウントの種類を返す」<br>`src/lib/current-login.test.ts`「ログインしていない人は、手段のページを戻るページとして渡して、会員の入口へ移す」<br>`src/lib/current-login.test.ts`「ログインの途中の人は、手段のページを戻るページとして渡して、2段階認証の確認へ移す」<br>`src/lib/current-login.test.ts`「受け付けないログインの状態の人は、手段のページを戻るページとして渡して、会員の入口へ移す」<br>`src/app/second-factor/actions.test.ts`「ログインの途中でない、または、手段がないとき(%s)も、戻るページを引き継ぐ(AUTH-046)」<br>`src/app/second-factor/actions.test.ts`「ログインの状態の Cookie がないときは、戻るページを引き継いで、会員の入口へ移す(AUTH-046)」<br>`src/app/second-factor/actions.test.ts`「ログインの状態の Cookie がなく、戻るページもないときは、何も付けずに、会員の入口へ移す」<br>`src/lib/login-flow.test.ts`「手段を持つ会員は、生産者の画面へ戻す(手段を持つ会員は、生産者の役割を持つ会員だけである)」<br>`src/lib/login-flow.test.ts`「手段を持たない会員(2段階認証が要らない会員)は、注文の履歴へ戻す」<br>`src/lib/login-flow.test.ts`「管理者は、管理者の画面へ戻す」<br>`src/modules/account/login-cookie.test.ts`「期限まで1分より長ければ、更新しない」<br>`src/modules/account/login-cookie.test.ts`「期限まで1分以内か、期限を過ぎていれば、更新する」<br>`src/modules/account/login-cookie.test.ts`「期限が読めなければ、更新する」<br>`src/proxy.test.ts`「リフレッシュトークンの Cookie がないときは、更新を呼ばず、Cookie を変えない」<br>`src/proxy.test.ts`「アクセストークンの期限が十分に残っているときは、更新を呼ばず、Cookie を変えない」<br>`src/proxy.test.ts`「%s ときは、リフレッシュトークンと求めの送り元の IP アドレスで、更新を呼ぶ」<br>`src/proxy.test.ts`「更新できたときは、求めと応答の Cookie を新しいトークンに書き換え、応答の Cookie の期限を延ばす(AUTH-002、AUTH-033)」<br>`src/proxy.test.ts`「リフレッシュトークンが使えないときは、求めと応答の両方から、ログインの Cookie を消す」<br>`src/proxy.test.ts`「使えないと答えた場合のほかで更新できなかったとき(更新の結果が unavailable)は、Cookie を消さず、変えない(AUTH-047)」<br>`src/modules/account/login-refresh.test.ts`「新しいトークンが返ったときは、refreshed と新しいトークンを返す」<br>`src/modules/account/login-refresh.test.ts`「エラーコードが %s のときは、ステータスコードによらず、invalid を返す」<br>`src/modules/account/login-refresh.test.ts`「%s のときは、unavailable を返す」<br>`src/modules/account/login-refresh.test.ts`「エラーも新しいトークンも返らないときは、unavailable を返す」<br>`src/modules/account/login.test.ts`「形の正しくないリフレッシュトークンは、invalid を返す」<br>`src/modules/account/login.test.ts`「形は正しいが、Supabase の認証にないリフレッシュトークンは、invalid を返す」<br>`src/modules/account/login.test.ts`「形の正しくないリフレッシュトークンは、validation_failed を返す」<br>`src/modules/account/login.test.ts`「形は正しいが、Supabase の認証にないリフレッシュトークンは、refresh_token_not_found を返す」<br>`src/modules/account/login.test.ts`「ログアウトしたあとのリフレッシュトークンは、refresh_token_not_found を返す」<br>`src/modules/account/login.test.ts`「更新で置き換わった、2つ前のリフレッシュトークンを、10秒を過ぎてから使うと、refresh_token_already_used を返す」 | `tests/integration/member-registration.test.ts`「「登録を完了する」を押す前は、サイトにログインできず、押したあとは、ログインでき、ログアウトできる(FR-141、FR-145、AUTH-012)」 | `tests/e2e/login.spec.ts`「ログインしていないと、注文の履歴からログインのページへ移り、ログインすると注文の履歴へ戻り、ログアウトできる(FR-145、AUTH-031)」<br>`tests/e2e/login.spec.ts`「2段階認証が要らない会員が、ログインせずに2段階認証の手段のページを開くと、ログインのあとにそのページへ戻り、「サイトに戻る」は注文の履歴へ移る(FR-145、AUTH-046)」<br>`tests/e2e/login.spec.ts`「2段階認証が要る会員は、最初の手段を登録したあとの「サイトに戻る」で生産者の画面へ移り、ヘッダーの「アカウント」からログインすると、2段階目のあとに注文の履歴へ移る(FR-147、AUTH-007、AUTH-023、AUTH-046)」<br>`tests/e2e/login.spec.ts`「ヘッダーの「アカウント」からログインすると、注文の履歴へ移り、ログアウトのあとはログインのページが出る(FR-145、AUTH-006、AUTH-031)」<br>`tests/e2e/login.spec.ts`「画面のスクリプトが動く前にログインを送っても、注文の履歴へ移る(FR-145)」 |
| FR-146 | SYS-033、AUTH-008、AUTH-011、AUTH-012、AUTH-046、SCR-044 | `src/modules/account/login.test.ts`「管理者は、管理者の入口でパスワードを確かめると、ログインの途中になる(FR-146、AUTH-023、AUTH-029)」<br>`src/app/admin/login/actions.test.ts`「管理者の入口としてログインし、Cookie を置いて、2段階認証の確認へ移る(AUTH-008、AUTH-023)」 | `tests/integration/admin-entrance.test.ts`「管理者は、管理者の入口でパスワードを確かめるとログインの途中になり、会員の入口からはログインできない(FR-146、AUTH-011、AUTH-012、AUTH-023)」<br>`tests/integration/admin-entrance.test.ts`「会員は、管理者の入口からログインできず、パスワードの間違いと同じ結果になる(FR-146、AUTH-012)」 | `tests/e2e/admin-login.spec.ts`「管理者は、管理者の入口でパスワードを確かめると2段階認証の確認へ移り、管理者の画面は開けず、ログアウトできる(FR-146、AUTH-013、AUTH-023)」<br>`tests/e2e/admin-login.spec.ts`「会員は、管理者の入口からログインできず、パスワードの間違いと同じ表示になる(FR-146、AUTH-012)」 |
| FR-147 | SYS-033、AUTH-007、AUTH-008、AUTH-013、AUTH-022、AUTH-023、AUTH-046、SCR-025 | `src/app/second-factor/actions.test.ts`「コードの空白を除いて渡し、合ったら、新しいトークンを置き、印の Cookie を両方の入口のパスで消し、知らせを送って、管理者の画面へ移る(AUTH-027、FR-228)」<br>`src/app/(shop)/login/actions.test.ts`「2段階認証が要る会員は、2段階認証の確認へ移り、戻るページを渡す(AUTH-013、AUTH-023)」<br>`supabase/tests/database/producer_consent.test.sql`「役割が外れていない生産者の会員は、2段階認証が要る」<br>`supabase/tests/database/producer_consent.test.sql`「2段階目を終えていない生産者の会員は、求めのたびの確かめで、会員として受け付けない」<br>`src/modules/account/second-factor.test.ts`「形は正しいが違うコードは、間違いを1回数え、invalid_code を返す(AUTH-028)」<br>`src/modules/account/second-factor.test.ts`「違うコードで、間違いの数が止める数に届いたときは、locked を返す(AUTH-028)」<br>`src/modules/account/second-factor.test.ts`「ログインを終えた人がコードを送ったときは、not_pending を返し、間違いを数えない」<br>`src/modules/account/second-factor.test.ts`「2段階目の確認で、確認済みの手段がないときは、no_factor を返し、コードを送らない」<br>`src/modules/account/second-factor.test.ts`「2段階目の確認で、Supabase の認証が回数の制限で断ったときは、rate_limited を返し、間違いとして数えない」<br>`src/modules/account/second-factor.test.ts`「2段階目の確認で、コードは合ったが、データベースが2段階目を終えなかったときは、rejected を返す」<br>`src/modules/account/second-factor.test.ts`「Supabase の認証がアクセストークンを受け付けない(%s)ときは、ログインの途中でないものとして、not_pending を返す」<br>`src/modules/account/second-factor.test.ts`「ログインの途中の段階を返す関数は、ログインを終えた人には null を返す」<br>`src/modules/account/second-factor.test.ts`「2段階目の確認で、間違いが続いて止まっているときは、正しいコードでも、コードを送らずに locked を返す(AUTH-028)」<br>`src/modules/account/second-factor.test.ts`「2段階目の確認で、形の違うコードは、Supabase の認証に送らず、間違いとして数えずに、invalid_code を返す」<br>`src/modules/account/second-factor.test.ts`「アクセストークンにログインの状態の ID がないときは、ログインの途中でないものとして、not_pending を返す」<br>`src/modules/account/second-factor.test.ts`「メールアドレスのないアカウントは、ログインの途中でないものとして、not_pending を返す」<br>`src/modules/account/second-factor.test.ts`「ログインの途中の段階を返す関数は、アクセストークンにアカウントの ID がないときは、null を返す」 | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」 | `tests/e2e/second-factor.spec.ts`「手段のない管理者は、リンクを開いて認証アプリを登録すると、2つ目の登録を勧められ、管理者の画面に入れ、次からはコードでログインできる(FR-147、FR-227、FR-236、FR-247)」<br>`tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」<br>`tests/e2e/login.spec.ts`「2段階認証が要る会員は、最初の手段を登録したあとの「サイトに戻る」で生産者の画面へ移り、ヘッダーの「アカウント」からログインすると、2段階目のあとに注文の履歴へ移る(FR-147、AUTH-007、AUTH-023、AUTH-046)」<br>`tests/e2e/login.spec.ts`「ログインの途中の会員が、ヘッダーの「アカウント」から2段階認証の確認に移ると、2段階目のあとに注文の履歴へ移る(FR-147、AUTH-013、AUTH-023)」 |
| FR-148 | SYS-033、AUTH-007、SCR-033 | `src/lib/current-producer.test.ts`「生産者の役割がある会員には、会員の id と生産者の状態を返す」<br>`src/lib/current-producer.test.ts`「生産者の役割がない会員と、役割が外れた生産者には、ページがないことを示す」 |  | `tests/e2e/producer-screen.spec.ts`「Stripe のアカウントがまだない生産者は、注文の履歴から生産者の画面に移れ、受け取りの登録が準備中と示される(FR-148、TRN-034 の下の注記)」<br>`tests/e2e/producer-screen.spec.ts`「ログインしていない人は、生産者の画面を開くとログインのページに移り、生産者の役割がない会員は、ログインしても生産者の画面を開けない(AUTH-007、AUTH-030)」 |
| FR-149 | SYS-033、SYS-040、AUTH-003、AUTH-020、AUTH-027、AUTH-044、IF-087、SCR-026、SCR-027 | `src/modules/account/password-reset.test.ts`「新しいパスワードでログインでき、前のパスワードではログインできない(FR-149)」<br>`src/modules/account/password-reset.test.ts`「会員のメールアドレスには、再設定のリンクと知らせを記録する(FR-149、IF-087)」<br>`src/modules/account/password-reset.test.ts`「管理者のメールアドレスにも、再設定のリンクと知らせを記録する(FR-149)」 | `tests/integration/password-reset.test.ts`「申し込むと、登録したメールアドレスにリンクが届き、リンクから新しいパスワードを決めて、ログインできる(FR-149)」 | `tests/e2e/password-reset.spec.ts`「ログインのページの「パスワードを忘れたとき」から申し込むと、登録されているかによらず、同じ表示になる(FR-149、FR-152)」 |
| FR-150 | SYS-033、AUTH-017、AUTH-018、SCR-027 | `src/modules/account/password-reset.test.ts`「リンクは一度だけ使える(FR-150)」 | `tests/integration/password-reset.test.ts`「メールのリンクは一度だけ使え、使ったあとは、もう使えない(FR-150)」 |  |
| FR-151 | SYS-033、AUTH-016、SCR-027 | `src/modules/account/password-reset.test.ts`「期限を過ぎたリンクでは、パスワードを変えない(FR-151)」 |  |  |
| FR-152 | SYS-033、SCR-026 | `src/modules/account/password-reset.test.ts`「会員でないメールアドレスには、何も記録しない(FR-152)」<br>`src/app/password-reset/actions.test.ts`「登録されていないメールアドレスでも同じ応答を返し、メールは送らない(FR-152)」 | `tests/integration/password-reset.test.ts`「登録されていないメールアドレスでは、知らせを記録せず、メールは出ない(FR-152)」 | `tests/e2e/password-reset.spec.ts`「ログインのページの「パスワードを忘れたとき」から申し込むと、登録されているかによらず、同じ表示になる(FR-149、FR-152)」 |
| FR-153 | SYS-033、ENT-002、SCR-030 | `src/modules/account/member-addresses.test.ts`「複数保存し、更新し、消せる(FR-153)」<br>`src/modules/account/member-addresses.test.ts`「国番号付きの電話番号(+81)を、0で始まる国内の形に直す」<br>`src/modules/account/member-addresses.test.ts`「20件あるときは、保存しない」<br>`src/modules/account/member-addresses.test.ts`「ほかの画面で消された住所は、更新も削除もいつもの送り先にもできない」<br>`src/modules/account/member-addresses.test.ts`「ほかの会員の住所は、読めず、書き換えられない」<br>`supabase/tests/database/member_addresses.test.sql`「2つ目の住所を保存できる(FR-153)」<br>`supabase/tests/database/member_addresses.test.sql`「住所を更新できる(FR-153)」<br>`supabase/tests/database/member_addresses.test.sql`「住所を消せる(FR-153)」<br>`supabase/tests/database/member_addresses.test.sql`「21件目は、保存せず limit_reached を返す」<br>`supabase/tests/database/member_addresses.test.sql`「表に直接書いても、ほかの会員の住所は作れない」 |  | `tests/e2e/member-addresses.spec.ts`「2つ保存し、1つを更新し、いつもの送り先を替え、1つを消す(FR-153、FR-154)」<br>`tests/e2e/member-addresses.spec.ts`「入力に誤りがあると、項目ごとに示し、入れた値を残す」 |
| FR-154 | SYS-033、ENT-002、SCR-030 | `src/modules/account/member-addresses.test.ts`「いつもの送り先は1つで、替えると前のものが外れ、一覧の先頭に来る(FR-154)」<br>`src/modules/account/member-addresses.test.ts`「いつもの送り先を消すと、いつもの送り先なしになり、ほかの住所を選ばない」<br>`src/modules/account/member-addresses.test.ts`「更新でチェックを外すと、いつもの送り先なしになる」<br>`supabase/tests/database/member_addresses.test.sql`「いつもの送り先にすると、前のいつもの送り先は外れる(FR-154)」<br>`supabase/tests/database/member_addresses.test.sql`「いつもの送り先を消すと、いつもの送り先なしになる」 |  | `tests/e2e/member-addresses.spec.ts`「2つ保存し、1つを更新し、いつもの送り先を替え、1つを消す(FR-153、FR-154)」 |
| FR-155 | SYS-033、ENT-014、SCR-018 |  |  |  |
| FR-156 | SYS-036、ENT-013、ENT-014、AUTH-039、SCR-029 |  |  |  |
| FR-157 | SYS-033、AUTH-045、SCR-031 | `src/modules/account/withdrawal.test.ts`「パスワードを入れ直すと退会でき、送り先とアカウントが消え、同じメールアドレスで新しく申し込める(FR-157、FR-162、NFR-008、AUTH-034)」<br>`src/modules/account/withdrawal.test.ts`「パスワードが違うと退会せず、間違いを数える(AUTH-026、AUTH-045)」<br>`src/modules/account/withdrawal.test.ts`「パスワードの間違いが続いて止めている間は、正しいパスワードでも退会しない(AUTH-026、AUTH-045)」<br>`supabase/tests/database/member_withdrawal.test.sql`「生産者の役割を持たない会員は、退会できる(FR-157)」 |  | `tests/e2e/member-withdrawal.spec.ts`「パスワードを入れ直して退会すると、完了のページが出て、そのあとはログインできない(FR-157、FR-161、AUTH-045)」 |
| FR-158 | SYS-033、AUTH-009、AUTH-034 |  |  |  |
| FR-159 | SYS-034、TRN-041、TRN-059、SCR-031 |  |  |  |
| FR-160 | SYS-034、TRN-041、ENT-005 |  |  |  |
| FR-161 | SYS-033、TRN-041、TRN-045、ENT-001、AUTH-012、AUTH-031 | `src/modules/account/login.test.ts`「退会した会員は、パスワードの間違いと同じ結果になる(FR-161)」<br>`src/modules/account/withdrawal.test.ts`「退会すると、この画面とほかの画面のログインの状態が終わり、ログインできない(FR-161、AUTH-031)」<br>`src/modules/account/withdrawal.test.ts`「アカウントを消せなかったときも退会は終わり、アカウントが消えるまで、同じメールアドレスの申し込みを受け付けない(AUTH-038)」 | `tests/integration/member-withdrawal.test.ts`「退会したあと、同じメールアドレスで申し込むと、登録の確認のメールが届き、リンクで新しい会員になる。前の会員の行は、退会したまま残る(FR-161、FR-162)」 | `tests/e2e/member-withdrawal.spec.ts`「パスワードを入れ直して退会すると、完了のページが出て、そのあとはログインできない(FR-157、FR-161、AUTH-045)」 |
| FR-162 | SYS-033、AUTH-034、IF-084 | `src/modules/account/registration.test.ts`「退会した会員のメールアドレスでは、新しい申し込みとして扱う(FR-162)」<br>`src/modules/account/withdrawal.test.ts`「パスワードを入れ直すと退会でき、送り先とアカウントが消え、同じメールアドレスで新しく申し込める(FR-157、FR-162、NFR-008、AUTH-034)」 | `tests/integration/member-withdrawal.test.ts`「退会したあと、同じメールアドレスで申し込むと、登録の確認のメールが届き、リンクで新しい会員になる。前の会員の行は、退会したまま残る(FR-161、FR-162)」 |  |
| FR-163 | SYS-035、TRN-045、AUTH-039、SCR-008、SCR-009、SCR-010 |  |  |  |
| FR-164 | SYS-034、SCR-011、SCR-020 |  |  |  |
| FR-165 | SYS-036、TRN-045 |  |  |  |
| FR-166 | SYS-034、TRN-041、AUTH-039、SCR-011、SCR-020 |  |  |  |
| FR-167 | SYS-041、ENT-025 | `src/modules/admin/first-owner.serial.test.ts`「オーナーがいないときは、最初のオーナーを作る(FR-167)」<br>`src/modules/admin/first-owner.serial.test.ts`「オーナーがいるときは、作らず、作りかけたアカウントも残さない(FR-167)」 |  |  |
| FR-168 | SYS-041、ENT-026、AUTH-039、IF-091、SCR-057 |  |  |  |
| FR-169 | SYS-041 |  |  |  |
| FR-170 | SYS-041、ENT-025、AUTH-014、AUTH-019、AUTH-020、SCR-045 |  |  |  |
| FR-171 | SYS-033、SYS-041、ENT-003、AUTH-017、AUTH-018、SCR-045 |  |  |  |
| FR-172 | SYS-033、SYS-041、AUTH-016、SCR-045 |  |  |  |
| FR-173 | SYS-041、ENT-025、AUTH-035、AUTH-039、SCR-057 |  |  |  |
| FR-174 | SYS-041、AUTH-012、AUTH-031 |  |  |  |
| FR-175 | SYS-041、ENT-025、AUTH-039、SCR-057 |  |  |  |
| FR-176 | SYS-041、AUTH-030、AUTH-031 |  |  |  |
| FR-177 | SYS-035、TRN-048、ENT-009、AUTH-039、SCR-049 |  |  |  |
| FR-178 | SYS-035、TRN-048、AUTH-039、SCR-008、SCR-009 |  |  |  |
| FR-179 | SYS-035、TRN-048 |  |  |  |
| FR-180 | SYS-035、SYS-040、TRN-048、IF-082 |  |  |  |
| FR-181 | SYS-035、TRN-048、SCR-038 |  |  |  |
| FR-182 | SYS-035、TRN-048 |  |  |  |
| FR-183 | SYS-035、TRN-048、SCR-049 |  |  |  |
| FR-184 | SYS-035、TRN-048、ENT-012、SCR-049 |  |  |  |
| FR-185 | SYS-041、ENT-027、AUTH-039、SCR-006、SCR-017、SCR-020 |  |  |  |
| FR-186 | SYS-041、ENT-027、AUTH-039、SCR-006、SCR-017、SCR-034 |  |  |  |
| FR-187 | SYS-041、ENT-027、AUTH-039、SCR-006、SCR-017、SCR-033 |  |  |  |
| FR-188 | SYS-041、ENT-027、AUTH-039、AUTH-042、AUTH-043、SCR-006、SCR-017 |  |  |  |
| FR-189 | SYS-041、ENT-027、SCR-006、SCR-017 |  |  |  |
| FR-190 | SYS-041、SCR-006、SCR-017 |  |  |  |
| FR-191 | SYS-041、SCR-052 |  |  |  |
| FR-192 | SYS-040、SYS-041、IF-093 |  |  |  |
| FR-193 | SYS-041、ENT-028、SCR-052 |  |  |  |
| FR-194 | SYS-041、ENT-027、SCR-006、SCR-017、SCR-020 |  |  |  |
| FR-195 | SYS-041、ENT-027、SCR-017 |  |  |  |
| FR-196 | SYS-034、ENT-005、SCR-048 | `supabase/tests/database/producer_fee_rate.test.sql`「オーナーは、役割が外れた生産者を含む生産者を、役割が付いた順(新しい順)に読める(FR-196)」<br>`supabase/tests/database/producer_fee_rate.test.sql`「役割が外れた生産者の詳細も読める(FR-196)。会員のアカウントが消えているときは、メールアドレスは空である」<br>`src/modules/producer/management.test.ts`「その人のログインの状態で一覧を読み、空の列を null にして返す(FR-196)」<br>`src/modules/producer/management.test.ts`「登録の情報と、率を変えた記録を返す(FR-196、FR-279)」 |  | `tests/e2e/producer-detail.serial.spec.ts`「オーナーは、生産者の一覧から詳細を開き、率を変え、変えた記録を見られる(FR-015、FR-196、FR-279)」<br>`tests/e2e/producer-detail.serial.spec.ts`「スタッフは、生産者の詳細を見られるが、率を変える欄は出ない(FR-015、FR-196)」 |
| FR-197 | SYS-041、ENT-029、SCR-016 |  |  |  |
| FR-198 | SYS-041、ENT-029、AUTH-039、SCR-056 |  |  |  |
| FR-199 | SYS-039、AUTH-039、SCR-055 |  |  |  |
| FR-200 | SYS-039、AUTH-039、SCR-055 |  |  |  |
| FR-201 | SYS-041 |  |  |  |
| FR-202 | SYS-033、SYS-041、AUTH-014、AUTH-018 |  |  |  |
| FR-203 | SYS-035、TRN-048、SCR-049 |  |  |  |
| FR-204 | SYS-041、ENT-025、AUTH-035、AUTH-036、AUTH-037 |  |  |  |
| FR-205 | SYS-041、AUTH-035 |  |  |  |
| FR-206 | SYS-033、TRN-034 | `supabase/tests/database/producer_consent.test.sql`「退会した会員のメールアドレスへの招待は、会員がいないものとして返す(FR-206)」<br>`supabase/tests/database/producer_consent.test.sql`「退会した会員のアカウントには、生産者の役割を付けない(FR-206)」<br>`supabase/tests/database/producer_consent.test.sql`「退会した会員を指しているアカウントを渡しても、会員にしない(FR-206)」 |  |  |
| FR-207 | SYS-034、IF-014、IF-015、SCR-042 |  |  |  |
| FR-208 | SYS-036、SYS-040、TRN-009、IF-061 |  |  |  |
| FR-209 | SYS-034、SYS-040、TRN-037、TRN-043、IF-081 |  |  |  |
| FR-210 | SYS-034、SCR-010 |  |  |  |
| FR-211 | SYS-041、SCR-013、SCR-014、SCR-015 |  |  |  |
| FR-212 | SYS-033、ENT-001、SCR-022、SCR-032 | `src/modules/account/registration.test.ts`「同意がなければ、受け付けない(FR-212)」<br>`src/modules/account/registration.test.ts`「期限の中のリンクで、会員にし、同意した日時に、申し込んだ日時を入れる(FR-141、FR-212)」<br>`src/modules/producer/consent.test.ts`「購入者向けの利用規約とプライバシーポリシーに同意しないと、アカウントを作らない(FR-212)」 |  | `tests/e2e/signup.spec.ts`「入力に誤りがあれば、誤りの文を示し、入れた値を残す(FR-212)」<br>`tests/e2e/producer-consent.spec.ts`「会員でない人は、パスワードを決め、規約に同意すると、会員のアカウントが作られて生産者になり、Stripe のアカウントが作られる(FR-003、FR-005、FR-212、FR-255)」 |
| FR-213 | SYS-036、SCR-018 |  |  |  |
| FR-214 | SYS-034、TRN-037、TRN-038、SCR-048 |  |  |  |
| FR-215 | SYS-034、TRN-037、TRN-038、ENT-007、SCR-048 |  |  |  |
| FR-216 | SYS-035、TRN-047 |  |  |  |
| FR-217 | SYS-033、SYS-034、TRN-034、ENT-003、AUTH-017、AUTH-018、SCR-032 | `supabase/tests/database/producer_consent.test.sql`「一度使ったリンクでは、もう同意できない(FR-217)」 |  | `tests/e2e/producer-consent.spec.ts`「会員でない人は、パスワードを決め、規約に同意すると、会員のアカウントが作られて生産者になり、Stripe のアカウントが作られる(FR-003、FR-005、FR-212、FR-255)」 |
| FR-218 | SYS-033、SYS-034、TRN-034、AUTH-016、SCR-032 | `supabase/tests/database/producer_consent.test.sql`「期限を過ぎたリンクでは、同意できない」 |  |  |
| FR-219 | SYS-033、SYS-034、AUTH-014、AUTH-018 | `src/modules/producer/invitations.test.ts`「送り直すと、前のメールは送らず(IF-106)、新しいリンクのメールだけを送る(FR-219、FR-249)」<br>`src/modules/producer/invitations.test.ts`「あとの書き込みは先の確定を待ち、招待は1つ、使えるリンクも1つになる」<br>`supabase/tests/database/producer_invitations.test.sql`「送り直すと、前のリンクは使えなくなる(FR-219、FR-249)」<br>`src/modules/producer/invitations.test.ts`「一覧の行から送り直すと、同じ招待に新しいリンクを出し、前のメールは送らない(FR-219、FR-249、IF-106)」<br>`supabase/tests/database/producer_invitations.test.sql`「まだ受けられていない招待は、一覧の行から送り直せる(FR-219)」<br>`supabase/tests/database/producer_invitations.test.sql`「一覧の行から送り直すと、前のリンクは使えなくなり、新しいリンクだけが使える(FR-219、FR-249)」 |  | `tests/e2e/producer-invitation.spec.ts`「生産者の一覧から招待を送り、送り直し、取り消す(FR-001、FR-004、FR-219、FR-230、FR-231)」 |
| FR-220 | SYS-033、AUTH-016、SCR-023 | `src/modules/account/registration.test.ts`「期限を過ぎたリンクでは、会員にしない(FR-220)」 |  |  |
| FR-221 | SYS-035、TRN-048、SCR-049 |  |  |  |
| FR-222 | SYS-039、TRN-053、TRN-057、SCR-020、SCR-034 |  |  |  |
| FR-223 | SYS-034、SYS-040、TRN-038、IF-081 |  |  |  |
| FR-224 | SYS-035、SYS-040、TRN-048、IF-082 |  |  |  |
| FR-225 | SYS-036、IF-024、IF-025、SCR-018、ADR-0012 |  |  |  |
| FR-226 | SYS-033、AUTH-022、SCR-004、SCR-028 | `src/app/second-factor/methods/actions.test.ts`「追加を終えたら、新しいトークンを置き、登録の知らせを送って、手段の画面を開き直す(FR-226、FR-228)」<br>`src/modules/account/second-factor-name.test.ts`「手段の名前と発行者の名前に、同じ日時を入れる。コロンとスラッシュは入らない(FR-226、FR-247、SCR-004)」<br>`src/modules/account/second-factor-name.test.ts`「手段の名前から、認証アプリの行に出る発行者の名前を求める。番号も同じにする(FR-226、FR-247、SCR-004)」<br>`src/modules/account/second-factor-name.test.ts`「今の手段の名前と重なるときは、手段の名前と発行者の名前に同じ番号を付ける(FR-226、SCR-004)」<br>`src/modules/account/second-factor-methods.test.ts`「追加を始める操作は、not_signed_in を返し、手段を作らない」<br>`src/modules/account/second-factor-methods.test.ts`「追加を終える操作は、not_signed_in を返し、追加を記録しない」<br>`src/modules/account/second-factor-methods.test.ts`「違うコードは、間違いを1回数え、invalid_code を返す」<br>`src/modules/account/second-factor-methods.test.ts`「違うコードで、間違いの数が止める数に届いたときは、locked を返す」<br>`src/modules/account/second-factor-methods.test.ts`「間違いが続いて止まっているときは、正しいコードでも locked を返し、追加を記録しない」<br>`src/modules/account/second-factor-methods.test.ts`「追加の記録を%sときは、rejected と新しいトークンを返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sには、null を返す」<br>`src/modules/account/second-factor-methods.test.ts`「追加を始めるときに、Supabase の認証が%sときは、%s を返す」<br>`src/modules/account/second-factor-methods.test.ts`「追加を終える操作で、形の違うコードは、Supabase の認証に送らず、間違いとして数えずに、invalid_code を返す」<br>`src/modules/account/second-factor-methods.test.ts`「追加を終える操作で、%sときは、コードを送らず、間違いとして数えずに、restart を返す」<br>`src/modules/account/second-factor-methods.test.ts`「追加を終える操作で、Supabase の認証が手段を見つけられないときは、間違いとして数えずに、restart を返す」<br>`src/modules/account/second-factor-methods.test.ts`「追加を終える操作で、Supabase の認証が回数の制限で断ったときは、間違いとして数えずに、rate_limited を返す」 | `tests/integration/second-factor-methods.test.ts`「パスワードと今の手段のコードで確かめ直してから10分の間だけ、2つ目の手段を足せる。足すと登録の知らせを記録する(FR-226、FR-228、FR-251)」 | `tests/e2e/second-factor.spec.ts`「2つ目の手段を足すと、どちらの手段でもログインでき、1つを消すと、ほかの端末はログインを求められる(FR-226、FR-227、FR-244、FR-250、FR-251)」 |
| FR-227 | SYS-033、SCR-004、SCR-028 |  |  | `tests/e2e/second-factor.spec.ts`「手段のない管理者は、リンクを開いて認証アプリを登録すると、2つ目の登録を勧められ、管理者の画面に入れ、次からはコードでログインできる(FR-147、FR-227、FR-236、FR-247)」<br>`tests/e2e/second-factor.spec.ts`「2つ目の手段を足すと、どちらの手段でもログインでき、1つを消すと、ほかの端末はログインを求められる(FR-226、FR-227、FR-244、FR-250、FR-251)」 |
| FR-228 | SYS-033、SYS-040、AUTH-003、AUTH-024、IF-089 | `src/app/second-factor/actions.test.ts`「コードの空白を除いて渡し、合ったら、新しいトークンを置き、印の Cookie を両方の入口のパスで消し、知らせを送って、管理者の画面へ移る(AUTH-027、FR-228)」<br>`src/app/second-factor/methods/actions.test.ts`「追加を終えたら、新しいトークンを置き、登録の知らせを送って、手段の画面を開き直す(FR-226、FR-228)」<br>`src/app/second-factor/methods/actions.test.ts`「消したら、新しいトークンを置き、削除の知らせを送って、手段の画面を開き直す(FR-228、FR-244、FR-250)」 | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」<br>`tests/integration/second-factor-methods.test.ts`「パスワードと今の手段のコードで確かめ直してから10分の間だけ、2つ目の手段を足せる。足すと登録の知らせを記録する(FR-226、FR-228、FR-251)」<br>`tests/integration/second-factor-methods.test.ts`「パスワードと残す手段のコードで1つを消すと、ほかの画面のログインの状態が終わり、削除の知らせを記録する。最後の1つは消せない(FR-228、FR-244、FR-250、FR-251)」 |  |
| FR-229 | SYS-033、SYS-034、SYS-041、AUTH-018、AUTH-044、IF-090、IF-091、SCR-032、SCR-045 | `src/modules/producer/consent.test.ts`「招待されたメールアドレスにだけ新しいリンクが届き、使えるリンクがある間は、古いリンクから送らない」<br>`supabase/tests/database/producer_consent.test.sql`「期限を過ぎ、使えるリンクがない招待には、新しいリンクを送る」<br>`supabase/tests/database/producer_consent.test.sql`「使えるリンクがあるときは、古いリンクから押しても送らない」 |  | `tests/e2e/producer-consent.spec.ts`「期限の過ぎたリンクのページから、新しいリンクを送らせられる(FR-229)」 |
| FR-230 | SYS-034、SYS-041、ENT-006、ENT-026 | `supabase/tests/database/producer_invitations.test.sql`「ログインを終えた管理者は、まだ受けられていない招待を、最後に送った順に読める(FR-230)」<br>`supabase/tests/database/producer_invitations.test.sql`「一覧には、受けられた招待と取り消された招待を出さない」 |  | `tests/e2e/producer-invitation.spec.ts`「生産者の一覧から招待を送り、送り直し、取り消す(FR-001、FR-004、FR-219、FR-230、FR-231)」 |
| FR-231 | SYS-034、ENT-006、SCR-047 | `src/modules/producer/invitations.test.ts`「取り消すと、まだ送っていないメールは送らず(IF-106)、もう一度は取り消せない(FR-231)」<br>`supabase/tests/database/producer_invitations.test.sql`「管理者は、まだ受けられていない招待を取り消せる(FR-231)」<br>`supabase/tests/database/producer_invitations.test.sql`「受けられた招待は、取り消せない(FR-231)」<br>`src/modules/producer/invitations.test.ts`「取り消した招待は、古い一覧の行から送り直しても、招待を作り直さず、メールも送らない(FR-231)」<br>`supabase/tests/database/producer_invitations.test.sql`「取り消した招待は、一覧の行から送り直せない(FR-231)」 |  | `tests/e2e/producer-invitation.spec.ts`「生産者の一覧から招待を送り、送り直し、取り消す(FR-001、FR-004、FR-219、FR-230、FR-231)」 |
| FR-232 | SYS-041、ENT-026、SCR-057 |  |  |  |
| FR-233 | SYS-034、SYS-041、TRN-034、AUTH-014、AUTH-018、SCR-032、SCR-045 | `src/modules/producer/consent.test.ts`「取り消す前に開いた画面から同意しても、役割は付かず、アカウントも残らない(FR-233)」<br>`supabase/tests/database/producer_consent.test.sql`「取り消された招待では、同意できない」 |  |  |
| FR-234 | SYS-033、AUTH-024、SCR-048 |  |  |  |
| FR-235 | SYS-033、AUTH-024、SCR-057 |  |  |  |
| FR-236 | SYS-033、AUTH-023、AUTH-046、SCR-025、SCR-028 | `src/app/admin/login/actions.test.ts`「手段のない管理者には、手段を登録するためのリンクのメールを、応答のあとに送る(FR-248)」 | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」 | `tests/e2e/second-factor.spec.ts`「手段のない管理者は、リンクを開いて認証アプリを登録すると、2つ目の登録を勧められ、管理者の画面に入れ、次からはコードでログインできる(FR-147、FR-227、FR-236、FR-247)」<br>`tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」 |
| FR-237 | SYS-034、TRN-041 |  |  |  |
| FR-238 | SYS-033、SYS-038、TRN-027、TRN-029、TRN-030、AUTH-010、IF-019、IF-031、IF-078 |  |  |  |
| FR-239 | SYS-038、AUTH-010、AUTH-032、IF-019、IF-031、IF-038、SCR-043、ADR-0009 |  |  |  |
| FR-240 | SYS-033、SYS-038、ENT-003、AUTH-016、AUTH-018、AUTH-044、IF-031、IF-092、SCR-043 |  |  |  |
| FR-241 | SYS-038、AUTH-018、IF-040、SCR-043 |  |  |  |
| FR-242 | SYS-038、SYS-040、TRN-028、TRN-031、TRN-032、TRN-033、IF-079 |  |  |  |
| FR-243 | SYS-034、TRN-034、SCR-032 | `supabase/tests/database/producer_consent.test.sql`「管理者のアカウントのメールアドレスになった招待では、同意できない」 |  |  |
| FR-244 | SYS-033、AUTH-024、SCR-004、SCR-028 | `src/app/second-factor/methods/actions.test.ts`「消したら、新しいトークンを置き、削除の知らせを送って、手段の画面を開き直す(FR-228、FR-244、FR-250)」<br>`src/modules/account/second-factor-methods.test.ts`「削除は、not_signed_in を返し、手段を消さない」<br>`src/modules/account/second-factor-methods.test.ts`「コードの間違いで止まっているときは、削除は、正しいパスワードとコードでも locked を返し、手段を消さない」<br>`src/modules/account/second-factor-methods.test.ts`「削除の確かめ直しで、違うコードにより止める数に届いたときは、locked を返し、手段を消さない」<br>`src/modules/account/second-factor-methods.test.ts`「削除で、手段を%sときは、rejected と新しいトークンを返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sときは、パスワードを確かめずに、%s を返す」<br>`src/modules/account/second-factor-methods.test.ts`「確かめ直しのあとに、データベースが %s を返したときは、その結果と新しいトークンを返す」 | `tests/integration/second-factor-methods.test.ts`「パスワードと残す手段のコードで1つを消すと、ほかの画面のログインの状態が終わり、削除の知らせを記録する。最後の1つは消せない(FR-228、FR-244、FR-250、FR-251)」 | `tests/e2e/second-factor.spec.ts`「2つ目の手段を足すと、どちらの手段でもログインでき、1つを消すと、ほかの端末はログインを求められる(FR-226、FR-227、FR-244、FR-250、FR-251)」 |
| FR-245 | SYS-033、AUTH-031 |  |  |  |
| FR-246 | SYS-033、AUTH-031 | `src/modules/account/password-reset.test.ts`「再設定の前からのログインの状態を、すべて終わらせる(FR-246、AUTH-031)」 |  |  |
| FR-247 | SYS-033、ENT-003、AUTH-016、AUTH-023、SCR-004、SCR-028 | `src/modules/account/second-factor-name.test.ts`「手段の名前と発行者の名前に、同じ日時を入れる。コロンとスラッシュは入らない(FR-226、FR-247、SCR-004)」<br>`src/modules/account/second-factor-name.test.ts`「手段の名前から、認証アプリの行に出る発行者の名前を求める。番号も同じにする(FR-226、FR-247、SCR-004)」<br>`src/modules/account/second-factor.test.ts`「ほかのアカウントのリンクでは、登録を始めず、link_unusable を返す(FR-247)」<br>`src/modules/account/second-factor.test.ts`「ほかのアカウントのリンクでは、登録を終えず、link_unusable を返す(FR-247)」<br>`src/modules/account/second-factor.test.ts`「ログインを終えた人が登録のコードを送ったときは、not_pending を返す」<br>`src/modules/account/second-factor.test.ts`「間違いが続いて止まっているときは、正しいコードでも登録を終えず、locked を返す(AUTH-028)」<br>`src/modules/account/second-factor.test.ts`「最初の手段の登録で、形の違うコードは、Supabase の認証に送らず、間違いとして数えずに、invalid_code を返す」<br>`src/modules/account/second-factor.test.ts`「最初の手段の登録を始めるときに、Supabase の認証が回数の制限で断ったときは、rate_limited を返す」<br>`src/modules/account/second-factor.test.ts`「最初の手段の登録を終えるときに、Supabase の認証が回数の制限で断ったときは、rate_limited を返し、間違いとして数えない」<br>`src/modules/account/second-factor.test.ts`「最初の手段の登録で、コードは合ったが、データベースが2段階目を終えなかったときは、rejected を返す」<br>`src/modules/account/second-factor.test.ts`「形の違うリンクは、データベースで確かめずに、unusable を返す」<br>`src/modules/account/second-factor.test.ts`「退会した会員か外されたスタッフのリンクは、unusable を返す」<br>`src/modules/account/second-factor.test.ts`「最初の手段の登録を始めるときに、間違いが続いて止まっているときは、手段を作らずに locked を返す(AUTH-028)」<br>`src/modules/account/second-factor.test.ts`「最初の手段の登録を終えるときに、違うコードは、間違いを1回数え、invalid_code を返す(AUTH-028)」<br>`src/modules/account/second-factor.test.ts`「%sリンクは、unusable を返し、登録を始めない」 | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」<br>`tests/integration/second-factor.test.ts`「リンクを開いた画面でパスワードを入れたときは、新しいリンクを送らず、開いたリンクが使える(FR-248)。ほかの画面では登録できない(FR-247)」 | `tests/e2e/second-factor.spec.ts`「手段のない管理者は、リンクを開いて認証アプリを登録すると、2つ目の登録を勧められ、管理者の画面に入れ、次からはコードでログインできる(FR-147、FR-227、FR-236、FR-247)」<br>`tests/e2e/second-factor.spec.ts`「パスワードを入れた端末と別の端末でリンクを開くと、パスワードを求め、そのあとに登録できる(FR-247、FR-248)」 |
| FR-248 | SYS-033、SYS-040、AUTH-003、IF-088 | `src/app/admin/login/actions.test.ts`「手段のない管理者には、手段を登録するためのリンクのメールを、応答のあとに送る(FR-248)」 | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」<br>`tests/integration/second-factor.test.ts`「リンクを開いた画面でパスワードを入れたときは、新しいリンクを送らず、開いたリンクが使える(FR-248)。ほかの画面では登録できない(FR-247)」 | `tests/e2e/second-factor.spec.ts`「パスワードを入れた端末と別の端末でリンクを開くと、パスワードを求め、そのあとに登録できる(FR-247、FR-248)」 |
| FR-249 | SYS-033、ENT-003、AUTH-014、AUTH-018 |  | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」 |  |
| FR-250 | SYS-033、AUTH-031、SCR-028 | `src/app/second-factor/methods/actions.test.ts`「消したら、新しいトークンを置き、削除の知らせを送って、手段の画面を開き直す(FR-228、FR-244、FR-250)」 | `tests/integration/second-factor-methods.test.ts`「パスワードと残す手段のコードで1つを消すと、ほかの画面のログインの状態が終わり、削除の知らせを記録する。最後の1つは消せない(FR-228、FR-244、FR-250、FR-251)」 | `tests/e2e/second-factor.spec.ts`「2つ目の手段を足すと、どちらの手段でもログインでき、1つを消すと、ほかの端末はログインを求められる(FR-226、FR-227、FR-244、FR-250、FR-251)」 |
| FR-251 | SYS-033、AUTH-024、SCR-028 | `src/app/second-factor/methods/actions.test.ts`「コードの空白を除いて渡し、確かめ直しが通ったら、新しいトークンを置いて、手段の画面を開き直す(FR-251)」<br>`src/modules/account/second-factor-methods.test.ts`「確かめ直しは、not_signed_in を返し、パスワードを確かめない」<br>`src/modules/account/second-factor-methods.test.ts`「追加を始める操作は、reauthentication_required を返し、手段を作らない」<br>`src/modules/account/second-factor-methods.test.ts`「追加を終える操作は、正しいコードでも reauthentication_required を返し、追加を記録しない」<br>`src/modules/account/second-factor-methods.test.ts`「%sときは、追加の確かめ直しは、正しいパスワードとコードでも locked を返す」<br>`src/modules/account/second-factor-methods.test.ts`「追加の確かめ直しで、違うコードにより止める数に届いたときは、locked を返す」<br>`src/modules/account/second-factor-methods.test.ts`「確かめ直しを%sときは、not_signed_in と新しいトークンを返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sの確かめ直しで、形の違うコードは、パスワードを確かめずに、failed を返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sの確かめ直しで、パスワードが違うときは、パスワードの間違いを1回数え、コードを送らずに、failed を返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sの確かめ直しで、違うコードは、止める数に届かないときは、間違いを1回数え、failed を返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sの確かめ直しで、Supabase の認証がパスワードの確かめを回数の制限で断ったときは、rate_limited を返す」<br>`src/modules/account/second-factor-methods.test.ts`「%sの確かめ直しで、Supabase の認証がコードの確かめを回数の制限で断ったときは、間違いとして数えずに、rate_limited を返す」 | `tests/integration/second-factor-methods.test.ts`「パスワードと今の手段のコードで確かめ直してから10分の間だけ、2つ目の手段を足せる。足すと登録の知らせを記録する(FR-226、FR-228、FR-251)」<br>`tests/integration/second-factor-methods.test.ts`「パスワードと残す手段のコードで1つを消すと、ほかの画面のログインの状態が終わり、削除の知らせを記録する。最後の1つは消せない(FR-228、FR-244、FR-250、FR-251)」 | `tests/e2e/second-factor.spec.ts`「2つ目の手段を足すと、どちらの手段でもログインでき、1つを消すと、ほかの端末はログインを求められる(FR-226、FR-227、FR-244、FR-250、FR-251)」 |
| FR-252 | SYS-033、IF-088 |  | `tests/integration/second-factor.test.ts`「手段のない管理者は、リンクを開いた画面で手段を登録してログインを終え、次はコードでログインできる(FR-147、FR-236、FR-247〜FR-249、FR-228)」 |  |
| FR-253 | SYS-033、TRN-034、AUTH-013、AUTH-031 | `src/modules/producer/consent.test.ts`「同意すると生産者の役割が付き、率は15%で、その会員のログインの状態をすべて終わらせる(FR-002、FR-253)」<br>`supabase/tests/database/producer_consent.test.sql`「役割が付くと、その会員のログインの状態を、Supabase の認証とサイトの両方から消す(FR-253)」 |  | `tests/e2e/producer-consent.spec.ts`「会員が招待に同意すると生産者になり、Stripe のアカウントが作られ、ログインで2段階認証の設定を求められ、退会できない(FR-002、FR-005、FR-147、FR-253、TRN-041)」 |
| FR-254 | SYS-033、ENT-004、AUTH-024 |  |  |  |
| FR-255 | SYS-034、TRN-034、AUTH-014、AUTH-020 | `src/modules/producer/consent.test.ts`「パスワードを決めて同意すると、会員のアカウントが作られ、生産者の役割が付く(FR-003、FR-212、FR-255)」<br>`src/modules/producer/consent.test.ts`「他人が申し込んだ確認を待っているアカウントは消し、本人が決めたパスワードの新しいアカウントで会員にする(AUTH-019)」 |  | `tests/e2e/producer-consent.spec.ts`「会員でない人は、パスワードを決め、規約に同意すると、会員のアカウントが作られて生産者になり、Stripe のアカウントが作られる(FR-003、FR-005、FR-212、FR-255)」 |
| FR-256 | SYS-034、SYS-041、AUTH-018 | `supabase/tests/database/producer_consent.test.sql`「取り消された招待、受けられない招待、受けられた招待には、新しいリンクを送らない(FR-233、FR-256)」 |  |  |
| FR-257 | SYS-036、TRN-003、ENT-013、ENT-015、IF-101 |  |  |  |
| FR-258 | SYS-036、SYS-040、TRN-003、IF-060 |  |  |  |
| FR-259 | SYS-008、IF-003、IF-007、IF-008、IF-109、SCR-007、ADR-0012 |  |  |  |
| FR-260 | SYS-034、SYS-040、TRN-036、TRN-042、ENT-005、ENT-032、IF-083 | `src/modules/producer/stripe-account-state.serial.test.ts`「作った直後のアカウントを読み直すと、状態を書き、受け取りの登録を促す知らせを記録して、その id を返す(IF-083)」<br>`src/modules/producer/stripe-account-state.serial.test.ts`「送り直しでは、記録したあとに状態が変わっても、記録したときの中身で送る(IF-105)」<br>`src/modules/stripe/producer-account-status.test.ts`「Stripe の確認を待つ求めだけのときは、求めがないとし、期限も取らない」<br>`src/modules/stripe/producer-account-status.test.ts`「これから必要になる情報だけに生産者の入力を待つ求めがあるときも、求めがあるとし、要約の時刻を期限にする」<br>`src/modules/stripe/producer-account-status.test.ts`「今の求めと、これから必要になる情報の両方に期限があるときは、近いほうを期限にする」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「求めが、ない状態からある状態に変わると、知らせる(アカウントを作った直後の、受け取りの登録を促す1通)」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「期限が早まったときは、知らせる」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「期限が遅くなったときは、知らせない(期限の近い情報を出したあとに、残りの求めの期限になったとき)」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「入金が、有効から止まった状態に変わったときは、知らせる」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「支払いの受け付けが、有効から無効に変わったときは、知らせる(TRN-036)」<br>`supabase/tests/database/producer_stripe_account_state.test.sql`「支払いの受け付けと入金が止まり、求めと期限が付いても、知らせは1通にする」<br>`src/modules/notification/templates.test.ts`「期限があるときは、日本時間で期限を書く(FR-260)」<br>`src/app/api/webhooks/stripe/route.test.ts`「読み直して知らせを記録したときは、その知らせを送ってから、受け取ったと返す(IF-083、IF-045)」<br>`src/app/api/cron/every-day/route.test.ts`「生産者の Stripe のアカウントを突き合わせ、記録した知らせを送る(OPS-041、IF-083)」 |  | `tests/e2e/producer-screen.spec.ts`「Stripe が情報を求めている生産者には、生産者の画面の入口に、期限と、注文できないことと、受け取りの登録へ進む案内を示す(IF-012、FR-260)」<br>`tests/e2e/producer-screen.spec.ts`「生産者の画面のあいだを移ったときは、そのときの Stripe の状態を示し、求めがなく受け付けが無効のときは、Stripe の確認を待つ案内を示す(IF-012、FR-260)」 |
| FR-261 | SYS-036、TRN-002、ENT-014 |  |  |  |
| FR-262 | SYS-037、SYS-040、TRN-025、IF-074 |  |  |  |
| FR-264 | SYS-037、SYS-040、TRN-017、IF-076 |  |  |  |
| FR-265 | SYS-036、SYS-038、TRN-013、TRN-032 |  |  |  |
| FR-266 | SYS-038、SYS-040、TRN-027、TRN-029、TRN-030、ENT-020、IF-030、IF-031、IF-040、IF-078、SCR-034、SCR-043 |  |  |  |
| FR-267 | SYS-038、SYS-040、TRN-028、TRN-031、TRN-032、TRN-033、IF-079 |  |  |  |
| FR-268 | SYS-037、SYS-040、TRN-019、IF-065、IF-077 |  |  |  |
| FR-269 | SYS-039、TRN-019、TRN-054、TRN-057、SCR-020、SCR-034 |  |  |  |
| FR-270 | SYS-038、TRN-026、TRN-027、IF-078 |  |  |  |
| FR-271 | SYS-038、TRN-026、TRN-028、TRN-029 |  |  |  |
| FR-272 | SYS-037、SYS-038、SYS-040、TRN-026、IF-066 |  |  |  |
| FR-273 | SYS-034、SYS-040、TRN-040、IF-080 |  |  |  |
| FR-274 | SYS-039、TRN-055、TRN-057、SCR-020、SCR-034 |  |  |  |
| FR-275 | SYS-037、SYS-039、TRN-024、ENT-021、IF-068 |  |  |  |
| FR-276 | SYS-037、SYS-040、TRN-039、TRN-044、IF-067 |  |  |  |
| FR-277 | SYS-038、SYS-040、TRN-013、IF-062 |  |  |  |
| FR-278 | SYS-036、ENT-014、SCR-005、SCR-020 |  |  |  |
| FR-279 | SYS-034、ENT-033、SCR-048 | `supabase/tests/database/producer_fee_rate.test.sql`「変えると、操作したオーナー、日時、変える前と変えたあとの率が記録される(FR-279)」<br>`supabase/tests/database/producer_fee_rate.test.sql`「率を変えた記録を、新しい順に、操作したオーナーのメールアドレスとともに読める(FR-279)」<br>`src/modules/producer/management.test.ts`「登録の情報と、率を変えた記録を返す(FR-196、FR-279)」 |  | `tests/e2e/producer-detail.serial.spec.ts`「オーナーは、生産者の一覧から詳細を開き、率を変え、変えた記録を見られる(FR-015、FR-196、FR-279)」 |
| NFR-001 | SYS-004、SYS-033、AUTH-022 |  |  |  |
| NFR-002 | SYS-033、ENT-003、AUTH-016、AUTH-023 | `src/modules/account/registration.test.ts`「新しいメールアドレスでは、アカウントを作り、1時間の期限のリンクと、登録の確認の知らせを記録する(FR-139、FR-140)」<br>`src/modules/account/registration.test.ts`「期限を過ぎたリンクでは、会員にしない(FR-220)」 |  |  |
| NFR-003 | SYS-034、TRN-041、TRN-059、IF-047 |  |  |  |
| NFR-004 | SYS-036、TRN-060、ENT-014 |  |  |  |
| NFR-005 | SYS-036、ENT-014、ENT-018、ENT-019、ENT-021、ENT-022、ENT-027、ENT-028 |  |  |  |
| NFR-006 | SYS-034、ENT-005 |  |  |  |
| NFR-007 | SYS-041、ENT-027、ENT-028 |  |  |  |
| NFR-008 | SYS-033、TRN-041、ENT-001、ENT-002、AUTH-034 | `src/modules/account/withdrawal.test.ts`「パスワードを入れ直すと退会でき、送り先とアカウントが消え、同じメールアドレスで新しく申し込める(FR-157、FR-162、NFR-008、AUTH-034)」<br>`src/modules/account/cleanup.serial.test.ts`「退会したのに残っているアカウントを消し、会員の行は残す。退会していない会員のアカウントは消さない(AUTH-034、AUTH-038)」<br>`supabase/tests/database/member_withdrawal.test.sql`「保存した送り先が消える(NFR-008)」<br>`src/modules/account/withdrawal.test.ts`「送り先の保存が先のときは、退会が保存の確定を待ってから送り先を消し、送り先は残らない(NFR-008)」<br>`src/modules/account/withdrawal.test.ts`「退会が先のときは、送り先の保存が退会の確定を待ってから行ごとの決まりで止まり、送り先は残らない(NFR-008)」<br>`src/app/api/cron/every-hour/route.test.ts`「消せなかった退会した会員のアカウントの消し直しを含め、1時間ごとの処理をすべて呼ぶ(OPS-039、AUTH-038)」 | `tests/integration/member-withdrawal.test.ts`「退会の前に記録した、まだ送っていない知らせは、退会のあとに送らず、送らないと決めた日時を記録する(IF-106)」 |  |
| NFR-009 | SYS-023、SYS-042、IF-043、IF-047、IF-103、ADR-0012 | `supabase/tests/database/producer_stripe_account_state.test.sql`「同じ状態を読み直したときは、知らせない(Stripe の知らせが2回以上届いたとき、1日1回の突き合わせ)」<br>`src/modules/producer/stripe-account-state.serial.test.ts`「Stripe を読んでいる間に、ほかの処理が先に書いたときは、記録と Stripe を読み直して書く(古い状態で上書きしない)」<br>`src/modules/producer/stripe-account-state.serial.test.ts`「役割があり、Stripe のアカウントがある生産者を読み直し、記録した知らせの id を返す。役割が外れた生産者とアカウントがない生産者は読まない(IF-047)」<br>`src/modules/producer/stripe-account.serial.test.ts`「ID を記録したあと、そのアカウントを読み直して状態を合わせ、記録した知らせの id を返す(「生産者のアカウント」の節の注記)」<br>`src/app/api/webhooks/stripe/route.test.ts`「読み直しに失敗したときは、500 を返す(Stripe が送り直す。IF-045)」 |  |  |
| NFR-010 | SYS-002、SYS-023、SYS-042、IF-042 | `src/modules/stripe/event-notification.test.ts`「違う鍵で付けた署名は、受け付けない」<br>`src/modules/stripe/event-notification.test.ts`「署名のあとに本文が変えられたときは、受け付けない」<br>`src/modules/stripe/event-notification.test.ts`「署名がないときは、受け付けない」<br>`src/app/api/webhooks/stripe/route.test.ts`「署名が合わない知らせは、400 を返し、何もしない(IF-042)」 |  |  |
| NFR-011 | SYS-002、SYS-003、SYS-017、SYS-018、SYS-019、SYS-025、AUTH-030、AUTH-039、AUTH-040、AUTH-041 |  |  |  |
| NFR-012 | SYS-001、SYS-006、SYS-021、SYS-042、IF-001、IF-016、IF-028 |  |  |  |
| NFR-013 | SYS-004、SYS-033、AUTH-001、AUTH-005、AUTH-026、AUTH-027、AUTH-028 |  |  |  |
| NFR-014 | SYS-001、SYS-002、SYS-020、SYS-026、SYS-042、IF-020、OPS-006、OPS-007、OPS-008、OPS-009、OPS-010、OPS-011、OPS-012、OPS-013 |  |  |  |
| NFR-015 | SYS-008、IF-003、IF-004、IF-005、IF-029 |  |  |  |
| NFR-016 | SYS-008、IF-003、IF-006 |  |  |  |
| NFR-017 | SYS-008、SYS-016、IF-003、OPS-001、OPS-002、OPS-003、OPS-004、OPS-005 |  |  |  |
| NFR-018 | SYS-016、SCR-001 |  |  |  |
| NFR-019 | SYS-016、SCR-001、SCR-002 |  |  |  |
| NFR-020 | SYS-003、TRN-062、OPS-014、OPS-015、OPS-016、OPS-017、OPS-019、OPS-020、OPS-021、OPS-022、OPS-023、OPS-024、OPS-025、OPS-026、OPS-027、OPS-028 |  |  |  |
| NFR-021 | TRN-062、OPS-015、OPS-016、OPS-017、OPS-018、OPS-019、OPS-020、OPS-021、OPS-022、OPS-023、OPS-024、OPS-025、OPS-026、OPS-027、OPS-028 |  |  |  |
| NFR-022 | SYS-007、SYS-009、SYS-024、IF-002、IF-048、IF-054、IF-097、IF-105、IF-108、OPS-029、OPS-030、OPS-031、OPS-032、OPS-033、OPS-034、OPS-035、OPS-036、OPS-037、OPS-038、OPS-039、OPS-040、OPS-041、OPS-042、OPS-043、OPS-044、OPS-045、OPS-046、OPS-047、OPS-048、OPS-049 | `src/modules/notification/send.serial.test.ts`「送れなかった知らせを、同じ鍵で送り直す(IF-105)」<br>`src/modules/account/cleanup.serial.test.ts`「作ってから1時間を過ぎた、確認されなかった申し込みを、リンクと知らせごと消す(AUTH-019)」<br>`src/app/api/cron/every-5-minutes/route.test.ts`「秘密の値のない呼び出しと、違う値の呼び出しは、401 を返し、処理を呼ばない(TST-037)」<br>`src/app/api/cron/every-5-minutes/route.test.ts`「秘密の値が合う呼び出しは、メールの送り直しを呼び、成功を返す(OPS-035)」<br>`src/app/api/cron/every-5-minutes/route.test.ts`「メールの送り直しが例外を投げたときは、500 を返す」 |  |  |
| NFR-023 | SYS-009、SYS-024、TRN-061、ENT-023、AUTH-016、IF-027、IF-058、IF-104、IF-106、OPS-031、OPS-032、OPS-034、OPS-035、OPS-036、OPS-037、OPS-038、OPS-039、OPS-040、OPS-041、OPS-042、OPS-043 | `src/modules/notification/send.test.ts`「リンクの期限を過ぎていたら、送らず、送らないと決めた日時を入れる(IF-106)」<br>`src/modules/notification/send.serial.test.ts`「期限を過ぎたリンクのメールは、送り直さない(IF-106)」<br>`src/modules/account/cleanup.serial.test.ts`「使われたリンクと、期限を過ぎたリンクを、知らせごと消し、使えるリンクは残す(AUTH-018)」 |  |  |
