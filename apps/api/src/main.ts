import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { carregarEnv } from './config/env.js';
import { criarApp } from './criar-app.js';

const env = carregarEnv();
const app = await criarApp(env);
await app.listen(env.PORTA);
Logger.log(`API ouvindo na porta ${env.PORTA}`, 'App');
