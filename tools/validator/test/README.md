# Fixtures negativas do validador

Cada arquivo aqui é um PACP document **deliberadamente inválido** que o validador CLI DEVE rejeitar com um código de erro específico.

## Como rodar

```bash
cd tools/validator
npm run build
node dist/cli.js test/fixtures/<arquivo>.json
```

Cada execução deve sair com **exit code 2** (validação falhou) e imprimir o código de erro esperado no formato `[CODE] /path: mensagem`.

## Fixtures: supplied_materials

| Arquivo | Código esperado |
|---|---|
| `supplied_invalid_no_source_when.json` | `INVALID_SOURCE_WHEN` |
| `supplied_invalid_unknown_attribute.json` | `MISSING_SOURCING_ATTRIBUTE` |
| `supplied_invalid_uncovered_option.json` | `UNCOVERED_OPTION_VALUE` |
| `supplied_invalid_duplicate_id.json` | `DUPLICATE_SUPPLIED_MATERIAL_ID` |

## Fixtures: lot_policy

| Arquivo | Código esperado | Notas |
|---|---|---|
| `lot_invalid_missing_required.json` | `MISSING_REQUIRED_LOT` | CATALOG com `context` sem `lot_id`; produto referenciado via `product_refs` |
| `lot_invalid_attribute_source.json` | `INVALID_LOT_POLICY` | PRODUCT com `lot_policy.source="ATTRIBUTE"` e `attribute_id` que não existe nas options |

## Fixtures: sales_unit

| Arquivo | Código esperado | Notas |
|---|---|---|
| `sales_unit_invalid_unit_mismatch.json` | `UNIT_SALES_UNIT_MISMATCH` | PRODUCT com `unit="m2"` e `sales_unit.requested_unit="L"` |
| `sales_unit_invalid_missing_qty.json` | `MISSING_REQUESTED_QUANTITY` | CATALOG sem `context.requested_quantity`; produto com `sales_unit` |
| `sales_unit_invalid_unit_request_mismatch.json` | `REQUESTED_UNIT_MISMATCH` | CATALOG com `context.requested_unit="L"` mas produto exige `"m2"` |
| `sales_unit_invalid_rounding.json` | `[SCHEMA]` (enum) | PRODUCT com `sales_unit.rounding="BANKER"`; rejeitado pelo schema antes da validação semântica |

## Fixtures: refs e IDs

| Arquivo | Código esperado | Notas |
|---|---|---|
| `ref_invalid_broken_table.json` | `BROKEN_REFERENCE` | CATALOG com regra `LOOKUP` apontando para `tbl_inexistente` não declarada |
| `ids_invalid_duplicate_product.json` | `DUPLICATE_ID` | CATALOG com dois `product_refs` de mesmo `id` |
| `product_ref_missing_file.json` | `MISSING_PRODUCT_FILE` | CATALOG com `product_refs` apontando para arquivo inexistente |

## Fixtures: rules

| Arquivo | Código esperado | Notas |
|---|---|---|
| `rule_invalid_add_missing_value.json` | `INVALID_OPERATION_PARAMS` | CATALOG com regra `operation="ADD"` sem campo `value` |
| `rule_invalid_tax_missing_rate.json` | `INVALID_OPERATION_PARAMS` | CATALOG com regra `operation="TAX"` sem campo `rate` |
| `rule_invalid_discount_missing_params.json` | `INVALID_OPERATION_PARAMS` | CATALOG com regra `operation="DISCOUNT"` sem `value` nem `rate` |
| `rule_invalid_discount_both_params.json` | `INVALID_OPERATION_PARAMS` | CATALOG com regra `operation="DISCOUNT"` com `value` E `rate` (deve ter exatamente um) |
| `rule_invalid_maxof_one_component.json` | `[SCHEMA]` + `INVALID_OPERATION_PARAMS` | CATALOG com `MAX_OF` de 1 componente; schema exige `minItems: 2` e o CLI reforça. |

## Fixtures: documento PRODUCT isolado (checks semânticos)

Garantem que um arquivo `PRODUCT` avulso tem seus `rulesets`/`tables` validados (antes só o schema rodava).

