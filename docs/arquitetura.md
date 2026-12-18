# Sistema de Gestão de Estoque — Lojas de Capinhas e Acessórios

Documento-base do projeto: arquitetura, modelo de dados, regras de negócio e plano de fases.
Aprovado em 2026-12-08. Alterações de rumo devem ser registradas na seção "Registro de decisões".

---

## 1. Decisões aprovadas

| #   | Tema          | Decisão                                                                                                                                  |
| --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Uso           | Modelo preparado para várias empresas e lojas desde o início (hoje: 1 empresa, 1 loja)                                                   |
| 2   | Catálogo      | **Produto** (a linha) → **Variações/SKU** (cor + compatibilidade + preço + código de barras + estoque), com gerador de grade             |
| 3   | Classificação | Dois níveis: **Categoria** (Capinhas) → **Tipo** (Anti Impacto, Carteira…)                                                               |
| 4   | Margem        | Sempre calculada, nunca digitada. Exibir margem sobre o preço (principal) e markup sobre o custo                                         |
| 5   | Linguagem     | TypeScript                                                                                                                               |
| 6   | Interface     | Telas funcionais simples a partir da Fase 2, com componentes prontos e tema padrão (sem trabalho de identidade visual)                   |
| 7   | Fiscal        | Fora da primeira versão; no modelo hoje só o NCM do produto, o resto entra com a NFC-e (Fase 15)                                         |
| 8   | Hospedagem    | Nuvem                                                                                                                                    |
| 9   | Dados atuais  | Planilha (Excel/CSV, inclusive exportada de outro sistema): importador com conferência antes de gravar; contagem inicial para o restante |
| 10  | Permissões    | Cancelar venda e autorizar estoque negativo: gerente/admin. Vendedor dá até 10% de desconto; acima disso, gerente/admin                  |

---

## 2. Arquitetura

Sistema único dividido em módulos (monólito modular), servidor separado da interface.

```
┌──────────── Interface web (React) ─────────────┐
│ telas e formulários — nenhuma regra de negócio │
└───────────────────────┬────────────────────────┘
                        │ API REST /api/v1 (documentada em /api/docs)
┌───────────────────────▼────────────────────────┐
│ Servidor (NestJS)                              │
│  Controllers   → validação (Zod), login, permissão
│  Serviços      → casos de uso e transações     │
│  Regras puras  → custo médio, rateio de desconto, sugestão de compra
│  Acesso a dados→ SQL tipado (Drizzle)          │
└───────────────────────┬────────────────────────┘
                        ▼
                  PostgreSQL 18
packages/shared: validações, tipos, permissões — usados pelo servidor e pela interface
```

Princípios:

- **Regras de negócio só no servidor.** A interface pode ser trocada sem tocar nas regras.
- **Um único ponto altera o estoque.** Só o módulo de estoque grava saldos e movimentações, por uma única função chamada dentro da transação de quem a usa (venda, entrada, saída, inventário).
- **Histórico imutável.** Movimentações e auditoria só aceitam INSERT; o banco bloqueia UPDATE, DELETE e TRUNCATE.
- **Documentos com cabeçalho + itens + status** (entrada, saída, inventário, venda). A entrada já tem `pedido_compra_id` para o fluxo de compras futuro.
- **Multi-empresa e multi-loja:** `empresa_id` no catálogo e no cadastro; `loja_id` em estoque, movimentações e vendas. Toda consulta é filtrada pela empresa da sessão.

### Estrutura do repositório

```
apps/api          servidor NestJS (ESM)
  src/comum       erros, validação Zod, contexto da requisição, decoradores
  src/db          schema Drizzle, conexão, script de migração
  src/modulos     um diretório por módulo (auth, usuarios, organizacao, auditoria…)
  drizzle/        migrações SQL versionadas
  test/           testes de integração (Postgres real via Testcontainers)
apps/web          interface (React + Mantine), servida pela própria API em produção
packages/shared   schemas Zod, tipos, permissões, validadores (CPF/CNPJ)
docs/             este documento
```

---

## 3. Stack

| Camada         | Escolha                                                                           | Motivo                                                                                      |
| -------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Runtime        | Node 24 LTS                                                                       | versão com suporte; Node 20 saiu de suporte em abr/2026                                     |
| Linguagem      | TypeScript                                                                        | um idioma no servidor e na interface; validações compartilhadas                             |
| Servidor       | NestJS 12                                                                         | módulos, injeção de dependência, guards de permissão                                        |
| Banco          | PostgreSQL 18                                                                     | transações, travas de linha, constraints, `uuidv7()` nativo, busca com `pg_trgm`/`unaccent` |
| Acesso a dados | Drizzle ORM + drizzle-kit                                                         | próximo do SQL, tipado, migrações versionadas                                               |
| Validação      | Zod 4 (mensagens em português)                                                    | mesmo schema valida API e formulários; gera a documentação OpenAPI                          |
| Login          | sessão opaca em cookie httpOnly, hash do token no banco, senha Argon2id           | revogável a qualquer momento; sem token exposto ao JavaScript                               |
| Testes         | Vitest + Testcontainers + Supertest                                               | regras testadas contra Postgres real                                                        |
| Interface      | React 19 + Vite + Mantine 9 + TanStack Query + React Router                       | componentes prontos com tema padrão (decisão 6); mesma origem da API, sem CORS              |
| Infra          | pnpm workspaces, Docker Compose (dev), Dockerfile (produção), GitHub Actions (CI) | ambiente reproduzível, pronto para nuvem                                                    |

Convenções: nomes de tabelas/colunas em português sem acento (snake_case no banco, camelCase no código);
IDs UUIDv7; preços e totais em centavos (inteiro); custo médio `NUMERIC(14,4)`; datas `timestamptz`
(UTC no banco, America/Sao_Paulo na exibição); quantidades inteiras.

---

## 4. Modelo de dados

Legenda: ✅ implementado · ⏳ fase futura.

