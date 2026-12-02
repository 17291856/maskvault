// Language toggle for the install page: ?lang=zh, a remembered choice, or the browser language.
(() => {
  const pick = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try { saved = localStorage.getItem('mv:installLang'); } catch { /* private mode */ }
  let lang = pick || saved || (navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en');
  const btn = document.getElementById('langBtn');
  const apply = () => {
    document.documentElement.dataset.ui = lang;
    document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
    btn.textContent = lang === 'zh' ? 'EN' : '中文';
  };
  btn.addEventListener('click', () => {
    lang = lang === 'zh' ? 'en' : 'zh';
    try { localStorage.setItem('mv:installLang', lang); } catch { /* ignore */ }
    apply();
  });
  apply();
})();
