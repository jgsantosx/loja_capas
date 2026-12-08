import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { Publico } from '../../comum/contexto.js';
import { BANCO, type Banco } from '../../db/banco.js';

@ApiTags('Saúde')
@Controller('saude')
export class SaudeController {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  @Get()
  @Publico()
  @ApiOperation({ summary: 'Verifica se a API e o banco estão respondendo' })
  async verificar() {
    await this.banco.execute(sql`select 1`);
    return { status: 'ok', banco: 'ok' };
  }
}
