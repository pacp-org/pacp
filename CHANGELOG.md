# Changelog

Todas as mudanças relevantes deste projeto serão registradas neste arquivo.

## [3.10.0] - 2026-12-01

**npm:** `@pacp/spec@3.10.0`
**spec_version:** `3.10.0`

### Added

- **Conjunto de produtos** (`product.role="BUNDLE"` + `product.bundle_items`) — novo papel para um conjunto fechado de outros produtos do mesmo catálogo, cada um com quantidade (ex.: conjunto ONDA = 2 poltronas + sofá + mesa de centro). As peças continuam produtos independentes (`STANDALONE`/`MODULE`) e podem estar em vários conjuntos. Cada `bundle_item` tem `id` (único no conjunto), `product_id`, `quantity` (> 0), `option_ids` fixados (opcional; atributo sem opção fixada fica aberto) e `label`. Novo `$defs.bundle_item`. Ver spec §4.12.
- **Regras condicionais no JSON Schema** — `BUNDLE` exige `bundle_items` e proíbe `attributes`/`options` não vazios, `family_product_id`, `member_product_ids`, `standalone_sellable`, `supplied_materials`, `sales_unit` e `lot_policy`; `STANDALONE`/`FAMILY`/`MODULE` proíbem `bundle_items`. `base_price` é opcional no conjunto (preço fechado).
- **Precificação de BUNDLE** (spec §5.6, normativa) — entrada `item_selections` (escolhas abertas por item); cada peça roda o pipeline §5.2; `items_total = Σ quantity × total da peça`; o conjunto parte de `base_price` ou `items_total` e aplica os próprios rulesets (fato `bundle.items_total` disponível); rateio determinístico do `total` por item (`allocated_total`, resíduo no maior item, desempate pela ordem). Bloqueios `BUNDLE_OPTION_PINNED`, `UNKNOWN_BUNDLE_ITEM_SELECTION`, `BUNDLE_ALLOCATION_UNDEFINED` e bloqueio de peça. Output extra: `items_total`, `savings`, `bundle_items[]`.
- **Validador** — novos códigos `MISSING_BUNDLE_ITEM`, `INVALID_BUNDLE_ITEM_ROLE`, `DUPLICATE_BUNDLE_ITEM_ID`, `UNKNOWN_BUNDLE_OPTION`, `CONFLICTING_BUNDLE_OPTIONS` e `UNSUPPORTED_BUNDLE_ITEM`, com fixtures em `tools/validator/test/fixtures/bundle_*.json`.
- **Tipos TypeScript** — `ProductRole` inclui `BUNDLE`; novos `BundleItem`, `BundleItemSelections` e `BundleItemResult`; `Product.bundle_items?`.
- **Exemplo oficial** `spec/latest/examples/bundle_conjunto.json` (conjunto ONDA com `DISCOUNT` de 10% sobre a soma).

### Fixed

- `spec/latest.json` estava em `3.8.0` apesar da 3.9.0 publicada; agora aponta para `3.10.0`.

### Compatibilidade

Mudança aditiva: todo documento 3.9 continua válido.

## [3.9.0] - 2026-11-04

**npm:** `@pacp/spec@3.9.0`
**spec_version:** `3.9.0`

### Added

- **Faixa de preço sugerido** (`product.suggested_min_price`, `product.suggested_max_price`) — dois campos opcionais, aditivos e independentes (`number` ≥ 0) com o preço final mínimo/máximo sugerido pela fábrica ao lojista; valor fixo por produto. São puramente informativos: não entram nos rulesets, não alteram `total`/`subtotal` e não bloqueiam. O output do engine passa a incluir `suggested_range: { min?, max?, status }` (`BELOW`/`WITHIN`/`ABOVE`), comparando o `total` final com a faixa (limites inclusivos; omitido quando o produto não declara a faixa). Novos tipos `SuggestedRange`/`SuggestedRangeStatus` em `@pacp/spec`. Exemplo: `spec/latest/examples/products/prod_sofa.json`. Ver spec §4.11.
- **Validador** — novos códigos `INVALID_SUGGESTED_RANGE` (`suggested_min_price` > `suggested_max_price`) e `INVALID_SUGGESTED_RANGE_ON_FAMILY` (`role="FAMILY"` não pode declarar a faixa; checagem do validador, não do schema).

