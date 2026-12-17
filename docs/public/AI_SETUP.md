# AI Setup Guide

Beetroot can translate text, summarize a clip or read an image. Choose a cloud provider and supply your own API key, or run a model locally. Only a requested AI transform sends clip content to the selected provider.

**Documentation scope:** Current source and the 1.6.8 GitHub installers. See the [documentation index](index.md).
**Last updated:** 2026-12-17

---

## Supported Providers

These are the choices in **Settings > AI**. Model availability and charges depend on your provider and account.

| Provider          | Models in Beetroot 1.6.8                                         |
| ----------------- | ---------------------------------------------------------------- |
| **OpenAI**        | `gpt-6-luna`, `gpt-6.1-terra`                                    |
| **Google Gemini** | `gemini-3.5-flash-lite`, `gemini-3.8-flash`                      |
| **Anthropic**     | `claude-haiku-5-5`, `claude-sonnet-5-5`                          |
| **DeepSeek**      | `deepseek-flash`, `deepseek-flash-thinking`                      |
| **Local LLM**     | A model served by Ollama, LM Studio or a compatible local server |

---

## Cloud Provider Setup

1. Choose your provider in **Settings > AI**. Pause monitoring before copying the key if you want to keep it out of history. Paste it into the API key field. Monitoring resumes when Beetroot restarts.
2. Click the disk icon (**Save key now**). Wait for **Key saved in Windows Credential Manager**.
3. Click **Test**. This checks the saved key with a model-list request, without sending clipboard content. Test is disabled while you have an unsaved key in the field.
4. Choose a model. Provider and model changes save automatically.

### OpenAI