```
── Organização ───────────────────────────────────────────── Fase 0 ✅
empresas            id, nome, documento, configuracoes(jsonb), ativo
lojas               id, empresa_id, nome, codigo(único/empresa), ativo
usuarios            id, empresa_id, nome, email(único), senha_hash, papel, ativo, ultimo_acesso_em
usuarios_lojas      usuario_id, loja_id
sessoes             id, token_hash, usuario_id, loja_id(ativa), ip, user_agent, expira_em
auditoria           id, empresa_id, usuario_id, entidade, entidade_id, acao, antes, depois, ip  (somente INSERT)

── Aparelhos ─────────────────────────────────────────────── Fase 1 ✅
conectores          id, codigo(único), nome
marcas_aparelho     id, empresa_id(vazio=catálogo padrão), codigo(só padrão), nome, nome_chave, ativo
modelos_aparelho    id, empresa_id(vazio=padrão), marca_aparelho_id, conector_id, codigo(só padrão), nome,
                    nome_chave, ano, ativo
modelos_apelidos    id, modelo_id, empresa_id(vazio=padrão), apelido, apelido_chave

── Cadastros ─────────────────────────────────────────────── Fase 1 ✅
categorias          id, empresa_id, categoria_pai_id(vazio=categoria; preenchido=tipo), nome, nome_chave,
                    exige_compatibilidade, usa_cor, ativo
marcas              id, empresa_id, nome, nome_chave, ativo         ← marca do ACESSÓRIO
cores               id, empresa_id, nome, nome_chave, hex, ativo
materiais           id, empresa_id, nome, nome_chave, ativo
fornecedores        id, empresa_id, razao_social, nome_fantasia, documento(CPF/CNPJ, opcional, único/empresa),
                    telefone, whatsapp, email, cep, logradouro, numero, complemento, bairro, cidade, uf,
                    observacoes, ativo

── Produtos ──────────────────────────────────────────────── Fase 2 ✅
produtos            id, empresa_id, categoria_id, tipo_id(da categoria), marca_id, material_id, nome, descricao,
                    preco_venda(padrão), ncm, ativo
variacoes (SKU)     id, empresa_id, produto_id, sku(único/empresa), cor_id, complemento, preco_venda(vazio=segue
                    o produto), ativo
codigos_barras      id, empresa_id, produto_id, variacao_id, codigo, tipo(FABRICANTE|INTERNO)
                    (repetido só entre variações do mesmo produto; nunca em outro produto)
compatibilidades    id, variacao_id, modelo_aparelho_id OU conector_id (exatamente um)
produtos_fornecedores produto_id, fornecedor_id, principal(máx. 1 por produto), codigo_fornecedor
alvos_compatibilidade (view) expande conector → todos os modelos com aquele conector, para a busca

── Estoque ───────────────────────────────────────────────── Fase 3 ✅
estoques            loja_id + variacao_id, quantidade, minimo, maximo, custo_medio, ultimo_custo, localizacao
                    (custos em centavos com 4 casas: numeric(14,4), para a média não perder precisão)
movimentacoes       id, loja_id, variacao_id, tipo(ENTRADA|SAIDA|AJUSTE|ESTORNO|VENDA), quantidade(±),
                    custo_unitario, saldo_apos, custo_medio_apos, origem_tipo, origem_id, origem_item_id,
                    estorna_id(único), autorizado_por, usuario_id, ocorrido_em (somente INSERT, por gatilho)
entradas(+itens)    loja, numero(por loja), fornecedor, numero_nf, data_documento, status, cancelamento,
                    pedido_compra_id(futuro); itens: quantidade, custo_unitario
saidas(+itens)      loja, numero(por loja), motivo, fornecedor(se devolução), status, cancelamento
inventarios(+itens) loja, numero(por loja), descricao, origem(MANUAL|IMPORTACAO), status(ABERTO|FINALIZADO|
                    CANCELADO); itens: qtd_contada, custo_unitario(opcional), qtd_sistema(na finalização)
sequencias_documentos loja + tipo → último número (entradas, saídas, inventários; vendas na Fase 4)

── Vendas ────────────────────────────────────────────────── Fase 4 ✅
formas_pagamento    id, empresa_id, nome, tipo(DINHEIRO|PIX|DEBITO|CREDITO|OUTROS; não muda depois de criada), ativo
vendas              id, loja_id, numero(sequencial/loja), status(FINALIZADA|CANCELADA), vendedor_id, subtotal,
                    desconto_itens, desconto_geral, total, troco, chave_idempotencia(única/empresa), observacao,
                    desconto_autorizado_por, criado_em(= finalização), cancelado_por/em, motivo_cancelamento,
                    cancelamento_autorizado_por (só muda de FINALIZADA para CANCELADA, por gatilho)
vendas_itens        venda_id, variacao_id, quantidade, preco_unitario, desconto_item, desconto_rateado, total,
                    custo_unitario (somente INSERT)
vendas_pagamentos   venda_id, forma_pagamento_id, valor, parcelas, valor_recebido (somente INSERT)
autorizacoes        empresa, loja, solicitante, autorizador, acoes[], expira_em, usada_em, venda_id
                    (liberação do gerente no caixa: uma operação, 5 minutos)

── Reposição ─────────────────────────────────────────────── Fase 5 ✅
(sem tabelas próprias) alertas e sugestão calculados na consulta, a partir de estoques
                    (saldo, mínimo, máximo, último custo), vendas da janela, produtos_fornecedores
                    e da última entrada do item; parâmetros em empresas.configuracoes
                    (diasCoberturaReposicao, janelaMediaVendasDias)

── Relatórios ────────────────────────────────────────────── Fase 6 ✅
(sem tabelas próprias) consultas sobre vendas, vendas_itens, movimentacoes, entradas, saidas,
                    inventarios e estoques da loja ativa, com o período nas datas do fuso da empresa

── Trocas e devoluções ───────────────────────────────────── Fase 7 ✅
devolucoes          id, loja_id, numero(sequencial/loja; é também o número do vale), venda_id,
                    status(CONFIRMADA|CANCELADA), motivo, valor_total = valor_vale + valor_reembolso,
                    forma_reembolso_id(só com reembolso), reembolso_autorizado_por,
                    chave_idempotencia(única/empresa), criado_por/em, cancelado_por/em,
                    motivo_cancelamento (só muda de CONFIRMADA para CANCELADA, por gatilho)
devolucoes_itens    devolucao_id, venda_item_id(uma vez por devolução), variacao_id, quantidade, valor,
                    custo_unitario(o da venda), destino(ESTOQUE|DEFEITO) (somente INSERT)
vendas_vales        venda_id, devolucao_id, valor (vale-troca usado como pagamento; somente INSERT)
                    saldo do vale = valor_vale − usos em vendas FINALIZADAS (calculado na consulta)

── Etiquetas ─────────────────────────────────────────────── Fase 8 ✅
modelos_etiqueta    id, empresa_id, nome(único/empresa, sem maiúsculas/acentos), formato(ROLO|FOLHA),
                    largura_mm, altura_mm, colunas(1–8), linhas(só FOLHA), espaco_horizontal_mm,
                    espaco_vertical_mm, margem_superior_mm, margem_esquerda_mm, dpi(203|300|600),
                    conteudo(jsonb: nome, detalhe, preco, codigoBarras, sku), padrao(um por empresa,
                    sempre ativo), ativo
impressoes_etiquetas id, empresa_id, loja_id, modelo_id, total_etiquetas, criado_por/em (somente INSERT)
impressoes_etiquetas_itens impressao_id, variacao_id(uma vez por impressão), quantidade, preco e
                    codigo_barras impressos (somente INSERT)
```

Futuras (sem fase definida): pedidos de compra, clientes, sessões de caixa, kits, transferências
entre lojas, notas fiscais.

---

## 5. Regras de negócio

**Estoque**

- E1. O estoque só muda pelo módulo de estoque; cada alteração gera uma movimentação na mesma transação.
- E2. Movimentações são imutáveis; correção = estorno (ligado à original) ou ajuste.
- E3. Saldo = soma das movimentações, por loja e SKU; rotina de conferência avisa divergências.
- E4. Saldo negativo bloqueado por padrão; liberação só por gerente/admin, registrando quem autorizou.
- E5. Concorrência: trava de linha em ordem fixa por SKU + atualização condicional.
- E6. A movimentação vale no momento do registro; a data da nota é informativa.
- E7. Entradas/saídas confirmadas não são editadas nem excluídas, apenas canceladas (geram estornos).
- E8. A entrada recusa item (SKU ou produto) inativo e fornecedor inativo: não se compra o que saiu de linha.
- E9. Entrada, saída e venda têm no máximo uma linha por SKU; o movimento de estoque recusa SKU repetido.
- E10. Inventário finalizado não se desfaz; só o inventário aberto pode ser cancelado (sem motivo).

**Custo**

- C1. Custo médio ponderado a cada entrada; se o saldo anterior ≤ 0, o novo custo médio = custo da entrada.
- C2. Saídas e vendas não alteram o custo médio; saem pelo custo vigente, gravado na movimentação e no item.
- C3. Margem sempre calculada.

**Vendas**

- V1. Finalização atômica (venda + itens + pagamentos + baixas).
- V2. Chave de idempotência contra venda duplicada: a mesma chave devolve a venda já gravada, inclusive quando a repetição esbarra numa regra (vale ou autorização que a primeira acabou de usar).
- V3. Preço e custo gravados no item no momento da venda.
- V4. Desconto por item e/ou total; nunca maior que o subtotal; vendedor até o limite configurado (10%); desconto do total rateado entre itens.
- V5. Soma dos pagamentos = total; troco só em dinheiro.
- V6. Cancelamento: status CANCELADA, estorno por item, quem/por quê registrados; uma vez só; gerente/admin.
- V7. Numeração sequencial por loja.
- V8. Parcelas de 1 a 24, só no cartão de crédito.

**Trocas e devoluções** (Fase 7)

- D1. A devolução é de uma venda FINALIZADA da loja ativa, item a item; cada item devolve no máximo o vendido menos o já devolvido (devoluções confirmadas). A venda fica travada durante a gravação; mesma chave de idempotência = mesma devolução.
- D2. Valor = o que o cliente pagou pelo item, proporcional à quantidade, já com os descontos (o do item e a parte do desconto geral). O arredondamento é sobre o acumulado: devolver tudo, de uma vez ou aos poucos, soma exatamente o total do item.
- D3. Item que volta ao estoque entra por uma movimentação DEVOLUCAO ao custo da venda (entra na média). Item com defeito não volta ao estoque e conta como perda, pelo custo da venda.
- D4. Restituição: vale-troca (qualquer vendedor) ou devolução do dinheiro por uma forma de pagamento (gerente/admin, ou vendedor com a liberação do gerente no caixa).
- D5. Vale-troca: o número é o da devolução; vale só na loja da devolução e não vence. Paga vendas como um pagamento, sem troco (no máximo o total da venda); o resto fica no vale. Saldo = valor do vale − usos em vendas finalizadas: cancelar a venda devolve o valor ao vale. Dois caixas usando o mesmo vale ao mesmo tempo: o segundo espera e vê o saldo que sobrou.
- D6. Cancelar a devolução (gerente/admin, com motivo): os itens que voltaram ao estoque saem de novo (estorno; saldo negativo segue a regra E4). Não é possível se o vale já pagou uma venda finalizada.
- D7. Nos relatórios, a devolução conta na data em que aconteceu: faturamento = bruto − descontos − devoluções, e o custo do que voltou sai do custo das vendas; o ranking e a média de vendas da reposição são líquidos de devoluções; item com defeito entra em perdas.
- D8. Venda com devolução confirmada não é cancelada (devolva o resto ou cancele a devolução antes).

