import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { BANCO, criarBanco, type Banco } from './banco.js';

@Global()
@Module({
  providers: [
    {
      provide: BANCO,
      inject: [ENV],
      useFactory: (env: Env) => criarBanco(env.DATABASE_URL, env.DATABASE_POOL_MAX),
    },
  ],
  exports: [BANCO],
})
export class BancoModule implements OnApplicationShutdown {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  async onApplicationShutdown(): Promise<void> {
    await this.banco.$client.end();
  }
}
