import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { EstoqueModule } from '../estoque/estoque.module.js';
import { OrganizacaoModule } from '../organizacao/organizacao.module.js';
import { AutorizacoesService } from './autorizacoes.service.js';
import { DevolucoesController } from './devolucoes.controller.js';
import { DevolucoesService } from './devolucoes.service.js';
import { FormasPagamentoService } from './formas-pagamento.service.js';
import {
  AutorizacoesController,
  FormasPagamentoController,
  VendasController,
} from './vendas.controller.js';
import { VendasService } from './vendas.service.js';

@Module({
  imports: [EstoqueModule, OrganizacaoModule, AuditoriaModule],
  controllers: [
    VendasController,
    DevolucoesController,
    AutorizacoesController,
    FormasPagamentoController,
  ],
  providers: [VendasService, DevolucoesService, AutorizacoesService, FormasPagamentoService],
})
export class VendasModule {}
