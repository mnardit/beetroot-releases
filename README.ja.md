<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Beetroot — Windows用クリップボードマネージャー" width="700" />
</p>

<h1 align="center">Beetroot</h1>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases">ソースコード</a> · <a href="CONTRIBUTING.md">開発に参加</a> · <a href="https://max.nardit.com">Max Nardit</a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><img src="https://img.shields.io/github/v/release/mnardit/beetroot-releases?label=version" alt="バージョン"></a>
  <a href="https://github.com/mnardit/beetroot-releases/releases"><img src="https://img.shields.io/github/downloads/mnardit/beetroot-releases/total" alt="ダウンロード数"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/price-free-brightgreen" alt="無料">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><strong>Beetrootをダウンロード（無料）</strong></a> · <a href="https://apps.microsoft.com/detail/9ng50mkds58x">Microsoft Store</a> · <a href="https://max.nardit.com/beetroot">ウェブサイト</a> · <a href="https://github.com/mnardit/beetroot-releases/releases">変更履歴</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.ru.md">Русский</a> · <a href="README.zh.md">中文</a> · <b>日本語</b>
</p>

[Max Nardit](https://max.nardit.com) です。Windows のクリップボードの履歴を管理するために Beetroot を作りました。無料で使えて、ソースコードも公開しています。広告、試用期間、有料プランはありません。

さっきコピーしたものなら、`Win+V` で見つかります。先週の火曜日にコピーしたコマンドなら、Beetroot に覚えている部分を入力して、テキストのクリップをコピー元のアプリで絞り込んでください。`Enter` で貼り付けられます。パソコンを再起動しても履歴は残ります。

## 1.6.8 で変わったこと

**タグ**。`Alt+G` でクリップにタグを付け、`Ctrl+G` でタグを選んで絞り込めます。検索欄に `#work` と入力してもかまいません。まだタグがない場合は、`work`、`personal`、`code`、`ideas` の 4 つが例として追加されます。名前の変更も削除も自由です。スターかタグを付けたクリップは自動削除の対象から外れます。

**自分の言語でそのまま入力**。Beetroot を開いた直後から、日本語、中国語、韓国語を入力できるようにしました。フランス語、ドイツ語、スペイン語、ポーランド語のキーボード配列で、アクセント記号やデッドキー、AltGr がうまく使えない問題も直しました。不具合を知らせてくださった皆さん、ありがとうございます。

**画面をすっきりと**。クリップ一覧、設定、初回のガイドを作り直しました。ショートカットの表示も見つけやすくなりました。

## スクリーンショット

<p align="center">
  <img src="docs/screenshots/tags.png" alt="タグでクリップを絞り込む画面" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="プレビューで画像を拡大したところ" width="46%">
</p>

<details>
<summary>その他のスクリーンショット</summary>

|                                                                                              |                                                                                                               |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/hero-light.png" alt="ライトテーマ" width="400">                   | <img src="docs/screenshots/search.png" alt="検索に一致した箇所の強調表示" width="400">                        |
| <img src="docs/screenshots/masked.png" alt="伏せ字のパスワードと「表示」ボタン" width="400"> | <img src="docs/screenshots/exclude-app.png" alt="特定のアプリからのコピーを履歴から除外する画面" width="400"> |
| <img src="docs/screenshots/ai-menu.png" alt="AI による変換" width="400">                     | <img src="docs/screenshots/settings-appearance.png" alt="設定画面のテーマ一覧" width="400">                   |

</details>

## インストール

Windows 10 と 11 に対応しています。[x64 版インストーラー（.exe または .msi）](https://github.com/mnardit/beetroot-releases/releases/latest)を使うか、[Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) からインストールしてください。パッケージマネージャーを使う場合は、以下のいずれかを実行してください。

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

表示言語は 26 言語、テーマは 9 種類から選べます。

## クリップを探して使う

`Ctrl` と `1` の左隣のキー（JIS キーボードでは `半角/全角`）を押したら、そのまま入力してください。多少の打ち間違いがあっても検索でき、メモやウィンドウのタイトルも検索対象になります。正規表現を使うときは `.*` をクリックします。`#work invoice` と入力すると、`work` タグの付いたクリップから「invoice」を探せます。

`Ctrl` を押しながら複数のテキストクリップをクリックすると、まとめて貼り付けられます。一覧で `Space` を押すと、プレビューでコードを読んだり、メモを書いたり、画像を拡大してドラッグしたりできます。スクリーンショットから文字を取り出すには、画像を右クリックして「テキスト抽出 (OCR)」を選びます。文字認識はお使いのパソコン上で Windows が行います。

`Alt+T` で「変換」メニューを開きます。行の並べ替えや重複行の削除はオフラインで使えます。

翻訳や要約、独自のプロンプトを使うには、「設定 > AI」でモデルを設定してください。OpenAI、Gemini、Anthropic、DeepSeek にはご自身の API キーを使います。Ollama や LM Studio でローカルモデルを動かすこともできます。Beetroot のサブスクリプションは不要です。画像に対応したモデルなら、クラウドでもローカルでも、スクリーンショットの文字を読んだり画像の内容を説明したりできます。[AI の設定方法](docs/public/AI_SETUP.md) · [使い方](docs/public/USER_GUIDE.md)

## キーボードショートカット

最初のショートカットは、ほかのアプリを使っているときにも有効です。残りはクリップ一覧を開いた状態で使います。

| キー                      | 操作                                                               |
| ------------------------- | ------------------------------------------------------------------ |
| `Ctrl` + `1` の左隣のキー | Beetroot の表示と非表示を切り替える                                |
| `↑` / `↓`                 | クリップを選ぶ                                                     |
| `←` / `→`                 | 検索欄が空のときにタブを切り替える                                 |
| `Enter` / `Ctrl+C`        | 貼り付ける / コピーする                                            |
| `Ctrl+1` ～ `Ctrl+9`      | 表示中の一覧の 1 ～ 9 番目のクリップを貼り付ける、またはコピーする |
| `Space`                   | プレビューを開く、閉じる                                           |
| `Alt+S`                   | スターを付ける、外す                                               |
| `Alt+G` / `Ctrl+G`        | タグを編集する / タグで絞り込む                                    |
| `Alt+T` / `Shift+F10`     | 変換メニュー / 右クリックメニューを開く                            |
| `Alt+P` / `Alt+F`         | ウィンドウを最前面に固定する / カーソルの近くに開く                |
| `Alt+Delete` / `Ctrl+Z`   | 削除する / 直前の削除を取り消す                                    |
| `Esc`                     | メニューを閉じる、検索欄を空にする、または Beetroot を隠す         |

「設定 > ショートカット」で、呼び出しキーを変更できます。書式なしの貼り付け、最前面への固定、カーソル追従のキーもここで設定します。[ショートカット一覧](docs/public/KEYBOARD_SHORTCUTS.md)

## よくある質問

**どのデータがパソコンに残りますか？** 私は利用状況の統計やクラッシュレポートを収集していません。履歴とタグは暗号化されていないローカルデータベースに、画像は PNG ファイルに保存します。クラウド AI を使うと、選んだクリップの全文または画像とプロンプトが、指定したプロバイダーに送られます。メモ、タグ、ほかのクリップは添付しません。[プライバシーポリシー](PRIVACY.md)

**パスワードも保存されますか？** コピー元のアプリが監視や Windows のクリップボード履歴への記録を禁止した内容は保存しません。保存したテキストがパスワードやキーらしい場合、一覧とプレビューでは伏せて表示します。「表示」を押すと、保存されている原文を確認できます。特定のアプリを今後の記録から外すには、そのアプリのクリップを右クリックして「… からは保存しない」を選びます。コピーする前に監視を一時停止することもできます。Beetroot を再起動すると監視が再開します。

**API キーはどこに保存されますか？** 設定とは別に Windows 資格情報マネージャーに保存されます。「設定 > AI」で「今すぐキーを保存」をクリックしてください。クラウドでの変換と「テスト」で保存済みのキーを使います。テストではクリップを送りません。

**オフラインでも使えますか？** はい。履歴と検索はオフラインで使えます。Windows の文字認識も、対応する OCR 言語をインストールすればオフラインで使えます。インストールにはインターネット接続が必要な場合があります。ダウンロード済みのモデルも、ローカルサーバーならネットに接続せずに使えます。サーバーのログや転送の設定を確認してください。

**データはどこにありますか？** 既定のフォルダーは `%APPDATA%\com.beetroot.desktop\` です。現在の保存先は「設定 > データ」に表示されます。[フォルダーごとバックアップする](PRIVACY.md#exporting-clipboard-history)前に、通知領域のアイコンから Beetroot を終了してください。設定とキーは別の場所に保存されます。データフォルダーは OneDrive、Dropbox、Google Drive やネットワークドライブには置かないでください。データベースの自動バックアップに画像や設定は含まれません。

**履歴は何件まで残りますか？** 既定の上限は 500 件です。スターやタグの付いたクリップは別に残ります。設定画面で選べる最大の数値は 1,000 件ですが、保存済みの設定からは 10,000 件までの値を読み込めます。自動削除は定期的に行われます。すぐに消したい場合は、クリップを削除するか履歴を消去してください。

**どのように更新されますか？** 単体版は起動後に GitHub で更新を確認します。インストールするタイミングは自分で選べます。自動確認は「設定 > 一般」でオフにでき、「設定 > 情報」から手動で確認することもできます。ストア版は Microsoft Store が更新します。

## 困ったときは

**ショートカットが反応しないとき** 通知領域に Beetroot のアイコンがあるか確認してください。ほかのアプリとキーが重なっている場合は、設定で別の組み合わせを試してください。

**コピーはできたのに貼り付けられないとき** 最前面に固定しているときや「コピーのみ」を選んでいるとき、元の入力欄がアクティブでなくなったときに起こります。貼り付け先をクリックして `Ctrl+V` を押してください。管理者権限で実行中のアプリへの自動貼り付けは、Windows が制限することもあります。

**文字を認識できないとき** Windows の「設定 > 時刻と言語 > 言語と地域」（Windows 10 では「言語」）で対象言語の OCR がインストールされているか確認し、文字がはっきり見える画像で試してください。

**更新に失敗するとき** 1.0.5 以前のバージョンは、[最新版のインストーラー](https://github.com/mnardit/beetroot-releases/releases/latest)をダウンロードして手動で更新してください。

**Windows SmartScreen の警告が表示されるとき** Windows が発行元を認識できないと、警告が出ることがあります。Beetroot が確認する Tauri の更新用署名は Windows の発行元署名とは別のものです。Beetroot は [GitHub のリリースページ](https://github.com/mnardit/beetroot-releases/releases)または [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) から入手してください。[その他の質問](docs/public/FAQ.md)

## ご意見・不具合の報告

[不具合や機能のリクエストはこちらへ](https://github.com/mnardit/beetroot-releases/issues)。Beetroot のバージョン（「設定 > 情報」）、Windows のバージョン（`winver`）、再現手順を教えてください。スクリーンショットの個人情報やキーは隠してください。診断情報を共有する場合はアプリ名やファイルパスも伏せてください。セキュリティに関する連絡は[非公開の窓口](SECURITY.md)へお願いします。

## 開発に参加する

翻訳やちょっとした修正も助かります。大きな変更を考えている方は、先に相談してください。ネイティブ部分の開発には Windows が必要です。フロントエンドのチェックは Linux と macOS でも実行できます。署名用のキーは不要です。

[ソースコード](https://github.com/mnardit/beetroot-releases) · [参加方法](CONTRIBUTING.md) · [設計](docs/architecture.md) · [ドキュメント](docs/public/index.md) · [変更履歴](CHANGELOG.md)

## ライセンスとクレジット

Beetroot のライセンスは [Apache License 2.0](LICENSE) です。家庭でも仕事でも使えます。変更や再配布もできます。詳しくはライセンスをご覧ください。作者: [NOTICE](NOTICE) · [サードパーティーのライセンス](THIRD_PARTY_NOTICES.md) · [利用規約](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[フォントと SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