**Etiquetas** (Fase 8)

- ET1. O código de barras da etiqueta é o código INTERNO (EAN-13 começado em 2) da variação. Sem interno, um código do FABRICANTE que seja EAN-13 válido e de nenhuma outra variação. Sem nenhum dos dois, a etiqueta sai sem barras e a tela oferece "Gerar códigos internos" (`cadastros.gerenciar`; só para quem não tem código nenhum).
- ET2. O preço é o de venda em vigor (o da variação, ou o do produto), lido na hora de imprimir.
- ET3. Toda impressão é registrada (somente INSERT) com loja, usuário, modelo e, por item, quantidade, preço e código impressos. Pendentes da loja (itens ativos com saldo > 0): "preço mudou" = a última etiqueta impressa nesta loja tem outro preço; "nunca tiveram etiqueta" = nenhuma impressão nesta loja.
- ET4. Modelo de ROLO: cada linha de etiquetas é uma página (largura = colunas + espaços + 2 × borda, até 120 mm; altura = a da etiqueta). Modelo de FOLHA: grade numa A4 (210 × 297 mm) que precisa caber no papel; "começar na etiqueta nº" aproveita folha já usada.
- ET5. EAN-13: o módulo (barra mais fina) é um número inteiro de pontos da impressora (203, 300 ou 600 dpi), entre 0,2 e 0,4 mm, com as zonas claras (11 e 7 módulos) dentro da etiqueta; as barras começam num ponto inteiro da página. Etiqueta estreita demais para isso sai sem barras.
- ET6. A impressão é do navegador, em tamanho real: página do tamanho do modelo (`@page`), sem margens e escala 100%. Item ou modelo desativado não é impresso; até 999 etiquetas por item, 500 itens e 3.000 etiquetas por impressão.

**Catálogo**

- K1. SKU único por empresa (sugestão automática editável); vários códigos de barras por SKU; um código pode se repetir entre variações do mesmo produto, nunca em outro produto da empresa.
- K2. Tipos que "exigem compatibilidade" não aceitam SKU sem modelo ou conector.
- K3. Marca do acessório e marca do aparelho em tabelas separadas.
- K4. Nada com histórico é excluído — apenas inativado (vale para produtos, SKUs, usuários, lojas).
- K5. Cores, materiais, marcas e modelos são listas, não texto livre.

**Reposição**

- R1. Mínimo/máximo por SKU e por loja, com edição em massa.
- R2. Sem estoque: saldo ≤ 0. Baixo: ativo, mínimo > 0 e saldo ≤ mínimo. Calculado na consulta.
- R3. Sugestão: `máximo − saldo`; sem máximo, `média diária × dias de cobertura + mínimo − saldo`; sem histórico, `2 × mínimo − saldo`.
- R4. Prioridade por dias de cobertura restantes.

**Acesso e segurança** (Fase 0)

- A1. Toda rota exige sessão, exceto login e saúde.
- A2. Toda consulta é filtrada pela empresa da sessão; ids de outra empresa respondem "não encontrado".
- A3. Mensagem de login nunca revela se o e-mail existe.
- A4. Login, troca de senha e liberação do gerente limitados por IP (`LOGIN_LIMITE_POR_MINUTO`, padrão 10 tentativas/minuto), com contador próprio em cada rota.
- A5. Trocar a senha encerra as demais sessões; redefinir/inativar um usuário encerra todas as dele.
- A6. Um administrador não pode rebaixar nem inativar a si mesmo; a empresa sempre mantém ao menos um admin ativo.
- A7. Não é possível inativar a última loja ativa.
- A8. Alterações de cadastro geram registro em `auditoria` (sem senhas nem tokens), inclusive mínimo, máximo e local de estoque, um a um ou em massa. Também os eventos de acesso: login, login recusado (com IP), logout, troca e redefinição de senha, autorização do gerente concedida ou negada.
- A9. O administrador opera em todas as lojas ativas da empresa, sem vínculo; gerente e vendedor só nas lojas a que estão vinculados, e precisam de ao menos uma.
- A10. No login, a loja é escolhida sozinha quando o usuário tem acesso a uma só; com mais de uma, ele escolhe e pode trocar durante a sessão.
- A11. A sessão expira depois de `SESSAO_DURACAO_HORAS` (padrão 12 h) sem uso; o uso renova o prazo (no máximo uma escrita a cada 5 minutos). O cookie dura até 30 dias, mas quem decide a expiração é o servidor.

---

## 6. Permissões

| Permissão                  | Admin | Gerente | Vendedor  |
| -------------------------- | :---: | :-----: | :-------: |
| usuarios.gerenciar         |   ✔   |         |           |
| lojas.gerenciar            |   ✔   |         |           |
| empresa.configurar         |   ✔   |         |           |
| auditoria.consultar        |   ✔   |    ✔    |           |
| cadastros.gerenciar        |   ✔   |    ✔    |           |
| catalogo.consultar         |   ✔   |    ✔    |     ✔     |
| estoque.consultar          |   ✔   |    ✔    |     ✔     |
| estoque.movimentar         |   ✔   |    ✔    |           |
| estoque.autorizar_negativo |   ✔   |    ✔    |           |
| vendas.registrar           |   ✔   |    ✔    |     ✔     |
| vendas.cancelar            |   ✔   |    ✔    |           |
| vendas.reembolsar          |   ✔   |    ✔    |           |
| vendas.desconto_sem_limite |   ✔   |    ✔    | (até 10%) |
| relatorios.consultar       |   ✔   |    ✔    |           |
| etiquetas.imprimir         |   ✔   |    ✔    |     ✔     |

Modelos de etiqueta e geração de códigos internos usam `cadastros.gerenciar`.
A matriz vive em `packages/shared/src/permissoes.ts`. O limite de desconto do vendedor está em
`empresas.configuracoes.descontoMaximoVendedorPct`.

---

## 7. Fases

| Fase              | Conteúdo                                                                                                                            | Pronta quando                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 0. Fundação       | Monorepo, Docker, banco, migrações, CI, login e perfis, empresa/loja, auditoria, padrão de erros e validação, testes com banco real | Login funciona, perfis bloqueiam o que devem, testes passam no CI |
| 1. Cadastros base | Aparelhos (marcas, modelos, conectores, apelidos) com carga inicial; categorias/tipos; marcas; cores; materiais; fornecedores       | Cadastros validados, sem duplicidade                              |
| 2. Produtos       | Produtos, variações, gerador de grade, compatibilidades, códigos de barras, fornecedores do produto, busca; **início da interface** | Exemplos de busca do escopo funcionam                             |
| 3. Estoque        | Saldos, movimentações, entradas, saídas, inventário, estornos, extrato, carga inicial, conferência                                  | Testes de concorrência e do invariante passam                     |
| 4. Vendas         | Venda multi-item, descontos, vários pagamentos, finalização atômica, cancelamento, histórico                                        | Nenhuma venda deixa estoque pela metade                           |
| 5. Reposição      | Painel de estoque baixo/sem estoque, sugestão por fornecedor                                                                        | Alertas refletem cada movimentação                                |
| 6. Relatórios     | Indicadores do escopo + lucro bruto, perdas, estoque parado por modelo                                                              | Números batem com o histórico                                     |
| 7. Trocas         | Devolução de itens de uma venda, vale-troca, devolução do dinheiro, cancelamento, reflexo no estoque e nos relatórios               | Estoque, vale e relatórios batem depois de troca e cancelamento   |
| 8. Etiquetas      | Modelos de rolo e de folha A4, impressão pelo navegador com EAN-13, lista vinda da entrada e do produto, pendentes por preço        | Códigos impressos são lidos; pendentes refletem mudança de preço  |
| Depois            | 9 pedidos de compra, 10 administração, 11 caixa, 12 clientes, 13 kits, 14 transferências, 15 NFC-e, 16 visual; **17 colocar no ar** | roteiro e critérios em `docs/projeto/PLANO.md`                    |

