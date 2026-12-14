/**
 * Mensagens para violações de unicidade, pelo nome do índice único no banco.
 * Usadas pelo FiltroErros (erro 23505 do Postgres) e pelos serviços que checam duplicidade
 * antes de gravar (ex.: item da empresa com o mesmo nome de um item do catálogo padrão).
 */
export const MENSAGENS_DUPLICIDADE = {
  usuarios_email_uk: 'Já existe um usuário com este e-mail.',
  lojas_empresa_codigo_uk: 'Já existe uma loja com este código.',
  marcas_aparelho_padrao_nome_uk: 'Já existe uma marca de aparelho com este nome.',
  marcas_aparelho_empresa_nome_uk: 'Já existe uma marca de aparelho com este nome.',
  modelos_aparelho_padrao_nome_uk: 'Já existe um modelo com este nome nesta marca.',
  modelos_aparelho_empresa_nome_uk: 'Já existe um modelo com este nome nesta marca.',
  modelos_apelidos_padrao_uk: 'Este apelido já está cadastrado para o modelo.',
  modelos_apelidos_empresa_uk: 'Este apelido já está cadastrado para o modelo.',
  categorias_raiz_nome_uk: 'Já existe uma categoria com este nome.',
  categorias_tipo_nome_uk: 'Já existe um tipo com este nome nesta categoria.',
  marcas_empresa_nome_uk: 'Já existe uma marca com este nome.',
  cores_empresa_nome_uk: 'Já existe uma cor com este nome.',
  materiais_empresa_nome_uk: 'Já existe um material com este nome.',
  fornecedores_empresa_documento_uk: 'Já existe um fornecedor com este CPF/CNPJ.',
  variacoes_empresa_sku_uk: 'Já existe uma variação com este SKU.',
  codigos_barras_variacao_codigo_uk: 'Código de barras repetido na variação.',
  codigos_barras_outro_produto_ex: 'Este código de barras já está em outro produto.',
  compatibilidades_variacao_modelo_uk: 'Modelo repetido na compatibilidade.',
  compatibilidades_variacao_conector_uk: 'Conector repetido na compatibilidade.',
  produtos_fornecedores_principal_uk: 'O produto já tem um fornecedor principal.',
  formas_pagamento_empresa_nome_uk: 'Já existe uma forma de pagamento com este nome.',
  modelos_etiqueta_empresa_nome_uk: 'Já existe um modelo de etiqueta com este nome.',
} as const satisfies Record<string, string>;

export type IndiceUnico = keyof typeof MENSAGENS_DUPLICIDADE;
