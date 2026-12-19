// Banco de verdade (PostgreSQL local, PGlite) com o schema e a migração do Vigia do Chat,
// e um cliente mínimo no estilo do supabase-js por cima. Só para testes e simulador.
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';

const raiz = new URL('../../', import.meta.url);
export const lerSql = (c) => readFile(new URL(c, raiz), 'utf8');
export const MIGRACAO = 'supabase/vigia-chat/2026-12-19-vigia-chat.sql';
export const ROLLBACK = 'supabase/vigia-chat/2026-12-19-vigia-chat-rollback.sql';
const nome = (n) => { if (!/^[a-z_]+$/.test(n)) throw new Error(`nome inválido: ${n}`); return `"${n}"`; };
const simples = (v) => (v instanceof Date ? v.toISOString() : typeof v === 'bigint' ? Number(v) : v);
const linhaSimples = (l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, simples(v)]));

/** Cliente estilo supabase-js. papel service_role ignora o RLS, como no servidor de verdade. */
export function clienteFalso(db) {
  async function rodar(sql, params) {
    try {
      const r = await db.transaction(async (tx) => { await tx.exec('set local role service_role'); return tx.query(sql, params); });
      return { data: r.rows.map(linhaSimples), error: null };
    } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
  }
  class Consulta {
    constructor(tabela) { Object.assign(this, { tabela: `public.${nome(tabela)}`, op: 'select', filtros: [], params: [], colunas: '*', devolve: false, fim: '', um: false }); }
    p(v) { this.params.push(v); return `$${this.params.length}`; }
    select(c = '*') { this.colunas = c === '*' ? '*' : c.split(',').map((x) => nome(x.trim())).join(', '); if (this.op !== 'select') this.devolve = true; return this; }
    eq(c, v) { this.filtros.push(`${nome(c)} = ${this.p(v)}`); return this; }
    gt(c, v) { this.filtros.push(`${nome(c)} > ${this.p(v)}`); return this; }
    lte(c, v) { this.filtros.push(`${nome(c)} <= ${this.p(v)}`); return this; }
    is(c, v) { if (v !== null) throw new Error('is só com null'); this.filtros.push(`${nome(c)} is null`); return this; }
    in(c, v) { this.filtros.push(`${nome(c)} in (${v.map((x) => this.p(x)).join(', ') || 'null'})`); return this; }
    order(c, { ascending = true } = {}) { this.ordem = ` order by ${nome(c)} ${ascending ? 'asc' : 'desc'}`; return this; }
    limit(n) { this.limite = ` limit ${Number(n)}`; return this; }
    maybeSingle() { this.um = true; return this; }
    insert(l) { this.op = 'insert'; this.linhas = l; return this; }
    upsert(l, o) { this.op = 'insert'; this.linhas = l; this.conflito = o; return this; }
    update(c) { this.op = 'update'; this.campos = c; return this; }
    delete() { this.op = 'delete'; return this; }
    sql() {
      const volta = this.devolve ? ` returning ${this.colunas}` : '';
      if (this.op === 'insert') {
        const cols = Object.keys(this.linhas[0]);
        const valores = this.linhas.map((l) => `(${cols.map((c) => this.p(l[c] ?? null)).join(', ')})`).join(', ');
        const alvo = this.conflito && `(${this.conflito.onConflict.split(',').map((x) => nome(x.trim())).join(', ')})`;
        const c = !alvo ? '' : this.conflito.ignoreDuplicates ? ` on conflict ${alvo} do nothing` : ` on conflict ${alvo} do update set ${cols.map((x) => `${nome(x)} = excluded.${nome(x)}`).join(', ')}`;
        return `insert into ${this.tabela} (${cols.map(nome).join(', ')}) values ${valores}${c}${volta}`;
      }
      const set = this.op === 'update' ? Object.entries(this.campos).map(([k, v]) => `${nome(k)} = ${this.p(v)}`).join(', ') : '';
      const onde = this.filtros.length ? ` where ${this.filtros.join(' and ')}` : '';
      if (this.op === 'update') return `update ${this.tabela} set ${set}${onde}${volta}`;
      if (this.op === 'delete') return `delete from ${this.tabela}${onde}${volta}`;
      return `select ${this.colunas} from ${this.tabela}${onde}${this.ordem || ''}${this.limite || ''}`;
    }
    async rodar() {
      const r = await rodar(this.sql(), this.params);
      if (r.error || !this.um) return r;
      return r.data.length > 1 ? { data: null, error: { message: 'mais de uma linha' } } : { data: r.data[0] ?? null, error: null };
    }
    then(a, b) { return this.rodar().then(a, b); }
  }
  return {
    from: (t) => new Consulta(t),
    rpc: async (f) => { const r = await rodar(`select public.${nome(f)}() as v`, []); return { data: r.data?.[0]?.v ?? null, error: r.error }; },
  };
}

export const EMPRESA_A = { cnpj: '11222333000181', razao_social: 'ALFA MODELO COMERCIO LTDA', nome_fantasia: 'Alfa Modelo' };
export const EMPRESA_B = { cnpj: '44555666000181', razao_social: 'BETA EXEMPLO SERVICOS LTDA', nome_fantasia: 'Beta Exemplo' };
export const COMPRA = '99888705000012026'; // número inventado, no formato do Compras.gov.br
export const LINK = `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=${COMPRA}`;

/** Duas organizações (A e B), cada uma com dono e empresa, as duas com o vigia ligado. */
export async function montarBanco({ vezes = 1, ligado = true } = {}) {
  const db = await PGlite.create({ extensions: { unaccent } });
  await db.exec(await lerSql('testes/supabase-simulado.sql'));
  await db.exec(await lerSql('supabase/schema.sql'));
  for (let i = 0; i < vezes; i += 1) await db.exec(await lerSql(MIGRACAO));
  const ids = {};
  for (const [k, e] of [['a', EMPRESA_A], ['b', EMPRESA_B]]) {
    const u = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${k}@exemplo.com`, { nome: k, telefone: '(11) 98765-4321' }])).rows[0].id;
    const org = (await db.query('select organizacao_padrao_id as id from public.perfis where id = $1', [u])).rows[0].id;
    const emp = (await db.query('insert into public.empresas (organizacao_id, cnpj, razao_social, nome_fantasia) values ($1, $2, $3, $4) returning id', [org, e.cnpj, e.razao_social, e.nome_fantasia])).rows[0].id;
    if (vezes) await db.query('insert into public.vigia_config (organizacao_id, ligado) values ($1, $2)', [org, ligado]);
    ids[k] = { usuario: u, org, empresa: emp };
  }
  /** Executa como o navegador faria: papel authenticated com o usuário do login. */
  const como = (usuario, sql, params = []) => db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [usuario]);
    await tx.exec('set local role authenticated');
    return tx.query(sql, params);
  });
  return { db, ids, como, cliente: clienteFalso(db) };
}