---

## 8. Riscos acompanhados

| Risco                             | Mitigação                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Estoque inconsistente             | transação única, travas ordenadas, idempotência (vendas e devoluções; entradas na Fase 9), conferência, testes de concorrência |
| Excesso de SKUs                   | produto + variações, grade, edição em massa, importação                                                                        |
| Catálogo de aparelhos confuso     | lista curada com apelidos e carga inicial                                                                                      |
| Código de barras ausente/repetido | vários códigos por SKU, código interno, etiquetas, escolha em caso de ambiguidade                                              |
| Obrigação fiscal (NFC-e)          | só o NCM no modelo hoje; campos fiscais e serviço de emissão na Fase 15                                                        |
| Dependência de internet           | aceita (decisão 8); modo offline só se virar necessidade                                                                       |
| Perda de dados                    | **planejado** para a Fase 17: backup diário automático com restauração testada (ainda não existe)                              |
| LGPD                              | coleta mínima, controle de acesso, auditoria                                                                                   |

---

## 9. Registro de decisões

- 2026-12-08 — Proposta aprovada com as decisões da seção 1.
- 2026-12-08 — NestJS 12 (ESM) e Node 24 adotados por serem as versões correntes no início do projeto.
- 2026-12-08 — TypeScript 6.0 em vez do 7: o compilador nativo (7.x) ainda não expõe a API usada
  pelo typescript-eslint e pelo drizzle-kit. Reavaliar quando o ecossistema suportar.
- 2026-12-08 — Fase 0 concluída (ver seção 10).
- 2026-12-08 — Catálogo de aparelhos em duas camadas: um catálogo padrão, mantido no código
  (`apps/api/src/db/dados/catalogo-aparelhos.ts`) e sincronizado a cada migração, visível a todas as
  empresas e só para leitura; e itens próprios de cada empresa (marcas, modelos, apelidos). Assim
  um lançamento novo chega a todas as lojas numa atualização, sem impedir a loja de cadastrar
  antes. Itens padrão têm `codigo` estável; nunca são apagados, só inativados se saírem da lista.
- 2026-12-08 — Unicidade de nomes sem diferenciar maiúsculas, acentos e espaços: coluna gerada
  `nome_chave = normalizar_texto(nome)` (função do banco com `unaccent`) e índices únicos parciais.
  O código tem a mesma normalização (`normalizarChave`), com teste garantindo que as duas batem.
- 2026-12-08 — Cadastros sem exclusão (renomear ou inativar), para não quebrar o histórico de
  produtos e movimentações. Exceção: apelidos criados pela empresa podem ser removidos.
- 2026-12-08 — Documento do fornecedor é opcional (há fornecedores informais); se informado, é
  CPF ou CNPJ válido (inclusive o CNPJ alfanumérico) e único na empresa. Tipo de pessoa é derivado
  do documento, não guardado.
- 2026-12-08 — Fase 1 concluída (ver seção 10).
- 2026-12-10 — Preço: o produto tem um preço padrão e cada variação pode ter um preço próprio
  (vazio = segue o produto). Mudar o preço do produto muda todas as variações sem preço próprio.
- 2026-12-10 — A categoria manda nas variações: `usa_cor` exige cor (e proíbe quando falso);
  `exige_compatibilidade` exige ao menos um modelo ou conector. Duas variações ativas do mesmo
  produto não podem ter a mesma combinação (cor + complemento + aparelhos).
- 2026-12-10 — Compatibilidade por conector (cabos, carregadores): vale para todo modelo que usa
  aquele conector, inclusive lançamentos futuros, sem recadastrar o produto.
- 2026-12-10 — Código de barras pode se repetir entre variações do mesmo produto (fabricante que
  usa um código para todas as cores), mas nunca em outro produto (constraint EXCLUDE no banco).
  Código interno: EAN-13 com prefixo "20" (faixa de uso interno) + sequência + dígito verificador.
- 2026-12-10 — SKU sugerido no padrão PRODUTO-APARELHO-COR-COMPLEMENTO (ex.: CAI-IP15PM-PRT); se
  já existir, recebe -2, -3… O SKU pode ser digitado e editado.
- 2026-12-10 — Busca do catálogo: cada palavra precisa aparecer no produto/SKU ou num mesmo
  aparelho compatível. Assim "capinha iphone 15" não traz uma capinha de "iPhone 12 + Galaxy A15".
  SKU e código de barras exatos também são encontrados.
- 2026-12-10 — Em produção a API serve a interface (variável `WEB_DIST`): uma imagem, uma origem.
- 2026-12-10 — Fase 2 concluída (ver seção 10).
- 2026-12-11 — Decisão 9: os dados atuais chegam por planilha (Excel ou CSV, também a exportada de
  outro sistema). A Fase 3 terá um importador que mostra o resultado linha a linha (o que será
  criado, o que já existe, o que tem erro) antes de gravar, e lança as quantidades como carga
  inicial do estoque, com o custo quando a planilha tiver. O que não vier na planilha entra pela
  contagem inicial.
- 2026-12-11 — Um único ponto altera saldos (`EstoqueService.movimentar`): cria a linha de saldo
  se faltar, trava os saldos em ordem de SKU (`SELECT … FOR UPDATE`), calcula saldo e custo médio,
  grava as movimentações e atualiza o saldo só se ele ainda for o lido. Movimentações não aceitam
  UPDATE/DELETE (gatilho), e o banco recusa saída que deixa saldo negativo sem `autorizado_por`.
- 2026-12-11 — Entradas e saídas são confirmadas ao gravar (sem rascunho) e numeradas por loja.
  Cancelar gera um estorno por item, ligado à movimentação original: cancelar entrada tira as
  unidades e desfaz o efeito no custo médio; cancelar saída devolve as unidades pelo custo com que
  saíram. Se o cancelamento deixar saldo negativo (a mercadoria já foi vendida), exige autorização.
- 2026-12-11 — Inventário pode ser parcial: só os itens contados são ajustados. A diferença é
  calculada sobre o saldo no momento de finalizar (vendas durante a contagem não distorcem).
  Unidades que sobram entram pelo custo informado na contagem ou, sem ele, pelo custo médio.
- 2026-12-11 — Importação de planilha: a interface lê o arquivo (.xlsx com `read-excel-file`, CSV
  com `papaparse`, inclusive CSV em Windows-1252 do Excel) e manda as linhas em JSON (até 5.000).
  A simulação executa tudo numa transação e desfaz no fim, então mostra exatamente o que seria
  criado, com os SKUs sugeridos e os mesmos erros do cadastro manual. Com qualquer erro, nada é
  gravado. A linha corresponde a um item existente pelo SKU, pelo código de barras (se for de um
  item só) ou por produto + categoria + cor/complemento/aparelhos; item existente só tem o
  estoque atualizado. As quantidades viram um inventário de origem IMPORTACAO com os itens cujo
  saldo muda — reimportar a mesma planilha não altera nada.
- 2026-12-11 — Fase 3 concluída (ver seção 10).
- 2026-12-11 — A venda nasce finalizada: o carrinho fica na tela (guardado no navegador, por
  usuário e loja) e um único pedido grava cabeçalho, itens, pagamentos e baixas, ou nada (V1). A
  tela gera a chave de idempotência; repetir o pedido devolve a venda já gravada, inclusive com
  cliques simultâneos (V2). A tela manda o preço que mostrou; se o cadastro mudou, a venda é
  recusada (PRECO_ALTERADO) em vez de cobrar outro valor.
- 2026-12-11 — Desconto: por item e/ou na venda; o da venda é rateado entre os itens pelo valor
  de cada um (maior resto, sem sobrar centavo). O limite do vendedor (decisão 10) é calculado
  sobre o desconto total (itens + venda) em relação ao subtotal. Total da venda limitado a
  R$ 999.999,99.
- 2026-12-11 — Autorização do gerente no caixa: quando o vendedor precisa de algo que não pode
  fazer (desconto acima do limite, saldo negativo, cancelar venda), um gerente com acesso à loja
  digita e-mail e senha ali mesmo. A liberação vale para uma operação de quem pediu, por 5
  minutos; quem liberou fica gravado na venda ou na movimentação. Tentativas limitadas como o
  login (regra A4) e registradas na auditoria.
