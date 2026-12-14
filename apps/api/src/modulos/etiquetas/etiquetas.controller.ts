import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarModeloEtiquetaSchema,
  codigosInternosSchema,
  criarModeloEtiquetaSchema,
  dadosEtiquetasSchema,
  filtroPendentesSchema,
  imprimirEtiquetasSchema,
  type AtualizarModeloEtiqueta,
  type CodigosInternos,
  type CriarModeloEtiqueta,
  type DadosEtiquetas,
  type FiltroPendentes,
  type ImprimirEtiquetas,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { EtiquetasService } from './etiquetas.service.js';

@ApiTags('Etiquetas')
@ApiCookieAuth()
@Controller('etiquetas')
export class EtiquetasController {
  constructor(private readonly etiquetas: EtiquetasService) {}

  @Get('modelos')
  @RequerPermissao('etiquetas.imprimir')
  @ApiOperation({ summary: 'Modelos de etiqueta da empresa (o padrão primeiro)' })
  listarModelos(@Ctx() ctx: Contexto) {
    return this.etiquetas.listarModelos(ctx);
  }

  @Post('modelos')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cria um modelo de etiqueta (rolo ou folha A4)' })
  criarModelo(
    @Ctx() ctx: Contexto,
    @CorpoValidado(criarModeloEtiquetaSchema) dados: CriarModeloEtiqueta,
  ) {
    return this.etiquetas.criarModelo(ctx, dados);
  }

  @Patch('modelos/:id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera um modelo de etiqueta (manda o modelo inteiro)' })
  atualizarModelo(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarModeloEtiquetaSchema) dados: AtualizarModeloEtiqueta,
  ) {
    return this.etiquetas.atualizarModelo(ctx, id, dados);
  }

  @Post('dados')
  @HttpCode(200)
  @RequerPermissao('etiquetas.imprimir')
  @ApiOperation({ summary: 'O que sai na etiqueta de cada item (preço e código atuais)' })
  dados(@Ctx() ctx: Contexto, @CorpoValidado(dadosEtiquetasSchema) dados: DadosEtiquetas) {
    return this.etiquetas.dados(ctx, dados.variacaoIds);
  }

  @Post('impressoes')
  @RequerPermissao('etiquetas.imprimir')
  @ApiOperation({ summary: 'Registra uma impressão na loja ativa e devolve o que imprimir' })
  imprimir(@Ctx() ctx: Contexto, @CorpoValidado(imprimirEtiquetasSchema) dados: ImprimirEtiquetas) {
    return this.etiquetas.imprimir(ctx, dados);
  }

  @Get('pendentes')
  @RequerPermissao('etiquetas.imprimir')
  @ApiOperation({
    summary: 'Itens com saldo na loja ativa com preço alterado ou sem etiqueta impressa',
  })
  pendentes(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroPendentesSchema) filtro: FiltroPendentes,
  ) {
    return this.etiquetas.pendentes(ctx, filtro);
  }

  @Post('codigos-internos')
  @HttpCode(200)
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Gera código interno para os itens sem código próprio na etiqueta' })
  codigosInternos(
    @Ctx() ctx: Contexto,
    @CorpoValidado(codigosInternosSchema) dados: CodigosInternos,
  ) {
    return this.etiquetas.gerarCodigosInternos(ctx, dados.variacaoIds);
  }
}
