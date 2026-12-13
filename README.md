# RuqenAI

Work on a project from **RuqenAI Studio** for Windows or the **OpenTUI CLI**. Start in Plan to review a proposed approach, then switch to Build to make changes. Choose a local Ollama model or configure a cloud provider.

## RuqenAI Studio

![RuqenAI Studio with its mountain backdrop, project navigation and prompt](docs/media/studio.png)

Review a plan, select **Yes, build it**, then follow the to-dos above the composer. Expand **Worked for** to inspect tool calls and line-by-line changes. Drag chats between projects or use the timeline to jump back to an earlier prompt.

![Studio model picker and thinking effort control](docs/media/studio-models.png)

Click the model to adjust thinking effort on supported models. Click its name again to switch models. Configure local STDIO or Streamable HTTP connections under **Settings → MCP servers**.

Studio uses Tauri v2, Rust, React and SQLite. See the [Windows build and setup guide](TauriDesktopApp/README.md). Studio stores chats separately. Use **Import from RuqenAI** to copy existing conversations.

## OpenTUI CLI

![OpenTUI showing the /models command](docs/media/opentui.png)

Launch `ruqenai` in a project folder to see that folder’s chats. Press **Shift+Tab** to switch between Plan and Build. Use `/models` to choose a model, `/provider` to set up a connection and `/compact` to condense a long conversation.

## Start

### Install from npm

Install the published CLI with npm. For the changes on this branch, follow the source instructions below.

```sh
npm install -g ruqenai
ruqenai
```

The CLI checks npm on startup and updates global npm installs when a newer release is available. Restart to use the new version. Linked checkouts keep their local build. Use `/autoupdate off` to disable automatic installation, `/update` for the release menu, or `ruqenai update --check` and `ruqenai update` from the shell.

Use `/theme` for colors and Ctrl+G for the sidebar, which starts closed. Click a prompt or use `/messages` to jump, revert tracked changes, copy text or fork a chat. In the model picker, Ctrl+F toggles a favorite and Ctrl+A opens provider setup.

### Run from source

The interactive CLI uses OpenTUI and requires Node.js 26.4 or newer. The launcher enables Node's experimental FFI automatically. From the project folder run

```sh
npm install
npm start
```

To use the Windows launcher, run `npm run build` and then `.\ruqenai.cmd`. If the CLI is installed or linked, use `ruqenai`. For local models, start Ollama and install a model before selecting it in Ruqenai.

Each launch opens a blue and white Build chat. Leaving a new tab before sending discards its draft and queued attachments. Original files stay on disk. Running replies continue in their tabs, marked by spinning dots. Use `/sessions` to reopen a saved conversation. Right-click a tab to rename, close or delete it.

Use `/eco` for green accents and low token use in the current chat. Click an activity summary to expand provider reasoning and tool calls. Speed uses output tokens divided by elapsed turn time, including tool work. A tilde marks estimates based on text length when the provider omits usage. The sidebar estimates context size and lists configured MCP servers, planned tasks and tracked edits.

## Providers and models

1. Enter `/provider` and select a provider. Ollama uses `http://127.0.0.1:11434` by default or the address set with `OLLAMA_HOST`.
2. For a cloud provider, paste its API key into the masked field. For a custom OpenAI-compatible service, enter the API base URL and its key if required.
3. Press Enter to save locally. Choose a model, or use **Check connection** in the provider menu.

`/model` lists models for the active provider. Click the current model or press Tab in an empty prompt to open the same picker. Use `/provider` or `/connect` to configure another provider or TinyFish web search.

Use `/model all` to browse chat providers or `ruqenai models all` for the full catalog. Catalog entries are shown when live discovery is unavailable.

The provider list contains **89 entries**. Of those, 33 provide chat connection profiles, including Ollama, native Anthropic and Gemini, NVIDIA NIM, other OpenAI-compatible services, and deployment profiles. The other 56 are catalog references. For deployment profiles such as Azure OpenAI, Bedrock, Vertex, Baseten, and RunPod, enter the base URL of your OpenAI-compatible deployment or gateway and its credentials. Use **Enter model ID** in the picker or `/model <provider> <model-id>` if the endpoint provides no model list.