- 2026-12-11 — A configuração "permite autorizar estoque negativo" passou a ser respeitada pelo
  estoque (na Fase 3 ela existia mas não era conferida). Nova configuração `fusoHorario`
  (padrão America/Sao_Paulo) define o "dia" nos filtros e no fechamento de vendas.
- 2026-12-11 — Fase 4 concluída (ver seção 10).
- 2026-12-11 — Reposição sem alerta gravado: o painel e o contador do menu são calculados na
  consulta, a partir do saldo e das vendas, então refletem cada movimentação (critério da
  Fase 5). O menu se atualiza depois de cada gravação feita no navegador e a cada minuto (vendas
  de outros caixas).
- 2026-12-11 — Detalhes das regras R2–R4:
  - entram no painel os SKUs ativos que a loja já trabalhou (teve movimentação ou mínimo/máximo
    definido); SKU nunca movimentado na loja não é alerta;
  - **máximo 0** = a loja não trabalha com o item: nunca vira alerta;
  - a média usa as vendas finalizadas da loja na janela (canceladas não contam); item que chegou
    há menos tempo que a janela usa os dias desde a primeira movimentação na loja (mínimo 7; dia
    começado conta), para não subestimar lançamentos;
  - "sem histórico" (R3) = nenhuma venda na janela; a conta é feita com inteiros e arredondada
    para cima; saldo negativo conta como zero (não dá para ter menos que nada na prateleira);
  - ordem (R4): menos dias restantes primeiro (0 quando acabou), sem previsão por último; no
    empate, o que vende mais por dia.
- 2026-12-11 — Fornecedor da sugestão: o principal do produto; sem principal, o da última
  entrada confirmada do item na loja; senão "sem fornecedor". A lista de compra é copiada (texto
  para WhatsApp/e-mail) ou baixada (planilha CSV), com quantidades ajustáveis na tela; o pedido de
  compra gravado fica para o módulo de compras. Vendedor vê o painel, sem custos nem contato dos
  fornecedores.
- 2026-12-11 — Mínimo e máximo em massa (R1): tela com os filtros do catálogo, marcar vários e
  preencher, salvar até 500 por vez numa transação; cada gravação vai para a auditoria
  (`estoque_minimo_maximo`, com antes/depois). O administrador ajusta dias de cobertura e janela
  da média na própria tela de reposição.
- 2026-12-11 — Fase 5 concluída (ver seção 10).
- 2026-12-14 — Relatórios olham o histórico de duas formas:
  - **Resultado** (vendas, faturamento, lucro bruto, perdas, compras): só documentos que valem —
    venda FINALIZADA, saída e entrada CONFIRMADA; o que foi cancelado some da conta.
  - **Movimento do estoque** ("Entradas e saídas"): cada movimentação conta na data em que
    aconteceu, estornos inclusive (a venda cancelada aparece em "Vendas" no dia da venda e em
    "Vendas canceladas" no dia do cancelamento). Assim saldo no início + linhas = saldo no fim,
    e o saldo é a soma de todos os saldos, negativos inclusive.
- 2026-12-14 — Custo nos relatórios: cada linha (item de venda, movimentação) é arredondada para
  centavos antes de somar, `round(quantidade × custo_unitario)`. O detalhe da venda passou a
  somar do mesmo jeito (antes arredondava o total), para os dois números baterem.
- 2026-12-14 — Perdas = saídas de avaria/defeito e de perda/extravio confirmadas + faltas de
  inventário manual, pelo custo. Sobras de inventário aparecem à parte; o inventário da carga por
  planilha não conta (é a carga inicial, não perda).
- 2026-12-14 — Estoque parado: item com saldo na loja e sem venda finalizada há N dias (30, 60,
  90 ou 180; padrão 60). O que nunca vendeu conta desde a primeira movimentação na loja. Saldo
  negativo não entra. Agrupado por aparelho — modelo, conector (cabo USB-C, carregador…) ou "sem
  aparelho"; o SKU que serve em vários modelos aparece em cada grupo, mas os totais contam uma vez.
  Itens inativos entram (o dinheiro continua parado).
- 2026-12-14 — Filtros dos relatórios: período (atalhos ou datas, até 731 dias; por dia até 366),
  categoria, tipo, marca do acessório, marca e modelo do aparelho. O filtro de aparelho inclui os
  itens compatíveis pelo conector (marca Apple pega o cabo USB-C que serve no iPhone 15).
  Sempre da loja ativa; período padrão: últimos 30 dias. Filtros ficam na URL (o link reabre a
  mesma visão).
- 2026-12-14 — Resumo do estoque: valor pelo custo e pelo preço de venda, unidades, SKUs; saldo
  negativo fica fora desses números e aparece num aviso com quantos SKUs e unidades.
- 2026-12-14 — Sem biblioteca de gráficos: tabelas com barra proporcional ao valor e exportação
  em planilha (CSV, separador ";", valores com vírgula, que o Excel brasileiro abre direto).
- 2026-12-14 — Fase 6 concluída (ver seção 10).
- 2026-12-14 — Ordem das próximas etapas: trocas e devoluções, etiquetas, pedidos de compra,
  caixa, clientes, kits, transferências, NFC-e, visual definitivo; colocar no ar é a última.
- 2026-12-14 — Devolução sempre a partir da venda (sem venda não há devolução): o valor
  devolvido é o que o cliente pagou (D2), sem discussão no balcão. Troca = devolução em
  vale-troca + nova venda paga com o vale; a interface leva direto ao caixa com o vale lançado.
- 2026-12-14 — Vale-troca sem tabela própria: o número e o valor são os da devolução, e o saldo é
  calculado dos usos (D5). Sem troco em dinheiro, para o vale não virar devolução de dinheiro
  sem a liberação do gerente.
- 2026-12-14 — Devolução do dinheiro exige a permissão nova `vendas.reembolsar` (gerente/admin) ou
  a liberação do gerente no caixa (ação REEMBOLSO, ligada à venda original).
- 2026-12-14 — Item devolvido com defeito não volta ao estoque nem gera movimentação; conta como
  perda pelo custo da venda (relatório de perdas, "Avaria / defeito").
- 2026-12-14 — Relatórios: a devolução é lançada como item negativo na data da devolução (não
  altera o passado). Ticket médio = (bruto − descontos) / vendas, sem as devoluções. O fechamento
  do dia mostra as devoluções, o que foi em vale e o que saiu do caixa por forma.
- 2026-12-14 — Fase 7 concluída (ver seção 10).
- 2026-12-14 — Etiquetas impressas pelo navegador (janela de impressão do sistema), sem programa
  instalado na loja nem linguagem própria de impressora (ZPL/EPL/TSPL): funciona com térmica de
  rolo e com folha A4 adesiva em impressora comum. O preço é cobrado: o usuário precisa escolher
  margens "Nenhuma", escala 100% e, na térmica, o tamanho do papel no driver.
- 2026-12-14 — Código de barras desenhado pelo próprio sistema (EAN-13 em SVG, sem biblioteca),
  com o módulo ajustado aos pontos da impressora (ET5). O Chrome arredonda o início do desenho
  para um pixel de tela (1/96 pol); o desenho compensa a fração para as bordas caírem nos pontos.
  Conferido lendo com um leitor (zbar) os PDFs gerados pelo Chrome, rasterizados a 203, 300 e
  600 dpi, com e sem meio-tom, nos modelos prontos.
- 2026-12-14 — Modelos prontos (rolo 40 × 25, 50 × 30, 2 colunas 40 × 25, 3 colunas 33 × 22;
  folha A4 com 65, 33 e 21 etiquetas): o usuário parte de um e ajusta medidas e margens com a
  página de teste (contornos numerados, sem registro). Ainda falta saber qual impressora e qual
  papel a loja usa para afinar os prontos.
- 2026-12-14 — "Etiqueta desatualizada" é por loja (cada loja tem a sua gôndola) e calculada do
  histórico de impressões (ET3), sem marcar nada no produto; a lista de impressão fica no
  navegador, por usuário e loja, como o carrinho do caixa.
- 2026-12-17 — Auditoria das Fases 0–8 pelos agentes de especificação, revisão e QA, antes da
  Fase 9 (relatórios em `docs/especificacao/`, `docs/revisoes/` e `docs/qa/`). O andamento passa a
  ser registrado em `docs/projeto/` (painel, plano, tarefas, decisões D001–D005, bugs).
- 2026-12-17 — Correções da auditoria antes da Fase 9 (D004) e telas de administração como Fase
  10 (D005): o roteiro passa a ter 18 fases, com colocar no ar na 17.
