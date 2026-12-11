import 'reflect-metadata';
import '@loja/shared'; // configura as mensagens de validação em pt-BR
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';

export const PREFIXO_API = 'api/v1';
const CAMINHO_DOCS = 'api/docs';

export async function criarApp(env: Env): Promise<NestExpressApplication> {
  const niveisLog: LogLevel[] = env.NODE_ENV === 'test' ? ['error'] : ['log', 'warn', 'error'];
  const app = await NestFactory.create<NestExpressApplication>(AppModule.com(env), {
    logger: niveisLog,
    bodyParser: false,
  });

  if (env.CONFIAR_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Cabeçalhos de segurança. A página de documentação usa scripts embutidos, então fica de fora.
  const seguranca = helmet();
  app.use((req: Request, res: Response, next: NextFunction) =>
    req.path.startsWith(`/${CAMINHO_DOCS}`) ? next() : seguranca(req, res, next),
  );
  if (env.WEB_DIST) servirInterface(app, env.WEB_DIST);
  app.use(cookieParser());
  // A importação de planilha manda até 5.000 linhas de uma vez (~1–2 MB).
  app.useBodyParser('json', { limit: '4mb' });
  app.setGlobalPrefix(PREFIXO_API);
  app.enableShutdownHooks();

  if (env.DOCS_HABILITADA) {
    const config = new DocumentBuilder()
      .setTitle('Loja de Capinhas — API')
      .setDescription(
        'API do sistema de estoque. Faça login em POST /auth/login: o cookie de sessão ' +
          'é gravado no navegador e usado nas demais chamadas.',
      )
      .setVersion('0.1.0')
      .addCookieAuth('sessao')
      .build();
    SwaggerModule.setup(CAMINHO_DOCS, app, () => SwaggerModule.createDocument(app, config), {
      swaggerOptions: { withCredentials: true, persistAuthorization: true },
    });
    Logger.log(`Documentação em /${CAMINHO_DOCS}`, 'App');
  }

  return app;
}

/**
 * Serve a interface compilada na mesma origem da API (o cookie de sessão funciona sem CORS).
 * Arquivos de `assets/` têm hash no nome e ficam em cache por um ano; as rotas da interface
 * (/produtos/123…) devolvem o index.html e a navegação acontece no navegador.
 */
function servirInterface(app: NestExpressApplication, pasta: string) {
  const indice = join(resolve(pasta), 'index.html');
  if (!existsSync(indice)) throw new Error(`WEB_DIST: ${indice} não encontrado.`);
  app.useStaticAssets(pasta, {
    index: false,
    setHeaders: (res, caminho) =>
      res.setHeader(
        'Cache-Control',
        caminho.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
      ),
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const daApi = req.path.startsWith('/api/') || req.path === '/api';
    if (req.method !== 'GET' || daApi || req.path.startsWith('/assets/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indice);
  });
}
