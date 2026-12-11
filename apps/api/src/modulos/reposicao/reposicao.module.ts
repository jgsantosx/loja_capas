import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { OrganizacaoModule } from '../organizacao/organizacao.module.js';
import { ReposicaoController } from './reposicao.controller.js';
import { ReposicaoService } from './reposicao.service.js';

@Module({
  imports: [OrganizacaoModule, AuditoriaModule],
  controllers: [ReposicaoController],
  providers: [ReposicaoService],
})
export class ReposicaoModule {}
