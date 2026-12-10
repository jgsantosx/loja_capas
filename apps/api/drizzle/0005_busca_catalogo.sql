-- Código de barras: pode se repetir entre variações do mesmo produto (fabricante que usa um
-- código para a linha toda), nunca entre produtos diferentes da mesma empresa.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE codigos_barras ADD CONSTRAINT codigos_barras_outro_produto_ex
  EXCLUDE USING gist (empresa_id WITH =, codigo WITH =, produto_id WITH <>);
--> statement-breakpoint
-- Tudo com que uma variação é compatível, para a busca de catálogo:
--  1. modelos ligados diretamente;
--  2. o conector ligado (cabo USB-C), mesmo sem nenhum modelo cadastrado com ele;
--  3. cada modelo que usa esse conector (o cabo USB-C aparece na busca por "iPhone 15").
-- Modelos próprios de outras empresas aparecem aqui: quem consulta filtra por modelo_empresa_id.
CREATE VIEW alvos_compatibilidade AS
SELECT cp.variacao_id, mo.id AS modelo_id, mo.empresa_id AS modelo_empresa_id,
       mo.marca_aparelho_id, ma.nome_chave AS marca_chave, mo.nome_chave AS modelo_chave,
       NULL::text AS conector_chave
FROM compatibilidades cp
JOIN modelos_aparelho mo ON mo.id = cp.modelo_aparelho_id
JOIN marcas_aparelho ma ON ma.id = mo.marca_aparelho_id
UNION ALL
SELECT cp.variacao_id, NULL, NULL, NULL, NULL, NULL, normalizar_texto(cn.nome)
FROM compatibilidades cp
JOIN conectores cn ON cn.id = cp.conector_id
UNION ALL
SELECT cp.variacao_id, mo.id, mo.empresa_id, mo.marca_aparelho_id, ma.nome_chave, mo.nome_chave,
       normalizar_texto(cn.nome)
FROM compatibilidades cp
JOIN conectores cn ON cn.id = cp.conector_id
JOIN modelos_aparelho mo ON mo.conector_id = cn.id
JOIN marcas_aparelho ma ON ma.id = mo.marca_aparelho_id;
