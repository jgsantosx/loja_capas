import { expect, type Page, test } from '@playwright/test';
import { entrar, escolher, sufixo } from './apoio';

/**
 * Fluxo da Fase 8 pela interface: modelo de rolo criado na aba Modelos, entrada de mercadoria
 * mandada para a lista de impressão, código interno gerado para o item que não tinha, impressão
 * (a janela do navegador é simulada e o que ia para a impressora é conferido) e o item com preço
 * novo aparecendo nos pendentes.
 */
const PRODUTO = `Capinha Etiq ${sufixo}`;
const MODELO = `Rolo E2E ${sufixo}`;

interface Impresso {
  etiquetas: number;
  barras: number;
  textos: string[];
  pagina: string;
}

/** Troca a impressão do navegador por uma cópia do que sairia na impressora. */
async function simularImpressora(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { impresso?: Impresso; print: () => void };
    w.print = () => {
      const area = document.querySelector('.area-impressao')!;
      const etiquetas = [...area.querySelectorAll('.etiqueta')];
      const estilo = area.querySelector('style')?.textContent ?? '';
      w.impresso = {
        etiquetas: etiquetas.length,
        barras: area.querySelectorAll('svg[aria-label^="Código de barras"]').length,
        textos: etiquetas.map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ')),
        pagina: estilo.match(/size: ([^;]+);/)?.[1] ?? '',
      };
      window.dispatchEvent(new Event('afterprint'));
    };
  });
}

test('etiquetas: modelo, lista da entrada, código interno, impressão e pendentes', async ({
  page,
}) => {
  await entrar(page);
  const api = page.request;

  // Preparação pela API: capinha preta (com código interno) e azul (sem código), entrada 5 + 3.
  const categorias = await (await api.get('/api/v1/categorias')).json();
  const cores = await (await api.get('/api/v1/cores')).json();
  const modelos = await (
    await api.get('/api/v1/aparelhos/modelos', { params: { busca: 'iPhone 13' } })
  ).json();
  const iphone13 = modelos.itens.find((m: { nome: string }) => m.nome === 'iPhone 13').id;
  const variacao = (cor: string, extra: Record<string, unknown> = {}) => ({
    corId: cores.find((c: { nome: string }) => c.nome === cor).id,
    compatibilidades: [{ modeloAparelhoId: iphone13 }],
    ...extra,
  });
  const produto = await api.post('/api/v1/produtos', {
    data: {
      nome: PRODUTO,
      categoriaId: categorias.find((c: { nome: string }) => c.nome === 'Capinhas').id,
      precoVenda: 4990,
      variacoes: [variacao('Preto', { gerarCodigoInterno: true }), variacao('Azul')],
    },
  });
  expect(produto.status()).toBe(201);
  const p = await produto.json();
  type V = { id: string; sku: string; cor: { nome: string } };
  const preta: V = p.variacoes.find((v: V) => v.cor.nome === 'Preto');
  const azul: V = p.variacoes.find((v: V) => v.cor.nome === 'Azul');
  const entrada = await api.post('/api/v1/entradas', {
    data: {
      itens: [
        { variacaoId: preta.id, quantidade: 5, custoUnitario: 1500 },
        { variacaoId: azul.id, quantidade: 3, custoUnitario: 1500 },
      ],
    },
  });
  expect(entrada.status()).toBe(201);
  const entradaId = (await entrada.json()).id;

  // 1. Modelo novo a partir do pronto "Rolo 40 × 25 mm", como padrão.
  await page.goto('/etiquetas?aba=modelos');
  await escolher(page, 'Começar de um modelo pronto', 'Rolo 40 × 25 mm');
  await page.getByRole('button', { name: 'Novo modelo' }).click();
  const editor = page.getByRole('dialog', { name: 'Novo modelo' });
  await editor.getByRole('textbox', { name: 'Nome' }).fill(MODELO);
  await editor.getByLabel('Modelo padrão').check();
  await expect(editor.getByText('Página: 40 × 25 mm, 1 etiqueta por linha.')).toBeVisible();
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('row').filter({ hasText: MODELO })).toContainText('padrão');

  // 2. Da entrada para a lista de impressão: 5 pretas + 3 azuis.
  await page.goto(`/estoque/entradas/${entradaId}`);
  await page.getByRole('button', { name: 'Imprimir etiquetas' }).click();
  await expect(page.getByRole('heading', { name: 'Etiquetas' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: `Etiquetas de ${preta.sku}` })).toHaveValue('5');
  await expect(page.getByRole('textbox', { name: `Etiquetas de ${azul.sku}` })).toHaveValue('3');
  await expect(page.getByTestId('resumo-etiquetas')).toHaveText('8 etiquetas · 8 linhas do rolo');
  await expect(page.getByRole('combobox', { name: 'Modelo' })).toHaveValue(MODELO);

  // 3. A azul não tem código: gera o interno.
  await expect(page.getByText('1 item não tem código de barras próprio')).toBeVisible();
  await page.getByRole('button', { name: 'Gerar códigos internos' }).click();
  await expect(page.getByText('1 código interno gerado.')).toBeVisible();
  await expect(page.getByText('sem código próprio')).toHaveCount(0);

  // 4. Imprime: 8 etiquetas de 40 × 25 mm, todas com preço e barras.
  await simularImpressora(page);
  await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
  await expect(page.getByText('8 etiquetas enviadas para a impressora')).toBeVisible();
  const impresso = (await page.evaluate(
    () => (window as unknown as { impresso: Impresso }).impresso,
  )) as Impresso;
  expect(impresso.pagina).toBe('40mm 25mm');
  expect(impresso.etiquetas).toBe(8);
  expect(impresso.barras).toBe(8);
  expect(impresso.textos.filter((t) => t.includes('Preto · iPhone 13'))).toHaveLength(5);
  expect(impresso.textos.filter((t) => t.includes('Azul · iPhone 13'))).toHaveLength(3);
  for (const t of impresso.textos) expect(t).toContain('R$ 49,90');
  expect(impresso.textos[0]).toMatch(/20\d{11}/);
  await page.getByRole('button', { name: 'Limpar a lista' }).first().click();

  // 5. O preço da azul subiu: aparece nos pendentes e volta para a lista com o saldo (3).
  const preco = await api.patch(`/api/v1/variacoes/${azul.id}`, { data: { precoVenda: 5490 } });
  expect(preco.status()).toBe(200);
  await page.getByRole('tab', { name: 'Pendentes' }).click();
  const linha = page.getByRole('row').filter({ hasText: azul.sku });
  await expect(linha).toContainText('R$ 54,90');
  await expect(linha).toContainText('R$ 49,90');
  await expect(page.getByRole('row').filter({ hasText: preta.sku })).toHaveCount(0);
  await page.getByRole('checkbox', { name: `Marcar ${azul.sku}` }).check();
  await page.getByRole('button', { name: /Mandar 1 para a lista/ }).click();
  await expect(page.getByRole('textbox', { name: `Etiquetas de ${azul.sku}` })).toHaveValue('3');
  await expect(page.getByTestId('resumo-etiquetas')).toHaveText('3 etiquetas · 3 linhas do rolo');
});
