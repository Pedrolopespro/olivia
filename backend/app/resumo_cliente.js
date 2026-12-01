// Resumo para o cliente: entrada suave das seções, valor que conta até o total e menu que acompanha a rolagem.
// Sem JavaScript (ou com "reduzir movimento"), tudo aparece já no estado final.
document.documentElement.classList.add('js');
document.addEventListener('DOMContentLoaded', function () {
  var reduz = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // entrada em sequência curta no carregamento; nada fica escondido esperando a rolagem
  [].slice.call(document.querySelectorAll('.rev')).forEach(function (x, i) {
    if (!reduz) x.style.transitionDelay = Math.min(i * 70, 420) + 'ms';
    requestAnimationFrame(function () { x.classList.add('vis'); });
  });
  var fmt = function (v) { return v.toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'}); };
  document.querySelectorAll('[data-contar]').forEach(function (el) {
    var alvo = parseFloat(el.getAttribute('data-contar'));
    if (reduz || !alvo) return;
    var t0 = null, dur = 1100;
    var passo = function (t) {
      if (!t0) t0 = t;
      var k = Math.min(1, (t - t0) / dur), q = 1 - Math.pow(1 - k, 4);
      el.textContent = fmt(alvo * q);
      if (k < 1) requestAnimationFrame(passo); else el.textContent = fmt(alvo);
    };
    requestAnimationFrame(passo);
  });
  var links = [].slice.call(document.querySelectorAll('nav.lado a[href^="#"]'));
  var secs = links.map(function (a) { return document.querySelector(a.getAttribute('href')); });
  var marca = function () {
    var y = window.scrollY + 140, atual = 0;
    secs.forEach(function (s, i) { if (s && s.getBoundingClientRect().top + window.scrollY <= y) atual = i; });
    links.forEach(function (a, i) { a.classList.toggle('on', i === atual); });
  };
  window.addEventListener('scroll', marca, {passive: true});
  marca();
});