- 2026-12-17 — A entrada segue a regra do custo: o vendedor consulta a lista e a nota (para o
  atalho das etiquetas), mas `valorTotal`, `custoUnitario` e `total` vêm vazios (`null`).
- 2026-12-17 — Planilhas CSV: texto que começa com `=`, `+`, `-`, `@`, tab ou CR sai com `'` na
  frente, para o Excel não executar como fórmula; números continuam números.
- 2026-12-17 — Erro inesperado de banco vai para o log só com o SQL e o código e a mensagem do
  Postgres, sem os valores da consulta (dados pessoais).
- 2026-12-17 — Documentação da API (`/api/docs`) desligada por padrão em produção e ligada fora
  dela; `DOCS_HABILITADA` explícita vale nos dois casos.

---

## 10. Status das fases

### Fase 0 — Fundação ✅ (2026-12-08)

Entregue: monorepo pnpm, PostgreSQL 18 em Docker, migrações Drizzle, login com sessão em cookie,
perfis e matriz de permissões, empresa/configurações, lojas, usuários, auditoria somente-inserção,
erros padronizados em pt-BR, documentação OpenAPI em `/api/docs`, CI (GitHub Actions),
Dockerfile de produção, testes de integração com banco real.

Rotas (`/api/v1`): `GET saude` · `POST auth/login` · `POST auth/logout` · `GET auth/sessao` ·
`PUT auth/sessao/loja` · `PUT auth/senha` · `GET|PATCH empresa` · `GET|POST lojas` ·
`PATCH lojas/:id` · `GET|POST usuarios` · `GET|PATCH usuarios/:id` ·
`POST usuarios/:id/redefinir-senha` · `GET auditoria`.

Limitações conhecidas (a tratar antes de rodar mais de uma instância da API):

- O limite de tentativas de login é guardado em memória, por instância. Com várias instâncias,
  mover para armazenamento compartilhado (Redis ou o próprio Postgres).
- Não há bloqueio de conta após falhas repetidas, só limite por IP.

### Fase 1 — Cadastros base ✅ (2026-12-08)

Entregue:

- **Catálogo padrão de aparelhos** com Apple, Samsung, Motorola e Xiaomi (~150 modelos, conector e
  ano quando conhecidos, apelidos como "S24U", "iPhone SE 2020"). A loja cadastra marcas, modelos
  (ex.: variação 4G/5G) e apelidos próprios, inclusive em modelos do catálogo padrão.
- **Busca de modelos** que tolera acentos, maiúsculas e espaços: "iphone 15" traz a linha 15 com o
  modelo exato primeiro; "iphone15promax", "samsung a15" e "s24u" também funcionam.
- **Categorias → tipos** (dois níveis); compatibilidade com aparelho e uso de cor são definidos na
  categoria. **Marcas de acessório**, **cores** (com hex opcional) e **materiais**.
- **Cadastros iniciais** em toda empresa nova (9 categorias com tipos, 18 cores, 10 materiais),
  criados também para empresas já existentes ao rodar `pnpm db:seed`.
- **Fornecedores** com CPF/CNPJ validado, telefone/CEP normalizados e busca por nome, cidade ou
  documento.

Rotas novas (`/api/v1`): `GET aparelhos/conectores` · `GET|POST aparelhos/marcas` ·
`PATCH aparelhos/marcas/:id` · `GET|POST aparelhos/modelos` · `GET|PATCH aparelhos/modelos/:id` ·
`POST aparelhos/modelos/:id/apelidos` · `DELETE aparelhos/modelos/:id/apelidos/:apelidoId` ·
`GET|POST categorias` · `POST categorias/:id/tipos` · `PATCH categorias/:id` ·
`GET|POST marcas|cores|materiais` · `PATCH marcas|cores|materiais/:id` ·
`GET|POST fornecedores` · `GET|PATCH fornecedores/:id`.

Consultas exigem `catalogo.consultar` (todos os perfis); alterações e fornecedores exigem
`cadastros.gerenciar` (gerente e administrador).

Atualizar o catálogo padrão: editar `catalogo-aparelhos.ts` (nunca mudar o `codigo` de um item
existente) e rodar `pnpm db:migrate`.

### Fase 2 — Produtos e interface ✅ (2026-12-10)

Entregue:

- **Produtos e variações (SKU)** com preço padrão e preço próprio por variação, cor, complemento
  ("1 metro", "20W"), aparelhos compatíveis (modelos ou conectores), vários códigos de barras e
  geração de código interno. Fornecedores do produto, com um principal e o código no fornecedor.
- **Gerador de grade**: escolhe modelos × cores (e conectores) e cria todos os SKUs de uma vez,
  com sugestão de SKU. Um SKU pode servir a vários modelos ("um SKU para todos").
- **Consulta do catálogo** por texto livre ("capinha iphone 13", "pelicula s24u", SKU ou código
  de barras) e por filtros (categoria, tipo, marca/modelo de aparelho, cor, marca do acessório,
  fornecedor). Os dois exemplos do escopo funcionam e estão cobertos por teste automatizado.
- **Interface**: login, troca de loja e senha, consulta (com versão para celular), produtos
  (lista, cadastro com grade, detalhe, edição de variações), fornecedores, categorias e tipos,
  aparelhos (modelos próprios e apelidos), marcas, cores e materiais.

Rotas novas (`/api/v1`): `GET|POST produtos` · `GET|PATCH produtos/:id` ·
`POST produtos/:id/variacoes` · `GET variacoes` (consulta) · `GET|PATCH variacoes/:id` ·
`POST variacoes/:id/codigo-interno`.

Testes: integração da API (produtos, grade, regras, busca, isolamento entre empresas),
unidade do pacote compartilhado e da interface, e um teste de ponta a ponta no navegador
(`pnpm e2e`, com o ambiente de desenvolvimento rodando) que cadastra pela grade e confere as
consultas do escopo.

Limitações conhecidas:

- A busca usa `ILIKE` sem índice de trigramas; suficiente para dezenas de milhares de SKUs.
  Criar índice `pg_trgm` se a consulta ficar lenta.
- Telas de usuários, lojas e configurações da empresa ainda não existem (a API já tem as rotas).
- A lista de fornecedores nos seletores traz os 100 primeiros (ordem alfabética).

### Fase 3 — Estoque ✅ (2026-12-11)

Entregue:

- **Saldo por loja e SKU** com custo médio ponderado (C1), último custo, mínimo, máximo e local na
  loja. A consulta do catálogo mostra o saldo da loja ativa e filtra por com/sem estoque/negativo;
  o custo só aparece para gerente e administrador.
- **Entradas** (fornecedor, nota, data da nota, custo por item) e **saídas** que não são venda
  (avaria, perda, uso interno, brinde, devolução ao fornecedor), com leitor de código de barras,
  bloqueio de saldo negativo e autorização registrada (E4), e **cancelamento por estorno** (E7).
- **Inventário** com contagem por leitura (cada leitura soma 1) ou digitada, contagem parcial,
  revisão das diferenças e ajuste na finalização.
- **Extrato** de cada SKU (origem, quantidade, saldo após, custo, quem fez, quem autorizou) e
  **conferência** que compara cada saldo com a soma do histórico (E3).
- **Importação de planilha** (Excel ou CSV) para a carga inicial: reconhece as colunas pelos
  títulos usuais, confere linha a linha antes de gravar e oferece uma planilha modelo.

Rotas novas (`/api/v1`): `GET|PATCH estoque/variacoes/:id` (saldos por loja; mínimo, máximo e
local) · `GET estoque/variacoes/:id/movimentacoes` (extrato) · `GET estoque/conferencia` ·
`GET|POST entradas` · `GET entradas/:id` · `POST entradas/:id/cancelar` · `GET|POST saidas` ·
`GET saidas/:id` · `POST saidas/:id/cancelar` · `GET|POST inventarios` · `GET inventarios/:id` ·
`PUT inventarios/:id/itens` · `DELETE inventarios/:id/itens/:variacaoId` ·
`POST inventarios/:id/finalizar` · `POST inventarios/:id/cancelar` · `POST importacoes/simular` ·
`POST importacoes`. Operações de estoque usam a loja escolhida na sessão (sem loja:
`LOJA_NAO_SELECIONADA`).

