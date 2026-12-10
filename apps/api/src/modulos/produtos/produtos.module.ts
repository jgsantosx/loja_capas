import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { ProdutosController, VariacoesController } from './produtos.controller.js';
import { ProdutosService } from './produtos.service.js';
import { VariacoesService } from './variacoes.service.js';

@Module({
  imports: [AuditoriaModule],
  controllers: [ProdutosController, VariacoesController],
  providers: [ProdutosService, VariacoesService],
  exports: [ProdutosService, VariacoesService],
})
export class ProdutosModule {}
