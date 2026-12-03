<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/4643850f-2eff-4505-9bbb-8ad5dfdb1cd0

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## AutoCAD bridge connection

See [the AutoCAD bridge installation and recovery guide](./GUIDE_BRIDGE_AUTOCAD.md)
for new-machine setup, AutoCAD reinstall, verification, and troubleshooting.

The Flask backend communicates with a loopback HTTP listener hosted inside the
full AutoCAD .NET plugin; it does not use AutoCAD COM. The plugin updates its
document/command/save snapshot from AutoCAD events. Flask reads that snapshot
every 500 ms, and the frontend checks its watchdog endpoint sequentially without
overlapping requests. Use the header refresh button to recheck the real
connection. The watchdog publishes all drawings open in AutoCAD and marks the
active one. The Active Project label and drawing selector follow AutoCAD tab
changes, while selecting a drawing in the app activates that drawing.

Build both targets with `dotnet build acad_plugin\\KJLProToolsBridge\\KJLProToolsBridge.csproj -c Release`,
then install their bundles with `acad_plugin\\install_bundle.ps1`. The .NET 8
bundle targets AutoCAD 2025/2026 (2026 requires validation on a machine with
its managed API assemblies installed), and the .NET 10 bundle targets AutoCAD
2027. AutoCAD LT is not supported by this in-process plugin.

Version audits compare a SHA-256 fingerprint stored on plugin-imported block
definitions with the current library file. Older blocks without this fingerprint
are reported as untracked until they are synchronized from the library.

The Block Counter's XLSX export opens the browser's native save dialog and then
downloads the generated workbook. If that browser API is unavailable, the file
uses the browser's normal download behavior instead.
