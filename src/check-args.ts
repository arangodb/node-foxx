// //////////////////////////////////////////////////////////////////////////////
// / DISCLAIMER
// /
// / Copyright 2025 ArangoDB GmbH, Cologne, Germany
// /
// / Licensed under the Business Source License 1.1 (the "License");
// / you may not use this file except in compliance with the License.
// / You may obtain a copy of the License at
// /
// /     https://github.com/arangodb/node-foxx/blob/main/LICENSE
// /
// / Unless required by applicable law or agreed to in writing, software
// / distributed under the License is distributed on an "AS IS" BASIS,
// / WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// / See the License for the specific language governing permissions and
// / limitations under the License.
// /
// / Copyright holder is ArangoDB GmbH, Cologne, Germany
// /
// / @author Alan Plum
// //////////////////////////////////////////////////////////////////////////////

import { createArangoError, errors } from "@arangodb/arangodb";
import { type Static, type TAnySchema, Type } from "@sinclair/typebox";
import AJV, { type SchemaObject as AnyJSONSchema } from "ajv";
import contentTypes from "content-type";
import dd from "dedent";
import joi, { type AnySchema as AnyJoiSchema } from "joi";
import mimeTypes from "mime-types";
import { inspect } from "node:util";
import statuses from "statuses";
import { type Middleware } from "./router.js";
import type Router from "./router/router.js";
import { inline as il } from "./util.js";

export const ajv = new AJV({
  coerceTypes: true,
  useDefaults: true,
  strictSchema: false,
});

export type Mountable = Router | Middleware;

export type ValidationFunction<T = unknown> = (
  value: unknown
) => ValidationResult<T>;
export type ValidationResult<T> =
  | { value: T; error: null; warnings?: string[] }
  | { value: unknown; error: Error; warnings?: string[] };
export type Schema = true | false | AnyJoiSchema | TAnySchema | AnyJSONSchema;
export type Model = {
  schema: Schema;
  optional?: boolean;
  fromClient?: (value: unknown) => unknown;
  forClient?: (value: unknown) => unknown;
  validate: ValidationFunction;
};
export type ModelOrSchema = Schema | Model;

function normalizeMimeType(mime: string): string {
  if (mime === "binary") {
    mime = "application/octet-stream";
  }
  const contentType = mimeTypes.contentType(mime) || mime;
  const parsed = contentTypes.parse(contentType);
  return parsed.type;
}

function isJoiSchemaRecord(value: any): value is Record<string, AnyJoiSchema> {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return false;
  const values = Object.values(value);
  if (!values.length) return false;
  return values.every((value) => joi.isSchema(value));
}

export function createSchemaValidator(
  schema: false,
  optional?: boolean
): ValidationFunction<undefined>;
export function createSchemaValidator(
  schema: true,
  optional?: boolean
): ValidationFunction<any>;
export function createSchemaValidator<T extends TAnySchema>(
  schema: T,
  optional?: false
): ValidationFunction<Static<T>>;
export function createSchemaValidator<T extends TAnySchema>(
  schema: T,
  optional: true
): ValidationFunction<Static<T> | undefined>;
export function createSchemaValidator(
  schema: AnyJoiSchema,
  optional?: boolean
): ValidationFunction<any>;
export function createSchemaValidator(
  schema: AnyJSONSchema,
  optional?: boolean
): ValidationFunction<any>;
export function createSchemaValidator(
  schema: Schema,
  optional?: boolean
): ValidationFunction<unknown>;
export function createSchemaValidator(
  schema: Schema,
  optional = false
): ValidationFunction {
  if (joi.isSchema(schema)) {
    return (value) => {
      if (optional && value === undefined) {
        return { value: undefined, error: null };
      }
      const { value: result, error } = schema.validate(value);
      return error ? { value, error } : { value: result, error: null };
    };
  }
  if (schema === false) {
    return (value) => {
      if (value === null || value === undefined || value === "") {
        return { value: undefined, error: null };
      }
      return { value, error: new Error('"value" is forbidden') };
    };
  }
  const validator = ajv.compile(schema);
  return (value) => {
    if (optional && value === undefined) {
      return { value: undefined, error: null };
    }
    const valid = validator(value);
    if (valid) return { value, error: null };
    return {
      value,
      error: new Error(
        ajv.errorsText(validator.errors, { dataVar: `"value"` })
      ),
    };
  };
}

function runValidation<T = any>(
  methodName: string,
  paramName: string,
  type: string | ValidationFunction<T>,
  value: unknown
): ValidationResult<T> {
  const warnings = [] as string[];
  if (typeof type === "string") {
    const isArray = Array.isArray(value);
    if (isArray && type === "array") {
      return { value: value as T, error: null, warnings };
    }
    if (isArray || typeof value !== type) {
      return {
        value,
        error: new Error(
          `${paramName} must be a ${type}, not ${Array.isArray(value) ? "array" : typeof value}`
        ),
        warnings,
      };
    }
    return { value: value as any, error: null, warnings };
  }
  if (typeof type === "function") {
    const result = type(value);
    if (result.warnings) {
      for (const warning of result.warnings) {
        warnings.push(warning.replace(/^"value"/, paramName));
      }
    }
    if (result.error) {
      result.error.message = result.error.message.replace(
        /^"value"/,
        paramName
      );
      return { value: result.value, error: result.error, warnings };
    }
    return { value: result.value, error: null, warnings };
  }
  throw new Error(il`
    Unknown type for parameter ${paramName} in ${methodName}:
    ${inspect(type)}
  `);
}

