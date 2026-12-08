/**
 * Catálogo padrão de aparelhos, igual para todas as empresas.
 *
 * É sincronizado com o banco a cada `db:migrate` (src/db/catalogo.ts):
 * - itens novos são inseridos; nome, conector, ano e apelidos de itens existentes são atualizados;
 * - itens retirados daqui são inativados no banco (nunca apagados: podem ter produtos ligados).
 *
 * O código de cada modelo é `<marca>-<nome normalizado>`. Para renomear um modelo sem perder o
 * vínculo, informe `codigo` com o valor antigo.
 *
 * Ponto de partida com modelos populares no Brasil. Lançamentos e variações regionais (4G/5G)
 * podem ser cadastrados pela própria loja como modelos da empresa.
 */

export type CodigoConector = 'usb-c' | 'lightning' | 'micro-usb';

export const CONECTORES: { codigo: CodigoConector; nome: string }[] = [
  { codigo: 'usb-c', nome: 'USB-C' },
  { codigo: 'lightning', nome: 'Lightning' },
  { codigo: 'micro-usb', nome: 'Micro-USB' },
];

export interface ModeloCatalogo {
  nome: string;
  conector: CodigoConector;
  ano?: number;
  apelidos?: string[];
  codigo?: string;
}

export interface MarcaCatalogo {
  codigo: string;
  nome: string;
  modelos: ModeloCatalogo[];
}

const lightning = (nome: string, ano: number, apelidos?: string[]): ModeloCatalogo => ({
  nome,
  ano,
  conector: 'lightning',
  apelidos,
});
const usbc = (nome: string, ano?: number, apelidos?: string[]): ModeloCatalogo => ({
  nome,
  ano,
  conector: 'usb-c',
  apelidos,
});

