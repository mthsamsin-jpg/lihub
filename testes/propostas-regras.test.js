// Regras da proposta: declarações, snapshot da empresa, duplicação, numeração e centavos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = {};
ctx.window = ctx;
vm.runInNewContext(readFileSync(new URL('../site/js/propostas-regras.js', import.meta.url), 'utf8'), ctx);
const r = ctx.LH.propostasRegras;
const igual = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const ativas = (l) => l.filter((d) => d.ativo).map((d) => d.id);
const ORIGINAIS = ['ciencia', 'exigencias', 'custos', 'validade', 'pagamento'];

test('proposta nova: ME/EPP desmarcada para qualquer porte ou regime', () => {
  for (const porte of ['MEI', 'ME', 'EPP', 'Demais']) {
    const lista = r.declaracoesDe({ empresaId: 'e', extras: { empresa: { id: 'e', razao: 'X', porte, regime: 'Simples Nacional' } } });
    assert.ok(!ativas(lista).includes('meepp'), porte);
    assert.equal(ativas(lista).length, 0, 'proposta nova: NADA marcado (nem do cadastro da empresa)');
  }
});

test('proposta antiga: declarações novas entram desmarcadas e as salvas não mudam', () => {
  const salvas = ORIGINAIS.map((id) => ({ id, titulo: id, texto: `texto ${id}`, ativo: id !== 'custos' }));
  const lista = r.declaracoesDe({ id: 'p1', extras: { declaracoes: salvas } });
  igual(ativas(lista), ['ciencia', 'exigencias', 'validade', 'pagamento']);
  assert.equal(lista.find((d) => d.id === 'ciencia').texto, 'texto ciencia');
  // Anterior às declarações editáveis: só a de custos, que já saía no documento.
  igual(ativas(r.declaracoesDe({ id: 'p0', extras: {} })), ['custos']);
});

test('ME/EPP marcada à mão continua marcada ao reabrir', () => {
  const lista = r.declaracoesDe({ id: 'p', extras: { declaracoes: [{ id: 'meepp', titulo: 'ME', texto: 't', ativo: true }] } });
  igual(ativas(lista), ['meepp']);
});

test('textos legais: artigos certos, sem marcador sobrando e iguais nos dois geradores', () => {
  const artigos = { habilitacao: 'art. 63, inciso I,', impeditivo: 'art. 14 da', menor: 'art. 68, inciso VI', reserva: 'art. 63, inciso IV', trabalhistas: 'art. 63, § 1º', meepp: 'art. 4º, § 2º' };
  const padrao = r.declaracoesPadrao();
  for (const d of r.LEGAIS) {
    const texto = padrao.find((x) => x.id === d.id).texto;
    assert.ok(texto.includes(artigos[d.id]), d.id);
    assert.ok(!/TODO|\{porte\}/.test(texto), d.id);
    assert.equal(texto, r.textoLegal(d, 'A proponente declara'));
  }
  assert.match(r.textoLegal(r.LEGAIS.find((d) => d.id === 'meepp'), 'DECLARA', 'EPP'), /enquadra como empresa de pequeno porte,/);
});

test('snapshot: mudar ou excluir a empresa não altera a proposta salva', () => {
  const cadastro = [{ id: 'a', razao: 'ANTIGA LTDA', banco: 'Banco 1', logo: 'data:x' }, { id: 'b', razao: 'OUTRA LTDA' }];
  const salva = { id: 'p', empresaId: 'a', extras: { empresa: r.snapshotEmpresa(cadastro[0]) } };
  cadastro[0].razao = 'NOVA LTDA';
  cadastro[0].banco = 'Banco 2';
  assert.equal(r.empresaDe(salva, cadastro).razao, 'ANTIGA LTDA');
  assert.equal(r.empresaDe(salva, cadastro).banco, 'Banco 1');
  assert.equal(r.empresaDe({ ...salva, empresaId: null }, [cadastro[1]]).razao, 'ANTIGA LTDA');
  // Escolher outra empresa troca os dados; sem empresa, nunca usa a de outra.
  assert.equal(r.empresaDe({ ...salva, empresaId: 'b' }, cadastro).razao, 'OUTRA LTDA');
  assert.equal(r.empresaDe({ id: 'q', empresaId: 'excluida' }, cadastro).razao, '');
  assert.equal(r.empresaDe({ id: 'q', empresaId: null }, cadastro).razao, '');
});

