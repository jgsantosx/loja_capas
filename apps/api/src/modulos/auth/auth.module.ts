import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { OrganizacaoModule } from '../organizacao/organizacao.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { GuardaAcesso } from './guarda-acesso.js';
import { SessoesService } from './sessoes.service.js';

@Module({
  imports: [AuditoriaModule, OrganizacaoModule],
  controllers: [AuthController],
  providers: [AuthService, SessoesService, { provide: APP_GUARD, useClass: GuardaAcesso }],
  exports: [SessoesService],
})
export class AuthModule {}
