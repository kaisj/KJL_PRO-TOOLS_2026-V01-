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

The backend watchdog checks the active AutoCAD drawing about every 250 ms and
tolerates transient COM failures for up to 20 seconds before reporting AutoCAD
as offline. The
frontend checks the bridge sequentially (without overlapping requests) and does
not treat a short missed response as a disconnection. Use the header refresh
button to recheck the real connection; it does not simulate a disconnect.
The watchdog also publishes all drawings open in the current AutoCAD instance
and marks the active one. The Active Project label and drawing selector follow
AutoCAD tab changes, while selecting a drawing in the app activates that drawing
in AutoCAD.

The Block Counter's XLSX export opens the browser's native save dialog and then
downloads the generated workbook. If that browser API is unavailable, the file
uses the browser's normal download behavior instead.
