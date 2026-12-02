# Design — Conjunto de produtos (`role: "BUNDLE"`) no PACP

**Data:** 2026-12-01
**Versão alvo:** `@pacp/spec@3.10.0` (spec_version `3.10.0`). Mudança aditiva: todo documento 3.9 continua válido.
**Origem:** planilha HIGOLD (abas `ULAND` e `HIGOLD`). A fábrica vende conjuntos fechados de peças
que também são vendidas avulsas. Exemplos: ONDA = 2 poltronas + sofá + mesa de centro; CALLA =
4 cadeiras + mesa de jantar.

## Contexto

Na planilha, cada peça é um produto completo, com código, medidas, NCM e preço próprio. Um bloco
de linhas mescladas forma o conjunto, cujo preço é `Σ preço da peça × quantidade`. A quantidade
só aparece na fórmula do Excel (`N5+N6+(N7*2)`). A mesma peça pode estar em dois conjuntos: a
cadeira `CADECALA0093` entra no conjunto com a mesa redonda e no conjunto com a mesa retangular.

O PACP 3.9 não representa isso:

| Necessidade | `FAMILY`/`MODULE` (§4.9) | Atende? |
|---|---|---|
| Composição fixa (todas as peças vêm) | família = o cliente **escolhe** módulos | não |
| Quantidade da peça | inexistente | não |
| Peça em mais de um conjunto | `family_product_id` é único | não |
| Peça vendável sozinha, produto completo | módulo pertence à família | parcial |
| Preço fechado com desconto | FAMILY não tem preço | não |

Usar `MODULE` com extensões `x-*` seria gambiarra. Por isso o conjunto ganha um papel próprio.

## Decisão 1 — Novo papel `BUNDLE`

`product.role` ∈ `{"STANDALONE", "FAMILY", "MODULE", "BUNDLE"}`.

- **`BUNDLE`**: produto vendável composto por uma lista fixa de outros produtos do mesmo catálogo,
  cada um com quantidade. As peças continuam produtos independentes (`STANDALONE` ou `MODULE`) e
  podem ser vendidas sozinhas. O conjunto **referencia** as peças. Ele não é dono delas, então a
  mesma peça pode estar em vários conjuntos.

## Decisão 2 — Campo `bundle_items`

```jsonc
"bundle_items": [
  { "id": "poltrona",  "product_id": "polt_onda_0080", "quantity": 2 },
  { "id": "sofa",      "product_id": "sofa_onda_0081", "quantity": 1,
    "option_ids": ["opt_tecido_linho"] },
  { "id": "mesa",      "product_id": "mesa_onda_0082", "quantity": 1 }
]
```

`$defs/bundle_item`:

| Campo | Tipo | Regra |
|---|---|---|
| `id` | string, `minLength 1` | **obrigatório**, único dentro do conjunto. É o endereço do item para as escolhas no orçamento e para as linhas desdobradas |
| `product_id` | string, `minLength 1` | **obrigatório**, `product.id` da peça no mesmo catálogo |
| `quantity` | number, `exclusiveMinimum 0` | **obrigatório**, unidades da peça por unidade do conjunto |
| `option_ids` | array de string, `uniqueItems` | opcional. Opções da peça **fixadas** pelo conjunto (configuração travada). Atributo sem opção fixada fica **aberto** para escolha no orçamento |
| `label` | string | opcional, rótulo de exibição ("Poltrona") |
| `x-*` | — | extensões |

`bundle_items` tem `minItems: 1`. Um conjunto de 4 cadeiras (1 item, `quantity: 4`) é válido.

A mesma peça pode aparecer em dois itens com configurações diferentes, por exemplo 1 poltrona
azul e 1 vermelha. O que distingue os itens é o `id`, não o `product_id`.

## Decisão 3 — Regras estruturais (schema)

A tabela da §4.9 ganha a linha de `BUNDLE` e a coluna de `bundle_items`:

