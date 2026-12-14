import {
  barrasEan13,
  type CamposModeloEtiqueta,
  type DadosEtiquetaDto,
  formatarPreco,
  inicioBarrasMm,
  moduloEan13Mm,
  posicoesEtiquetas,
  tamanhoPagina,
} from '@loja/shared';
import { type CSSProperties, useEffect, useEffectEvent, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Stack, Text } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';

/*
 * Desenho das etiquetas em milímetros reais: o navegador imprime em escala 100% e sem margens
 * (a página tem o tamanho do rolo ou da folha). As mesmas peças servem para a prévia na tela.
 */

type Modelo = CamposModeloEtiqueta;

/** Faixas de barra seguidas: posição e largura, em módulos. */
function faixas(barras: string): { x: number; largura: number }[] {
  const lista: { x: number; largura: number }[] = [];
  for (let i = 0; i < barras.length; i++) {
    if (barras[i] !== '1') continue;
    const inicio = i;
    while (barras[i + 1] === '1') i++;
    lista.push({ x: inicio, largura: i - inicio + 1 });
  }
  return lista;
}

const PX_POR_MM = 96 / 25.4;

/**
 * Onde pôr o código de barras de uma etiqueta que começa em `xEtiquetaMm` na página (regra ET5).
 * As barras começam num ponto inteiro da impressora, perto do centro. Ao imprimir, o Chrome
 * arredonda o início do desenho para um pixel inteiro de tela (1/96 pol), o que tiraria as
 * bordas da grade de pontos: por isso o desenho começa no pixel inteiro anterior e as barras
 * andam a fração que falta dentro dele.
 */
function posicaoBarras(
  xEtiquetaMm: number,
  margemMm: number,
  larguraMm: number,
  moduloMm: number,
  dpi: number,
): { margemPx: number; deslocamentoPx: number } {
  const inicioPx =
    (xEtiquetaMm + inicioBarrasMm(xEtiquetaMm, larguraMm, moduloMm, dpi)) * PX_POR_MM;
  const desenhoPx = Math.floor(inicioPx + 1e-6);
  return {
    margemPx: desenhoPx - (xEtiquetaMm + margemMm) * PX_POR_MM,
    deslocamentoPx: inicioPx - desenhoPx,
  };
}

/**
 * EAN-13 com a largura de módulo já calculada para a impressora (regra ET5). Medidas em pixels
 * de tela com largura inteira, que o Chrome não reescala ao imprimir.
 */
