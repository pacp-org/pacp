#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { ErrorObject } from "ajv";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

type Issue = {
  code: string;
  path: string;
  message: string;
};

type CollectedIds = {
  products: Set<string>;
  tables: Set<string>;
  rulesets: Set<string>;
  options: Set<string>;
};

type DocumentType = "CATALOG" | "PRODUCT";

function usage(): void {
  console.error("Uso: pacp-validate <arquivo.json>");
}

function readJsonFile(filePath: string, options?: { allowEmptyObject?: boolean }): JsonValue {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    if (options?.allowEmptyObject && raw.trim().length === 0) {
      return {} as JsonValue;
    }
    return JSON.parse(raw) as JsonValue;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`JSON invalido em ${filePath}: ${error.message}`);
    }
    throw new Error(`Nao foi possivel ler ${filePath}: ${(error as Error).message}`);
  }
}

function formatAjvError(error: ErrorObject): Issue {
  const dataPath = error.instancePath || "/";
  return {
    code: "SCHEMA",
    path: dataPath,
    message: error.message ?? "Erro de validacao de schema"
  };
}

function getArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function collectIdsAndDuplicates(doc: Record<string, unknown>, issues: Issue[]): CollectedIds {
  const collected: CollectedIds = {
    products: new Set<string>(),
    tables: new Set<string>(),
    rulesets: new Set<string>(),
    options: new Set<string>()
  };

  const checkDuplicates = (
    items: unknown[],
    groupName: "products" | "tables" | "rulesets",
    pathPrefix: string
  ): void => {
    const seen = new Set<string>();
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i] as Record<string, unknown>;
      const id = item?.id;
      if (typeof id !== "string" || id.trim().length === 0) {
        continue;
      }
      if (seen.has(id)) {
        issues.push({
          code: "DUPLICATE_ID",
          path: `${pathPrefix}[${i}].id`,
          message: `ID duplicado encontrado em ${groupName}: "${id}"`
        });
      } else {
        seen.add(id);
        collected[groupName].add(id);
      }
    }
  };

  const products = getArray<Record<string, unknown>>(doc.products);
  const tables = getArray<Record<string, unknown>>(doc.tables);
  const rulesets = getArray<Record<string, unknown>>(doc.rulesets);

  checkDuplicates(products, "products", "/products");
  checkDuplicates(tables, "tables", "/tables");
  checkDuplicates(rulesets, "rulesets", "/rulesets");

  for (let i = 0; i < products.length; i += 1) {
    const product = products[i];
    const options = getArray<Record<string, unknown>>(product.options);
    for (let j = 0; j < options.length; j += 1) {
      const optionId = options[j]?.id;
      if (typeof optionId !== "string" || optionId.trim().length === 0) {
        continue;
      }
      if (collected.options.has(optionId)) {
        issues.push({
          code: "DUPLICATE_ID",
          path: `/products[${i}]/options[${j}]/id`,
          message: `ID duplicado de option encontrado: "${optionId}"`
        });
      } else {
        collected.options.add(optionId);
      }
    }
  }

  return collected;
}

function checkBrokenReferences(
  node: unknown,
  ids: CollectedIds,
  issues: Issue[],
  currentPath = ""
): void {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      checkBrokenReferences(node[i], ids, issues, `${currentPath}[${i}]`);
    }
    return;
  }

  if (!node || typeof node !== "object") {
    return;
  }

  const obj = node as Record<string, unknown>;
  const singularRef: Record<string, keyof CollectedIds> = {
    product_id: "products",
    table_id: "tables",
    ruleset_id: "rulesets",
    option_id: "options"
  };
  const pluralRef: Record<string, keyof CollectedIds> = {
    product_ids: "products",
    table_ids: "tables",
    ruleset_ids: "rulesets",
    option_ids: "options"
  };

  for (const [key, value] of Object.entries(obj)) {
    const pointerPath = `${currentPath}/${key}` || `/${key}`;

    // bundle_items tem checagem propria (checkBundleItems), com codigos
    // especificos (MISSING_BUNDLE_ITEM, UNKNOWN_BUNDLE_OPTION) e escopo por peca.
    if (key === "bundle_items") {
      continue;
    }

    if (key in singularRef && typeof value === "string") {
      const bucket = singularRef[key];
      if (!ids[bucket].has(value)) {
        issues.push({
          code: "BROKEN_REFERENCE",
          path: pointerPath,
          message: `Referencia quebrada: ${key}="${value}" nao existe em ${bucket}`
        });
      }
    } else if (key in pluralRef && Array.isArray(value)) {
      const bucket = pluralRef[key];
      for (let i = 0; i < value.length; i += 1) {
        const id = value[i];
        if (typeof id === "string" && !ids[bucket].has(id)) {
          issues.push({
            code: "BROKEN_REFERENCE",
            path: `${pointerPath}[${i}]`,
            message: `Referencia quebrada: ${key}[${i}]="${id}" nao existe em ${bucket}`
          });
        }
      }
    }

    checkBrokenReferences(value, ids, issues, pointerPath);
  }
}

