import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { FornecedoresController } from './fornecedores.controller.js';
import { FornecedoresService } from './fornecedores.service.js';

@Module({
  imports: [AuditoriaModule],
  controllers: [FornecedoresController],
  providers: [FornecedoresService],
  exports: [FornecedoresService],
})
export class FornecedoresModule {}
