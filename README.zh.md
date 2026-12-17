<p align="center">
  <img src="docs/screenshots/hero-dark.png" alt="Beetroot — Windows 剪贴板管理器" width="700" />
</p>

<h1 align="center">Beetroot</h1>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases">源代码</a> · <a href="CONTRIBUTING.md">参与开发</a> · <a href="https://max.nardit.com">Max Nardit</a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><img src="https://img.shields.io/github/v/release/mnardit/beetroot-releases?label=version" alt="版本"></a>
  <a href="https://github.com/mnardit/beetroot-releases/releases"><img src="https://img.shields.io/github/downloads/mnardit/beetroot-releases/total" alt="下载量"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/price-free-brightgreen" alt="免费">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://github.com/mnardit/beetroot-releases/releases/latest"><strong>下载 Beetroot（免费）</strong></a> · <a href="https://apps.microsoft.com/detail/9ng50mkds58x">Microsoft Store</a> · <a href="https://max.nardit.com/beetroot">官网</a> · <a href="https://github.com/mnardit/beetroot-releases/releases">更新日志</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.de.md">Deutsch</a> · <a href="README.es.md">Español</a> · <a href="README.ru.md">Русский</a> · <b>中文</b> · <a href="README.ja.md">日本語</a>
</p>

我是 [Max Nardit](https://max.nardit.com)。Beetroot 是我为 Windows 写的一款剪贴板管理器，免费、开源。没有广告、试用期或付费档位。

找刚才复制的东西，按 `Win+V` 就挺方便。要找上周二复制的那条命令，可以在 Beetroot 里输入还记得的几个字，按来源应用筛选文本剪贴项，再按 `Enter` 粘贴。重启电脑后，历史记录也还在。

## 1.6.8 有哪些变化

**标签**。按 `Alt+G` 给剪贴项加标签，用 `Ctrl+G` 筛选，也可以直接搜索 `#work`。如果你还没有标签，Beetroot 会先加上 `work`、`personal`、`code` 和 `ideas` 这四个示例。可以改名，也可以删掉。自动清理时，标了星或加了标签的剪贴项都会保留。

**用你的语言直接输入**。现在一打开 Beetroot 就能直接输入中文、日文或韩文了。我还修好了法语、德语、西班牙语和波兰语键盘布局下重音符号、死键和 AltGr 的一些问题。谢谢大家把这些问题告诉我。

**界面更清楚了**。我重新设计了剪贴列表、设置和欢迎指南。现在更容易找到快捷键提示了。

## 截图

<p align="center">
  <img src="docs/screenshots/tags.png" alt="按标签筛选剪贴项" width="46%">
  <img src="docs/screenshots/preview-image.png" alt="在预览中放大图片" width="46%">
</p>

<details>
<summary>更多截图</summary>

|                                                                                    |                                                                                         |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| <img src="docs/screenshots/hero-light.png" alt="浅色主题" width="400">             | <img src="docs/screenshots/search.png" alt="高亮显示搜索结果中的匹配项" width="400">    |
| <img src="docs/screenshots/masked.png" alt="已遮住的密码和“显示”按钮" width="400"> | <img src="docs/screenshots/exclude-app.png" alt="排除某个应用的剪贴项" width="400">     |
| <img src="docs/screenshots/ai-menu.png" alt="AI 转换" width="400">                 | <img src="docs/screenshots/settings-appearance.png" alt="设置中的主题选项" width="400"> |

</details>

## 安装

适用于 Windows 10 和 11。可以下载 [x64 安装程序（.exe 或 .msi）](https://github.com/mnardit/beetroot-releases/releases/latest)，也可以从 [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) 安装。也可以用下面的命令通过包管理器安装。

```powershell
# WinGet
winget install MNardit.Beetroot

# Scoop
scoop bucket add beetroot https://github.com/mnardit/scoop-bucket
scoop install beetroot

# Chocolatey
choco install beetroot
```

界面有 26 种语言和 9 个主题可选。

## 查找和使用剪贴项

按 `Ctrl` 加数字 `1` 左边的键，就可以开始输入。搜索允许少量拼写错误，也会查找备注和窗口标题。点 `.*` 可以用正则表达式搜索。输入 `#work invoice` 可以在带有 `work` 标签的剪贴项里查找 invoice。

按住 `Ctrl` 依次点击多条文本，就能一起粘贴。在列表里按 `Space` 打开预览，可以看代码、写备注，也可以放大或拖动图片。想复制截图里的文字，右键点击截图，选择 **提取文本 (OCR)**。文字识别由 Windows 在本机完成。

按 `Alt+T` 打开 **转换** 菜单。给文本行排序、去掉重复行都可以离线完成。

要翻译、写摘要或使用自定义提示词，可以在 **设置 > AI** 里配置模型。你可以使用自己的 OpenAI、Gemini、Anthropic 或 DeepSeek API 密钥，也可以用 Ollama 或 LM Studio 运行本地模型。无需订阅 Beetroot。支持图片的云端和本地模型都能读取截图里的文字或描述图片。[AI 设置指南](docs/public/AI_SETUP.md) · [使用手册](docs/public/USER_GUIDE.md)

## 快捷键

第一组是全局快捷键，其余的在剪贴列表打开时使用。

| 按键                    | 操作                                |
| ----------------------- | ----------------------------------- |
| `Ctrl` + `1` 左边的键   | 显示或隐藏 Beetroot                 |
| `↑` / `↓`               | 选择剪贴项                          |
| `←` / `→`               | 搜索框为空时切换标签页              |
| `Enter` / `Ctrl+C`      | 粘贴 / 复制                         |
| `Ctrl+1` 至 `Ctrl+9`    | 粘贴或复制当前列表的前 9 项中的一项 |
| `Space`                 | 打开或关闭预览                      |
| `Alt+S`                 | 加星或取消星标                      |
| `Alt+G` / `Ctrl+G`      | 编辑标签 / 按标签筛选               |
| `Alt+T` / `Shift+F10`   | 打开转换菜单 / 右键菜单             |
| `Alt+P` / `Alt+F`       | 置顶窗口 / 在光标旁打开窗口         |
| `Alt+Delete` / `Ctrl+Z` | 删除 / 撤销最近的删除               |
| `Esc`                   | 关闭菜单、清空搜索或隐藏 Beetroot   |

在 **设置 > 快捷键** 里可以修改全局快捷键，设置粘贴纯文本的快捷键，也可以修改窗口置顶和跟随光标的快捷键。[全部快捷键](docs/public/KEYBOARD_SHORTCUTS.md)

## 常见问题

**哪些数据留在本机？** 我不收集使用统计数据或崩溃报告。历史记录和标签保存在未加密的本地数据库里，图片另存为 PNG 文件。使用云端 AI 时，你选择的服务商会收到所选剪贴项的完整文本或图片，以及你的提示词。请求不附带备注、标签或其他剪贴项。[隐私政策](PRIVACY.md)

**密码会被保存吗？** 如果来源应用明确禁止监控或禁止将内容加入 Windows 剪贴板历史记录，Beetroot 就会跳过这次复制。对于已经保存的内容，列表和预览会遮住疑似密码或密钥的文本。点 **显示** 就能看到保存的原文。要跳过某个应用今后复制的内容，右键点击它的一条记录，选择 **不保存来自 …… 的内容**。也可以在复制前暂停监控。重启 Beetroot 后会恢复监控。

**API 密钥存在哪里？** 在 Windows 凭据管理器里，和应用设置分开保存。在 **设置 > AI** 里点 **立即保存密钥**。云端转换和 **测试** 都会用到这个密钥。测试时不发送剪贴项。

**可以离线用吗？** 可以。历史记录和搜索都能离线使用。安装支持的 OCR 语言后，Windows 也能离线识别文字。安装时可能需要联网。下载好的模型也可以在本地服务器上离线运行。记得检查服务器的日志和请求转发设置。

**数据在哪个文件夹？** 默认是 `%APPDATA%\com.beetroot.desktop\`。实际位置请看 **设置 > 数据**。[备份整个文件夹](PRIVACY.md#exporting-clipboard-history)之前，请先从系统托盘退出 Beetroot。设置和密钥单独保存。请把数据文件夹放在本地，不要放在 OneDrive、Dropbox、Google Drive 或网络驱动器里。数据库的自动备份不包含图片和设置。

**能保留多少条历史记录？** 默认上限是 500 条，加星或带标签的剪贴项不算在内。设置里可选的最大数值是 1,000，Beetroot 也能读取已保存的上限值，最高为 10,000。清理会定期运行。想立即移除剪贴项，可以直接删除或清空历史记录。

**怎么更新？** 独立安装版启动后会去 GitHub 检查更新，由你决定何时安装。可以在 **设置 > 通用** 里关闭自动检查，也可以在 **设置 > 关于** 里手动检查。商店版由 Microsoft Store 更新。

## 遇到问题时

**按快捷键没反应。** 看看系统托盘里有没有 Beetroot 图标。其他应用可能占用了这个组合键，试试在设置里换一个。

**复制了，却没有粘贴。** 窗口置顶、启用 **仅复制** 或原来的输入框不再处于活动状态时，都可能出现这种情况。点一下要粘贴的位置，再按 `Ctrl+V`。如果目标应用以管理员身份运行，Windows 也可能阻止自动粘贴。

**没识别出文字。** 打开 Windows **设置 > 时间和语言 > 语言和区域**（Windows 10 中为 **语言**），检查是否已安装对应语言的 OCR 功能。也可以换一张更清晰的截图。

**更新失败。** 如果还在用 1.0.5 或更早的版本，请[下载最新安装程序](https://github.com/mnardit/beetroot-releases/releases/latest)手动更新。

**Windows SmartScreen 弹出警告。** Windows 不认识发布者时，可能会显示警告。Beetroot 会验证 Tauri 的更新签名。它和 Windows 的发布者签名不是一回事。请从 [GitHub 发布页](https://github.com/mnardit/beetroot-releases/releases)或 [Microsoft Store](https://apps.microsoft.com/detail/9ng50mkds58x) 下载 Beetroot。[更多解答](docs/public/FAQ.md)

## 反馈

欢迎[报告问题或提出建议](https://github.com/mnardit/beetroot-releases/issues)。请告诉我 Beetroot 版本（**设置 > 关于**）、Windows 版本（运行 `winver`）和复现步骤。发截图前请遮住私人内容和密钥。分享诊断信息前，请隐去应用名称和文件路径。安全问题请[私下报告](SECURITY.md)。

## 参与开发

欢迎帮忙翻译或修正小问题。改动比较大的话，请先跟我聊聊。原生部分的开发需要 Windows，前端检查也可以在 Linux 和 macOS 上运行。无需签名密钥。

[源代码](https://github.com/mnardit/beetroot-releases) · [贡献指南](CONTRIBUTING.md) · [架构](docs/architecture.md) · [文档](docs/public/index.md) · [更新日志](CHANGELOG.md)

## 许可和致谢

Beetroot 采用 [Apache License 2.0](LICENSE)。你可以在家里或工作中使用，也可以修改和分发。具体条款见许可证。作者：[NOTICE](NOTICE) · [第三方许可](THIRD_PARTY_NOTICES.md) · [使用条款](TERMS.md)

[Tauri 2](https://tauri.app/) · React 19 · TypeScript · Rust · SQLite

[字体和 SIL Open Font License](src/fonts/OFL.txt) · [Inter](https://github.com/rsms/inter) · [Open Sans](https://github.com/googlefonts/opensans) · [Montserrat](https://github.com/JulietaUla/montserrat) · [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) · [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)
