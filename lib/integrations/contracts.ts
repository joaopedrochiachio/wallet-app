export const INTEGRATION_SCOPES = ["wallet:read", "wallet:write", "logs:write"] as const;
export type IntegrationScope = typeof INTEGRATION_SCOPES[number];
export const SCOPE_LABELS: Record<IntegrationScope, string> = {
  "wallet:read": "Consultar finanças, métricas e registros",
  "wallet:write": "Criar e editar lançamentos, metas e previsões",
  "logs:write": "Salvar notas e registros da IA",
};

export class IntegrationError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

export function objectInput(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new IntegrationError(400, "INVALID_INPUT", "Envie um objeto JSON.");
  return value as Record<string, unknown>;
}

export function textInput(value: unknown, field: string, max = 200): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) {
    throw new IntegrationError(400, "INVALID_INPUT", `${field}: texto obrigatório, com até ${max} caracteres.`);
  }
  return value.trim();
}

export function documentId(value: unknown): string {
  const id = textInput(value, "id", 200);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new IntegrationError(400, "INVALID_ID", "Identificador inválido.");
  return id;
}

export function parseScopes(value: unknown): IntegrationScope[] {
  const scopes = typeof value === "string" ? value.split(" ").filter(Boolean) : value;
  if (!Array.isArray(scopes) || !scopes.length || scopes.some(s => !INTEGRATION_SCOPES.includes(s))) {
    throw new IntegrationError(400, "INVALID_SCOPE", "Selecione permissões válidas para a integração.");
  }
  return [...new Set(scopes)] as IntegrationScope[];
}

function money(value: unknown, field: string, allowZero = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < (allowZero ? 0 : 0.01) || value > 10_000_000 || Math.abs(value * 100 - Math.round(value * 100)) > 0.00001) {
    throw new IntegrationError(400, "INVALID_AMOUNT", `${field}: use um número em reais, com até duas casas decimais.`);
  }
  return value;
}

export function isoDate(value: unknown): string {
  const raw = textInput(value, "occurredAt", 40);
  const day = raw.slice(0, 10);
  const parsed = new Date(raw.length === 10 ? `${raw}T12:00:00-03:00` : raw);
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(raw) || !Number.isFinite(parsed.getTime()) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) {
    throw new IntegrationError(400, "INVALID_DATE", "Use uma data ISO válida (AAAA-MM-DD ou data e hora com fuso).");
  }
  return parsed.toISOString();
}

// Os mesmos contratos alimentam REST, MCP e OpenAPI. Campos internos nunca são aceitos.
export const WRITE_SCHEMAS = {
  transactions: { type: "object", additionalProperties: false, required: ["description", "amount", "type", "category", "cardId", "occurredAt"], properties: {
    description: { type: "string", maxLength: 200 }, amount: { type: "number", minimum: 0.01, maximum: 10000000 }, type: { type: "string", enum: ["in", "out"] }, category: { type: "string", maxLength: 80 }, cardId: { type: "string" }, occurredAt: { type: "string", description: "Data ISO com fuso ou AAAA-MM-DD" },
  } },
  goals: { type: "object", additionalProperties: false, required: ["title", "category", "target"], properties: {
    title: { type: "string", maxLength: 200 }, category: { type: "string", maxLength: 80 }, target: { type: "number", minimum: 0.01, maximum: 10000000 }, deadline: { type: "string", description: "AAAA-MM-DD" },
  } },
  recurring: { type: "object", additionalProperties: false, required: ["title", "amount", "type", "category", "cardId", "dueDay", "startYear", "startMonth"], properties: {
    title: { type: "string", maxLength: 200 }, amount: { type: "number", minimum: 0.01, maximum: 10000000 }, type: { type: "string", enum: ["expense", "income"] }, category: { type: "string", maxLength: 80 }, cardId: { type: "string" }, dueDay: { type: "integer", minimum: 1, maximum: 31 }, startYear: { type: "integer", minimum: 2000, maximum: 2100 }, startMonth: { type: "integer", minimum: 0, maximum: 11, description: "Janeiro = 0" },
  } },
  logs: { type: "object", additionalProperties: false, required: ["title", "content"], properties: {
    title: { type: "string", maxLength: 200 }, content: { type: "string", maxLength: 8000 },
  } },
} as const;
export type WritableResource = keyof typeof WRITE_SCHEMAS;

export function validateWrite(resource: WritableResource, raw: unknown, partial = false): Record<string, unknown> {
  const data = objectInput(raw);
  const schema = WRITE_SCHEMAS[resource];
  if (Object.keys(data).some(k => !Object.hasOwn(schema.properties, k)) || !Object.keys(data).length) throw new IntegrationError(400, "INVALID_FIELDS", "Existem campos não permitidos ou o objeto está vazio.");
  if (!partial && schema.required.some(k => data[k] === undefined)) throw new IntegrationError(400, "MISSING_FIELDS", `Campos obrigatórios: ${schema.required.join(", ")}.`);
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "amount" || key === "target") output[key] = money(value, key);
    else if (key === "type") {
      const allowed = resource === "transactions" ? ["in", "out"] : ["expense", "income"];
      if (!allowed.includes(String(value))) throw new IntegrationError(400, "INVALID_TYPE", "Tipo inválido.");
      output[key] = value;
    } else if (key === "cardId") output[key] = documentId(value);
    else if (key === "occurredAt") output[key] = isoDate(value);
    else if (key === "deadline") {
      if (typeof value !== "string" || value.length !== 10) throw new IntegrationError(400, "INVALID_DATE", "Prazo: use AAAA-MM-DD.");
      isoDate(value); output[key] = value;
    } else if (["dueDay", "startYear", "startMonth"].includes(key)) {
      const [min, max] = key === "dueDay" ? [1, 31] : key === "startMonth" ? [0, 11] : [2000, 2100];
      if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new IntegrationError(400, "INVALID_INPUT", `${key}: valor inválido.`);
      output[key] = value;
    } else if (key === "content") {
      if (typeof value !== "string" || !value.trim() || value.length > 8000 || /\u0000/.test(value)) throw new IntegrationError(400, "INVALID_INPUT", "Conteúdo obrigatório, até 8.000 caracteres.");
      output[key] = value.trim();
    } else output[key] = textInput(value, key, key === "category" ? 80 : 200);
  }
  return output;
}
