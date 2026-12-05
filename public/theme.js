// Aplica o tema antes da página desenhar, para não piscar.
(function () {
  var saved = localStorage.getItem('md:theme');
  var dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = saved || (dark ? 'dark' : 'light');
})();
