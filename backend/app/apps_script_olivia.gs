/**
 * OLIVIA · Documentos para o órgão (pedido de esclarecimento e impugnação) no Google Docs.
 *
 * Como instalar (uma vez, na conta Google onde os documentos devem ficar):
 * 1. Abra https://script.google.com → "Novo projeto". Apague o conteúdo e cole TODO este arquivo. Salve.
 * 2. Clique em "Implantar" → "Nova implantação" → tipo "App da Web".
 *    Executar como: "Eu"   ·   Quem pode acessar: "Qualquer pessoa".
 * 3. Clique em "Implantar", autorize o acesso ao Google Drive e Documentos e copie o endereço que termina em /exec.
 * 4. Na Olivia: Configurações → Google Docs → cole o endereço e salve. A Olivia testa a conexão na hora.
 *
 * Para ATUALIZAR este script depois: cole a versão nova, salve e vá em Implantar → Gerenciar implantações →
 * lápis (editar) → Versão: "Nova versão" → Implantar. O endereço /exec continua o mesmo.
 * Versão do script: 2
 *
 * Segurança: a primeira chamada da Olivia registra uma chave secreta neste script; depois disso,
 * só quem tem essa chave consegue criar documentos. O script só cria pastas e documentos; não lê nem apaga nada.
 */
var PASTA_RAIZ_PADRAO = 'Olivia · Documentos';

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    var props = PropertiesService.getScriptProperties();
    var salvo = props.getProperty('CHAVE');
    if (!d.token || String(d.token).length < 32) return resposta({ok: false, erro: 'chave ausente'});
    if (!salvo) props.setProperty('CHAVE', d.token);
    else if (salvo !== d.token) return resposta({ok: false, erro: 'chave não confere (implante um script novo para trocar)'});

    if (d.acao === 'ping') return resposta({ok: true, conta: Session.getEffectiveUser().getEmail()});
    if (d.acao !== 'criar') return resposta({ok: false, erro: 'ação desconhecida'});

    // o mesmo pedido (chave) nunca vira dois documentos, mesmo se a resposta se perder no caminho
    var chaveDoc = d.chave ? 'doc_' + String(d.chave).slice(0, 80) : null;
    if (chaveDoc && props.getProperty(chaveDoc)) {
      try {
        var ja = DriveApp.getFileById(props.getProperty(chaveDoc));
        if (!ja.isTrashed()) return resposta({ok: true, id: ja.getId(), url: ja.getUrl(), repetido: true});
      } catch (x) { /* apagado: cria de novo */ }
    }
    var pasta = garantirPastas(d.pastas || [PASTA_RAIZ_PADRAO], d.compartilhar_com || []);
    var doc = DocumentApp.create(String(d.titulo || 'Documento Olivia').slice(0, 200));
    montar(doc, d.documento || {});
    doc.saveAndClose();
    DriveApp.getFileById(doc.getId()).moveTo(pasta);
    if (chaveDoc) props.setProperty(chaveDoc, doc.getId());
    return resposta({ok: true, id: doc.getId(), url: doc.getUrl()});
  } catch (err) {
    return resposta({ok: false, erro: String(err).slice(0, 300)});
  }
}