type Variation = [name: string, type: string | ValidationFunction][];
export default function (
  methodName: string,
  values: unknown[],
  ...variations: Variation[]
) {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== undefined) {
      break;
    }
    values.pop();
  }
  const warnings = [] as { warning: string; variation: Variation }[];
  const validations = new Map<
    unknown,
    Map<string | ValidationFunction, ValidationResult<unknown>>
  >();
  let output: Record<string | number, any>;
  let error = null as
    | (Error & { default?: boolean; variation: Variation })
    | null;
  for (const variation of variations) {
    if (variation.length > values.length) {
      if (!error) {
        const [name] = variation[values.length];
        error = Object.assign(new Error(`${name} is required`), {
          default: true,
          variation: variation,
        });
      }
      continue;
    }
    output = [];
    let err: Error | null = null;
    const multis = new Set();
    for (let i = 0; i < variation.length; i++) {
      const [name, type] = variation[i];
      const value = values[i];
      if (!validations.has(value)) {
        validations.set(value, new Map());
      }
      const results = validations.get(value)!;
      if (!results.has(type)) {
        results.set(type, runValidation(methodName, name, type, value));
      }
      const result = results.get(type)!;
      for (const warning of result.warnings ?? []) {
        warnings.push({ warning, variation });
      }
      if (result.error) {
        err = result.error;
        break;
      }
      output[i] = result.value;
      if (multis.has(name)) {
        output[name].push(result.value);
      } else if (Object.hasOwnProperty.call(output, name)) {
        multis.add(name);
        output[name] = [output[name], result.value];
      } else {
        output[name] = result.value;
      }
    }
    if (err) {
      if (error && !error.default) {
        continue;
      }
      error = Object.assign(err, { variation });
    } else {
      error = null;
      break;
    }
  }
  if (warnings.length || error) {
    for (const warning of warnings) {
      const signature = warning.variation.map(([name]) => name).join(", ");
      console.warn(`${methodName}(${signature}): ${warning}`);
    }
    if (error) {
      const signature = error.variation.map(([name]) => name).join(", ");
      throw createArangoError("ERROR_BAD_PARAMETER", {
        message: dd`
          ${errors.ERROR_BAD_PARAMETER.message}
          ${error.message}
          Method: ${methodName}(${signature})
          Arguments: ${inspect(values, { depth: 3 })}
        `,
        cause: error,
      });
    }
  }
  return output!;
}

export function validateMiddleware(value: any): ValidationResult<Middleware> {
  if (
    value &&
    (typeof value === "function" || typeof value.register === "function")
  ) {
    return { value, error: null };
  }
  return { value, error: new Error('"value" is not a valid middleware') };
}

export function validateMountable(value: any): ValidationResult<Mountable> {
  if (value?.isArangoRouter) {
    return { value, error: null };
  }
  return validateMiddleware(value);
}

export function validateStatus(value: any): ValidationResult<number> {
  let status = value;
  if (typeof status === "string") {
    try {
      status = statuses(status);
    } catch (e: any) {
      return {
        value,
        error: Object.assign(
          new Error('"value" must be a valid status name.'),
          { cause: e }
        ),
      };
    }
  }
  status = Number(status);
  if (Number.isNaN(status)) {
    return { value, error: new Error('"value" must be a number') };
  }
  return { value: status, error: null };
}

export function validateSchema(
  schema: any = true,
  optional = false
): ValidationResult<{ schema: Schema; validate: ValidationFunction }> {
  if (schema === null) {
    return {
      value: {
        schema: false,
        validate: createSchemaValidator(false, optional),
      },
      error: null,
    };
  }
  if (joi.isSchema(schema)) {
    return {
      value: { schema, validate: createSchemaValidator(schema, optional) },
      error: null,
    };
  }
  if (isJoiSchemaRecord(schema)) {
    try {
      schema = joi.object(schema);
      if (optional) {
        schema = schema.optional();
      } else {
        schema = schema.required();
      }
    } catch (e: any) {
      return {
        value: schema,
        error: new Error('"value" must be a schema', { cause: e }),
      };
    }
    return {
      value: { schema, validate: createSchemaValidator(schema) },
      error: null,
    };
  }
  const valid = ajv.validateSchema(schema);
  if (!valid) {
    return {
      value: schema,
      error: new Error(ajv.errorsText(ajv.errors, { dataVar: `"value"` })),
    };
  }
  return {
    value: { schema, validate: createSchemaValidator(schema, optional) },
    error: null,
  };
}

