import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { FiltroErros } from './comum/filtro-erros.js';
import { ENV, type Env } from './config/env.js';
import { BancoModule } from './db/banco.module.js';
import { AparelhosModule } from './modulos/aparelhos/aparelhos.module.js';
import { AuditoriaModule } from './modulos/auditoria/auditoria.module.js';
import { AuthModule } from './modulos/auth/auth.module.js';
import { CadastrosModule } from './modulos/cadastros/cadastros.module.js';
import { FornecedoresModule } from './modulos/fornecedores/fornecedores.module.js';
import { OrganizacaoModule } from './modulos/organizacao/organizacao.module.js';
import { EstoqueModule } from './modulos/estoque/estoque.module.js';
import { VendasModule } from './modulos/vendas/vendas.module.js';
import { ReposicaoModule } from './modulos/reposicao/reposicao.module.js';
import { RelatoriosModule } from './modulos/relatorios/relatorios.module.js';
import { EtiquetasModule } from './modulos/etiquetas/etiquetas.module.js';
import { ProdutosModule } from './modulos/produtos/produtos.module.js';
import { SaudeController } from './modulos/saude/saude.controller.js';
import { UsuariosModule } from './modulos/usuarios/usuarios.module.js';

@Global()
@Module({})
class ConfigModule {
  static com(env: Env): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}

@Module({})
export class AppModule {
  /** A configuração entra por parâmetro para que os testes possam injetar a sua. */
  static com(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.com(env),
        BancoModule,
        ThrottlerModule.forRoot([
          { name: 'login', ttl: 60_000, limit: env.LOGIN_LIMITE_POR_MINUTO },
        ]),
        AuditoriaModule,
        OrganizacaoModule,
        AuthModule,
        UsuariosModule,
        AparelhosModule,
        CadastrosModule,
        FornecedoresModule,
        ProdutosModule,
        EstoqueModule,
        VendasModule,
        ReposicaoModule,
        RelatoriosModule,
        EtiquetasModule,
      ],
      controllers: [SaudeController],
      providers: [{ provide: APP_FILTER, useClass: FiltroErros }],
    };
  }
}