function checkLookupDimensions(doc: Record<string, unknown>, ids: CollectedIds, issues: Issue[]): void {
  const tables = getArray<Record<string, unknown>>(doc.tables);
  for (let tIndex = 0; tIndex < tables.length; tIndex += 1) {
    const table = tables[tIndex];
    const tableType = String(table.type ?? "").toUpperCase();
    if (tableType !== "LOOKUP") {
      continue;
    }

    const dimensions = getArray<Record<string, unknown>>(table.dimensions);
    const dimensionKeys = new Set<string>();
    for (const dim of dimensions) {
      const key = dim.key;
      if (typeof key === "string") {
        dimensionKeys.add(key);
      }
    }

    const rows = getArray<Record<string, unknown>>(table.rows);
    for (let rIndex = 0; rIndex < rows.length; rIndex += 1) {
      const row = rows[rIndex];
      const rowKey = row.key;
      if (!rowKey || typeof rowKey !== "object" || Array.isArray(rowKey)) {
        continue;
      }
      const rowKeyObject = rowKey as Record<string, unknown>;
      for (const rowKeyName of Object.keys(rowKeyObject)) {
        if (dimensionKeys.size > 0 && !dimensionKeys.has(rowKeyName)) {
          issues.push({
            code: "INVALID_LOOKUP_KEY",
            path: `/tables[${tIndex}]/rows[${rIndex}]/key/${rowKeyName}`,
            message: `Row da tabela lookup usa key invalida: "${rowKeyName}" (nao declarada em dimensions)`
          });
        }
      }
    }
  }
}

function checkRulesSemanticBasics(doc: Record<string, unknown>, issues: Issue[]): void {
  const rulesets = getArray<Record<string, unknown>>(doc.rulesets);
  for (let rsIndex = 0; rsIndex < rulesets.length; rsIndex += 1) {
    const ruleset = rulesets[rsIndex];
    const target = ruleset.target;
    if (typeof target === "string" && !["BASE", "SUBTOTAL", "TOTAL"].includes(target)) {
      issues.push({
        code: "INVALID_RULESET_TARGET",
        path: `/rulesets[${rsIndex}]/target`,
        message: `Target invalido em ruleset: "${target}"`
      });
    }

    const rules = getArray<Record<string, unknown>>(ruleset.rules);
    const seenRuleIds = new Set<string>();
    for (let rIndex = 0; rIndex < rules.length; rIndex += 1) {
      const rule = rules[rIndex];
      const ruleId = rule.id;
      if (typeof ruleId === "string" && ruleId.trim().length > 0) {
        if (seenRuleIds.has(ruleId)) {
          issues.push({
            code: "DUPLICATE_ID",
            path: `/rulesets[${rsIndex}]/rules[${rIndex}]/id`,
            message: `ID de regra duplicado no ruleset: "${ruleId}"`
          });
        } else {
          seenRuleIds.add(ruleId);
        }
      }

      const op = String(rule.operation ?? "").toUpperCase();
      const rulePath = `/rulesets[${rsIndex}]/rules[${rIndex}]`;
      if (!op) {
        continue;
      }

      if ((op === "ADD" || op === "OVERRIDE") && typeof rule.value !== "number") {
        issues.push({
          code: "INVALID_OPERATION_PARAMS",
          path: `${rulePath}/value`,
          message: `Operacao ${op} exige campo numerico "value"`
        });
      }
      if (op === "PERCENT_OF" && typeof rule.percent !== "number") {
        issues.push({
          code: "INVALID_OPERATION_PARAMS",
          path: `${rulePath}/percent`,
          message: "Operacao PERCENT_OF exige campo numerico \"percent\""
        });
      }
      if (op === "LOOKUP" && typeof rule.table_id !== "string") {
        issues.push({
          code: "INVALID_OPERATION_PARAMS",
          path: `${rulePath}/table_id`,
          message: "Operacao LOOKUP exige \"table_id\""
        });
      }
      if ((op === "MAX_OF" || op === "MIN_OF") && getArray(rule.components).length < 2) {
        issues.push({
          code: "INVALID_OPERATION_PARAMS",
          path: `${rulePath}/components`,
          message: `Operacao ${op} exige ao menos 2 componentes`
        });
      }
      if (op === "TAX" && typeof rule.rate !== "number") {
        issues.push({
          code: "INVALID_OPERATION_PARAMS",
          path: `${rulePath}/rate`,
          message: "Operacao TAX exige campo numerico \"rate\""
        });
      }
      if (op === "DISCOUNT") {
        const hasValue = typeof rule.value === "number";
        const hasRate = typeof rule.rate === "number";
        if (hasValue === hasRate) {
          issues.push({
            code: "INVALID_OPERATION_PARAMS",
            path: rulePath,
            message: "Operacao DISCOUNT exige exatamente um de \"value\" ou \"rate\""
          });
        }
      }
    }
  }
}