Testes: regras de custo (unidade), entradas/saídas/cancelamentos/inventário/extrato/conferência
(integração), concorrência — saídas simultâneas nunca passam do saldo, documentos com os mesmos
SKUs em ordens opostas não travam, 80 transações paralelas direto no núcleo do estoque mantêm
saldo = soma das movimentações (o teste falha se a trava for removida) —, importação (inclusive
5.000 linhas) e dois testes de ponta a ponta no navegador.

Limitações conhecidas:

- O número do documento é reservado por loja e tipo, então duas entradas (ou duas saídas) da
  mesma loja são gravadas uma de cada vez. Para o movimento de uma loja de acessórios é
  imperceptível; revisar se o volume crescer muito.
- A importação não altera preço nem dados de itens que já existem (só o estoque) e não lê o
  formato antigo .xls (salvar como .xlsx ou CSV).
- A conferência percorre todos os saldos da empresa; para centenas de milhares de SKUs, agendar
  fora do horário de movimento.
- Edição em massa de mínimo/máximo fica para a Fase 5 (reposição).

### Fase 4 — Vendas ✅ (2026-12-11)

Entregue:

- **Caixa** (tela Vender): leitor de código de barras, quantidade, desconto por item e na venda
  (em reais ou %), vários pagamentos (digita o valor e toca na forma; em dinheiro, o valor a mais
  vira troco), parcelas no crédito e aviso quando o desconto passa do limite do vendedor.
- **Finalização atômica e idempotente** (V1, V2), com preço e custo do momento gravados no item
  (V3) e numeração por loja (V7). Saldo insuficiente segue a regra E4.
- **Cancelamento** (V6): os itens voltam ao estoque pelo custo com que saíram; uma vez só;
  gerente/admin, ou vendedor com autorização do gerente.
- **Histórico** com filtros (período, situação, forma de pagamento, número, só as minhas) e
  **fechamento**: quantidade, total, ticket médio, descontos, total por forma de pagamento e
  troco devolvido. Detalhe da venda com custo e lucro bruto para gerente/admin.
- **Formas de pagamento**: Dinheiro, Pix, Cartão de débito e Cartão de crédito em toda empresa
  (criadas também nas existentes ao rodar `pnpm db:seed`); a empresa cadastra outras.

Rotas novas (`/api/v1`): `GET vendas/parametros` · `GET|POST vendas` · `GET vendas/:id` ·
`POST vendas/:id/cancelar` · `POST autorizacoes` · `GET|POST formas-pagamento` ·
`PATCH formas-pagamento/:id`.

Testes: regras puras (rateio, limite de desconto, pagamentos), integração (finalização, preço
alterado, descontos e autorização, pagamentos, idempotência com cliques simultâneos, saldo
negativo, cancelamento, histórico e gatilhos do banco) e o critério da fase — venda com item em
falta, falha simulada depois da baixa e vendas simultâneas disputando o mesmo estoque nunca
deixam baixa sem venda nem venda pela metade (os testes falham se a transação for removida) —,
além de um teste de ponta a ponta do caixa.

Limitações conhecidas:

- Não há comprovante impresso nem sessão de caixa (abertura, sangria, fechamento com contagem
  da gaveta); o fechamento do dia é o resumo do histórico.
- Vendas da mesma loja são numeradas uma de cada vez (mesma trava das entradas e saídas).
- A troca de mercadoria e a devolução de cliente ficam para depois (hoje: cancelar a venda).
- O histórico mostra as vendas da loja para todos os perfis; custo e lucro só para
  gerente/admin.

### Fase 5 — Reposição ✅ (2026-12-11)

Entregue:

- **Painel de reposição** (Estoque → Reposição): itens sem estoque e com estoque baixo da loja
  ativa, do que acaba primeiro para o que dura mais, com saldo (e o das outras lojas), mínimo e
  máximo, venda por dia, quantos dias o saldo ainda dura, quantidade sugerida (e de onde ela vem)
  e fornecedor. Filtros por texto/aparelho, fornecedor, categoria e situação.
- **Contador no menu** com quantos itens estão em falta (vermelho quando algum acabou).
- **Lista de compra por fornecedor**: itens, unidades e valor estimado pelo último custo; pedido
  com quantidades ajustáveis, copiado como texto ou baixado em planilha.
- **Mínimo e máximo em massa** (Estoque → Mínimo e máximo), com os filtros do catálogo
  ("sem mínimo definido", "estoque baixo"…).
- **Consulta** mostra "baixo" ao lado do saldo e filtra por estoque baixo e sem mínimo.

Rotas novas (`/api/v1`): `GET reposicao` · `GET reposicao/resumo` · `GET reposicao/fornecedores`
· `GET reposicao/compra` · `PUT reposicao/minimo-maximo`.

Testes: regras puras (situação, sugestão nos três critérios, arredondamento, saldo negativo,
média de item novo, dias restantes, ordem, texto do pedido), integração — o critério da fase,
com entrada, venda, cancelamento de venda, saída, cancelamento de saída e inventário mudando o
painel e o contador a cada passo; o que entra ou não no painel; vendas antigas e canceladas fora
da média; fornecedor principal ou da última entrada; lista de compra e valores; o que o vendedor
vê; mínimo/máximo em massa com auditoria e recusas — e um teste de ponta a ponta (mínimo e
máximo na tela, alerta depois da venda, lista de compra copiada e baixada, alerta some com a
entrada).

Limitações conhecidas:

- A sugestão não desconta mercadoria já pedida e ainda não recebida (não há pedido de compra
  gravado) e usa média simples, sem sazonalidade.
- Itens que a loja deixou de trabalhar continuam como "sem estoque" até receberem máximo 0 ou
  serem inativados.
- Não há transferência entre lojas; o painel só mostra quanto as outras lojas têm.

### Fase 6 — Relatórios ✅ (2026-12-14)

Entregue (menu Relatórios, gerente e administrador):

- **Resumo**: faturamento, descontos, lucro bruto e margem, número de vendas e ticket médio,
  unidades vendidas, vendas canceladas (fora da conta); perdas (avaria, perda/extravio, faltas de
  inventário) pelo custo; estoque agora — valor pelo custo e pela venda, unidades, produtos
  cadastrados, SKUs sem estoque e com estoque baixo (com link para a reposição).
- **Vendas**: por dia, semana ou mês, com faturamento, vendas, unidades, descontos, custo, lucro
  bruto e margem, linha de total e participação por categoria; planilha.
- **Produtos**: ranking por SKU ou por produto — mais vendidos, maior faturamento, maior lucro,
  maior saída (vendas + saídas manuais) e mais perdas — com saldo atual, paginado; planilha com
  todas as linhas.
- **Estoque parado**: valor, SKUs e unidades parados há 30/60/90/180 dias, por aparelho (clique
  filtra os itens), com última venda e dias parado; planilha.
- **Entradas e saídas**: saldo no início, cada tipo de movimentação (entradas, vendas, vendas
  canceladas, saídas por motivo, inventário, carga por planilha) com unidades e custo, saldo no
  fim; compras por fornecedor.
- Filtros comuns: período (atalhos ou datas), categoria, tipo, marca do acessório, marca e modelo
  do aparelho; no celular os filtros de itens ficam recolhidos.

Rotas novas (`/api/v1`, permissão `relatorios.consultar`): `GET relatorios/resumo` ·
`GET relatorios/vendas` · `GET relatorios/produtos` · `GET relatorios/estoque-parado` ·
`GET relatorios/movimento`.

Testes: regras puras (datas e agrupamentos, atalhos de período, limites, margem, ticket médio,
ordem das linhas do movimento, planilha CSV), integração — o critério da fase, com um histórico
montado em datas conhecidas (entradas, vendas com desconto, cancelamentos, saídas, inventário) e
cada relatório conferido número a número, inclusive contra o histórico de vendas e o detalhe da
venda; fuso (venda às 23h30); agrupamento por dia/semana/mês; filtros; estoque parado com itens
de vários aparelhos, conector e inativo; saldo negativo; vendedor bloqueado; outra empresa não vê
nada — e um teste de ponta a ponta (dados pela API, números conferidos em cada aba, filtro que
sobrevive ao recarregar, planilha baixada).

Limitações conhecidas:

- Um relatório por loja (a ativa); não há visão consolidada de várias lojas.
- Sem gráficos: tabelas com barras; exportação só em CSV (sem PDF/Excel nativo).
- Estoque parado olha só vendas (uma saída manual não "mexe" o item).
- O lucro é bruto: não desconta taxas de cartão, impostos nem despesas da loja.
- Os números são calculados na hora; com anos de histórico, períodos longos podem ficar lentos
  (sem tabelas de resumo ainda).

