import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import {
  CategoriasController,
  CoresController,
  MarcasController,
  MateriaisController,
} from './cadastros.controller.js';
import { CategoriasService } from './categorias.service.js';
import { CoresService, MarcasService, MateriaisService } from './listas.service.js';

@Module({
  imports: [AuditoriaModule],
  controllers: [CategoriasController, MarcasController, CoresController, MateriaisController],
  providers: [CategoriasService, MarcasService, CoresService, MateriaisService],
  exports: [CategoriasService, MarcasService, CoresService, MateriaisService],
})
export class CadastrosModule {}
