/** The Studio on a page of its own (/studio). The same Studio sits beside the chat (studio-panel.ts); both are studio-client.ts. */
export const STUDIO_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Studio</title>
<link rel="stylesheet" href="/studio.css">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0e0e0e; color: #f0f0f0; }
  main { position: relative; z-index: 2; height: 100dvh; box-sizing: border-box; max-width: 1400px; margin: 0 auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
  header { display: flex; align-items: center; gap: 14px; padding: 0 6px; }
  h1 { font-size: 20px; margin: 0; }
  header a { text-decoration: none; display: inline-flex; align-items: center; }
  #studio { flex: 1; min-height: 0; }
</style>
</head>
<body class="nc-soft">
<main>
  <header><a class="nc-btn" href="/">Chat</a><h1>Studio</h1></header>
  <div id="studio"></div>
</main>
<script src="/studio.js"></script>
<script>ncStudio.mount(document.getElementById('studio'), { open: decodeURIComponent(location.hash.slice(1)), address: true });</script>
</body>
</html>`;
