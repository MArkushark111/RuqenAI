# RuqenAI Studio

Windows desktop client built with Tauri 2, React, TypeScript, Tailwind CSS and shadcn/ui. Rust uses reqwest for streaming Chat Completions requests and rusqlite for local chat storage.

## Start

Run the installer in release or launch the portable executable with WebView2Loader.dll beside it. Windows needs the Microsoft Edge WebView2 runtime. Studio has its own app identity and data directory.

Open Settings with Ctrl+, to manage keys. Keys saved here use Windows Credential Manager. The Rust client also looks up provider environment variables and the existing ~/.ruqenai/.env file. Removing a desktop key leaves those fallback sources intact. Model availability depends on the selected account. Studio checks for Ollama on localhost port 11434 at startup, when the window regains focus and when you open the model picker. Installed chat models appear under **Ollama Local** without an API key.

Select **Import from RuqenAI** to copy local JSON session messages and project folders once per session ID. This skips existing imports, tool logs and binary attachments. Deleting an imported chat in Studio leaves the source available to import again. The database is local, unencrypted, at %LOCALAPPDATA%/ai.ruqen.studio/studio.sqlite3. It includes attachment data. Sending a message shares the conversation and its attachments with the chosen provider.

## Provider directory

Settings lists the 89 entries from RuqenAI’s provider catalog. Of these, 27 have built-in chat URLs, six need an OpenAI-compatible base URL, and 56 are reference listings only. Configured indicates credentials or a local route are available. Refresh models to check access. A provider may require a deployment ID entered manually or may lack tool support.

For a custom connection, use HTTPS or a loopback HTTP address and include the API version path if required. Studio appends /models or /chat/completions. Each custom connection stores its address and optional bearer token together in Windows Credential Manager. Saving a blank token removes the previous token.

## Controls

- Open Appearance under Settings to toggle animations, the landscape, and timestamps. Older messages without a recorded send time omit the clock.
- Use the pencil under a prompt to edit it in a new branch. Send the revised prompt to save the branch. The original conversation remains available.

- Ctrl+N starts a chat. Ctrl+K searches chat titles and folders. Ctrl+B toggles the sidebar.
- Enter sends, Shift+Enter inserts a newline and Escape stops a reply. One generation can run at a time. Other chats can be browsed during generation.
- Chat uses messages and attachments. Plan can request directory listings and UTF-8 files. Build can additionally request file creation or replacement in existing directories. Project permissions default to Ask for approval. Approve for me allows listings, routine reads and new .md, .txt and .rst files with sensitive-path checks. Full access skips approval for supported project tools. Choices persist per folder. Plan remains read-only. Files read by tools are shared with the selected model. Agent turns are capped at 32 model rounds. Shell commands, browser automation, email and scheduling from the Electron app are outside this build.
- The title menu renames, pins, forks, moves, archives or deletes chats.

## Development

Use Node, npm, Rust and a Windows build toolchain. This build used the x86_64-pc-windows-gnu Rust target and MinGW. Run commands in TauriDesktopApp.

```powershell
npm ci
npm run tauri dev
npm run tauri build
```

For verification, run npm run test:rust, npm run test:ui and npm run test:native after building. UI tests need Playwright Chromium or CHROME set to the browser executable. Native tests build an isolated hidden WebView with in-memory SQLite and a loopback streaming fixture. These tests do not require a paid model or access to personal chats.

The provider marks are reused from the RuqenAI desktop client (@lobehub/icons-static-svg). Components under src/components/ui are adapted from the shadcn/ui New York registry. The UI bundles Inter and JetBrains Mono through Fontsource.
