import { Module } from '@nestjs/common';
import { OrganizacaoModule } from '../organizacao/organizacao.module.js';
import { RelatoriosController } from './relatorios.controller.js';
import { RelatoriosService } from './relatorios.service.js';

@Module({
  imports: [OrganizacaoModule],
  controllers: [RelatoriosController],
  providers: [RelatoriosService],
})
export class RelatoriosModule {}
