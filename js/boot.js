// Sets the saved light/dark theme before the page paints (kept out of the HTML so the CSP can forbid inline scripts)
try { document.documentElement.dataset.theme = localStorage.getItem("hh-theme-v5") || "light"; } catch (e) {}