## [3.8.0] - 2026-09-23

**npm:** `@pacp/spec@3.8.0`
**spec_version:** `3.8.0`

### Added

- **Mídia e conteúdo do produto** (`product.documents`, `product.videos`, `product.competitive_differential`, `product.installation_manual`, `product.intended_use`, `product.usage_manual`) — seis campos opcionais e aditivos cobrindo anexo de documento (PDF) e vídeo externo categorizados (`ILLUSTRATIVE`/`TECHNICAL`, análogo a `image.type` mas com enum mais simples) e conteúdo textual estruturado (diferencial competitivo, manual de instalação, para que serve, manual de uso — cada um com texto + documento opcional via novo `$defs.content_field`). Nenhum destes campos é lido pelo engine de regras. Motivação: consumidores do protocolo (ex.: Hoop) precisam de um catálogo de produto autocontido o suficiente pra alimentar sistemas de vendas/recomendação, sem depender de PIM externo pra esse conteúdo. Exemplo: `spec/latest/examples/products/prod_sofa.json`. Ver spec §4.10.

## [3.7.1] - 2026-07-01

**npm:** `@pacp/spec@3.7.1`
**spec_version:** `3.7.1`

### Fixed

- **Spec §2** — removida a exigência de um campo `spec: "1.0.0"` em cada documento: o campo nunca existiu no schema (`additionalProperties: false` o rejeitava) e nenhum exemplo o usava. A versão da spec é atributo do canal de release (`spec/latest.json` / `@pacp/spec`), não de cada documento. Listas de campos obrigatórios da §2 e checklist da §15 realinhadas ao schema (`document_type`/`catalog`/`rulesets` para CATALOG; `document_type`/`catalog_id`/`product` para PRODUCT).
- **Spec §13** — caminhos dos exemplos oficiais corrigidos (estrutura flat em `examples/`, sem subpastas de categoria inexistentes); removidos refs a `max_of.json`, `cost_plus.json` e `unit_conversion_volume.json` (não existem); adicionados os exemplos omitidos (catalog_notes, supplied_materials, family_hierarchy, tax, discount, collections).
- **Docs** — refs de exemplo quebradas em `docs/integration-guide.md` (`moveis/max_of.json` → `max_of_components.json`) e `AGENTS.md` (`cost_plus.json`). Corrigido "PACP PACP" (§2/§4.3/§4.4/§15) e a §4.4 reposicionada na ordem numérica.

### Changed

- **Validador (`tools/validator`)** — documentos `PRODUCT` isolados agora passam por checks semânticos auto-contidos (`checkRulesSemanticBasics`, `checkLookupDimensions`): antes só o schema rodava, deixando passar `INVALID_LOOKUP_KEY`, `DUPLICATE_ID` de regra e params inválidos em `rulesets`/`tables` do próprio produto.
- **Validador** — no fluxo CATALOG, `rulesets`/`tables` declarados dentro dos arquivos `PRODUCT` referenciados via `product_refs` passam a ser mesclados e validados (antes eram silenciosamente descartados).
- **Schema (`$defs.rule`)** — `MAX_OF`/`MIN_OF` agora exigem `components` com `minItems: 2` (alinha o schema ao check já existente no CLI). `PICK` continua exigindo apenas presença de `components`.

## [3.7.0] - 2026-07-01

**npm:** `@pacp/spec@3.7.0`
**spec_version:** `3.7.0`

### Added