test('duplicar: data de hoje, novo número, rascunho, ME/EPP desmarcada e original intacta', () => {
  const original = { id: 'p', numero: 'PROP-2026-001', status: 'Enviada', criada: '2026-01-02', empresaId: 'a', itens: [],
    extras: { fechamento: { data: '2026-01-02', cidade: 'Campinas/SP' }, declaracoes: [{ id: 'meepp', ativo: true, texto: 't', titulo: 'ME' }], empresa: { id: 'a', razao: 'ANTIGA' } } };
  const antes = JSON.stringify(original);
  const c = r.duplicar(original, { numero: 'PROP-2026-009', hoje: '2026-11-24', empresas: [{ id: 'a', razao: 'ATUAL' }] });
  assert.equal(c.extras.fechamento.data, '2026-11-24');
  assert.equal(c.extras.fechamento.cidade, 'Campinas/SP');
  igual([c.id, c.criada, c.numero, c.status].map((x) => x ?? null), [null, null, 'PROP-2026-009', 'Rascunho']);
  igual(ativas(c.extras.declaracoes), []);
  assert.equal(c.extras.empresa.razao, 'ATUAL');
  assert.equal(JSON.stringify(original), antes);
  // Empresa excluída: a cópia mantém os dados salvos.
  assert.equal(r.duplicar(original, { numero: 'n', hoje: 'h', empresas: [] }).extras.empresa.razao, 'ANTIGA');
});

test('numeração (demonstração): não repete depois de excluir', () => {
  const n = r.proximoNumero(['PROP-2026-001', 'PROP-2026-003', 'PROP-2025-050', 'LIVRE'], 2026);
  assert.equal(n.numero, 'PROP-2026-004');
  assert.equal(r.proximoNumero(['PROP-2026-001'], 2026, n.ultimo).numero, 'PROP-2026-005');
  assert.equal(r.proximoNumero([], 2026, 999).numero, 'PROP-2026-1000');
});

test('centavos: o total é a soma exata das linhas exibidas', () => {
  assert.equal(r.totalLinha({ quantidade: 1, unitario: 1.005 }), 1.01);
  assert.equal(r.totalLinha({ quantidade: 3, unitario: 0.335 }), 1.01);
  assert.equal(r.totalProposta([{ quantidade: 1, unitario: 0.1 }, { quantidade: 1, unitario: 0.2 }]), 0.3);
  // 3 × 0,004 = 0,00 por linha: o total não pode mostrar 0,01.
  assert.equal(r.totalProposta(Array(3).fill({ quantidade: 1, unitario: 0.004 })), 0);
  const itens = Array.from({ length: 200 }, (_, k) => ({ quantidade: k + 0.5, unitario: 3.3333 + k / 7 }));
  const soma = itens.reduce((s, it) => s + BigInt(r.totalLinha(it).toFixed(2).replace('.', '')), 0n);
  assert.equal(r.totalProposta(itens).toFixed(2).replace('.', ''), soma.toString());
});

test('conferência: proposta completa não tem pendências', () => {
  const e = { id: 'a', razao: 'X', cnpj: '1', endereco: 'Rua' };
  const p = { licitacao: { orgao: 'O', numero: '1', objeto: 'Obj', abertura: '2026-12-10', hora: '09:00', limite: '2026-12-10', horaLimite: '09:00' },
    itens: [{ numero: '1', descricao: 'd', quantidade: 1, unitario: 2 }] };
  const ok = { empresa: e, banco: { banco: 'b', agencia: '1', conta: '2' }, fim: { cidade: 'c', representante: 'r', cpf: '529.982.247-25' } };
  igual(r.pendencias(p, ok), []);
  // Cada problema aparece sozinho.
  const campos = (mudaP, mudaC) => r.pendencias({ ...p, ...mudaP }, { ...ok, ...mudaC }).map((x) => x.campo);
  for (const k of ['orgao', 'numero', 'objeto']) assert.equal(campos({ licitacao: { ...p.licitacao, [k]: ' ' } }).length, 1, k);
  for (const k of ['razao', 'cnpj', 'endereco']) assert.equal(campos({}, { empresa: { ...e, [k]: '' } }).length, 1, k);
  for (const k of ['cidade', 'representante', 'cpf']) assert.equal(campos({}, { fim: { ...ok.fim, [k]: '' } }).length, 1, k);
  igual(campos({}, { fim: { ...ok.fim, cpf: '111.111.111-11' } }), ['CPF do representante inválido']);
  igual(campos({ licitacao: { ...p.licitacao, horaLimite: '09:01' } }), ['Envio das propostas depois da abertura da sessão']);
  igual(campos({ itens: [...p.itens, { numero: '2', descricao: '', quantidade: 0, unitario: 0 }] }), ['Sem descrição: item 2', 'Sem quantidade: item 2', 'Sem valor unitário: item 2']);
  igual(campos({ itens: [p.itens[0], p.itens[0]] }), ['Número de item repetido']);
  assert.equal(campos({}, { banco: { banco: 'b', agencia: '', conta: '2' } }).length, 1);
});