| Arquivo | Código esperado | Notas |
|---|---|---|
| `product_invalid_lookup_key.json` | `INVALID_LOOKUP_KEY` | PRODUCT com `tables` inline cuja `row.key` usa chave não declarada em `dimensions`. |
| `product_invalid_duplicate_rule_id.json` | `DUPLICATE_ID` | PRODUCT com dois `rules` de mesmo `id` no mesmo ruleset. |
| `catalog_ref_product_invalid_rule.json` | `INVALID_LOOKUP_KEY` | CATALOG cujo produto (via `product_refs`) traz `tables` inline com chave inválida — valida que rulesets/tables de arquivo-produto são mesclados e checados. Usa `products/prod_ref_bad_lookup.json`. |

## Fixtures: hierarquia família/módulo

| Arquivo | Código esperado | Notas |
|---|---|---|
| `family_invalid_module_missing_family_id.json` | `[SCHEMA]` | PRODUCT `role=MODULE` sem `family_product_id`; rejeitado pelo schema (allOf if/then). |
| `family_invalid_family_with_base_price.json` | `[SCHEMA]` | PRODUCT `role=FAMILY` com `base_price`; rejeitado pelo schema. |
| `family_invalid_standalone_with_family_id.json` | `[SCHEMA]` | PRODUCT `role=STANDALONE` com `family_product_id`; rejeitado pelo schema. |
| `family_invalid_module_unknown_family.json` | `MISSING_FAMILY_PRODUCT` | CATALOG: MODULE aponta para `family_product_id` que não existe no catálogo. |
| `family_invalid_member_ids_desynced.json` | `FAMILY_MEMBER_MISMATCH` + `MISSING_FAMILY_PRODUCT` | CATALOG: FAMILY lista MODULE em `member_product_ids`, mas MODULE.`family_product_id` aponta para outra família (inexistente). |
| `family_invalid_module_pointing_to_standalone.json` | `INVALID_FAMILY_TARGET` | CATALOG: MODULE.`family_product_id` aponta para um produto que existe mas tem `role=STANDALONE`. |

## Fixtures: conjunto (`role="BUNDLE"`)

| Arquivo | Código esperado | Notas |
|---|---|---|
| `bundle_invalid_missing_items.json` | `[SCHEMA]` | PRODUCT `role=BUNDLE` sem `bundle_items`. |
| `bundle_invalid_with_options.json` | `[SCHEMA]` (maxItems) | PRODUCT `role=BUNDLE` com `attributes`/`options` não vazios. |
| `bundle_invalid_standalone_with_items.json` | `[SCHEMA]` | PRODUCT `STANDALONE` (sem `role`) com `bundle_items`. |
| `bundle_invalid_zero_quantity.json` | `[SCHEMA]` (exclusiveMinimum) | PRODUCT `role=BUNDLE` com item `quantity: 0`. |
| `bundle_invalid_duplicate_item_id.json` | `DUPLICATE_BUNDLE_ITEM_ID` | PRODUCT `role=BUNDLE` com dois itens `id="poltrona"` (checagem auto-contida, roda sem catálogo). |
| `bundle_invalid_missing_item.json` | `MISSING_BUNDLE_ITEM` | CATALOG: item aponta para `product_id` que não existe no catálogo. |
| `bundle_invalid_blank_item.json` | `MISSING_BUNDLE_ITEM` | CATALOG: item com `product_id: " "` (o `minLength 1` do schema aceita só espaço). |
| `bundle_invalid_item_role.json` | `INVALID_BUNDLE_ITEM_ROLE` | CATALOG: item aponta para produto `role=FAMILY`. |
| `bundle_invalid_unknown_option.json` | `UNKNOWN_BUNDLE_OPTION` | CATALOG: `option_ids` com option que não existe em `options[]` da peça. |
| `bundle_invalid_conflicting_options.json` | `CONFLICTING_BUNDLE_OPTIONS` | CATALOG: item fixa duas options do mesmo atributo `cor`. |
| `bundle_invalid_unsupported_item.json` | `UNSUPPORTED_BUNDLE_ITEM` | CATALOG: peça com `sales_unit` (context completo para isolar o código). |