- **Operação `TAX`** (`rule.operation`) — soma percentual (`rate`) sobre uma base de incidência configurável (`rule.base`, `"CURRENT"` | `"BASE_PRICE"`, default `"CURRENT"`). `base="CURRENT"` acumula sobre o valor corrente na cadeia (mesmo comportamento de `PERCENT_OF`); `base="BASE_PRICE"` incide sempre sobre `product.base_price`, independente de regras já aplicadas antes — útil para imposto/markup calculado sobre o custo original em vez do valor já acrescido por frete/taxas anteriores.
- **Campos `rule.rate` e `rule.base`** no schema (`$defs.rule`) e nos tipos TypeScript (`Rule.rate`, `Rule.base`, novo tipo `TaxBase`).
- **Regra condicional no JSON Schema** — `operation="TAX"` exige `rate`.
- **Validação semântica no CLI** — `INVALID_OPERATION_PARAMS` quando `TAX` não tem `rate` numérico (mesmo padrão de `ADD`/`PERCENT_OF`/`LOOKUP`).
- **Exemplo oficial** — `spec/latest/examples/tax_operation.json` + `products/prod_luminaria.json`, demonstrando `base="CURRENT"` no SUBTOTAL e `base="BASE_PRICE"` no TOTAL.
- **Fixture negativa** — `tools/validator/test/fixtures/rule_invalid_tax_missing_rate.json`.
- **Operação `DISCOUNT`** (`rule.operation`) — subtrai um desconto do valor corrente, usando `value` (R$ fixo) OU `rate` (percentual do valor corrente) — exatamente um dos dois. Reutiliza os campos já existentes `rule.value` e `rule.rate`, sem `base` (a operação sempre incide sobre o valor corrente na cadeia).
- **Validação semântica no CLI** — `INVALID_OPERATION_PARAMS` quando `DISCOUNT` não tem exatamente um de `value`/`rate` (nem os dois, nem nenhum).
- **Exemplo oficial** — `spec/latest/examples/discount_operation.json` + `products/prod_camiseta_discount.json`, demonstrando desconto fixo (`value`) e percentual (`rate`) no TOTAL.
- **Fixture negativa** — `tools/validator/test/fixtures/rule_invalid_discount_missing_params.json`.

### Changed

- Versão da spec: `3.6.0` → `3.7.0` (adição aditiva, sem quebra).

### Backwards Compatibility

Catálogos PACP existentes (sem regras `operation="TAX"` ou `operation="DISCOUNT"`) continuam **100% válidos** sem alteração. Nenhum campo ou operação existente foi alterado.

## [3.6.0] - 2026-05-28

**npm:** `@pacp/spec@3.6.0`
**spec_version:** `3.6.0`

### Added

- **`product.role`** (`enum`, opcional, default implícito `"STANDALONE"`) — papel do produto na hierarquia família/módulo. Valores: `STANDALONE` (default, retrocompatível), `FAMILY` (agrupador conceitual), `MODULE` (componente vendável vinculado a uma família).
- **`product.family_product_id`** (`string`, opcional) — referência ao `product.id` de um produto `role="FAMILY"` no mesmo catálogo. **Obrigatório** quando `role="MODULE"`; **proibido** quando `role="FAMILY"` ou `role="STANDALONE"`.
- **`product.member_product_ids`** (`string[]`, opcional, `uniqueItems`) — lista dos `product.id` dos módulos da família. Permitido apenas quando `role="FAMILY"`. Recomendado em emissão para evitar scan no consumidor.
- **`product.standalone_sellable`** (`boolean`, opcional, default `true`) — `false` indica que o módulo só pode ser vendido como parte da composição da família. Permitido apenas quando `role="MODULE"`.
- **Regras condicionais no JSON Schema** (`$defs.product.allOf`) — exigem `family_product_id` em MODULE; proíbem `base_price`/`family_product_id`/`standalone_sellable` em FAMILY; proíbem `member_product_ids` em MODULE; proíbem todos os 3 campos novos relacionados (`family_product_id`, `member_product_ids`, `standalone_sellable`) em STANDALONE.
- **Validações cross-document no validador CLI** — `MISSING_FAMILY_PRODUCT`, `INVALID_FAMILY_TARGET`, `MISSING_MEMBER_PRODUCT`, `INVALID_MEMBER_ROLE`, `FAMILY_MEMBER_MISMATCH`, `FAMILY_DEPTH_EXCEEDED`. Garantem que `family_product_id` aponta para FAMILY existente, que `member_product_ids` aponta para MODULEs cujo `family_product_id` casa de volta, e que a hierarquia tem profundidade máxima 1.
- **Spec normativa (§4.9)** — nova seção "Hierarquia família/módulo (`role`)" com tabela de regras estruturais e cross-document.
- **Tipos TypeScript** — `ProductRole` exportado; `Product.role?`, `Product.family_product_id?`, `Product.member_product_ids?`, `Product.standalone_sellable?` adicionados.
- **Exemplo oficial** — `spec/latest/examples/family_hierarchy.json` + 4 `products/prod_*` demonstrando Sofá ADANA (Century) com 3 módulos (último com `standalone_sellable: false`).
- **Cookbook** — receita "Família modular com módulos vendáveis" em `docs/cookbook.md`.
- **6 fixtures negativas** em `tools/validator/test/fixtures/` cobrindo as 6 regras estruturais + cross-document.