test('banco: tipo de conta e Pix; proposta antiga continua como conta corrente, sem Pix', () => {
  const e = { banco: 'B', agencia: '1', conta: '2', tipoConta: 'Conta poupança', pixTipo: 'cnpj', pix: '11222333000181' };
  assert.equal(r.bancoDe({}, e).tipoConta, 'Conta poupança');
  const antiga = r.bancoDe({ extras: { banco: { origem: 'proposta', banco: 'X', agencia: '3', conta: '4' } } }, e);
  igual(antiga, { banco: 'X', agencia: '3', conta: '4', tipoConta: 'Conta corrente', pixTipo: '', pix: '' });
  assert.equal(r.pixTexto(antiga), '');
  igual([r.snapshotEmpresa(e).tipoConta, r.snapshotEmpresa(e).pix], ['Conta poupança', '11222333000181']);
  assert.equal(r.pixTexto(e), '11.222.333/0001-81 (CNPJ)');
  assert.equal(r.pixTexto({ pixTipo: 'telefone', pix: '+55 19 98888-7777' }), '(19) 98888-7777 (Telefone)');
  assert.equal(r.pixTexto({ pixTipo: 'cpf', pix: '52998224725' }), '529.982.247-25 (CPF)');
});

test('Pix: formato por tipo e pendências', () => {
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  for (const [t, v] of [['cnpj', '11.222.333/0001-81'], ['cpf', '529.982.247-25'], ['email', 'a@exemplo.invalid'], ['telefone', '(19) 98888-7777'], ['aleatoria', uuid]]) assert.ok(r.pixValido(t, v), t);
  for (const [t, v] of [['cnpj', '11222333000180'], ['cpf', '52998224724'], ['email', 'a@b'], ['telefone', '123'], ['telefone', 'x19988887777'], ['aleatoria', 'abc'], ['', uuid], ['cpf', '']]) assert.ok(!r.pixValido(t, v), t + v);
  const campos = (pix, cnpj = '11.222.333/0001-81') => r.pendencias({ itens: [] }, { empresa: { cnpj }, banco: pix, fim: {} }).map((x) => x.campo).filter((c) => c.includes('Pix'));
  igual(campos({}), []);
  igual(campos({ pixTipo: 'cnpj', pix: '11222333000181' }), []);
  igual(campos({ pixTipo: 'cnpj', pix: '' }), ['Chave Pix']);
  igual(campos({ pixTipo: 'cpf', pix: '1' }), ['Chave Pix inválida para o tipo escolhido']);
  igual(campos({ pixTipo: 'cnpj', pix: '11222333000181' }, '11444777000161'), ['Chave Pix com CNPJ diferente do da empresa']);
});

test('números digitados: milhar com ponto, vírgula e ida e volta sem perda', () => {
  for (const [t, n] of [['1.000', 1000], ['1.234.567', 1234567], ['1.234,56', 1234.56], ['1234,5', 1234.5], ['1234.56', 1234.56], ['0,004', 0.004], ['R$ 2.500,00', 2500], ['', 0], ['abc', 0], ['-5', 0], ['1,2,3', 0], ['1.23.4', 0]]) assert.equal(r.lerNumero(t), n, t);
  for (const n of [1.5, 1.234, 1000, 0.000001, 98765.4321, 12345678.9]) assert.equal(r.lerNumero(r.numeroTexto(n)), n, String(n));
  igual([r.numeroTexto(''), r.numeroTexto(1.234)], ['', '1,234']);
});