export function CodigoBarras({
  codigo,
  moduloMm,
  alturaMm,
  deslocamentoPx = 0,
}: {
  codigo: string;
  moduloMm: number;
  alturaMm: number;
  deslocamentoPx?: number;
}) {
  const barras = useMemo(() => faixas(barrasEan13(codigo)), [codigo]);
  const moduloPx = moduloMm * PX_POR_MM;
  const larguraPx = Math.ceil(deslocamentoPx + 95 * moduloPx);
  return (
    <svg
      width={`${larguraPx}px`}
      height={`${alturaMm}mm`}
      viewBox={`0 0 ${larguraPx} 10`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Código de barras ${codigo}`}
      style={{ display: 'block' }}
    >
      {barras.map((f) => (
        <rect
          key={f.x}
          x={deslocamentoPx + f.x * moduloPx}
          y={0}
          width={f.largura * moduloPx}
          height={10}
          fill="#000"
        />
      ))}
    </svg>
  );
}

const umaLinha: CSSProperties = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const duasLinhas: CSSProperties = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
};

/** Uma etiqueta; sem `dados`, só o contorno com o número da posição (página de teste). */
export function Etiqueta({
  modelo,
  dados,
  numero,
  xMm = 0,
}: {
  modelo: Modelo;
  dados: DadosEtiquetaDto | null;
  numero?: number;
  /** Posição da etiqueta na página: as barras se alinham aos pontos da impressora a partir dela. */
  xMm?: number;
}) {
  const { larguraMm: largura, alturaMm: altura, conteudo } = modelo;
  // Letras proporcionais à altura (25 mm = tamanho base), dentro de limites legíveis.
  const escala = Math.min(Math.max(altura / 25, 0.8), 1.6);
  const pt = (n: number) => `${(n * escala).toFixed(2)}pt`;
  const margem = altura < 20 ? 0.8 : 1.2;
  const caixa: CSSProperties = {
    width: `${largura}mm`,
    height: `${altura}mm`,
    padding: `${margem}mm`,
    boxSizing: 'border-box',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    fontFamily: 'Arial, Helvetica, sans-serif',
    color: '#000',
    background: '#fff',
    lineHeight: 1.15,
  };
  if (!dados) {
    return (
      <div
        style={{
          ...caixa,
          outline: '0.2mm dashed #000',
          outlineOffset: '-0.2mm',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: pt(10),
        }}
      >
        {numero}
      </div>
    );
  }
  const alturaBarras = Math.min(Math.max(altura * 0.26, 4.5), 14);
  const modulo = moduloEan13Mm(largura - 2 * margem, modelo.dpi);
  const comBarras = conteudo.codigoBarras && dados.codigoBarras !== null && modulo !== null;
  const posicao = comBarras ? posicaoBarras(xMm, margem, largura, modulo, modelo.dpi) : null;
  return (
    <div style={caixa} className="etiqueta" data-sku={dados.sku}>
      {conteudo.nome && (
        <div style={{ ...umaLinha, fontWeight: 700, fontSize: pt(7) }}>{dados.nome}</div>
      )}
      {conteudo.detalhe && dados.detalhe && (
        <div style={{ ...duasLinhas, fontSize: pt(6) }}>{dados.detalhe}</div>
      )}
      <div style={{ flex: 1, minHeight: 0 }} />
      {(conteudo.preco || conteudo.sku) && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: '1mm',
          }}
        >
          <span style={{ ...umaLinha, fontFamily: 'monospace', fontSize: pt(5.5) }}>
            {conteudo.sku ? dados.sku : ''}
          </span>
          {conteudo.preco && (
            <span style={{ fontWeight: 700, fontSize: pt(11), whiteSpace: 'nowrap' }}>
              {formatarPreco(dados.preco)}
            </span>
          )}
        </div>
      )}
      {comBarras && posicao && (
        <div
          style={{
            alignSelf: 'flex-start',
            marginLeft: `${posicao.margemPx}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <CodigoBarras
            codigo={dados.codigoBarras!}
            moduloMm={modulo}
            alturaMm={alturaBarras}
            deslocamentoPx={posicao.deslocamentoPx}
          />
          <div style={{ fontSize: pt(5.5), letterSpacing: '0.3mm', whiteSpace: 'nowrap' }}>
            {dados.codigoBarras}
          </div>
        </div>
      )}
    </div>
  );
}

/** Uma página (folha A4 ou uma linha do rolo) com as etiquetas nas posições. */
export function PaginaEtiquetas({
  modelo,
  etiquetas,
  impressao = false,
}: {
  modelo: Modelo;
  etiquetas: { dados: DadosEtiquetaDto | null; numero: number; xMm: number; yMm: number }[];
  impressao?: boolean;
}) {
  const pagina = tamanhoPagina(modelo);
  return (
    <div
      className="pagina-etiquetas"
      style={{
        position: 'relative',
        width: `${pagina.larguraMm}mm`,
        // Um fio menor que a página, para o navegador não criar uma página em branco a mais.
        height: `${pagina.alturaMm - (impressao ? 0.2 : 0)}mm`,
        overflow: 'hidden',
        background: '#fff',
      }}
    >
      {etiquetas.map((e) => (
        <div key={e.numero} style={{ position: 'absolute', left: `${e.xMm}mm`, top: `${e.yMm}mm` }}>
          <Etiqueta modelo={modelo} dados={e.dados} numero={e.numero} xMm={e.xMm} />
        </div>
      ))}
    </div>
  );
}

/** Etiquetas repetidas pela quantidade, na ordem da lista. */
export function expandir<T>(itens: (T & { quantidade: number })[]): T[] {
  return itens.flatMap((i) => Array.from({ length: i.quantidade }, () => i));
}