### Changed

- Versão da spec: `3.5.0` → `3.6.0` (adição aditiva, sem quebra).

### Backwards Compatibility

Catálogos PACP existentes (sem `role` em nenhum produto) continuam **100% válidos** sem alteração. O default implícito `STANDALONE` preserva o comportamento histórico 1:1.

## [3.5.0] - 2026-05-28

**npm:** `@pacp/spec@3.5.0`
**spec_version:** `3.5.0`

### Added

- **`catalog.notes`** (`string`, opcional) — observações públicas sobre o catálogo (vigência, escopo, instruções de uso). Consumidores PODEM exibir em vitrines e documentação voltadas ao cliente final.
- **`catalog.internal_notes`** (`string`, opcional) — anotações não-públicas (contexto operacional, decisões internas, ressalvas comerciais). Consumidores que geram vitrines, e-commerce ou catálogos públicos **DEVEM omitir** este campo da saída. Semântica análoga ao `product.visibility="INTERNAL"`, mas no nível de catálogo. Ver spec §9.1.
- Exemplo oficial `spec/latest/examples/catalog_notes.json` demonstrando os dois campos.
- Item normativo no checklist de conformidade (§15).

### Changed

- Versão da spec: `3.4.0` → `3.5.0` (adição aditiva, sem quebra).

## [3.4.2] - 2026-05-27

**npm:** `@pacp/spec@3.4.2`

### Added

- **`docs/cookbook.md`** — 13 receitas prontas e copiáveis cobrindo casos comuns: produto mínimo, sofá com `supplied_materials`, piso com `sales_unit`, lookup matricial 2D, queima de coleção (com proteção de premium), constraint DENY, `lot_policy` obrigatório, produto `INTERNAL`, `MAX_OF`/`MIN_OF`, `PERCENT_OF` em SUBTOTAL, múltiplas listas de preço (B2B/B2C), dependency `REQUIRES`, produto com profile `moveis` + `x-fabric_requirements`. Voltado para agentes (LLMs) e humanos que precisam gerar PACP rápido.

### Changed

- **Mensagens do validador para erros de `supplied_materials`** ganham hint inline com instrução exata de fix e referência cruzada à doc (AGENTS.md / spec §4.8). Códigos afetados: `DUPLICATE_SUPPLIED_MATERIAL_ID`, `MISSING_SOURCING_ATTRIBUTE` (agora lista attributes declarados), `INVALID_SOURCE_WHEN`, `UNCOVERED_OPTION_VALUE`. Agentes LLM debugam significativamente mais rápido.

## [3.4.1] - 2026-05-27

**npm:** `@pacp/spec@3.4.1`

### Added

- **`AGENTS.md`** no root do repo: guia conciso para agentes (Claude Code, Codex, etc.) que geram ou consomem PACP. Cobre quickstart, convenções não-óbvias, receitas comuns (supplied_materials, sales_unit, lookup, queima de coleção, constraint), tabela de erros do validador → fix, e don'ts.
- **JSDoc** em todas as interfaces e tipos exportados pelo pacote `@pacp/spec`. Descrições inline em PT-BR, com referência cruzada às seções da spec normativa (§4, §4.7, §4.8, §5.2, §5.5, §6, etc.). Tornam `Product.supplied_materials`, `SuppliedMaterial`, `SourceWhen`, `SalesUnit`, `Rule`, `Predicate` autoexplicativos quando consumidos via TS server / completions / agentes.