test('item do edital: não inventa quantidade nem preço e reconhece item fora da disputa', () => {
  igual(r.itemDoEdital({ numero: 3, descricao: 'x', quantidade: null, unidade: 'caixa', valorUnitario: 9 }, 0), { numero: 3, descricao: 'x', unidade: 'CAIXA', quantidade: '', unitario: 0, marca: '' });
  assert.equal(r.itemDoEdital({ quantidade: 2.5 }, 4).quantidade, 2.5);
  assert.equal(r.itemDoEdital({ quantidade: 2.5 }, 4).numero, 5);
  assert.ok(r.itemEncerrado({ situacao: 'Anulado/Revogado/Cancelado' }));
  assert.ok(!r.itemEncerrado({ situacao: 'Em andamento' }) && !r.itemEncerrado({}));
});

test('fechamento: acompanha o cadastro, mas o ajuste feito à mão fica', () => {
  const antes = { cidade: 'Campinas', uf: 'SP', representante: 'Ana', cpfRepresentante: '1', cargo: 'Sócia' };
  const depois = { cidade: 'Santos', uf: 'SP', representante: 'Bia', cpfRepresentante: '2', cargo: 'Diretora', rgRepresentante: '9' };
  igual(r.atualizarFechamento({ data: 'd', cidade: 'Recife/PE', representante: 'Ana', rg: '', cpf: '1', cargo: 'Procuradora' }, antes, depois),
    { data: 'd', cidade: 'Recife/PE', representante: 'Bia', rg: '9', cpf: '2', cargo: 'Procuradora' });
  const c = r.duplicar({ id: 'p', empresaId: 'a', extras: { empresa: { id: 'a', razao: 'X', ...antes }, fechamento: { data: 'v', cidade: 'Campinas/SP', representante: 'Ana', rg: '', cpf: '1', cargo: 'Sócia' } } }, { numero: 'n', hoje: 'h', empresas: [{ id: 'a', razao: 'X', ...depois }] });
  igual(c.extras.fechamento, { data: 'h', cidade: 'Santos/SP', representante: 'Bia', rg: '9', cpf: '2', cargo: 'Diretora' });
});

test('CPF e validade', () => {
  assert.ok(r.cpfValido('52998224725'));
  for (const c of ['', '123', '529.982.247-24', '00000000000']) assert.ok(!r.cpfValido(c), c);
  for (const v of ['1', 60, '365']) assert.ok(r.validadeOk(v), String(v));
  for (const v of ['', '0', '366', '10,5', 'abc', '-3']) assert.ok(!r.validadeOk(v), v);
});

test('planilha: colado do Excel com cabeçalho em outra ordem', () => {
  const t = 'Qtd.\tDescrição do item\tValor unitário\tItem\tMarca\tUnid.\n1.000\tPapel A4 75g\tR$ 25,90\t3\tChamex\tcx\n2,5\tCaneta azul\t1,005\t4\t\tun\n\t\t\t5\t\t\n';
  const { itens, ignoradas } = r.lerPlanilha(t);
  igual(itens, [
    { numero: '3', descricao: 'Papel A4 75g', marca: 'Chamex', unidade: 'CX', quantidade: 1000, unitario: 25.9 },
    { numero: '4', descricao: 'Caneta azul', marca: '', unidade: 'UN', quantidade: 2.5, unitario: 1.005 },
  ]);
  assert.equal(ignoradas, 1);
});

test('planilha: CSV do Excel (;) com aspas, sem cabeçalho e com BOM', () => {
  const t = '﻿1;"Cadeira ""giratória""; com braço";UN;10;350,00;Flexform\r\n2;Mesa;UN;;1.234,56;\r\n';
  const { itens } = r.lerPlanilha(t);
  assert.equal(itens.length, 2);
  assert.equal(itens[0].descricao, 'Cadeira "giratória"; com braço');
  assert.equal(itens[0].quantidade, 10);
  assert.equal(itens[0].marca, 'Flexform');
  assert.equal(itens[1].quantidade, '', 'quantidade vazia fica em branco');
  assert.equal(itens[1].unitario, 1234.56);
  assert.equal(r.totalProposta(itens.slice(0, 1)), 3500);
});

test('planilha: vazia ou sem descrição não gera itens', () => {
  assert.equal(r.lerPlanilha('').itens.length, 0);
  assert.equal(r.lerPlanilha('Item;Descrição\n1;\n').itens.length, 0);
});

