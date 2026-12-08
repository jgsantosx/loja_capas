import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { EmpresaService } from './empresa.service.js';
import { LojasService } from './lojas.service.js';
import { EmpresaController, LojasController } from './organizacao.controller.js';

@Module({
  imports: [AuditoriaModule],
  controllers: [EmpresaController, LojasController],
  providers: [EmpresaService, LojasService],
  exports: [EmpresaService, LojasService],
})
export class OrganizacaoModule {}
