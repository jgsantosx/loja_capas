import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AparelhosController } from './aparelhos.controller.js';
import { AparelhosService } from './aparelhos.service.js';

@Module({
  imports: [AuditoriaModule],
  controllers: [AparelhosController],
  providers: [AparelhosService],
  exports: [AparelhosService],
})
export class AparelhosModule {}
