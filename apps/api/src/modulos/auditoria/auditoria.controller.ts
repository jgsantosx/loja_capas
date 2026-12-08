import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { filtroAuditoriaSchema, type FiltroAuditoria } from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada } from '../../comum/validacao.js';
import { AuditoriaService } from './auditoria.service.js';

@ApiTags('Auditoria')
@ApiCookieAuth()
@Controller('auditoria')
@RequerPermissao('auditoria.consultar')
export class AuditoriaController {
  constructor(private readonly auditoria: AuditoriaService) {}

  @Get()
  @ApiOperation({ summary: 'Histórico de alterações de cadastro e acessos' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroAuditoriaSchema) filtro: FiltroAuditoria) {
    return this.auditoria.listar(ctx.empresaId, filtro);
  }
}