function checkLotAndSalesUnitSemantics(doc: Record<string, unknown>, issues: Issue[]): void {
  const products = getArray<Record<string, unknown>>(doc.products);
  const context = (doc.context && typeof doc.context === "object" && !Array.isArray(doc.context))
    ? (doc.context as Record<string, unknown>)
    : {};

  for (let pIndex = 0; pIndex < products.length; pIndex += 1) {
    const product = products[pIndex];
    const productPath = `/products[${pIndex}]`;
    const productId = typeof product.id === "string" ? product.id : `index_${pIndex}`;

    const lotPolicy = (product.lot_policy && typeof product.lot_policy === "object" && !Array.isArray(product.lot_policy))
      ? (product.lot_policy as Record<string, unknown>)
      : null;

    if (lotPolicy && lotPolicy.required === true) {
      const source = typeof lotPolicy.source === "string" ? lotPolicy.source : "CONTEXT";

      if (source === "CONTEXT") {
        const contextKey = typeof lotPolicy.context_key === "string" ? lotPolicy.context_key : "lot_id";
        const lotValue = context[contextKey];
        if (typeof lotValue !== "string" || lotValue.trim().length === 0) {
          issues.push({
            code: "MISSING_REQUIRED_LOT",
            path: `/context/${contextKey}`,
            message: `Produto "${productId}" exige lote obrigatorio via context.${contextKey}`
          });
        }
      }

      if (source === "ATTRIBUTE") {
        const attributeId = lotPolicy.attribute_id;
        const options = getArray<Record<string, unknown>>(product.options);
        const hasLotOption = typeof attributeId === "string" && options.some((option) => option.attribute_id === attributeId);
        if (!hasLotOption) {
          issues.push({
            code: "INVALID_LOT_POLICY",
            path: `${productPath}/lot_policy/attribute_id`,
            message: `Produto "${productId}" exige option com attribute_id de lote configurado em lot_policy`
          });
        }
      }
    }

    const salesUnit = (product.sales_unit && typeof product.sales_unit === "object" && !Array.isArray(product.sales_unit))
      ? (product.sales_unit as Record<string, unknown>)
      : null;

    if (typeof product.unit === "string" && salesUnit) {
      const suRequestedUnit = salesUnit.requested_unit;
      if (typeof suRequestedUnit === "string" && product.unit !== suRequestedUnit) {
        issues.push({
          code: "UNIT_SALES_UNIT_MISMATCH",
          path: `${productPath}/unit`,
          message: `Produto "${productId}" declara unit="${product.unit}" mas sales_unit.requested_unit="${suRequestedUnit}". Devem ser iguais.`
        });
      }
    }

    if (!salesUnit) {
      continue;
    }

    const requestedQuantity = context.requested_quantity;
    const requestedUnit = context.requested_unit;
    const expectedRequestedUnit = salesUnit.requested_unit;
    const quantityPerSellUnit = salesUnit.quantity_per_sell_unit;
    const rounding = salesUnit.rounding;
    const minSellUnits = salesUnit.min_sell_units;

    if (typeof requestedQuantity !== "number" || !Number.isFinite(requestedQuantity) || requestedQuantity <= 0) {
      issues.push({
        code: "MISSING_REQUESTED_QUANTITY",
        path: "/context/requested_quantity",
        message: `Produto "${productId}" possui sales_unit e exige context.requested_quantity > 0`
      });
    }

    if (typeof requestedUnit !== "string" || requestedUnit.trim().length === 0) {
      issues.push({
        code: "MISSING_REQUESTED_UNIT",
        path: "/context/requested_unit",
        message: `Produto "${productId}" possui sales_unit e exige context.requested_unit`
      });
    }

    if (
      typeof requestedUnit === "string"
      && typeof expectedRequestedUnit === "string"
      && requestedUnit !== expectedRequestedUnit
    ) {
      issues.push({
        code: "REQUESTED_UNIT_MISMATCH",
        path: "/context/requested_unit",
        message: `Produto "${productId}" exige requested_unit="${expectedRequestedUnit}", recebido "${requestedUnit}"`
      });
    }

    const validRoundings = ["CEIL", "FLOOR", "ROUND", "HALF_UP"];
    if (typeof rounding !== "string" || !validRoundings.includes(rounding)) {
      issues.push({
        code: "INVALID_SALES_UNIT_ROUNDING",
        path: `${productPath}/sales_unit/rounding`,
        message: `Produto "${productId}" deve usar rounding valido (${validRoundings.join(", ")}) em sales_unit`
      });
    }

    const hasValidQtyPerSellUnit =
      typeof quantityPerSellUnit === "number" && Number.isFinite(quantityPerSellUnit) && quantityPerSellUnit > 0;
    const hasValidRequestedQuantity =
      typeof requestedQuantity === "number" && Number.isFinite(requestedQuantity) && requestedQuantity > 0;
    const hasValidMinSellUnits =
      typeof minSellUnits === "number" && Number.isInteger(minSellUnits) && minSellUnits > 0;

    if (hasValidQtyPerSellUnit && hasValidRequestedQuantity) {
      let requiredSellUnits = Math.ceil(requestedQuantity / quantityPerSellUnit);
      if (hasValidMinSellUnits) {
        requiredSellUnits = Math.max(requiredSellUnits, minSellUnits as number);
      }

      const expectedSellUnits = context["x-expected_required_sell_units"];
      if (typeof expectedSellUnits === "number" && Number.isFinite(expectedSellUnits) && expectedSellUnits !== requiredSellUnits) {
        issues.push({
          code: "EXPECTED_SELL_UNITS_MISMATCH",
          path: "/context/x-expected_required_sell_units",
          message: `Esperado ${expectedSellUnits}, calculado ${requiredSellUnits} para produto "${productId}"`
        });
      }
    }
  }
}

