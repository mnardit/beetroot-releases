# Beetroot

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Русский](README.ru.md) · [中文](README.zh.md) · [日本語](README.ja.md)

**[Beetroot 1.6.8](https://github.com/mnardit/beetroot-releases/releases/tag/v1.6.8)** · [Windows 版をダウンロード](https://github.com/mnardit/beetroot-releases/releases/latest) · [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) · [公式サイト](https://max.nardit.com/beetroot)

[Max Nardit](https://max.nardit.com) です。Windows のクリップボードの履歴を管理するために Beetroot を作りました。無料で使えて、ソースコードも公開しています。

さっきコピーしたものなら、Win+V で見つかります。では、先週の火曜日にコピーしたコマンドはどうでしょう。Beetroot なら、覚えている部分を入力して、コピー元のアプリで絞り込めます。見つけたら Enter で貼り付け。パソコンを再起動しても履歴は残ります。

## 1.6.8 で変わったこと

**タグ**。`Alt+G` でクリップにタグを付け、`Ctrl+G` でタグを選んで絞り込めます。検索欄に `#work` と入力してもかまいません。まだタグがない場合は、`work`、`personal`、`code`、`ideas` の 4 つが例として追加されます。名前の変更も削除も自由です。スターかタグを付けたクリップは自動削除の対象から外れます。

**いつもの入力方法で検索**。Beetroot を開いた直後から、日本語、中国語、韓国語を入力できるようにしました。フランス語、ドイツ語、スペイン語、ポーランド語のキーボード配列で、アクセント記号やデッドキー、AltGr がうまく使えない問題も直しました。不具合を知らせてくださった皆さん、ありがとうございます。

**画面をすっきりと**。クリップ一覧、設定、初回のガイドを作り直しました。ショートカットの表示も見つけやすくなりました。

## スクリーンショット

<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="ダークテーマで表示した Beetroot のクリップボード履歴" width="700">
</p>

<p align="center">
  <img src="docs/screenshots/tags.png" alt="クリップのタグを編集する画面" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="プレビューで画像を拡大したところ" width="46%">
</p>

## インストール

Windows 10 と 11 に対応しています。[x64 版インストーラー（.exe または .msi）](https://github.com/mnardit/beetroot-releases/releases/latest)を使うか、[Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) からインストールしてください。パッケージマネージャーを使う場合は、該当するコマンドを実行します。

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

## クリップを探して使う

`` Ctrl+` ``（Ctrl とバッククォート）を押したら、そのまま入力してください。メモに書いた言葉でも探せます。正規表現を使うときは `.*` をクリックします。例えば `#work invoice` と入力すると、`work` タグの付いたクリップから「invoice」を探せます。

Ctrl を押しながら複数のテキストをクリックすると、まとめて貼り付けられます。一覧でスペースキーを押すとプレビューが開きます。コードを読んだり、メモを書いたり、画像を拡大してドラッグしたりできます。

スクリーンショットから文字を取り出すには、画像を右クリックして「テキスト抽出 (OCR)」を選びます。文字認識はお使いのパソコン上で Windows が行います。

`Alt+T` で「変換」を開きます。行の並べ替えや重複行の削除はオフラインで使えます。翻訳や要約を使いたいときは「設定 > AI」で OpenAI、Gemini、Anthropic、DeepSeek、またはローカルモデルを設定してください。[AI の設定方法](docs/public/AI_SETUP.md) · [使い方](docs/public/USER_GUIDE.md)

## キーボードショートカット

最初のショートカットは、ほかのアプリを使っているときにも有効です。残りはクリップ一覧を開いた状態で使います。

| キー                    | 操作                                                       |
| ----------------------- | ---------------------------------------------------------- |
| `` Ctrl+` ``            | Beetroot の表示と非表示を切り替える                        |
| `↑` / `↓`               | クリップを選ぶ                                             |
| `←` / `→`               | 検索欄が空のときにタブを切り替える                         |
| `Enter` / `Ctrl+C`      | 貼り付け / コピー                                          |
| `Ctrl+1` ～ `Ctrl+9`    | 今の一覧の 1 ～ 9 番目のクリップを使う                     |
| `Space`                 | プレビューを開く、閉じる                                   |
| `Alt+S`                 | スターを付ける、外す                                       |
| `Alt+G` / `Ctrl+G`      | タグを編集する / タグで絞り込む                            |
| `Alt+T` / `Shift+F10`   | 変換メニュー / 右クリックメニューを開く                    |
| `Alt+P` / `Alt+F`       | ウィンドウを最前面に固定する / ポインターの近くに開く      |
| `Alt+Delete` / `Ctrl+Z` | 削除する / 直前の削除を取り消す                            |
| `Esc`                   | メニューを閉じる、検索欄を空にする、または Beetroot を隠す |

「設定 > ショートカット」で、呼び出しキーを変更できます。書式なしの貼り付け、最前面への固定、カーソル追従のキーもここで設定します。[ショートカット一覧](docs/public/KEYBOARD_SHORTCUTS.md)

## よくある質問

**どのデータがパソコンに残りますか？** Beetroot は利用状況を収集しません。履歴とタグは暗号化されていないローカルデータベースに、画像は PNG ファイルに保存します。クラウド AI を使うと、選んだクリップの全文または画像、入力した指示、Beetroot 側の指示、モデルの設定が指定先のサービスに送られます。メモ、タグ、ほかのクリップは添付しません。[プライバシーポリシー](PRIVACY.md)

**パスワードも保存されますか？** コピー元のアプリが監視や Windows のクリップボード履歴への記録を禁止した内容は保存しません。保存したテキストがパスワードやキーらしい場合、一覧とプレビューでは伏せて表示します。「表示」を押すと、保存されている原文を確認できます。特定のアプリを今後の記録から外すには、そのアプリのクリップを右クリックして「… からは保存しない」を選びます。コピーする前に監視を一時停止することもできます。

**API キーの保存先は？** 「設定 > AI」で「今すぐキーを保存」を押すと、Windows 資格情報マネージャーに保存されます。クラウドでの変換と「テスト」でこのキーを使います。テストではクリップを送りません。

**オフラインでも使えますか？** はい。履歴、検索、Windows の文字認識はオフラインで使えます。ダウンロード済みのモデルもローカルサーバーでオフライン実行できます。サーバーのログや転送の設定を確認してください。

**データはどこにありますか？** 既定のフォルダーは `%APPDATA%\com.beetroot.desktop\` です。現在の保存先は「設定 > データ」に表示されます。[フォルダーごとバックアップする](PRIVACY.md#exporting-clipboard-history)前に、通知領域のアイコンから Beetroot を終了してください。設定とキーは別の場所に保存されます。

**更新方法は？** 単体でインストールした場合は、起動後に GitHub で更新を確認します。インストールするタイミングは自分で選べます。「設定 > 一般」で自動確認をオフにできます。「情報」から手動での確認もできます。ストア版は Microsoft Store が更新します。

## 困ったときは

**ショートカットが反応しない。** 通知領域に Beetroot のアイコンがあるか確認してください。ほかのアプリとキーが重なっている場合は、設定で別の組み合わせを試してください。

**コピーはできたのに貼り付けられない。** 最前面に固定しているときや「コピーのみ」を選んでいるとき、元の入力欄が閉じたときに起こります。貼り付け先をクリックして `Ctrl+V` を押してください。管理者権限で実行中のアプリへの自動貼り付けは、Windows が制限することもあります。

**文字を認識できない。** Windows に対象の言語パックが入っているか確認し、文字がはっきり見える画像で試してください。

**更新に失敗する、または SmartScreen が表示される。** 1.0.5 以前のバージョンは手動で更新してください。[GitHub のリリースページ](https://github.com/mnardit/beetroot-releases/releases)からインストーラーを入手し、実行前に配布元を確認してください。Tauri の更新用署名と Windows の発行元署名は別のものです。[その他の質問](docs/public/FAQ.md)

## ご意見・不具合の報告

[不具合や機能のリクエストはこちらへ](https://github.com/mnardit/beetroot-releases/issues)。Beetroot のバージョン（「設定 > 情報」）、Windows のバージョン（`winver`）、再現手順を教えてください。スクリーンショットの個人情報やキーは隠してください。セキュリティに関する連絡は[非公開の窓口](SECURITY.md)へお願いします。

## 開発に参加する

翻訳やちょっとした修正も助かります。大きな変更を考えている方は、先に私に相談してください。ネイティブ部分の開発には Windows が必要です。フロントエンドのチェックは Linux と macOS でも実行できます。署名用のキーは不要です。

[ソースコード](https://github.com/mnardit/beetroot-releases) · [参加方法](CONTRIBUTING.md) · [設計](docs/architecture.md) · [ドキュメント](docs/public/index.md) · [変更履歴](CHANGELOG.md)

## ライセンスとクレジット

[Apache 2.0](LICENSE) の条件に従って、個人利用、商用利用、変更、再配布ができます。[作者](NOTICE) · [サードパーティーのライセンス](THIRD_PARTY_NOTICES.md) · [利用規約](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[フォントと SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