Use `/provider zai` for an international Z.ai key and `/provider zhipu` for a China-region BigModel key. Both include GLM-5.3 and GLM-5.3-Flash in their catalogs. Z.ai Coding Plan users can set **API endpoint** to `https://api.z.ai/api/coding/paas/v4`. Model access depends on your account. [Z.ai connection guide](https://zcode.z.ai/en/docs/configuration)

To use NVIDIA NIM, enter `/provider nvidia` or set `NVIDIA_API_KEY` in your shell. Ruqenai uses NVIDIA’s hosted chat and model-list endpoints. Model availability depends on your NVIDIA account. [NVIDIA NIM API reference](https://docs.api.nvidia.com/nim/reference/llm-apis)

Keys saved in the provider picker go to `~/.ruqenai/.env`. Ruqenai migrates legacy keys from `~/.ruqenai/config.json` on startup. The Git ignore rules exclude dotenv files, local settings, and the private Obsidian vault.

Text attachments are sent as excerpts with the prompt. Images require a vision-capable model and use the selected provider's image format. If the provider rejects the first request, Ruqenai restores the draft and queues its attachments for retry.

`/effort` opens reasoning effort for the current model. Supported options include Off, Low, Medium, High, XHigh, and UltraCode. `/mode` opens **Ask permission**, **Approve for me**, and **Full access**.

`/settings` brings these controls together and includes a motion toggle. `/animations off` reduces motion and `/config show` prints settings with credentials and custom endpoints omitted.

To delete the current chat, use `/delete`. To delete any saved chat, including a closed one, press `Ctrl+L` and click **Delete** beside it or highlight it and press the Delete key. Choose **Delete permanently** to confirm. The tab × only closes the tab.

## Keyboard

| Key | Action |
| --- | --- |
| `Ctrl+P` | Find a slash command |
| `Ctrl+V` / `Ctrl+Y` | Paste text or attach clipboard files and images on Windows |
| `Shift+Tab` | Switch between Build and read-only Plan |
| `Ctrl+N` / `Ctrl+W` | New chat / close tab |
| `Ctrl+L` | Browse saved chats |
| `Ctrl+Tab` | Next chat, where the terminal forwards this key |
| `Shift+Enter` / `Ctrl+J` | Insert a line break |
| `Ctrl+O` | Choose a model |
| `Ctrl+T` | Choose reasoning effort |
| `Ctrl+G` | Toggle the sidebar on wide terminals |
| `Ctrl+R` | Expand or collapse activity groups |
| `Ctrl+U` | Open the effort picker, including UltraCode |
| `/` | Show matching commands above the prompt |
| `@` | Find a configured MCP server, installed plugin, or skill to mention |
| `Tab` | Fill the highlighted command or mention |
| `Esc` | Close a picker or cancel active work |
| `↑` / `↓` | Move in a picker or browse input history |
| `Page Up` / `Page Down` | Scroll the transcript |
| `Enter` | Send input or select a row |

## Tools and extensions

The Activity panel keeps completed plan steps marked `[x]` until the assistant starts a new plan or clears the list. Use `/cleartasks` to clear the current chat’s task list. When the assistant asks a question, choose an option, select **Type your own answer**, or press Esc to skip. Follow-up questions appear one at a time.

Type `@` in a prompt, then use the arrow keys and Tab to insert a mention such as `@mcp:project-tools`, `@plugin:my-plugin`, or `@skill:code-review`. You can also ask the assistant to register a local stdio MCP server or install a local MCP plugin from your workspace. Review and approve the command before Ruqenai saves the connector.

On a permission prompt, use **Y** to allow once, **A** to always allow when offered, or **N** to deny. For MCP, **Always allow** remembers the specific action. Changes to the connector configuration or tool arguments require fresh approval in Ask mode.

`/undo` removes the last chat turn and restores its tracked file edits. It stops if a tracked file has changed since the turn. Checkpoints cover the built-in file write and edit tools. Use `/undo chat` to rewind the conversation alone.

`/compact` asks the active model to summarize older messages for future replies. The full transcript stays available. Automatic compaction uses the same summarizer. Press Esc to cancel a manual compaction.

Use `/sessions` or `Ctrl+L` to switch saved chats. Wide terminals show chat tabs and a **+ New** button above the transcript.

OpenTUI shows chats from the current folder by default. Turn off **Current folder only** in `/settings` to see all chats, including older chats without a saved folder. `/workspace <path>` or `/cd <path>` changes folders and reopens the latest chat when scoping is enabled. Tools resolve paths against the active workspace. Use `/attach` to enter a path. Images require a vision-capable model. Text files are sent as excerpts.

- `/tools` lists tools. `/tools run <name> [json]` invokes one.
- `/skills` lists skills. Use `/skills create <name> <instructions>` to save a skill or `/skills run <name> <prompt>` to use it. A skill can also be a folder in `~/.ruqenai/skills/` named like its skill (for example `my-skill/`) containing `SKILL.md` with `name`, `description`, and optional `tags` frontmatter. Reference files, scripts, and assets beside it are read from that folder, so long workflows can keep their notes in separate files instead of one big Markdown file.
- `/agents` lists agent profiles. Use `/agents run <profile> <prompt>` to delegate a turn to a profile.
- `/mcp` lists configured servers. Use `/mcp <server>` to inspect its tools and `/mcp <server> <tool> [json]` to call one. The `mcpServers` object in `~/.ruqenai/mcp.json` maps each name to a local stdio `command` and optional `args`, `env`, and `description`.
- `/plugins` lists installed JSON manifests under `~/.ruqenai/plugins/`. Each may declare a `name`, a `description`, and a `mcpServers` object using the same format.

`/help all` prints the command list. Use `/attach <path>` to add file context, `/export <path>` to write a Markdown or JSON transcript, `/copy` to copy the latest response, or `/copy path` to copy the workspace path.

## Android companion

Build the CLI with `npm run build`, then start it with `node bin/ruqenai.js --lan`. In a second terminal, run `node bin/ruqenai.js pair` to display the code. On the same Wi-Fi network, open the Android app and paste the code to pair. It discovers and reconnects to the paired PC automatically. See [Android build and setup](android/README.md).

## Headless CLI

`ruqenai run` streams the answer to stdout and sends provider errors to stderr with a nonzero exit code.

Use `--profile <profile>` or `--skill <skill>` to set the instructions for one invocation. `--permission ask|approve|full` applies to that invocation, and `--yolo` is equivalent to `--permission full`.

```sh
ruqenai run "Explain event-driven architecture"
ruqenai run "Summarize this code" -p ollama -m qwen2.5:7b
ruqenai doctor
ruqenai models
ruqenai providers
```