function checkSuppliedMaterials(
  product: Record<string, unknown>,
  productPath: string,
  productId: string,
  issues: Issue[]
): void {
  const suppliedMaterials = getArray<Record<string, unknown>>(product.supplied_materials);
  if (suppliedMaterials.length === 0) {
    return;
  }

  const attributes = getArray<Record<string, unknown>>(product.attributes);
  const attributeIds = new Set<string>();
  for (const attr of attributes) {
    if (typeof attr.id === "string") {
      attributeIds.add(attr.id);
    }
  }

  const optionsByAttribute = new Map<string, Set<string | number | boolean>>();
  const options = getArray<Record<string, unknown>>(product.options);
  for (const opt of options) {
    const attrId = opt.attribute_id;
    const value = opt.value;
    if (typeof attrId !== "string") continue;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") continue;
    if (!optionsByAttribute.has(attrId)) {
      optionsByAttribute.set(attrId, new Set());
    }
    optionsByAttribute.get(attrId)!.add(value);
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < suppliedMaterials.length; i += 1) {
    const sm = suppliedMaterials[i];
    const smPath = `${productPath}/supplied_materials[${i}]`;
    const smId = sm.id;

    if (typeof smId !== "string" || smId.trim().length === 0) {
      continue;
    }

    if (seenIds.has(smId)) {
      issues.push({
        code: "DUPLICATE_SUPPLIED_MATERIAL_ID",
        path: `${smPath}/id`,
        message: `ID duplicado em supplied_materials do produto "${productId}": "${smId}". Fix: renomeie um deles (IDs DEVEM ser únicos por produto).`
      });
      continue;
    }
    seenIds.add(smId);

    const sourcingAttrId = sm.sourcing_attribute_id;
    if (typeof sourcingAttrId === "string") {
      if (!attributeIds.has(sourcingAttrId)) {
        const known = Array.from(attributeIds).map(a => `"${a}"`).join(", ") || "(nenhum)";
        issues.push({
          code: "MISSING_SOURCING_ATTRIBUTE",
          path: `${smPath}/sourcing_attribute_id`,
          message: `Produto "${productId}" referencia sourcing_attribute_id="${sourcingAttrId}" inexistente em product.attributes. Attributes declarados: ${known}. Fix: adicione { "id": "${sourcingAttrId}" } a product.attributes ou ajuste sourcing_attribute_id para um attribute existente.`
        });
        continue;
      }

      const sourceWhen = sm.source_when;
      if (!isRecord(sourceWhen)) {
        issues.push({
          code: "INVALID_SOURCE_WHEN",
          path: `${smPath}/source_when`,
          message: `Produto "${productId}" declara sourcing_attribute_id="${sourcingAttrId}" mas omite source_when. Fix: adicione source_when: { factory: [...], customer: [...] } mapeando cada option.value do attribute. Ver AGENTS.md ou spec §4.8.`
        });
        continue;
      }

      const factoryValues = new Set(getArray(sourceWhen.factory));
      const customerValues = new Set(getArray(sourceWhen.customer));
      const optionValues = optionsByAttribute.get(sourcingAttrId) ?? new Set();

      for (const v of optionValues) {
        if (!factoryValues.has(v) && !customerValues.has(v)) {
          issues.push({
            code: "UNCOVERED_OPTION_VALUE",
            path: `${smPath}/source_when`,
            message: `Produto "${productId}": option.value="${String(v)}" do attribute "${sourcingAttrId}" não está mapeado em source_when.factory nem .customer. Fix: adicione "${String(v)}" em source_when.factory ou source_when.customer (decida quem fornece quando essa option é selecionada).`
          });
        }
      }
    }
  }
}

function checkProductDocumentSemanticBasics(doc: Record<string, unknown>, issues: Issue[]): void {
  if (!isRecord(doc.product)) {
    return;
  }

  const product = doc.product;
  const productId = typeof product.id === "string" ? product.id : "unknown_product";
  const options = getArray<Record<string, unknown>>(product.options);
  const seenOptionIds = new Set<string>();

  for (let i = 0; i < options.length; i += 1) {
    const optionId = options[i]?.id;
    if (typeof optionId !== "string" || optionId.trim().length === 0) {
      continue;
    }
    if (seenOptionIds.has(optionId)) {
      issues.push({
        code: "DUPLICATE_ID",
        path: `/product/options[${i}]/id`,
        message: `ID duplicado de option encontrado no produto "${productId}": "${optionId}"`
      });
      continue;
    }
    seenOptionIds.add(optionId);
  }

  const salesUnit = isRecord(product.sales_unit) ? product.sales_unit : null;
  if (typeof product.unit === "string" && salesUnit) {
    const suRequestedUnit = salesUnit.requested_unit;
    if (typeof suRequestedUnit === "string" && product.unit !== suRequestedUnit) {
      issues.push({
        code: "UNIT_SALES_UNIT_MISMATCH",
        path: "/product/unit",
        message: `Produto "${productId}" declara unit="${product.unit}" mas sales_unit.requested_unit="${suRequestedUnit}". Devem ser iguais.`
      });
    }
  }

  const lotPolicy = isRecord(product.lot_policy) ? product.lot_policy : null;
  if (lotPolicy?.source === "ATTRIBUTE") {
    const attributeId = lotPolicy.attribute_id;
    const hasLotOption = typeof attributeId === "string" && options.some((option) => option.attribute_id === attributeId);
    if (!hasLotOption) {
      issues.push({
        code: "INVALID_LOT_POLICY",
        path: "/product/lot_policy/attribute_id",
        message: `Produto "${productId}" exige option com attribute_id de lote configurado em lot_policy`
      });
    }
  }

  checkSuppliedMaterials(product, "/product", productId, issues);
}