export const CATALOGO_APARELHOS: MarcaCatalogo[] = [
  {
    codigo: 'apple',
    nome: 'Apple',
    modelos: [
      lightning('iPhone 7', 2016),
      lightning('iPhone 7 Plus', 2016),
      lightning('iPhone 8', 2017),
      lightning('iPhone 8 Plus', 2017),
      lightning('iPhone X', 2017, ['iPhone 10']),
      lightning('iPhone XR', 2018),
      lightning('iPhone XS', 2018),
      lightning('iPhone XS Max', 2018),
      lightning('iPhone 11', 2019),
      lightning('iPhone 11 Pro', 2019),
      lightning('iPhone 11 Pro Max', 2019),
      lightning('iPhone SE (2ª geração)', 2020, ['iPhone SE 2020', 'iPhone SE 2']),
      lightning('iPhone 12 mini', 2020),
      lightning('iPhone 12', 2020),
      lightning('iPhone 12 Pro', 2020),
      lightning('iPhone 12 Pro Max', 2020),
      lightning('iPhone 13 mini', 2021),
      lightning('iPhone 13', 2021),
      lightning('iPhone 13 Pro', 2021),
      lightning('iPhone 13 Pro Max', 2021),
      lightning('iPhone SE (3ª geração)', 2022, ['iPhone SE 2022', 'iPhone SE 3']),
      lightning('iPhone 14', 2022),
      lightning('iPhone 14 Plus', 2022),
      lightning('iPhone 14 Pro', 2022),
      lightning('iPhone 14 Pro Max', 2022),
      usbc('iPhone 15', 2023),
      usbc('iPhone 15 Plus', 2023),
      usbc('iPhone 15 Pro', 2023),
      usbc('iPhone 15 Pro Max', 2023),
      usbc('iPhone 16', 2024),
      usbc('iPhone 16 Plus', 2024),
      usbc('iPhone 16 Pro', 2024),
      usbc('iPhone 16 Pro Max', 2024),
      usbc('iPhone 16e', 2025),
      usbc('iPhone 17', 2025),
      usbc('iPhone Air', 2025),
      usbc('iPhone 17 Pro', 2025),
      usbc('iPhone 17 Pro Max', 2025),
    ],
  },
  {
    codigo: 'samsung',
    nome: 'Samsung',
    modelos: [
      usbc('Galaxy A05', 2023),
      usbc('Galaxy A05s', 2023),
      usbc('Galaxy A06', 2024),
      usbc('Galaxy A13', 2022),
      usbc('Galaxy A14', 2023),
      usbc('Galaxy A15', 2023),
      usbc('Galaxy A16', 2024),
      usbc('Galaxy A23', 2022),
      usbc('Galaxy A24', 2023),
      usbc('Galaxy A25', 2023),
      usbc('Galaxy A26', 2025),
      usbc('Galaxy A33', 2022),
      usbc('Galaxy A34', 2023),
      usbc('Galaxy A35', 2024),
      usbc('Galaxy A36', 2025),
      usbc('Galaxy A53', 2022),
      usbc('Galaxy A54', 2023),
      usbc('Galaxy A55', 2024),
      usbc('Galaxy A56', 2025),
      usbc('Galaxy M14', 2023),
      usbc('Galaxy M15', 2024),
      usbc('Galaxy M34', 2023),
      usbc('Galaxy M35', 2024),
      usbc('Galaxy M54', 2023),
      usbc('Galaxy M55', 2024),
      usbc('Galaxy S21 FE', 2022),
      usbc('Galaxy S22', 2022),
      usbc('Galaxy S22+', 2022, ['S22 Plus']),
      usbc('Galaxy S22 Ultra', 2022, ['S22U']),
      usbc('Galaxy S23', 2023),
      usbc('Galaxy S23+', 2023, ['S23 Plus']),
      usbc('Galaxy S23 Ultra', 2023, ['S23U']),
      usbc('Galaxy S23 FE', 2023),
      usbc('Galaxy S24', 2024),
      usbc('Galaxy S24+', 2024, ['S24 Plus']),
      usbc('Galaxy S24 Ultra', 2024, ['S24U']),
      usbc('Galaxy S24 FE', 2024),
      usbc('Galaxy S25', 2025),
      usbc('Galaxy S25+', 2025, ['S25 Plus']),
      usbc('Galaxy S25 Ultra', 2025, ['S25U']),
      usbc('Galaxy S25 Edge', 2025),
      usbc('Galaxy S25 FE', 2025),
      usbc('Galaxy Z Flip5', 2023, ['Z Flip 5']),
      usbc('Galaxy Z Fold5', 2023, ['Z Fold 5']),
      usbc('Galaxy Z Flip6', 2024, ['Z Flip 6']),
      usbc('Galaxy Z Fold6', 2024, ['Z Fold 6']),
      usbc('Galaxy Z Flip7', 2025, ['Z Flip 7']),
      usbc('Galaxy Z Fold7', 2025, ['Z Fold 7']),
    ],
  },
  {
    codigo: 'motorola',
    nome: 'Motorola',
    modelos: [
      usbc('Moto E13'),
      usbc('Moto E14'),
      usbc('Moto E22'),
      usbc('Moto E32'),
      usbc('Moto G04'),
      usbc('Moto G04s'),
      usbc('Moto G05'),
      usbc('Moto G13'),
      usbc('Moto G14'),
      usbc('Moto G15'),
      usbc('Moto G22'),
      usbc('Moto G23'),
      usbc('Moto G24'),
      usbc('Moto G24 Power'),
      usbc('Moto G32'),
      usbc('Moto G34'),
      usbc('Moto G35'),
      usbc('Moto G42'),
      usbc('Moto G52'),
      usbc('Moto G53'),
      usbc('Moto G54'),
      usbc('Moto G55'),
      usbc('Moto G62'),
      usbc('Moto G72'),
      usbc('Moto G73'),
      usbc('Moto G75'),
      usbc('Moto G82'),
      usbc('Moto G84'),
      usbc('Moto G85'),
      usbc('Edge 40'),
      usbc('Edge 40 Neo'),
      usbc('Edge 50 Fusion'),
      usbc('Edge 50 Neo'),
      usbc('Edge 50 Pro'),
      usbc('Edge 50 Ultra'),
      usbc('Edge 60 Fusion'),
      usbc('Edge 60 Pro'),
      usbc('Razr 40'),
      usbc('Razr 40 Ultra'),
      usbc('Razr 50'),
      usbc('Razr 50 Ultra'),
    ],
  },
  {
    codigo: 'xiaomi',
    nome: 'Xiaomi',
    modelos: [
      usbc('Redmi A3'),
      usbc('Redmi 12'),
      usbc('Redmi 12C'),
      usbc('Redmi 13'),
      usbc('Redmi 13C'),
      usbc('Redmi 14C'),
      usbc('Redmi Note 11'),
      usbc('Redmi Note 12'),
      usbc('Redmi Note 12 Pro'),
      usbc('Redmi Note 13'),
      usbc('Redmi Note 13 Pro'),
      usbc('Redmi Note 13 Pro+', undefined, ['Redmi Note 13 Pro Plus']),
      usbc('Redmi Note 14'),
      usbc('Redmi Note 14 Pro'),
      usbc('Redmi Note 14 Pro+', undefined, ['Redmi Note 14 Pro Plus']),
      usbc('POCO C65'),
      usbc('POCO M6 Pro'),
      usbc('POCO X5 Pro'),
      usbc('POCO X6'),
      usbc('POCO X6 Pro'),
      usbc('POCO X7'),
      usbc('POCO X7 Pro'),
      usbc('POCO F6'),
    ],
  },
];