test('planilha com custo e mínimo (Parte 8): "preço mínimo" não vira o valor unitário', () => {
  const t = 'Item;Descrição;Qtd;Valor unitário;Custo;Preço mínimo\n1;Papel A4;10;32,00;21,00;24,50\n2;Caneta;5;4,50;;';
  const { itens } = r.lerPlanilha(t);
  assert.equal(itens[0].unitario, 32);
  assert.equal(itens[0].custo, 21);
  assert.equal(itens[0].minimo, 24.5);
  assert.equal(itens[1].custo, null);
  // Sem essas colunas, os itens não ganham campos novos (compatível com o que já existia).
  const antigo = r.lerPlanilha('Item;Descrição;Qtd;Valor unitário\n1;Papel;1;2,00').itens[0];
  assert.ok(!('custo' in antigo) && !('minimo' in antigo));
});

test('pessoa física: proposta sem empresa (extras.empresa null) não quebra empresaDe nem o salvar', () => {
  const pf = { empresaId: null, extras: { empresa: null, pessoa_fisica: true } };
  assert.equal(r.empresaDe(pf, []).razao, '');
  const fonte = readFileSync(new URL('../site/js/modulos/propostas.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fonte, /extras\.empresa\.razao/, 'acesso sem ?. quebra com pessoa física');
});

test('pós-83: proponente salvo x tela (empresa <-> pessoa física) e modelo > 50 no Compras.gov.br', () => {
  const pf = { id: 1, extras: { pessoa_fisica: true } };
  const emp = { id: 1, extras: { empresa: { id: 7, razao: 'Empresa X' } } };
  assert.equal(r.mudancaDeProponente(null, pf), null);
  assert.equal(r.mudancaDeProponente(pf, { extras: { pessoa_fisica: true } }), null);
  assert.match(r.mudancaDeProponente(pf, emp), /pessoa física.*empresa Empresa X/);
  assert.match(r.mudancaDeProponente(emp, pf), /empresa Empresa X.*pessoa física/);
  const modelo = 'Supercorte X 150 / Optimum AutoFeed+ 150X 220V - versao longa';
  const base = { licitacao: {}, itens: [{ numero: 1, descricao: 'x', quantidade: 1, unitario: 1, modelo }], extras: { plataforma: 'comprasnet' } };
  assert.ok(r.pendencias(base, { empresa: {}, banco: {}, fim: {} }).some((x) => /50 caracteres/.test(x.campo)));
  assert.ok(!r.pendencias({ ...base, extras: { plataforma: "bll" } }, { empresa: {}, banco: {}, fim: {} }).some((x) => /50 caracteres/.test(x.campo)));
});

test('5c: proponente do documento — pessoa física sai com nome e CPF (nunca razão social/CNPJ)', () => {
  const pf = r.proponenteDoc({ extras: { pessoa_fisica: true } }, { razao: 'NÃO DEVE APARECER' }, { representante: 'FULANO (FICTÍCIO)', cpf: '00000000191', rg: '1', cidade: 'X/RJ' });
  assert.equal(pf.pf, true); assert.equal(pf.titulo, 'FULANO (FICTÍCIO)'); assert.equal(pf.documento, 'CPF 000.000.001-91');
  assert.equal(pf.linhas.map((l) => l[0]).join(','), 'Nome,CPF,RG,Cidade');
  assert.equal(r.proponenteDoc({ extras: {} }, { razao: 'Empresa X' }, {}).titulo, 'Empresa X');
  const p = { licitacao: {}, itens: [{ numero: 1, descricao: 'x', quantidade: 1, unitario: 1 }], extras: { pessoa_fisica: true } };
  assert.ok(!r.pendencias(p, { empresa: {}, banco: {}, fim: {} }).some((x) => /Razão social|CNPJ|Empresa proponente/.test(x.campo)));
});

// ---- Declarações: grupos, Marcar/Desmarcar todas e resumo (21/12/2026) ----
test('estado inicial: proposta nova sempre vazia (qualquer empresa, porte ou dado do cadastro)', () => {
  for (const extras of [{}, { empresa: { id: 'e', porte: 'ME', regime: 'Simples Nacional' } }, { empresa: { porte: 'EPP' }, declaracoes: undefined }]) {
    igual(ativas(r.declaracoesDe({ extras })), []);
  }
  igual(ativas(r.declaracoesPadrao()), []);
  assert.equal(r.resumoDeclaracoes(r.declaracoesPadrao()).estado, 'vazio');
});

test('grupos aprovados: 7 gerais, 5 de fato, todas classificadas, nenhuma nos dois', () => {
  const ids = r.declaracoesPadrao().map((d) => d.id);
  igual([...r.DECL_GERAIS], ['ciencia', 'exigencias', 'custos', 'validade', 'pagamento', 'habilitacao', 'trabalhistas']);
  igual([...r.DECL_FATO], ['impeditivo', 'menor', 'reserva', 'meepp', 'exequibilidade']);
  igual([...ids].sort(), [...r.DECL_GERAIS, ...r.DECL_FATO].sort());
  assert.ok(!r.DECL_GERAIS.some((id) => r.DECL_FATO.includes(id)));
  assert.equal(r.DECL_OBRIGATORIAS.length, 10);
  assert.ok(!r.DECL_OBRIGATORIAS.includes('meepp') && !r.DECL_OBRIGATORIAS.includes('exequibilidade'));
  assert.equal(r.ehFato('desconhecida'), true, 'na dúvida, à mão');
});

test('PROVA: "Marcar todas" NUNCA marca declaração do grupo "depende de fato" (todas as combinações)', () => {
  const base = r.declaracoesPadrao();
  const fato = r.DECL_FATO;
  for (let m = 0; m < 1 << fato.length; m += 1) { // cada combinação de fatos marcados à mão antes
    const antes = base.map((d) => ({ ...d, ativo: fato.includes(d.id) ? !!(m & (1 << fato.indexOf(d.id))) : false }));
    const depois = r.marcarGerais(antes);
    for (const d of depois) {
      if (fato.includes(d.id)) assert.equal(d.ativo, antes.find((x) => x.id === d.id).ativo, `${d.id} mudou (combinação ${m})`);
      else assert.equal(d.ativo, true, d.id);
    }
  }
  // Aplicado várias vezes, continua sem tocar nos fatos.
  igual(ativas(r.marcarGerais(r.marcarGerais(base))), [...r.DECL_GERAIS].filter((id) => base.some((d) => d.id === id)));
});

test('Marcar todas não muda texto nem a lista original (uma lista nova, de uma vez)', () => {
  const antes = r.declaracoesPadrao();
  const depois = r.marcarGerais(antes);
  assert.notEqual(depois, antes);
  igual(ativas(antes), []);
  igual(depois.map((d) => d.texto), JSON.parse(JSON.stringify(antes.map((d) => d.texto))));
});

test('Desmarcar todas: desmarca tudo, inclusive as de fato', () => {
  const tudo = r.declaracoesPadrao().map((d) => ({ ...d, ativo: true }));
  igual(ativas(r.desmarcarTodas(tudo)), []);
});

test('contador e estados: vazio, parcial, completo; pendentes = obrigatórias sem marcar; fatos marcados', () => {
  const base = r.declaracoesPadrao();
  let s = r.resumoDeclaracoes(base);
  assert.deepEqual([s.marcadas, s.total, s.pendentes.length, s.estado], [0, 12, 10, 'vazio']);
  s = r.resumoDeclaracoes(r.marcarGerais(base));
  assert.deepEqual([s.marcadas, s.estado, s.fatoMarcadas], [7, 'parcial', 0]);
  igual([...s.pendentes], ['impeditivo', 'menor', 'reserva']);
  const obrig = base.map((d) => ({ ...d, ativo: r.DECL_OBRIGATORIAS.includes(d.id) }));
  s = r.resumoDeclaracoes(obrig);
  assert.deepEqual([s.pendentes.length, s.fatoMarcadas, s.estado], [0, 3, 'parcial']);
  s = r.resumoDeclaracoes(base.map((d) => ({ ...d, ativo: true })));
  assert.deepEqual([s.marcadas, s.estado], [12, 'completo']);
});

test('compatibilidade: proposta antiga abre IDÊNTICA (marcação e texto gravados)', () => {
  const salvas = r.declaracoesPadrao().map((d, i) => ({ id: d.id, titulo: d.titulo, texto: `gravado ${i}`, ativo: i % 2 === 0 }));
  const lista = r.declaracoesDe({ id: 'p9', extras: { declaracoes: salvas } });
  igual(lista.map((d) => [d.id, d.ativo, d.texto]), JSON.parse(JSON.stringify(salvas.map((d) => [d.id, d.ativo, d.texto]))));
});
