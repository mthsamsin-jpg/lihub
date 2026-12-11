// Evidência (pedido de 11/12): as travas existentes teriam barrado os 2 defeitos do motor antigo?
//  A) fuga ME/EPP acima do teto  B) cobrir 90,01 com 90,00 (decremento 0,05)
// Travas: SalaReal.enviarAgora (antes do envio) e gatilho robo_conferir_lance (banco, DEPOIS do envio).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { SalaReal } from '../worker/sessao.js';
import { decidir } from '../src/robo/motor.js';

const salaCom = (piso, teto) => {
  const enviados = [];
  const sala = new SalaReal({ adaptador: { placeBid: async (v) => { enviados.push(v); } }, piso, teto, modo: 'lances' });
  return { sala, enviados };
};

test('A) lance acima do teto: a trava da SalaReal barra ANTES do portal (código trava)', async () => {
  const { sala, enviados } = salaCom(0.01, 0.02);
  await assert.rejects(sala.enviarAgora(0.03), (e) => e.codigo === 'trava' && !e.recuperavel);
  assert.deepEqual(enviados, [], 'nada chegou ao portal');
});

test('B) 90,00 contra 90,01 com decremento 0,05: a SalaReal DEIXA PASSAR (está entre piso e teto)', async () => {
  const { sala, enviados } = salaCom(90, 100);
  await sala.enviarAgora(90);
  assert.deepEqual(enviados, [90], 'iria ao portal, que recusa pelo intervalo mínimo');
});

test('banco: o gatilho só confere piso/teto ao GRAVAR nosso_lance (depois do envio)', async () => {
  const sql = await readFile(new URL('../supabase/atualizar-robo.sql', import.meta.url), 'utf8');
  const fn = sql.match(/create or replace function public\.robo_conferir_lance\(\)[\s\S]*?\$\$;/)[0];
  const db = await PGlite.create();
  await db.exec(`create table public.robo_itens (id int primary key, nosso_lance numeric(18,2), min_floor_price numeric(18,2), max_price numeric(18,2));
    ${fn}
    create trigger robo_conferir_lance before insert or update on public.robo_itens for each row execute function public.robo_conferir_lance();
    insert into public.robo_itens values (1, null, 0.01, 0.02), (2, null, 90, 100);`);
  await assert.rejects(db.exec('update public.robo_itens set nosso_lance = 0.03 where id = 1'), /bloqueado/);
  await db.exec('update public.robo_itens set nosso_lance = 90 where id = 2'); // B passa no banco também
  await db.close();
});

test('motor antigo CORRIGIDO: os 2 contraexemplos agora não viram lance', () => {
  assert.deepEqual(
    decidir({ teto: 0.02, piso: 0.01, decremento: 0.01, melhorConcorrente: null, nossoLance: 0.04, fase: 'aberta', melhorMeEpp: 0.04, fugirEmpate: true }),
    { acao: 'aguardar', motivo: 'empate_inevitavel' });
  assert.deepEqual(decidir({ piso: 90, teto: 100, decremento: 0.05, melhorConcorrente: 90.01, nossoLance: 92, fase: 'aberta' }), { acao: 'parar', motivo: 'piso' });
});