export function validateModel(value: any): ValidationResult<Model> {
  let modelOrSchema = value as ModelOrSchema | [Model];
  const warnings = [] as string[];

  let multiple = false;
  if (Array.isArray(modelOrSchema)) {
    if (modelOrSchema.length !== 1) {
      return {
        value,
        error: new Error(il`
        "value" must be a model or schema
        or an array containing exactly one model or schema.
      `),
        warnings,
      };
    }
    modelOrSchema = modelOrSchema[0];
    multiple = true;
  }

  let index = multiple ? "[0]" : "";
  if (
    modelOrSchema &&
    typeof modelOrSchema !== "object" &&
    typeof modelOrSchema !== "boolean"
  ) {
    return {
      value,
      error: new Error(`"value"${index} must be an object or boolean`),
      warnings,
    };
  }

  let schemaIndex = index;
  let model: Model;
  if (
    modelOrSchema &&
    !joi.isSchema(modelOrSchema) &&
    typeof modelOrSchema !== "boolean" &&
    Object.keys(modelOrSchema).length &&
    (Object.values(modelOrSchema).some((prop) => typeof prop === "function") ||
      modelOrSchema.schema !== undefined)
  ) {
    model = { ...modelOrSchema } as Model;
    schemaIndex = `${index}.schema`;
  } else {
    model = { schema: modelOrSchema } as Model;
  }

  const result = validateSchema(model.schema, model.optional);
  if (result.error) {
    result.error.message = result.error.message.replace(
      /^"value"/,
      `"value"${schemaIndex}`
    );
    return { value, error: result.error, warnings };
  }
  model.schema = result.value.schema;
  if (model.schema !== true || !model.validate) {
    model.validate = result.value.validate;
  }

  if (!model.forClient && typeof (model as any).toClient === "function") {
    warnings.push(il`
      "value"${index} has unexpected "toClient" method.
      Did you mean "forClient"?
    `);
  }
  if (model.forClient && typeof model.forClient !== "function") {
    return {
      value,
      error: new Error(il`
      "value"${index}.forClient must be a function,
      not ${typeof model.forClient}.
    `),
      warnings,
    };
  }
  if (model.fromClient && typeof model.fromClient !== "function") {
    return {
      value,
      error: new Error(il`
      "value"${index}.fromClient must be a function,
      not ${typeof model.fromClient}.
    `),
      warnings,
    };
  }

  if (multiple) {
    let baseModel = model;
    model = {} as Model;
    if (baseModel.fromClient) {
      model.fromClient = (value: unknown) =>
        Array.isArray(value)
          ? value.map((item) => baseModel.fromClient!(item))
          : value;
    }
    if (baseModel.forClient) {
      model.forClient = (value: unknown) =>
        Array.isArray(value)
          ? value.map((item) => baseModel.forClient!(item))
          : value;
    }
    if (joi.isSchema(baseModel.schema)) {
      model.schema = joi.array().items(baseModel.schema).required();
    } else if (baseModel.schema === true) {
      model.schema = Type.Array(Type.Any());
    } else if (baseModel.schema === false) {
      model.schema = false;
    } else {
      model.schema = {
        type: "array",
        items: baseModel.schema as AnyJSONSchema,
      };
    }
    if (baseModel.schema === true && baseModel.validate) {
      const validateItem = baseModel.validate;
      model.validate = (value: unknown): ValidationResult<any[]> => {
        if (!Array.isArray(value)) {
          return { value, error: new Error(`"value" must be an array.`) };
        }
        const arr = Array(value.length);
        for (const item of value) {
          const result = validateItem(item);
          if (result.error) {
            return result;
          }
          arr.push(result.value);
        }
        return { value: arr, error: null };
      };
    } else {
      model.validate = createSchemaValidator(model.schema, model.optional);
    }
  }

  return { value: model, error: null, warnings };
}

export function validateMimes(value: any): ValidationResult<string[]> {
  if (!Array.isArray(value)) {
    return { value, error: new Error(`"value" must be an array.`) };
  }
  const mimes: string[] = [];
  for (let i = 0; i < value.length; i++) {
    try {
      mimes.push(normalizeMimeType(value[i]));
    } catch (e: any) {
      return {
        value,
        error: Object.assign(
          new Error(`"value"[${i}] must be a valid MIME type.`),
          { cause: e }
        ),
      };
    }
  }
  return { value: mimes, error: null };
}

export function unbox<T>(
  validate: ValidationFunction<T>
): (value: unknown) => T;
export function unbox<T>(result: ValidationResult<T>): T;
export function unbox(
  validateOrResult: ValidationFunction<any> | ValidationResult<any>
): any {
  if (typeof validateOrResult === "function") {
    const validate = validateOrResult;
    return (value: unknown) => unbox(validate(value));
  }
  const result = validateOrResult;
  if (result.error) {
    throw result.error;
  }
  return result.value;
}
