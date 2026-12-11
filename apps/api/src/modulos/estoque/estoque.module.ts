import { Module } from '@nestjs/common';
import {
  EntradasController,
  EstoqueController,
  ImportacoesController,
  InventariosController,
  SaidasController,
} from './estoque.controller.js';
import { EntradasService } from './entradas.service.js';
import { EstoqueService } from './estoque.service.js';
import { ImportacaoService } from './importacao.service.js';
import { OrganizacaoModule } from '../organizacao/organizacao.module.js';
import { ProdutosModule } from '../produtos/produtos.module.js';
import { InventariosService } from './inventarios.service.js';
import { SaidasService } from './saidas.service.js';

@Module({
  imports: [ProdutosModule, OrganizacaoModule],
  controllers: [
    EstoqueController,
    EntradasController,
    SaidasController,
    InventariosController,
    ImportacoesController,
  ],
  providers: [
    EstoqueService,
    EntradasService,
    SaidasService,
    InventariosService,
    ImportacaoService,
  ],
  exports: [EstoqueService, InventariosService],
})
export class EstoqueModule {}
