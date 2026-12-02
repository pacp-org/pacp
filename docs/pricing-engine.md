# Guia do Pricing Engine (PACP v1.0.0)

## Objetivo

Este guia descreve como um engine compatível com PACP DEVE processar um documento para produzir resultado determinístico.

## Pipeline recomendado

1. Carregar JSON e validar contra `spec/latest/pacp.schema.json`.
2. Rodar checks semânticos mínimos (IDs, referências e lookup).
3. Avaliar `dependencies` e `constraints` para bloquear combinações inválidas.
4. Validar lote obrigatório (`lot_policy`) e entrada de quantidade solicitada (`context.requested_quantity`, `context.requested_unit`) quando aplicável.
5. Normalizar quantidade mínima vendável por `sales_unit` usando `CEIL(requested_quantity / quantity_per_sell_unit)`.
6. Inicializar preço base e aplicar rulesets por target (`BASE`, `SUBTOTAL`, `TOTAL`).
7. Aplicar operações de pós-processamento (`ROUND`, `CAP`, `FLOOR`) quando configuradas.
8. Quando o produto declara `suggested_min_price` e/ou `suggested_max_price`, comparar o `total` final com a faixa (limites inclusivos) e preencher `suggested_range` (`BELOW`/`WITHIN`/`ABOVE`). Somente sinalização: não altera o preço. Ver spec §4.11.
9. Retornar preço final, quantidade mínima vendável, `suggested_range` (quando aplicável) e trilha resumida de aplicação (opcional, mas recomendado).

## Ordenação de regras

- Ordene por `priority` (maior para menor).
- Em empate, ordene por `rule.id` em ordem lexicográfica crescente.
- Ignore regras com `enabled=false`.
- Regras sem `when` são consideradas verdadeiras.

## Semântica rápida de operações

- `ADD`: soma valor fixo.
- `PERCENT_OF`: soma percentual sobre alvo corrente.
- `OVERRIDE`: substitui valor corrente.
- `LOOKUP`: obtém valor de tabela por dimensões.
- `MAX_OF`/`MIN_OF`: escolhe extremo entre componentes.
- `PICK`: seleciona primeiro componente elegível.
- `ROUND`, `CAP`, `FLOOR`: ajustes finais de arredondamento/limites.
- `TAX`: soma percentual (`rate`) sobre `base` (`"CURRENT"` = valor corrente, default; `"BASE_PRICE"` = `product.base_price`).
- `DISCOUNT`: subtrai desconto do valor corrente (`value` R$ fixo ou `rate` % do corrente; exatamente um).

## Quantidade vendável e lote

- Quando `product.lot_policy.required=true`, o motor DEVE exigir o lote antes do cálculo.
- Quando `product.sales_unit` existir, o motor DEVE validar a unidade solicitada e calcular unidades vendáveis mínimas.
- Em v1.0.0, `sales_unit.rounding` DEVE ser `CEIL`.
- Exemplo em pisos e revestimentos: `requested_quantity=23 m2` e `quantity_per_sell_unit=2.2 m2/box` resulta em `11 box`.

## Tratamento de erro

- Constraint negada DEVE interromper cálculo.
- Lote obrigatório ausente DEVE interromper cálculo.
- Unidade solicitada incompatível com `sales_unit.requested_unit` DEVE interromper cálculo.
- Referência quebrada DEVE ser erro de validação.
- `LOOKUP` sem célula encontrada DEVE seguir fallback ou falhar explicitamente.
- Entrada inválida NÃO DEVE gerar preço parcial silencioso.

### Passo 5: Resolução de `supplied_materials`

Após normalização de `sales_unit` e antes de inicializar `base_price`, o engine resolve, para cada `supplied_material` declarado no produto:

1. **Fonte**: combina `sourcing_attribute_id` + option selecionada + `source_when` (ou usa `default_source`).
2. **Quantidade**: avalia `quantity.value` direto ou executa lookup em `quantity.table_id`.

A fonte resolvida fica disponível como fato (`supplied_materials.<id>.source`, `.quantity`, e agregados `any`/`all`) para os rulesets de `BASE`/`SUBTOTAL`/`TOTAL` que vêm a seguir.

**Custos:** quando a fonte resolvida = `FACTORY` e o material declara `factory_cost`, o engine soma o custo ao preço corrente nos rulesets de `BASE`. Quando = `CUSTOMER`, `factory_cost` é ignorado.

**Output adicional do orçamento:** para cada material com fonte = `CUSTOMER`, o resultado inclui uma entrada em `supplied_quantities[]` com `material_id`, `material`, `quantity`, `unit` e `requirements` (quando presente).

## Conjuntos (`role="BUNDLE"`)

Um `BUNDLE` não tem configuração própria: o engine precifica as peças e depois o conjunto (spec §5.6).

Entrada extra: `item_selections` = `{ <bundle_item.id>: [option_id, ...] }`, com as escolhas abertas de cada item.

1. Para cada item, `selection = item.option_ids ∪ item_selections[item.id]`. Escolha aberta para atributo já fixado → bloqueio `BUNDLE_OPTION_PINNED`. Chave de `item_selections` que não é `id` de item → bloqueio `UNKNOWN_BUNDLE_ITEM_SELECTION`.
2. Rodar o pipeline normal (acima) para cada peça com essa seleção e o mesmo `context`: `unit_price` = `total` da peça. Peça bloqueada bloqueia o conjunto, informando o `bundle_item.id` e o motivo.
3. `items_total = Σ quantity × unit_price`.
4. Preço inicial do conjunto: `base_price` do conjunto, se declarado (preço fechado); senão `items_total`.
5. Aplicar os rulesets do conjunto (`BASE → SUBTOTAL → TOTAL` + pós-processamento). O fato `bundle.items_total` fica disponível em `when`. Nesses rulesets, `BASE_PRICE` (ex.: `TAX`) é o preço inicial do passo 4. Desconto sobre a soma: `{ "operation": "DISCOUNT", "rate": 10 }`.
6. `suggested_range` do conjunto, se declarado.
7. Rateio: `factor = total / items_total`; `allocated_total = round_half_up(quantity × unit_price × factor, 2)`; o resíduo `total − Σ allocated_total` vai para o item de maior `allocated_total` (empate: primeiro na ordem de `bundle_items`). `allocated_unit_price = allocated_total / quantity`, sem arredondar. `items_total = 0` com `total ≠ 0` → bloqueio `BUNDLE_ALLOCATION_UNDEFINED`.

Output extra: `items_total`, `savings` (`items_total − total`, pode ser negativo) e `bundle_items[]` com `id`, `product_id`, `quantity`, `selected_option_ids`, `unit_price`, `allocated_total`, `allocated_unit_price`. Quem desdobra o conjunto em linhas usa `allocated_total` como total da linha.

Use `ROUND` com `precision: 2` no `TOTAL` do conjunto para o rateio fechar em centavos. O modo de arredondamento não é normativo: em empate de meio centavo, motores decimais e IEEE-754 podem divergir. Exemplo completo: `spec/latest/examples/bundle_conjunto.json` (total 188006,73 para items_total 208896,37 com 10% de desconto).