/** Distribui as etiquetas pelas páginas (página de teste: `null` em todas as posições). */
export function paginar(
  modelo: Modelo,
  etiquetas: (DadosEtiquetaDto | null)[],
  inicio = 1,
): { dados: DadosEtiquetaDto | null; numero: number; xMm: number; yMm: number }[][] {
  const posicoes = posicoesEtiquetas(modelo, etiquetas.length, inicio);
  const paginas: { dados: DadosEtiquetaDto | null; numero: number; xMm: number; yMm: number }[][] =
    [];
  posicoes.forEach((p, i) => {
    (paginas[p.pagina] ??= []).push({
      dados: etiquetas[i]!,
      numero: i + 1,
      xMm: p.xMm,
      yMm: p.yMm,
    });
  });
  return paginas;
}

/**
 * Monta as páginas fora da tela, chama a impressão do navegador e avisa quando a janela de
 * impressão fecha. Na tela nada aparece; na impressão, só as etiquetas.
 */
export function AreaImpressao({
  modelo,
  paginas,
  aoTerminar,
}: {
  modelo: Modelo;
  paginas: ReturnType<typeof paginar>;
  aoTerminar: () => void;
}) {
  const pagina = tamanhoPagina(modelo);
  // Imprime uma vez por montagem, mesmo que quem chamou desenhe de novo.
  const terminar = useEffectEvent(() => aoTerminar());
  useEffect(() => {
    const fim = () => terminar();
    window.addEventListener('afterprint', fim, { once: true });
    // Espera a página ser desenhada antes de abrir a janela de impressão.
    const espera = window.setTimeout(() => window.print(), 100);
    return () => {
      window.clearTimeout(espera);
      window.removeEventListener('afterprint', fim);
    };
  }, []);
  const estilo = `
    @page { size: ${pagina.larguraMm}mm ${pagina.alturaMm}mm; margin: 0; }
    @media screen { .area-impressao { display: none; } }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
      body > *:not(.area-impressao) { display: none !important; }
      .area-impressao { display: block; }
      .area-impressao .pagina-etiquetas { break-after: page; }
      .area-impressao .pagina-etiquetas:last-child { break-after: auto; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }`;
  return createPortal(
    <div className="area-impressao">
      <style>{estilo}</style>
      {paginas.map((p, i) => (
        <PaginaEtiquetas key={i} modelo={modelo} etiquetas={p} impressao />
      ))}
    </div>,
    document.body,
  );
}

/** Primeira página como vai sair, reduzida para caber na tela. */
export function Previa({
  modelo,
  etiquetas,
  inicio = 1,
  teste = false,
}: {
  modelo: Modelo;
  etiquetas: (DadosEtiquetaDto | null)[];
  inicio?: number;
  teste?: boolean;
}) {
  const { ref, width } = useElementSize();
  const paginas = useMemo(() => paginar(modelo, etiquetas, inicio), [modelo, etiquetas, inicio]);
  const pagina = tamanhoPagina(modelo);
  const larguraPx = (pagina.larguraMm * 96) / 25.4;
  const alturaPx = (pagina.alturaMm * 96) / 25.4;
  // Rolo: até 3 linhas, em tamanho maior; folha: a página inteira, até 560 px de altura.
  const mostrar = modelo.formato === 'ROLO' ? paginas.slice(0, 3) : paginas.slice(0, 1);
  const escala = Math.min(
    modelo.formato === 'ROLO' ? 2 : 560 / alturaPx,
    width > 0 ? width / larguraPx : 1,
  );
  return (
    <Stack gap="xs">
      <Text size="sm" fw={500}>
        {teste ? 'Página de teste' : 'Prévia'}
        {!teste && paginas.length > mostrar.length && (
          <Text span size="sm" c="dimmed" fw={400}>
            {' '}
            (primeira {modelo.formato === 'FOLHA' ? 'folha' : 'parte'} de {paginas.length})
          </Text>
        )}
      </Text>
      <div ref={ref} style={{ width: '100%' }}>
        <Stack gap={6}>
          {mostrar.map((p, i) => (
            <div
              key={i}
              style={{
                width: larguraPx * escala,
                height: alturaPx * escala,
                boxShadow: '0 0 0 1px var(--mantine-color-default-border)',
                background: '#fff',
              }}
            >
              <div style={{ transform: `scale(${escala})`, transformOrigin: 'top left' }}>
                <PaginaEtiquetas modelo={modelo} etiquetas={p} />
              </div>
            </div>
          ))}
        </Stack>
      </div>
    </Stack>
  );
}
