import type { TipoPagamento } from '@loja/shared';
import { eq } from 'drizzle-orm';
import type { Executor } from '../banco.js';
import { categorias, cores, formasPagamento, materiais } from '../schema/index.js';

/**
 * Cadastros iniciais de uma empresa nova. São só um ponto de partida: a empresa pode renomear,
 * inativar e criar os seus. Cada grupo só é criado se a empresa ainda não tiver nenhum item dele.
 */

interface CategoriaPadrao {
  nome: string;
  exigeCompatibilidade: boolean;
  usaCor: boolean;
  tipos: string[];
}

export const CATEGORIAS_PADRAO: CategoriaPadrao[] = [
  {
    nome: 'Capinhas',
    exigeCompatibilidade: true,
    usaCor: true,
    tipos: ['Anti Impacto', 'Silicone', 'Transparente', 'Carteira', 'MagSafe', 'Personalizada'],
  },
  {
    nome: 'Películas',
    exigeCompatibilidade: true,
    usaCor: false,
    tipos: ['Vidro 3D', 'Privacidade', 'Cerâmica', 'Hidrogel', 'Lente de Câmera'],
  },
  {
    nome: 'Carregadores',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['Fonte de Parede', 'Veicular', 'Sem Fio', 'Kit Fonte + Cabo'],
  },
  {
    nome: 'Cabos',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['Cabo de Dados', 'Cabo Reforçado'],
  },
  {
    nome: 'Fones de Ouvido',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['Com Fio', 'Bluetooth'],
  },
  {
    nome: 'Suportes',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['Veicular', 'De Mesa', 'Anel / Pop Socket'],
  },
  {
    nome: 'Adaptadores',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['OTG', 'Áudio P2'],
  },
  {
    nome: 'Power Banks',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['Portátil', 'MagSafe'],
  },
  {
    nome: 'Outros Acessórios',
    exigeCompatibilidade: false,
    usaCor: true,
    tipos: ['Diversos'],
  },
];

export const CORES_PADRAO: { nome: string; hex: string | null }[] = [
  { nome: 'Preto', hex: '#000000' },
  { nome: 'Branco', hex: '#FFFFFF' },
  { nome: 'Transparente', hex: null },
  { nome: 'Azul', hex: '#1D4ED8' },
  { nome: 'Azul Marinho', hex: '#1E3A5F' },
  { nome: 'Vermelho', hex: '#DC2626' },
  { nome: 'Rosa', hex: '#EC4899' },
  { nome: 'Lilás', hex: '#C4B5FD' },
  { nome: 'Roxo', hex: '#7C3AED' },
  { nome: 'Verde', hex: '#16A34A' },
  { nome: 'Amarelo', hex: '#FACC15' },
  { nome: 'Laranja', hex: '#F97316' },
  { nome: 'Cinza', hex: '#6B7280' },
  { nome: 'Grafite', hex: '#374151' },
  { nome: 'Dourado', hex: '#CA8A04' },
  { nome: 'Prateado', hex: '#D1D5DB' },
  { nome: 'Marrom', hex: '#92400E' },
  { nome: 'Bege', hex: '#E7D8C0' },
];

export const MATERIAIS_PADRAO = [
  'Silicone',
  'TPU',
  'Policarbonato',
  'Couro Sintético',
  'Vidro Temperado',
  'Cerâmica',
  'Hidrogel',
  'Nylon',
  'Plástico ABS',
  'Metal',
];

export const FORMAS_PAGAMENTO_PADRAO: { nome: string; tipo: TipoPagamento }[] = [
  { nome: 'Dinheiro', tipo: 'DINHEIRO' },
  { nome: 'Pix', tipo: 'PIX' },
  { nome: 'Cartão de débito', tipo: 'DEBITO' },
  { nome: 'Cartão de crédito', tipo: 'CREDITO' },
];

export async function garantirPadroesEmpresa(tx: Executor, empresaId: string): Promise<void> {
  const daEmpresa = <
    T extends typeof categorias | typeof cores | typeof materiais | typeof formasPagamento,
  >(
    t: T,
  ) => tx.$count(t, eq(t.empresaId, empresaId));

  if ((await daEmpresa(categorias)) === 0) {
    for (const c of CATEGORIAS_PADRAO) {
      const [pai] = await tx
        .insert(categorias)
        .values({
          empresaId,
          nome: c.nome,
          exigeCompatibilidade: c.exigeCompatibilidade,
          usaCor: c.usaCor,
        })
        .returning({ id: categorias.id });
      await tx
        .insert(categorias)
        .values(c.tipos.map((nome) => ({ empresaId, categoriaPaiId: pai!.id, nome })));
    }
  }
  if ((await daEmpresa(cores)) === 0) {
    await tx.insert(cores).values(CORES_PADRAO.map((c) => ({ empresaId, ...c })));
  }
  if ((await daEmpresa(materiais)) === 0) {
    await tx.insert(materiais).values(MATERIAIS_PADRAO.map((nome) => ({ empresaId, nome })));
  }
  if ((await daEmpresa(formasPagamento)) === 0) {
    await tx
      .insert(formasPagamento)
      .values(FORMAS_PAGAMENTO_PADRAO.map((f) => ({ empresaId, ...f })));
  }
}
