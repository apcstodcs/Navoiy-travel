// Выполняется до отрисовки, чтобы страница не мигала другим языком
(() => {
  const all = ['uz', 'kk', 'ru'], root = document.documentElement
  let l = new URLSearchParams(location.search).get('lang')
  try { l = all.includes(l) ? l : localStorage.getItem('lang') } catch {}
  if (!all.includes(l)) l = (navigator.languages ?? []).map(x => x.slice(0, 2).toLowerCase()).find(x => all.includes(x)) ?? 'uz'
  root.dataset.l = root.lang = l
})()
