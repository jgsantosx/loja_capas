import { Controller, Get, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarProdutoSchema,
  atualizarVariacaoSchema,
  criarProdutoSchema,
  criarVariacoesSchema,
  filtroCatalogoSchema,
  filtroProdutosSchema,
  type AtualizarProduto,
  type AtualizarVariacao,
  type CriarProduto,
  type CriarVariacoes,
  type FiltroCatalogo,
  type FiltroProdutos,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { ProdutosService } from './produtos.service.js';
import { VariacoesService } from './variacoes.service.js';

@ApiTags('Produtos')
@ApiCookieAuth()
@Controller('produtos')
export class ProdutosController {
  constructor(private readonly produtos: ProdutosService) {}

  @Get()
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Lista produtos (filtro por fornecedor mostra o que ele fornece)' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroProdutosSchema) filtro: FiltroProdutos) {
    return this.produtos.listar(ctx, filtro);
  }

  @Get(':id')
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Produto com variações e fornecedores' })
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.produtos.obter(ctx, id);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cadastra produto, fornecedores e variações (grade) de uma vez' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarProdutoSchema) dados: CriarProduto) {
    return this.produtos.criar(ctx, dados);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa um produto' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarProdutoSchema) dados: AtualizarProduto,
  ) {
    return this.produtos.atualizar(ctx, id, dados);
  }

  @Post(':id/variacoes')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Acrescenta variações ao produto' })
  adicionarVariacoes(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(criarVariacoesSchema) dados: CriarVariacoes,
  ) {
    return this.produtos.adicionarVariacoes(ctx, id, dados);
  }
}

@ApiTags('Catálogo (SKUs)')
@ApiCookieAuth()
@Controller('variacoes')
export class VariacoesController {
  constructor(private readonly variacoes: VariacoesService) {}

  @Get()
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({
    summary: 'Busca de catálogo por texto, aparelho, cor, categoria, marca ou fornecedor',
    description:
      'Uma linha por SKU. Ex.: capinhas para iPhone 13 → categoriaId=Capinhas&modeloAparelhoId=…, ' +
      'ou busca="capinha iphone 13". Películas para Samsung → marcaAparelhoId=Samsung.',
  })
  buscar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroCatalogoSchema) filtro: FiltroCatalogo) {
    return this.variacoes.buscar(ctx, filtro);
  }

  @Get(':id')
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Detalha um SKU' })
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.variacoes.obter(ctx, id);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa um SKU (cor, preço, aparelhos, códigos de barras)' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarVariacaoSchema) dados: AtualizarVariacao,
  ) {
    return this.variacoes.atualizar(ctx, id, dados);
  }

  @Post(':id/codigo-interno')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Gera um código de barras interno (EAN-13) para etiqueta' })
  gerarCodigoInterno(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.variacoes.gerarCodigoInterno(ctx, id);
  }
}