### Fase 7 — Trocas e devoluções ✅ (2026-12-14)

Entregue (menu Vendas → Trocas e devoluções; a devolução começa pela venda):

- **Devolver ou trocar** (no detalhe da venda): quantidade por item, situação (volta para o
  estoque ou com defeito), valor calculado na tela, motivo, restituição em vale-troca ou em
  dinheiro (forma de pagamento; vendedor precisa da liberação do gerente). No fim, o número do
  vale e o atalho "Trocar agora", que abre o caixa com o vale lançado.
- **Caixa**: "Pagar com vale-troca" (pelo número); o vale cobre até o total, o que sobrar fica
  nele; a diferença é paga pelas formas normais.
- **Trocas e devoluções**: lista com período, número (da devolução ou do vale), situação e "só
  vales com saldo"; detalhe com itens, custo (gerente), restituição, saldo e usos do vale,
  cancelamento.
- **Venda**: coluna "Devolvido" por item, lista de devoluções, vales usados nos pagamentos; o
  cancelamento some quando há devolução confirmada.
- **Fechamento do dia** (Vendas): vales usados como pagamento, devoluções do período, quanto foi
  em vale e quanto saiu por forma de pagamento.
- **Relatórios**: faturamento e lucro líquidos de devoluções, coluna e planilha "Devoluções",
  devoluções com defeito em perdas, linhas "Devoluções de clientes" e "Devoluções canceladas" em
  entradas e saídas; ranking e reposição líquidos de devoluções. Extrato do item mostra
  "Devolução de cliente N".

Rotas novas (`/api/v1`): `GET devolucoes` · `GET devolucoes/vale?numero=` · `GET devolucoes/:id` ·
`POST devolucoes` (permissão `vendas.registrar`; dinheiro exige `vendas.reembolsar` ou
autorização) · `POST devolucoes/:id/cancelar` (`vendas.cancelar`). `POST vendas` aceita `vales`.

Testes: regras puras (valor proporcional e arredondamento acumulado, limites, validação do
pedido, vale acima do total), integração — troca completa com vale (estoque, custo da devolução,
extrato, conferência, cancelamento da venda que devolve o saldo ao vale, cancelamento da
devolução e seus bloqueios), vale sem troco e com saldo restante, vale de outra loja, dois caixas
com o mesmo vale ao mesmo tempo, valores acumulados, recusas e idempotência (inclusive duplo
clique simultâneo), duas devoluções da última unidade ao mesmo tempo, defeito + devolução em
dinheiro com e sem liberação, fechamento e relatórios antes e depois, devolução contada na
própria data — e um teste de ponta a ponta (devolução em vale, troca no caixa com diferença no
Pix, saldo do vale, venda original, estoque das duas cores).

Limitações conhecidas:

- O vale-troca vale só na loja da devolução, não vence e não é ligado a um cliente (quem tem o
  número usa).
- A devolução em dinheiro sai por uma forma só (não divide entre Pix e dinheiro, por exemplo).
- Não há devolução sem venda registrada, nem de uma venda feita em outra loja.
- Não há comprovante impresso do vale nem da devolução (o número aparece na tela).
- Cancelar a devolução não desfaz a devolução em dinheiro: o dinheiro precisa voltar fora do
  sistema.

### Fase 8 — Etiquetas ✅ (2026-12-14)

Entregue (menu Estoque → Etiquetas):

- **Imprimir**: lista de impressão (por usuário e loja, guardada no navegador), item pela busca
  ou pelo leitor, quantidade por item, modelo e "começar na etiqueta nº" (folha), aviso dos itens
  sem código com "Gerar códigos internos", prévia em escala e impressão pela janela do navegador.
  Depois de imprimir, "Limpar a lista".
- **Atalhos**: "Imprimir etiquetas" na entrada confirmada (as quantidades da entrada) e
  "Etiquetas" no produto (uma de cada variação ativa).
- **Pendentes**: itens com saldo cujo preço mudou desde a última etiqueta (com o preço antigo e a
  data) ou que nunca tiveram etiqueta nesta loja; filtro por categoria; marcar e mandar para a
  lista com a quantidade do saldo.
- **Modelos** (gerente/admin): a partir dos prontos; medidas, colunas/linhas, espaços, margens
  ("Centralizar na folha"), resolução da impressora, o que aparece (nome, cor e aparelho, preço,
  código de barras, SKU), padrão e ativo; prévia ao vivo e página de teste.
- **Celular**: lista em cartões e pendentes com saldo e preço embaixo do nome.

Rotas novas (`/api/v1/etiquetas`): `GET modelos` · `POST dados` · `POST impressoes` ·
`GET pendentes` (permissão `etiquetas.imprimir`) · `POST modelos` · `PATCH modelos/:id` ·
`POST codigos-internos` (`cadastros.gerenciar`).

Testes: regras puras (codificação EAN-13 com dígito e paridades, módulo por resolução, início
das barras na grade de pontos, tamanho e capacidade da página, posições com "começar em",
centralização, validação dos modelos e dos pedidos), integração — modelos (padrão único, folha
que não cabe, nome repetido, permissão, outra empresa), escolha do código (interno, fabricante
exclusivo, repetido, não EAN, dígito errado) e geração de internos, impressão registrada e
imutável, recusas (item/modelo desativado, item repetido, acima do limite), pendentes por loja
depois de mudança de preço — e um teste de ponta a ponta (modelo pela tela, lista vinda da
entrada, código interno gerado, impressão conferida etiqueta por etiqueta, pendente depois do
preço novo).

Limitações conhecidas:

- Sem linguagem própria de impressora (ZPL/EPL/TSPL): depende da janela de impressão e do driver
  (tamanho do papel, margens "Nenhuma", escala 100%).
- A impressão é registrada ao abrir a janela de impressão, mesmo que o usuário cancele nela.
- Só EAN-13 (sem Code 128 nem QR); código do fabricante que não seja EAN-13 não vai para a
  etiqueta.
- Os pendentes percorrem todo o histórico de impressões da loja (rápido para o volume de uma
  loja; com muitos anos de histórico pode precisar de uma tabela de "última etiqueta").

### Correções da auditoria (2026-12-17, branch `correcoes-auditoria`)

Auditoria das Fases 0–8 antes da Fase 9: documentação fiel com ressalvas, código aprovado com
ressalvas, testes aptos para seguir e não aptos para produção (o esperado antes da Fase 17).
Nenhum achado crítico. Corrigido nesta etapa (bugs em `docs/projeto/BUGS.md`):

- O vendedor não vê mais o custo nas entradas (lista, nota e tela); o atalho "Imprimir
  etiquetas" continua (B002).
- Planilhas CSV sem fórmula (B004).
- Troca de senha com limite de tentativas, como o login (B005).
- Log de erro de banco sem os valores da consulta (B006).
- Mínimo, máximo e local de um item, editados um a um, vão para a auditoria, como a edição em
  massa (B007).
- Venda reenviada ao mesmo tempo com vale ou autorização devolve a venda já gravada em vez de
  erro (B008).
- `/api/docs` desligado por padrão em produção; `DATABASE_POOL_MAX` no `.env.example`.
- Documentação: regras A4, A8–A11, E8–E10, V2 e V8, K1, decisão 7, riscos e roteiro.

Testes novos (343 no total, eram 307; E2E 8, eram 7):

- Inventário de rotas: as 105 rotas conferidas contra a matriz do §6; rota nova sem permissão ou
  fora da tabela faz o teste falhar (A1).
- Corridas: cancelar a devolução × vender com o vale; cancelar a venda × devolver dela; cancelar
  ao mesmo tempo a mesma entrada, saída, venda ou devolução; venda repetida com vale e com
  autorização. Cada teste foi conferido tirando a trava correspondente (numa cópia do código):
  sem a trava, ele falha.
- Gatilhos de devoluções e de vales; limite de tentativas na liberação do gerente; importação com
  SKU e código de outra empresa e importações simultâneas; validação do ambiente na partida.
- E2E com o perfil vendedor (entradas sem custo, atalho das etiquetas).
- CI: job `e2e` (PostgreSQL 18 como serviço, migração, seed e credenciais fictícias, Chromium,
  relatório como artefato quando falha), `pnpm audit --prod --audit-level high`, token só de
  leitura e cancelamento de execução antiga do mesmo PR.

Ficam para depois: entrada sem chave de idempotência (B003, Fase 9) e importações simultâneas que
podem duplicar produto (B009, Baixa, antes da Fase 17).