| role | `family_product_id` | `member_product_ids` | `standalone_sellable` | `bundle_items` | `base_price` |
|---|---|---|---|---|---|
| `STANDALONE` | proibido | proibido | proibido | proibido | livre |
| `FAMILY` | proibido | permitido | proibido | proibido | proibido |
| `MODULE` | **obrigatório** | proibido | permitido | proibido | livre |
| `BUNDLE` | proibido | proibido | proibido | **obrigatório** | **opcional** (preço fechado) |

Um `BUNDLE` também **não pode** declarar `attributes`, `options`, `supplied_materials`,
`sales_unit` nem `lot_policy`. A configuração vive nas peças. `options: []` (vazio) é aceito,
porque o produto mínimo do quick start declara `options: []`.

Um `BUNDLE` **pode** declarar `ruleset_ids` (ex.: `DISCOUNT` sobre a soma), `suggested_min_price`
e `suggested_max_price`, e todos os campos descritivos (§4.3), de mídia (§4.10) e de coleções (§4.7).

## Decisão 4 — Regras cross-document (validador)

Códigos novos no validador:

| Código | Regra |
|---|---|
| `MISSING_BUNDLE_ITEM` | `bundle_items[].product_id` não existe no `CatalogDocument` |
| `INVALID_BUNDLE_ITEM_ROLE` | a peça é `FAMILY` ou `BUNDLE`. A hierarquia de conjunto tem profundidade 1 |
| `DUPLICATE_BUNDLE_ITEM_ID` | dois itens com o mesmo `id` no conjunto |
| `UNKNOWN_BUNDLE_OPTION` | um `option_ids[]` não existe em `options[]` da peça |
| `CONFLICTING_BUNDLE_OPTIONS` | dois `option_ids` do mesmo item apontam para o mesmo `attribute_id` |
| `UNSUPPORTED_BUNDLE_ITEM` | a peça tem `sales_unit` ou `lot_policy.required=true` (não suportado na 3.10, veja "Fora de escopo") |

Uma combinação fixada que cai em `DENY` ou `REQUIRES` não é erro de validação. Ela é bloqueio em
tempo de cálculo (Decisão 5, passo 1), porque depende das escolhas abertas.

## Decisão 5 — Precificação de `BUNDLE` (§5.6 nova)

Entrada do motor para um `BUNDLE`: `context` (o mesmo de qualquer produto) mais
`item_selections`, um mapa `{ <bundle_item.id>: [option_id, ...] }` com as escolhas **abertas**
de cada item.

Ordem normativa:

1. **Seleção de cada item:** `selection_i = item.option_ids ∪ item_selections[item.id]`.
   Uma escolha aberta para um atributo já fixado pelo conjunto bloqueia com `BUNDLE_OPTION_PINNED`.
   Um `item_selections` com chave que não é `id` de item bloqueia com `UNKNOWN_BUNDLE_ITEM_SELECTION`.
2. **Preço de cada peça:** o pipeline normativo (§5.2) roda para a peça com `selection_i` e o
   mesmo `context`, e dá `unit_i = total` da peça. Se **qualquer** peça bloquear, o conjunto bloqueia
   e o resultado informa o `bundle_item.id` e o motivo da peça.
3. **Soma das peças:** `items_total = Σ quantity_i × unit_i`.
4. **Preço inicial do conjunto:** `base_price` se declarado (preço fechado), senão `items_total`.
5. **Rulesets do conjunto:** `BASE → SUBTOTAL → TOTAL` como em §5.2 (passos 7 a 12). O fato
   `bundle.items_total` fica disponível nas condições. Nos rulesets do conjunto, `BASE_PRICE` (ex.: `TAX`)
   é o preço inicial do passo 4. Um desconto sobre a soma é
   `{ "operation": "DISCOUNT", "rate": 10 }`.