### Changed

- Tamanho do bundle `.d.ts` cresceu de ~7 KB para ~20 KB (JSDoc included). Sem mudança de runtime.

## [3.4.0] - 2026-05-27

**npm:** `@pacp/spec@3.4.0`

### Added

- **`product.supplied_materials`**: campo opcional `array` que declara insumos consumidos pelo produto (tecido, couro, vidro, etc.) com regra de quem fornece (fábrica ou cliente). Resolve casos como "sofá com tecido fornecido pelo lojista". Cada item declara `id`, `material`, `quantity` (fixa ou via `table_id`), `default_source`, `sourcing_attribute_id` opcional (vincula a uma escolha de attribute/option no orçamento) com `source_when` correspondente, `factory_cost` opcional (custo quando fonte=FACTORY) e bloco livre `requirements`.
- **Spec normativa (4.8)**: nova seção definindo modelo, semântica do engine (resolução de fonte/quantidade, output `supplied_quantities[]`) e fatos expostos para rules/constraints (`supplied_materials.<id>.source`, `.quantity`, agregados `any`/`all`).
- **Pipeline (5.2)**: novo passo 5 de resolução de `supplied_materials` entre `sales_unit` e inicialização de `base_price`.
- **Profile `moveis`**: novo schema `x-fabric_requirements` para padronizar requisitos de tecido (`min_weight_gsm`, `max_weight_gsm`, `min_width_cm`, `allowed_compositions`, `abrasion_min_cycles_martindale`, `flammability_standard`).
- **Validador CLI**: novas validações `MISSING_SOURCING_ATTRIBUTE`, `INVALID_SOURCE_WHEN`, `UNCOVERED_OPTION_VALUE`, `DUPLICATE_SUPPLIED_MATERIAL_ID`.
- **Pacote `@pacp/spec`**: tipos `SuppliedMaterial`, `SuppliedMaterialQuantity`, `SuppliedMaterialCost`, `SourceWhen`, `SuppliedMaterialSource`, `SupplyOutputEntry`; `Product.supplied_materials?: SuppliedMaterial[]`.
- **Exemplo oficial**: `examples/supplied_materials.json` + `products/prod_sofa_modular.json` com tabelas `tbl_tecido_qty_por_lugares` e `tbl_tecido_preco_por_tipo`.
- **Docs**: `integration-guide.md`, `import-guidelines.md` e `pricing-engine.md` atualizados.

### Convention

- Quando `supplied_materials` está presente, `base_price` representa o produto SEM os materiais declarados. Custo do material vive em `factory_cost`. Importadores que recebem planilha "tudo incluso" precisam desentrelaçar.

## [3.3.0] - 2026-05-05

**npm:** `@pacp/spec@3.3.0`

### Added

- **`product.collections`**: campo opcional `array of string` que lista IDs de coleções às quais o produto pertence (ex.: `["verao_2026", "linha_premium"]`). Itens devem ser únicos (`uniqueItems`) e seguem as regras gerais de IDs (estáveis, case-sensitive, únicos por catálogo).
- **Spec normativa (4.7)**: nova seção definindo semântica de coleção como agrupamento curatorial/sazonal, distinto de `tags` (livre) e `category` (taxonomia). Implementações podem usar coleções em condições de `rules` via fact `product.collections` com operadores `IN`/`NOT_IN`.
- **Exemplo dedicado**: `examples/collections.json` + `prod_camisa_inverno.json` + `prod_jaqueta_premium.json` demonstrando "queima de coleção" (`-30%` para `inverno_2025`) com proteção de linha premium.
- **Exemplos existentes** atualizados: `prod_camiseta.json`, `prod_sofa.json` e `prod_mesa.json` ganham `collections` para refletir uso típico em moda e mobiliário.
- **Pacote `@pacp/spec`**: tipo `Product.collections?: string[]` adicionado e `Product.category` corrigido para `string[][]` (alinhado ao schema desde v3.0.0).