O caso positivo (conjunto válido) é o exemplo oficial `spec/latest/examples/bundle_conjunto.json`.

## Fixtures: mídia e conteúdo do produto

| Arquivo | Código esperado | Notas |
|---|---|---|
| `product_invalid_media_category.json` | `[SCHEMA]` (enum) | PRODUCT com `documents[0].category="Ilustrativa"` (fora do enum `ILLUSTRATIVE`/`TECHNICAL`); rejeitado pelo schema. |
| `product_invalid_content_field_uri.json` | `[SCHEMA]` (format uri) | PRODUCT com `installation_manual.document_url="not a uri"` (string que não é URI válida); rejeitado pelo schema. |

## Fixtures: faixa de preço sugerido

| Arquivo | Código esperado | Notas |
|---|---|---|
| `product_invalid_suggested_range_min_gt_max.json` | `INVALID_SUGGESTED_RANGE` | PRODUCT com `suggested_min_price=300` > `suggested_max_price=200`. |
| `product_invalid_suggested_range_on_family.json` | `INVALID_SUGGESTED_RANGE_ON_FAMILY` | PRODUCT `role=FAMILY` com `suggested_min_price`. |
| `product_invalid_suggested_price_negative.json` | `[SCHEMA]` (minimum) | PRODUCT com `suggested_min_price=-1`; rejeitado pelo schema. |
| `product_valid_suggested_min_only.json` | (nenhum, exit 0) | Fixture POSITIVA: só `suggested_min_price` (valor `0`); deve sair exit=0. |

## Verificação rápida (todos devem sair exit=2, exceto `*_valid_*` que saem exit=0)

```bash
cd tools/validator
for f in test/fixtures/*.json; do
  node dist/cli.js "$f" >/dev/null 2>&1
  code=$?; echo "$(basename $f) exit=$code"
done
```

Fixtures NÃO são executadas por `npm run validate:examples` (pasta está fora de `spec/latest/examples`).

## Produto auxiliares em `products/`

Os fixtures CATALOG que precisam carregar produtos via `product_refs` usam arquivos em `test/fixtures/products/`:

| Arquivo | Usado por |
|---|---|
| `prod_with_lot.json` | `lot_invalid_missing_required.json` |
| `prod_with_sales_unit.json` | `sales_unit_invalid_missing_qty.json`, `sales_unit_invalid_unit_request_mismatch.json` |
| `prod_simple.json` | `ids_invalid_duplicate_product.json` |
| `prod_family_module_orphan.json` | `family_invalid_module_unknown_family.json` |
| `prod_family_fam.json` | `family_invalid_member_ids_desynced.json` |
| `prod_family_module_desynced.json` | `family_invalid_member_ids_desynced.json` |
| `prod_family_standalone_target.json` | `family_invalid_module_pointing_to_standalone.json` |
| `prod_family_module_to_standalone.json` | `family_invalid_module_pointing_to_standalone.json` |
| `prod_ref_bad_lookup.json` | `catalog_ref_product_invalid_rule.json` |
| `prod_bundle_piece_chair.json` | `bundle_invalid_missing_item.json`, `bundle_invalid_blank_item.json`, `bundle_invalid_unknown_option.json`, `bundle_invalid_conflicting_options.json` |
| `prod_bundle_piece_family.json` | `bundle_invalid_item_role.json` |
| `prod_bundle_piece_sales_unit.json` | `bundle_invalid_unsupported_item.json` |
| `prod_bundle_missing_item.json` | `bundle_invalid_missing_item.json` |
| `prod_bundle_blank_item.json` | `bundle_invalid_blank_item.json` |
| `prod_bundle_family_item.json` | `bundle_invalid_item_role.json` |
| `prod_bundle_unknown_option.json` | `bundle_invalid_unknown_option.json` |
| `prod_bundle_conflicting_options.json` | `bundle_invalid_conflicting_options.json` |
| `prod_bundle_sales_unit_item.json` | `bundle_invalid_unsupported_item.json` |