function loadProfileSchema(profileId: string): Record<string, unknown> | null {
  const profilePath = path.resolve(__dirname, `../../../spec/latest/profiles/${profileId}.schema.json`);
  if (!fs.existsSync(profilePath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(profilePath, "utf8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractXFields(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key.startsWith("x-")) {
      result[key] = value;
    }
  }
  return result;
}

function checkProfileExtensions(
  doc: Record<string, unknown>,
  products: Record<string, unknown>[],
  issues: Issue[],
  ajv: InstanceType<typeof Ajv2020>
): void {
  const profileIds = getArray<string>(doc.profiles);
  if (profileIds.length === 0) {
    return;
  }

  const profileSchemas: Map<string, Record<string, unknown>> = new Map();
  for (const profileId of profileIds) {
    const schema = loadProfileSchema(profileId);
    if (!schema) {
      issues.push({
        code: "UNKNOWN_PROFILE",
        path: "/profiles",
        message: `Profile "${profileId}" nao encontrado em spec/latest/profiles/`
      });
      continue;
    }
    profileSchemas.set(profileId, schema);
  }

  if (profileSchemas.size === 0) {
    return;
  }

  const validators = new Map<string, ReturnType<typeof ajv.compile>>();
  for (const [profileId, schema] of profileSchemas) {
    try {
      validators.set(profileId, ajv.compile(schema));
    } catch {
      issues.push({
        code: "INVALID_PROFILE_SCHEMA",
        path: "/profiles",
        message: `Falha ao compilar schema do profile "${profileId}"`
      });
    }
  }

  for (let pIndex = 0; pIndex < products.length; pIndex += 1) {
    const product = products[pIndex];
    const xFields = extractXFields(product);
    if (Object.keys(xFields).length === 0) {
      continue;
    }

    for (const [profileId, validate] of validators) {
      const valid = validate(xFields);
      if (!valid && validate.errors) {
        for (const error of validate.errors) {
          const dataPath = error.instancePath || "/";
          issues.push({
            code: "PROFILE_VALIDATION",
            path: `/products[${pIndex}]${dataPath}`,
            message: `Profile "${profileId}": ${error.message ?? "erro de validacao"}`
          });
        }
      }
    }
  }
}

function checkSuggestedPriceRange(
  product: Record<string, unknown>,
  productPath: string,
  issues: Issue[]
): void {
  const min = product.suggested_min_price;
  const max = product.suggested_max_price;
  const hasMin = min !== undefined;
  const hasMax = max !== undefined;
  const productId = typeof product.id === "string" ? product.id : "unknown_product";

  if (product.role === "FAMILY" && (hasMin || hasMax)) {
    const field = hasMin ? "suggested_min_price" : "suggested_max_price";
    issues.push({
      code: "INVALID_SUGGESTED_RANGE_ON_FAMILY",
      path: `${productPath}/${field}`,
      message: `Produto FAMILY "${productId}" declara ${field}; FAMILY e agrupador sem preco proprio. Fix: remova suggested_min_price/suggested_max_price da FAMILY e declare-os nos MODULEs.`
    });
  }

  if (typeof min === "number" && typeof max === "number" && min > max) {
    issues.push({
      code: "INVALID_SUGGESTED_RANGE",
      path: `${productPath}/suggested_min_price`,
      message: `Produto "${productId}" tem suggested_min_price=${min} maior que suggested_max_price=${max}. Fix: ajuste para min <= max.`
    });
  }
}

function checkFamilyHierarchy(
  products: Record<string, unknown>[],
  issues: Issue[]
): void {
  type RoleInfo = { role: "STANDALONE" | "FAMILY" | "MODULE"; index: number };
  const byId = new Map<string, RoleInfo>();

  for (let i = 0; i < products.length; i += 1) {
    const p = products[i];
    const id = typeof p.id === "string" ? p.id : null;
    if (!id) continue;
    const rawRole = typeof p.role === "string" ? p.role : "STANDALONE";
    const role: RoleInfo["role"] =
      rawRole === "FAMILY" || rawRole === "MODULE" ? rawRole : "STANDALONE";
    byId.set(id, { role, index: i });
  }

  for (let i = 0; i < products.length; i += 1) {
    const p = products[i];
    const productId = typeof p.id === "string" ? p.id : `index_${i}`;
    const productPath = `/products[${i}]`;
    const rawRole = typeof p.role === "string" ? p.role : "STANDALONE";

    if (rawRole === "MODULE") {
      const familyId = p.family_product_id;
      if (typeof familyId !== "string" || familyId.trim().length === 0) {
        // Schema already catches this; no extra issue here.
        continue;
      }
      const target = byId.get(familyId);
      if (!target) {
        issues.push({
          code: "MISSING_FAMILY_PRODUCT",
          path: `${productPath}/family_product_id`,
          message: `Produto MODULE "${productId}" referencia family_product_id="${familyId}" que nao existe no catalogo. Fix: declare um produto com id="${familyId}" e role="FAMILY", ou ajuste family_product_id.`
        });
        continue;
      }
      if (target.role !== "FAMILY") {
        issues.push({
          code: "INVALID_FAMILY_TARGET",
          path: `${productPath}/family_product_id`,
          message: `Produto MODULE "${productId}" referencia family_product_id="${familyId}" que existe mas tem role="${target.role}". Fix: family_product_id DEVE apontar para um produto com role="FAMILY".`
        });
      }
    }

    if (rawRole === "FAMILY") {
      // Depth 1: a FAMILY cannot itself point to another family.
      if (typeof p.family_product_id === "string" && p.family_product_id.trim().length > 0) {
        issues.push({
          code: "FAMILY_DEPTH_EXCEEDED",
          path: `${productPath}/family_product_id`,
          message: `Produto FAMILY "${productId}" declara family_product_id; hierarquia tem profundidade maxima 1 (FAMILY nao pode ter FAMILY pai). Fix: remova family_product_id.`
        });
      }

      const memberIds = Array.isArray(p.member_product_ids) ? p.member_product_ids : [];
      for (let j = 0; j < memberIds.length; j += 1) {
        const memberId = memberIds[j];
        if (typeof memberId !== "string" || memberId.trim().length === 0) continue;
        const target = byId.get(memberId);
        if (!target) {
          issues.push({
            code: "MISSING_MEMBER_PRODUCT",
            path: `${productPath}/member_product_ids[${j}]`,
            message: `FAMILY "${productId}" lista member_product_ids[${j}]="${memberId}" que nao existe no catalogo. Fix: declare o modulo ou remova-o de member_product_ids.`
          });
          continue;
        }
        if (target.role !== "MODULE") {
          issues.push({
            code: "INVALID_MEMBER_ROLE",
            path: `${productPath}/member_product_ids[${j}]`,
            message: `FAMILY "${productId}" lista member_product_ids[${j}]="${memberId}" que tem role="${target.role}". Fix: membros DEVEM ter role="MODULE".`
          });
          continue;
        }
        const memberProduct = products[target.index];
        if (memberProduct.family_product_id !== productId) {
          issues.push({
            code: "FAMILY_MEMBER_MISMATCH",
            path: `${productPath}/member_product_ids[${j}]`,
            message: `FAMILY "${productId}" lista "${memberId}" em member_product_ids, mas o MODULE "${memberId}" declara family_product_id="${String(memberProduct.family_product_id ?? "")}". Fix: sincronize os dois lados ou remova um deles.`
          });
        }
      }
    }
  }
}

/**
 * Checagem auto-contida de um conjunto (role=BUNDLE): ids de item unicos.
 * Roda tanto para documento PRODUCT isolado quanto para produtos de CATALOG.
 */
function checkBundleItemIds(
  product: Record<string, unknown>,
  productPath: string,
  issues: Issue[]
): void {
  const items = getArray<Record<string, unknown>>(product.bundle_items);
  const productId = typeof product.id === "string" ? product.id : "unknown_product";
  const seen = new Set<string>();
  for (let j = 0; j < items.length; j += 1) {
    const itemId = isRecord(items[j]) ? items[j].id : undefined;
    if (typeof itemId !== "string" || itemId.trim().length === 0) continue;
    if (seen.has(itemId)) {
      issues.push({
        code: "DUPLICATE_BUNDLE_ITEM_ID",
        path: `${productPath}/bundle_items[${j}]/id`,
        message: `Conjunto "${productId}" tem mais de um item com id="${itemId}". Fix: cada bundle_items[].id DEVE ser unico dentro do conjunto (a mesma peca pode repetir com ids diferentes).`
      });
      continue;
    }
    seen.add(itemId);
  }
}

/**
 * Regras cross-document de conjunto (§4.12): cada bundle_items[] aponta para uma
 * peca STANDALONE/MODULE existente, com option_ids validos e sem conflito de
 * atributo, e sem sales_unit/lote obrigatorio (fora de escopo na 3.10).
 */
function checkBundleItems(
  products: Record<string, unknown>[],
  issues: Issue[]
): void {
  const byId = new Map<string, Record<string, unknown>>();
  for (const p of products) {
    if (typeof p.id === "string" && !byId.has(p.id)) {
      byId.set(p.id, p);
    }
  }

  for (let i = 0; i < products.length; i += 1) {
    const p = products[i];
    if (p.role !== "BUNDLE") continue;
    const productId = typeof p.id === "string" ? p.id : `index_${i}`;
    const productPath = `/products[${i}]`;

    checkBundleItemIds(p, productPath, issues);

    const items = getArray<Record<string, unknown>>(p.bundle_items);
    for (let j = 0; j < items.length; j += 1) {
      const item = items[j];
      if (!isRecord(item)) continue;
      const itemPath = `${productPath}/bundle_items[${j}]`;
      const itemId = typeof item.id === "string" ? item.id : `index_${j}`;
      const pieceId = item.product_id;
      if (typeof pieceId !== "string") {
        // Schema ja cobre product_id ausente ou de outro tipo.
        continue;
      }

      // minLength 1 do schema aceita " ": so espaco nunca e um product.id valido.
      const piece = pieceId.trim().length === 0 ? undefined : byId.get(pieceId);
      if (!piece) {
        issues.push({
          code: "MISSING_BUNDLE_ITEM",
          path: `${itemPath}/product_id`,
          message: `Conjunto "${productId}" item "${itemId}" referencia product_id="${pieceId}" que nao existe no catalogo. Fix: declare a peca no catalogo (product_refs) ou ajuste product_id.`
        });
        continue;
      }

      const pieceRole = typeof piece.role === "string" ? piece.role : "STANDALONE";
      if (pieceRole === "FAMILY" || pieceRole === "BUNDLE") {
        issues.push({
          code: "INVALID_BUNDLE_ITEM_ROLE",
          path: `${itemPath}/product_id`,
          message: `Conjunto "${productId}" item "${itemId}" referencia "${pieceId}" com role="${pieceRole}". Fix: a peca de um conjunto DEVE ter role STANDALONE ou MODULE (conjunto tem profundidade 1 e FAMILY nao tem preco).`
        });
        continue;
      }

      const lotPolicy = isRecord(piece.lot_policy) ? piece.lot_policy : null;
      if (piece.sales_unit !== undefined || lotPolicy?.required === true) {
        const what = piece.sales_unit !== undefined ? "sales_unit" : "lot_policy.required=true";
        issues.push({
          code: "UNSUPPORTED_BUNDLE_ITEM",
          path: `${itemPath}/product_id`,
          message: `Conjunto "${productId}" item "${itemId}" referencia "${pieceId}", que declara ${what}. PACP 3.10 nao suporta peca com sales_unit ou lote obrigatorio dentro de conjunto. Fix: remova a peca do conjunto.`
        });
      }

      const optionIds = getArray<unknown>(item.option_ids);
      if (optionIds.length === 0) continue;
      const pieceOptions = new Map<string, Record<string, unknown>>();
      for (const opt of getArray<Record<string, unknown>>(piece.options)) {
        if (isRecord(opt) && typeof opt.id === "string") {
          pieceOptions.set(opt.id, opt);
        }
      }
      const attributeSeen = new Map<string, string>();
      for (let k = 0; k < optionIds.length; k += 1) {
        const optionId = optionIds[k];
        if (typeof optionId !== "string") continue;
        const option = pieceOptions.get(optionId);
        if (!option) {
          issues.push({
            code: "UNKNOWN_BUNDLE_OPTION",
            path: `${itemPath}/option_ids[${k}]`,
            message: `Conjunto "${productId}" item "${itemId}" fixa option_id="${optionId}", que nao existe em options[] da peca "${pieceId}". Fix: use um option.id da propria peca.`
          });
          continue;
        }
        const attributeId = option.attribute_id;
        if (typeof attributeId !== "string") continue;
        const previous = attributeSeen.get(attributeId);
        if (previous !== undefined) {
          issues.push({
            code: "CONFLICTING_BUNDLE_OPTIONS",
            path: `${itemPath}/option_ids[${k}]`,
            message: `Conjunto "${productId}" item "${itemId}" fixa "${previous}" e "${optionId}" para o mesmo atributo "${attributeId}" da peca "${pieceId}". Fix: fixe no maximo uma opcao por atributo.`
          });
          continue;
        }
        attributeSeen.set(attributeId, optionId);
      }
    }
  }
}

type LoadedRefs = {
  products: Record<string, unknown>[];
  /** Rulesets declarados dentro dos arquivos PRODUCT referenciados (mesclados no catalogo para validacao). */
  rulesets: Record<string, unknown>[];
  /** Tabelas declaradas dentro dos arquivos PRODUCT referenciados (mescladas no catalogo para validacao). */
  tables: Record<string, unknown>[];
};

function loadProductsFromRefs(
  catalogDoc: Record<string, unknown>,
  catalogFilePath: string,
  issues: Issue[]
): LoadedRefs {
  const loadedProducts: Record<string, unknown>[] = [];
  const loadedRulesets: Record<string, unknown>[] = [];
  const loadedTables: Record<string, unknown>[] = [];
  const refs = getArray<Record<string, unknown>>(catalogDoc.product_refs);
  const seenRefIds = new Set<string>();
  const catalogId = isRecord(catalogDoc.catalog) && typeof catalogDoc.catalog.id === "string"
    ? catalogDoc.catalog.id
    : null;

  for (let i = 0; i < refs.length; i += 1) {
    const ref = refs[i];
    const refId = ref.id;
    const refPath = ref.path;
    const refPathPointer = `/product_refs[${i}]`;

    if (typeof refId !== "string" || refId.trim().length === 0) {
      continue;
    }
    if (seenRefIds.has(refId)) {
      issues.push({
        code: "DUPLICATE_ID",
        path: `${refPathPointer}/id`,
        message: `ID duplicado encontrado em product_refs: "${refId}"`
      });
      continue;
    }
    seenRefIds.add(refId);

    if (typeof refPath !== "string" || refPath.trim().length === 0) {
      continue;
    }

    const absoluteRefPath = path.resolve(path.dirname(catalogFilePath), refPath);
    if (!fs.existsSync(absoluteRefPath)) {
      issues.push({
        code: "MISSING_PRODUCT_FILE",
        path: `${refPathPointer}/path`,
        message: `Arquivo de produto nao encontrado: "${refPath}"`
      });
      continue;
    }

    let refDocData: JsonValue;
    try {
      refDocData = readJsonFile(absoluteRefPath);
    } catch (error) {
      issues.push({
        code: "INVALID_PRODUCT_FILE_JSON",
        path: `${refPathPointer}/path`,
        message: `Falha ao ler arquivo de produto "${refPath}": ${(error as Error).message}`
      });
      continue;
    }

    if (!isRecord(refDocData)) {
      issues.push({
        code: "INVALID_PRODUCT_FILE_TYPE",
        path: `${refPathPointer}/path`,
        message: `Arquivo de produto "${refPath}" deve conter objeto JSON`
      });
      continue;
    }

    if (String(refDocData.document_type ?? "").toUpperCase() !== "PRODUCT") {
      issues.push({
        code: "INVALID_PRODUCT_FILE_TYPE",
        path: `${refPathPointer}/path`,
        message: `Arquivo de produto "${refPath}" deve declarar document_type="PRODUCT"`
      });
      continue;
    }

    if (catalogId && refDocData.catalog_id !== catalogId) {
      issues.push({
        code: "INVALID_PRODUCT_CATALOG_ID",
        path: `${refPathPointer}/path`,
        message: `Arquivo de produto "${refPath}" possui catalog_id divergente de catalog.id`
      });
      continue;
    }

    if (!isRecord(refDocData.product)) {
      issues.push({
        code: "INVALID_PRODUCT_FILE_PRODUCT",
        path: `${refPathPointer}/path`,
        message: `Arquivo de produto "${refPath}" deve conter objeto product`
      });
      continue;
    }

    const productId = refDocData.product.id;
    if (productId !== refId) {
      issues.push({
        code: "PRODUCT_REF_MISMATCH",
        path: `${refPathPointer}/id`,
        message: `product_refs.id="${refId}" difere de product.id="${String(productId)}" em "${refPath}"`
      });
      continue;
    }

    loadedProducts.push(refDocData.product);
    // Rulesets/tables declarados no proprio arquivo PRODUCT sao mesclados no
    // catalogo para que suas regras, chaves de lookup e referencias sejam
    // validadas (antes eram silenciosamente descartados).
    for (const rs of getArray<Record<string, unknown>>(refDocData.rulesets)) {
      loadedRulesets.push(rs);
    }
    for (const tbl of getArray<Record<string, unknown>>(refDocData.tables)) {
      loadedTables.push(tbl);
    }
  }

  return { products: loadedProducts, rulesets: loadedRulesets, tables: loadedTables };
}

function validatePacp(filePath: string): number {
  const absoluteFilePath = path.resolve(process.cwd(), filePath);
  const schemaPath = path.resolve(__dirname, "../../../spec/latest/pacp.schema.json");

  if (!fs.existsSync(schemaPath)) {
    console.error(`Schema nao encontrado: ${schemaPath}`);
    return 1;
  }
  if (fs.statSync(schemaPath).size === 0) {
    console.warn("Aviso: schema PACP esta vazio; usando objeto {} temporariamente.");
  }
  if (!fs.existsSync(absoluteFilePath)) {
    console.error(`Arquivo nao encontrado: ${absoluteFilePath}`);
    return 1;
  }

  let schemaData: JsonValue;
  let docData: JsonValue;
  try {
    schemaData = readJsonFile(schemaPath, { allowEmptyObject: true });
    docData = readJsonFile(absoluteFilePath);
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }

  const ajv = new Ajv2020({
    allErrors: true,
    strict: false
  });
  addFormats(ajv);

  let validate;
  try {
    validate = ajv.compile(schemaData as Record<string, unknown>);
  } catch (error) {
    console.error(`Falha ao compilar schema: ${(error as Error).message}`);
    return 1;
  }

  const issues: Issue[] = [];
  const validSchema = validate(docData);
  if (!validSchema && validate.errors) {
    for (const error of validate.errors) {
      issues.push(formatAjvError(error));
    }
  }

  if (docData && typeof docData === "object" && !Array.isArray(docData)) {
    const objectDoc = docData as Record<string, unknown>;
    const documentType = String(objectDoc.document_type ?? "").toUpperCase() as DocumentType | "";

    if (documentType === "CATALOG") {
      const mergedDoc: Record<string, unknown> = { ...objectDoc };
      const loaded = loadProductsFromRefs(objectDoc, absoluteFilePath, issues);
      const loadedProducts = loaded.products;
      mergedDoc.products = loadedProducts;
      // Une rulesets/tables do catalogo com os declarados nos arquivos PRODUCT
      // para validar regras e resolver referencias em ambos os niveis.
      mergedDoc.rulesets = [...getArray(objectDoc.rulesets), ...loaded.rulesets];
      mergedDoc.tables = [...getArray(objectDoc.tables), ...loaded.tables];

      const ids = collectIdsAndDuplicates(mergedDoc, issues);
      checkBrokenReferences(mergedDoc, ids, issues);
      checkLookupDimensions(mergedDoc, ids, issues);
      checkRulesSemanticBasics(mergedDoc, issues);
      checkLotAndSalesUnitSemantics(mergedDoc, issues);
      checkProfileExtensions(objectDoc, loadedProducts, issues, ajv);
      for (let i = 0; i < loadedProducts.length; i += 1) {
        const p = loadedProducts[i];
        const pid = typeof p.id === "string" ? p.id : `index_${i}`;
        checkSuppliedMaterials(p, `/products[${i}]`, pid, issues);
      }
      checkFamilyHierarchy(loadedProducts, issues);
      checkBundleItems(loadedProducts, issues);
      for (let i = 0; i < loadedProducts.length; i += 1) {
        checkSuggestedPriceRange(loadedProducts[i], `/products[${i}]`, issues);
      }
    } else if (documentType === "PRODUCT") {
      checkProductDocumentSemanticBasics(objectDoc, issues);
      if (isRecord(objectDoc.product)) {
        checkSuggestedPriceRange(objectDoc.product, "/product", issues);
        // Referencias das pecas (product_id/option_ids) so sao resolvidas no
        // CATALOG; aqui so o que e auto-contido no conjunto.
        checkBundleItemIds(objectDoc.product, "/product", issues);
      }
      // Checks auto-contidos sobre os rulesets/tables do proprio documento.
      // Referencias (ruleset_ids/table_id) NAO sao verificadas aqui porque um
      // arquivo PRODUCT isolado pode apontar para tabelas/rulesets de escopo de
      // catalogo; isso e validado quando o catalogo carrega o produto via refs.
      checkRulesSemanticBasics(objectDoc, issues);
      const emptyIds: CollectedIds = {
        products: new Set<string>(),
        tables: new Set<string>(),
        rulesets: new Set<string>(),
        options: new Set<string>()
      };
      checkLookupDimensions(objectDoc, emptyIds, issues);
      if (isRecord(objectDoc.product)) {
        checkProfileExtensions(objectDoc, [objectDoc.product], issues, ajv);
      }
    }
  }

  if (issues.length > 0) {
    console.error(`Falha na validacao de ${filePath}. ${issues.length} erro(s):`);
    for (const issue of issues) {
      console.error(`- [${issue.code}] ${issue.path}: ${issue.message}`);
    }
    return 2;
  }

  console.log(`OK: ${filePath} esta valido.`);
  return 0;
}

function main(): void {
  const inputFile = process.argv[2];
  if (!inputFile) {
    usage();
    process.exit(1);
  }
  process.exit(validatePacp(inputFile));
}

main();
