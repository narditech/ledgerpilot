type JsonSchema = {
  type?: string | string[];
  enum?: unknown[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
};

export function validateSchema(schema: unknown, value: unknown, path = "$"): string | null {
  const node = schema as JsonSchema;
  return validateNode(node, value, path);
}

function validateNode(schema: JsonSchema, value: unknown, path: string): string | null {
  if (schema.enum && !schema.enum.some((item) => item === value)) {
    return `${path} must be one of ${schema.enum.map(String).join(", ")}`;
  }

  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types.length > 0 && !types.some((type) => matchesType(type, value))) {
    return `${path} must be ${types.join(" or ")}`;
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      return `${path} is too short`;
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      return `${path} is too long`;
    }
  }

  if (typeof value === "number" && matchesType("integer", value)) {
    if (schema.minimum !== undefined && value < schema.minimum) return `${path} is below the minimum`;
    if (schema.maximum !== undefined && value > schema.maximum) return `${path} is above the maximum`;
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) return `${path} needs more items`;
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return `${path} has too many items`;
    if (schema.items) {
      for (let i = 0; i < value.length; i += 1) {
        const error = validateNode(schema.items, value[i], `${path}[${i}]`);
        if (error) return error;
      }
    }
  }

  if (isPlainObject(value)) {
    const properties = schema.properties ?? {};
    if (schema.required) {
      for (const key of schema.required) {
        if (!(key in value)) return `${path}.${key} is required`;
      }
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in properties)) return `${path}.${key} is not allowed`;
      }
    }
    for (const [key, child] of Object.entries(properties)) {
      if (key in value) {
        const error = validateNode(child, value[key], `${path}.${key}`);
        if (error) return error;
      }
    }
  }

  return null;
}

function matchesType(type: string, value: unknown): boolean {
  if (type === "object") return isPlainObject(value);
  if (type === "array") return Array.isArray(value);
  if (type === "string") return typeof value === "string";
  if (type === "boolean") return typeof value === "boolean";
  if (type === "null") return value === null;
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
