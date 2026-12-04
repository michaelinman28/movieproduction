// Apply the saved or system theme before the first paint to avoid a flash.
// A file rather than an inline script, so the Content Security Policy can forbid inline scripts.
try {
  var t = localStorage.getItem('mp-theme');
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
} catch (e) {}