### Fixed

- **Tipo `Product.category`** no pacote npm estava `string` por engano desde a v3.0.0; agora é `string[][]` (array de paths hierárquicos), alinhado ao schema.

## [3.2.0] - 2026-04-14

**npm:** `@pacp/spec@3.2.0`

### Added

- **`product.visibility`**: campo opcional com valores `PUBLIC` (default) ou `INTERNAL`. Permite marcar produtos como internos (componentes, insumos, ferragens) que não devem aparecer em catálogos públicos mas continuam válidos para orçamento e precificação.
- **Exemplo**: produto `prod_ferragem.json` com `visibility: "INTERNAL"` adicionado ao catálogo de dependencies.

## [3.1.0] - 2026-04-13

**npm:** `@pacp/spec@3.1.0`

### Added

- **`image`**: campos opcionais `alt` (texto alternativo / acessibilidade) e `position` (inteiro ≥ 0 para ordenação explícita de exibição).
- **`option.images`**: array de `image` por variante, com mesma estrutura de `product.images`; consumidores devem priorizar imagens da option selecionada sobre as do produto para exibição contextual.
- **Pacote `@pacp/spec`**: tipos `Image` e `Option` alinhados ao schema (`alt`, `position`, `Option.images`).
- **Docs**: `docs/integration-guide.md` atualizado com `alt`, `position` e `option.images`.

## [3.0.0] - 2026-04-07

### Breaking Changes

- **`category` agora é array de paths hierárquicos** (`string[][]`). Cada item é um array de segmentos da raiz à folha na árvore de categorias (ex.: `[["Móveis", "Sofá"], ["Promoções"]]`). Substitui o formato anterior `string` (v2) e `string[]` (unreleased). Permite classificação múltipla e hierárquica no mesmo produto.
- **Removido campo `spec`** dos documentos CATALOG e PRODUCT. A versão da spec agora vive apenas em `spec/latest.json`.
- **Normalização snake_case** em todos os field names de documentos:
  - `attributeId` → `attribute_id`
  - `optionId` → `option_id`
  - `optionIds` → `option_ids`
  - `tableId` → `table_id`
  - `contextKey` → `context_key`
  - `rulesetIds` → `ruleset_ids`
  - `productId` → `product_id`
  - `requiresOptionIds` → `requires_option_ids`
  - `allowedOptionIds` → `allowed_option_ids`
- **Removido `table.keys`** (redundante com `table.dimensions`).
- **`condition`** agora exige pelo menos `all` ou `any` (não aceita objeto vazio).

### Changed

- **Diretório `spec/1.0.0/`** renomeado para **`spec/latest/`**.
- **`$defs` renomeados** para snake_case com nomes semânticos claros:
  - `dimension` → `lookup_axis` (eixo de tabela de lookup, não confundir com dimensões físicas)
  - `dimensionsObj` → `physical_dimensions`
  - `imageRef` → `image`
  - Todos os demais: camelCase → snake_case
- **`context`** agora aceita chaves arbitrárias (`additionalProperties: scalar_value`) além das pré-definidas.
- **`sales_unit.rounding`** expandido: `CEIL`, `FLOOR`, `ROUND`, `HALF_UP`.
- **`dependency`** com validação condicional por tipo (`REQUIRES` exige `requires_option_ids`, `AVAILABLE_OPTIONS_WHEN` exige `allowed_option_ids` + `when`).

### Removed

- Viewer (`tools/viewer/`) removido para reconstrução futura.
- Exemplos antigos (incluindo `loja-teste/`) removidos e substituídos por 6 exemplos didáticos novos.
- Constante `SPEC_VERSION` removida do pacote npm.

### Added

- 6 exemplos novos: `minimal`, `matrix_lookup`, `max_of_components`, `dependencies`, `multi_price_list`, `extensions`.