6. **Faixa sugerida:** igual ao passo 13 de §5.2, sobre o `total` do conjunto.
7. **Rateio por item** (normativo, determinístico). Serve a quem desdobra o conjunto em linhas
   (orçamento, pedido, nota):
   - `factor = total / items_total`. Se `items_total = 0` e `total ≠ 0`, bloqueia com
     `BUNDLE_ALLOCATION_UNDEFINED`. Se os dois forem 0, tudo dá 0.
   - `allocated_total_i = round_half_up(quantity_i × unit_i × factor, 2)`.
   - Resíduo `total − Σ allocated_total_i` vai para o item de **maior** `allocated_total_i`.
     Em empate, para o primeiro na ordem de `bundle_items`. Assim `Σ allocated_total_i = total`
     exatamente.
   - `allocated_unit_i = allocated_total_i / quantity_i`, sem arredondar. Quem desdobra o conjunto
     DEVE usar `allocated_total_i` como total da linha.

Resultado do cálculo de um `BUNDLE` (acréscimo ao resultado comum):

```jsonc
{
  "total": 188006.73,
  "items_total": 208896.37,
  "savings": 20889.64,               // items_total − total; pode ser negativo
  "bundle_items": [
    { "id": "poltrona", "product_id": "polt_onda_0080", "quantity": 2,
      "selected_option_ids": [], "unit_price": 46967.25,
      "allocated_total": 84541.05, "allocated_unit_price": 42270.525 },
    ...
  ]
}
```

O resultado de cada peça (regras aplicadas, `option_sku`) fica disponível dentro do item, para
rastreio.

## Decisão 6 — Consumo (não-normativo, §4.12 "Convenção de uso")

- Use `BUNDLE` quando a fábrica vende um **conjunto fechado** de produtos que também existem
  sozinhos. Para uma linha modular em que o cliente escolhe as peças, continue usando
  `FAMILY`/`MODULE`. Para variantes, use `attributes`/`options`.
- Quem desdobra o conjunto em linhas usa uma linha por item, com `quantity_i × quantidade do
  conjunto` e o total rateado. Os dados fiscais e de produto (NCM, medidas, código) saem da peça.
- Exportadores PODEM emitir as peças antes do conjunto em `product_refs` para facilitar a leitura
  em uma passada. Não é obrigatório, porque a resolução é por ID.

## Mudanças no repo `pacp`

- `spec/latest/pacp.md`:
  - §4.9 ganha o papel `BUNDLE` e a tabela estendida;
  - **§4.12 nova** "Conjuntos (`bundle_items`)";
  - **§5.6 nova** "Precificação de BUNDLE";
  - §14 glossário: conjunto, item de conjunto, rateio;
  - §15 conformidade: o motor conformante DEVE implementar a §5.6.
- `spec/latest/pacp.schema.json`:
  - `role` enum + `BUNDLE`;
  - `$defs/bundle_item`;
  - `product.properties.bundle_items`;
  - os `allOf` condicionais da Decisão 3.
- `packages/pacp/src/types.ts`: `ProductRole` com `BUNDLE`, `BundleItem` e `Product.bundle_items`.
- `packages/pacp/src/validate.ts` e `tools/validator/src/cli.ts`: os códigos da Decisão 4, do mesmo
  jeito que os da família.
- `spec/latest/examples/bundle_conjunto.json`, mais as peças em `products/`. Exemplo baseado no
  conjunto ONDA, com uma peça de opção fixada, um item `quantity: 2` e `DISCOUNT` no conjunto.
- `docs/pricing-engine.md`, `docs/integration-guide.md` e `AGENTS.md`: a seção de conjunto e a
  convenção "conjunto ≠ família".
- `CHANGELOG.md` com a entrada 3.10.0. `packages/pacp/package.json` vai para `3.10.0`.
- **`spec/latest.json`**: hoje diz `3.8.0`, mas a 3.9.0 já foi publicada (#13 não atualizou).
  Vai direto para `3.10.0`.
- `validate-examples.yml` valida o exemplo novo.

## Fora de escopo (3.10)

- Peça com `sales_unit` ou lote obrigatório dentro de conjunto (`UNSUPPORTED_BUNDLE_ITEM`). Liberar
  isso pede definir como a quantidade solicitada se propaga.
- Conjunto dentro de conjunto.
- Item opcional ou substituível dentro do conjunto ("troque a mesa por outra"). Isso é composição
  livre, terreno de `FAMILY`.