Create a key at [platform.openai.com](https://platform.openai.com). Beetroot maps older saved model choices to their replacements on upgrade.

### Google Gemini

The [Gemini API terms](https://ai.google.dev/gemini-api/terms) require you to be at least 18. Check the data-use rules for your plan before sending a clip. Create a key at [aistudio.google.com](https://aistudio.google.com).

### Anthropic

Create a key at [console.anthropic.com](https://console.anthropic.com).

### DeepSeek

Create a key at [platform.deepseek.com](https://platform.deepseek.com). Both choices use `deepseek-flash`. The `-thinking` choice enables thinking. The other disables it. Beetroot sends image prompts to DeepSeek too. If the model rejects the image, switch to a model that accepts images or use Windows OCR for text.

---

## Local LLM Setup

Run a downloaded model on your computer without a cloud API key. Beetroot connects over loopback; check your server's logging, forwarding and network settings to keep processing local.

### Option 1: Ollama

1. Install [Ollama](https://ollama.com) and download a model. For example, run `ollama pull qwen3:8b`.
2. Start the server on port 11434.
3. In Settings > AI, select **Local LLM** and choose **Ollama**. Beetroot requests the model list automatically.
4. Click **Test** and select a model from the list.

### Option 2: LM Studio

[LM Studio](https://lmstudio.ai) provides a graphical interface for managing and running local models.

1. Download and install LM Studio from [lmstudio.ai](https://lmstudio.ai).
2. Download a model through the LM Studio interface.
3. Start the local server (LM Studio runs on port 1234 by default).
4. In Beetroot, open Settings > AI.
5. Select **Local LLM** as your provider.
6. Choose the **LM Studio** preset.
7. Click **Test** to check the connection and look up the model.

### Option 3: Custom Endpoint

1. Start an OpenAI-compatible server on this computer.
2. In Settings > AI, select **Local LLM** and choose **Custom**.
3. Enter the server root with or without `/v1`, for example `http://127.0.0.1:8080` or `http://127.0.0.1:8080/v1`. Use HTTP or HTTPS on `localhost`, `127.0.0.1` or `[::1]`. If you omit the scheme, Beetroot uses HTTP. Embedded credentials and redirects are not supported.
4. Click **Test**. Enter the model ID if needed. Press Enter or leave the field to save it.

Discovery uses `/v1/models`. Text requests use `/v1/chat/completions`. For images, Beetroot first tries `/api/chat` and can retry the image at `/v1/chat/completions` if the first route returns 404 or a JSON error response.

---

## Images and OCR

For image prompts, choose a model that accepts images. To extract text without sending an image to a model, right-click it and choose **Extract text (OCR)**. Windows OCR works offline once you install a supported OCR language. Installation may need internet access.

---

## Using AI Transforms

Once a provider is set up, there are two ways to transform a clip. For masked text, open Preview and choose **Reveal** before using the Transform panel.

### Method 1: Transform Panel

1. Select a text or image clip.
2. Press **Alt+T** (or right-click > Transform).
3. For text, the panel shows 8 built-in text transforms (UPPERCASE, lowercase, Title Case, Trim whitespace, Remove Spaces, Single Line, Sort Lines, Remove Duplicates) and your text prompts below. For images, it shows image prompts. A search field appears when there are 6 or more items.
4. Click an AI prompt. Beetroot sends the selected clip and instructions to your provider.
5. Beetroot saves the result in history and copies it to the clipboard. If the provider marks the answer as cut short, Beetroot rejects it.

### Method 2: Quick Access from Context Menu

1. Right-click a clip.
2. Look for the Quick Access prompts for that clip type. Masked text has no Quick Access prompts.
3. Click one to run the transform. The result goes into history and onto the clipboard.

> To enable Quick Access on a prompt, go to Settings > AI and check the box in the **Quick** column next to the prompts you use most often. Choose up to five text and five image prompts.

---

## Built-in Prompts

Beetroot comes with 10 text prompts and five image prompts. The text prompts are listed below.

| Prompt            | What it does                                         |
| ----------------- | ---------------------------------------------------- |
| Fix Grammar       | Corrects grammatical errors without changing meaning |
| Any to English    | Detects the language and translates to English       |
| Summarize         | Condenses text into 2-3 key sentences                |
| Make Professional | Rewrites in a clear, business-appropriate tone       |
| Format as Code    | Applies proper code indentation and formatting       |
| Bullet Points     | Converts text into a bulleted list                   |
| Simplify          | Rewrites in plain, simple language                   |
| Make Shorter      | Condenses to roughly half the length                 |
| Explain This      | Explains in simple terms for anyone                  |
| Extract Key Data  | Extracts names, dates, numbers, and URLs             |

The image prompts are **Read text**, **Describe image**, **Extract data**, **Summarize image** and **Translate image text**. Add your own text or image prompts in Settings > AI. The limit is 20 in total, including the 15 built-ins.

---

## Troubleshooting

| Problem                          | Solution                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Set API key in Settings"        | In Settings > AI, paste the selected provider's key, click **Save key now**, then **Test**.                                                                                          |
| "API key is invalid"             | Double-check your key. Make sure it matches the selected provider.                                                                                                                   |
| "Request timed out"              | Each transform request has a 90-second timeout for cloud providers or 180 seconds locally. Try shorter input. Key tests allow 15 seconds and local model discovery allows 5 seconds. |
| "Empty response"                 | The AI returned nothing. Try a different prompt or model.                                                                                                                            |
| "Text too long for AI transform" | Copy a shorter section (up to 100,000 UTF-8 bytes) as a new clip, then transform that clip. Images have a separate limit of 14,000,000 base64 bytes.                                 |
| Local LLM "Failed"               | Make sure your model server (Ollama or LM Studio) is running and the endpoint is correct.                                                                                            |

---

## Privacy

- A transform sends the full plain text of one clip or its base64-encoded image, the chosen prompt, a built-in instruction and model parameters. Cloud requests also use your saved key.
- Beetroot does not attach separate HTML formatting, notes, tags, app details, window titles or other clips. The prompt name can appear in local history and notifications. It is not a separate field in the provider request. Check everything visible in an image before sending it.
- Local LLM requests go to a loopback server. That server's own network activity and retention are outside Beetroot's control.
- Beetroot saves cloud API keys in Windows Credential Manager and sends each key only to its provider for tests and transforms. [Windows profile settings](../../PRIVACY.md#api-keys) can affect where keys are stored. Non-secret settings are stored separately in the WebView's `localStorage`.

---

_Last updated: 2026-12-17_