function resposta(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** "Olivia · Documentos / cliente / edital". A pasta raiz é compartilhada com edição (os documentos herdam). */
function garantirPastas(nomes, emails) {
  var atual = null;
  for (var i = 0; i < nomes.length; i++) {
    var nome = String(nomes[i] || 'sem nome').replace(/[\/\\]/g, '-').slice(0, 100);
    var it = atual ? atual.getFoldersByName(nome) : DriveApp.getRootFolder().getFoldersByName(nome);
    var p = it.hasNext() ? it.next() : (atual ? atual.createFolder(nome) : DriveApp.createFolder(nome));
    if (i === 0) {
      var ja = p.getEditors().map(function (u) { return u.getEmail().toLowerCase(); });
      emails.forEach(function (m) { if (m && ja.indexOf(String(m).toLowerCase()) < 0) p.addEditor(m); });
    }
    atual = p;
  }
  return atual;
}

function romano(n) {
  var v = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']], s = '';
  v.forEach(function (p) { while (n >= p[0]) { s += p[1]; n -= p[0]; } });
  return s;
}

function montar(doc, c) {
  var b = doc.getBody();
  b.setMarginTop(56).setMarginBottom(56).setMarginLeft(70).setMarginRight(56);
  var base = {};
  base[DocumentApp.Attribute.FONT_FAMILY] = 'Arial';
  base[DocumentApp.Attribute.FONT_SIZE] = 11;
  base[DocumentApp.Attribute.LINE_SPACING] = 1.3;
  b.setAttributes(base);

  function par(txt, opc) {
    opc = opc || {};
    var p = b.appendParagraph(String(txt || ''));
    p.setAlignment(opc.alinhar || DocumentApp.HorizontalAlignment.JUSTIFY);
    p.setSpacingAfter(opc.depois === undefined ? 8 : opc.depois);
    p.setIndentFirstLine(opc.recuo || 0);
    if (String(txt || '').length) p.editAsText().setBold(!!opc.negrito);  // explícito: o Docs herda o negrito do parágrafo anterior
    if (opc.tamanho) p.editAsText().setFontSize(opc.tamanho);
    return p;
  }
  var C = DocumentApp.HorizontalAlignment.CENTER, E = DocumentApp.HorizontalAlignment.LEFT, D = DocumentApp.HorizontalAlignment.RIGHT;

  var p0 = b.getParagraphs()[0];
  p0.setText(String(c.enderecamento || ' '));
  p0.setAlignment(E);
  if (c.enderecamento) p0.editAsText().setBold(true);
  if (c.referencia) par(c.referencia, {alinhar: E});
  par('', {depois: 4});
  par(c.titulo || '', {alinhar: C, negrito: true, tamanho: 13, depois: 14});
  if (c.qualificacao) par(c.qualificacao, {recuo: 36});
  (c.secoes || []).forEach(function (s) {
    par(s.titulo || '', {alinhar: E, negrito: true, depois: 6});
    (s.paragrafos || []).forEach(function (t) { par(t, {recuo: 36}); });
  });
  if ((c.pedidos || []).length) {
    var jaTem = (c.secoes || []).some(function (s) { return /pedido/i.test(String(s.titulo || '')); });
    if (!jaTem) par(romano((c.secoes || []).length + 1) + ' – Dos pedidos', {alinhar: E, negrito: true, depois: 6});
    (c.pedidos || []).forEach(function (t) { par(t, {recuo: 36, depois: 4}); });
    par('', {depois: 4});
  }
  par(c.fecho || 'Nestes termos, pede deferimento.', {recuo: 36});
  par(c.local_data || '', {alinhar: D, depois: 28});
  (c.assinatura || []).forEach(function (t) { par(t, {alinhar: C, depois: 0}); });

  if ((c.notas_revisor || []).length) {
    b.appendPageBreak();
    var t = par('NOTAS PARA REVISÃO — apague esta página antes de enviar', {alinhar: E, negrito: true});
    t.editAsText().setBackgroundColor('#FFF2B3');
    (c.notas_revisor || []).forEach(function (n) {
      var li = b.appendListItem(String(n));
      li.setGlyphType(DocumentApp.GlyphType.BULLET);
      li.editAsText().setBold(false);
    });
  }
  // destaca o que a pessoa precisa completar
  var r = b.findText('\\[(COMPLETAR|CONFERIR)[^\\]]*\\]');
  while (r) {
    r.getElement().asText().setBackgroundColor(r.getStartOffset(), r.getEndOffsetInclusive(), '#FFE066');
    r = b.findText('\\[(COMPLETAR|CONFERIR)[^\\]]*\\]', r);
  }
}
