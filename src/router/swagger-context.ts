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

import { type HttpMethod } from "@arangodb/arangodb/actions";
import { uuidv4 } from "@arangodb/arangodb/crypto";
import { type SomeJSONSchema } from "ajv/dist/types/json-schema.js";
import joi from "joi";
import joiToJsonSchema from "joi-to-json-schema"; // TODO in DE-918
import statuses from "statuses";
import check, {
  type Model,
  type Schema,
  unbox,
  validateMimes,
  validateModel,
  validateSchema,
  validateStatus,
} from "../check-args.js";
import tokenize, { type PathToken, reverse } from "./tokenize.js";

const JSON_MIME = "application/json";
const MATCH_ALL_MODEL = unbox(validateModel({ schema: true, optional: true }));
const MATCH_REQ_STRINGS_MODEL = unbox(
  validateModel({ schema: { type: "string" }, optional: false })
);
const MATCH_OPT_STRINGS_MODEL = unbox(
  validateModel({ schema: { type: "string" }, optional: true })
);
const DEFAULT_ERROR_MODEL = unbox(
  validateSchema({
    type: "object",
    properties: {
      error: { enum: [true] },
      errorNum: { type: "integer" },
      errorMessage: { type: "string" },
      code: { type: "integer" },
    },
    required: ["error"],
  })
);

function repeat<T>(times: number, value: T): T[] {
  const arr = Array(times);
  for (let i = 0; i < times; i++) {
    arr[i] = value;
  }
  return arr;
}

function isNullSchema(schema: Schema) {
  if (joi.isSchema(schema)) {
    return schema._flags.presence === "forbidden";
  }
  if (typeof schema === "boolean") {
    return !schema;
  }
  if (!schema.not || Object.keys(schema).length > 1) {
    return false;
  }
  return typeof schema.not === "object" && !Object.keys(schema.not).length;
}

export type Param = Model & { description?: string };

export type BodyParam = {
  model: Model;
  contentTypes: string[] | null;
  description?: string;
};

export type ResponseParam = {
  model: Model;
  contentTypes: string[] | null;
  description?: string;
};

export default class SwaggerContext {
  path: string;
  _methods?: readonly HttpMethod[];
  _pathParamNames: string[];
  _pathParams: Map<string, Param>;
  _pathTokens: PathToken[];
  _bodyParam: BodyParam | null;
  _deprecated: boolean;
  _description: string | null;
  _headers: Map<string, Param>;
  _queryParams: Map<string, Param>;
  _responses: Map<number, ResponseParam>;
  _security: Map<string, Set<string> | false>;
  _securitySchemes: Map<string, Record<string, any>>;
  _summary: string | null;
  _tags: Set<string>;
  constructor(path = "") {
    {
      const n = path.length - 1;
      if (path.charAt(n) === "/") {
        path = path.slice(0, n);
      }
      if (path.charAt(0) !== "/") {
        path = `/${path}`;
      }
    }
    this._headers = new Map();
    this._queryParams = new Map();
    this._bodyParam = null;
    this._responses = new Map();
    this._summary = null;
    this._description = null;
    this._deprecated = false;
    this.path = path;
    this._pathParams = new Map();
    this._pathParamNames = [];
    this._pathTokens = tokenize(path, this);
    this._tags = new Set();
    this._securitySchemes = new Map();
    this._security = new Map();
  }

  header(...args: unknown[]) {
    const {
      name,
      model = MATCH_OPT_STRINGS_MODEL,
      description,
    } = check(
      "endpoint.header",
      args,
      [
        ["name", "string"],
        ["model", validateModel],
        ["description", "string"],
      ],
      [
        ["name", "string"],
        ["description", "string"],
      ],
      [
        ["name", "string"],
        ["model", validateModel],
      ],
      [["name", "string"]]
    ) as { name: string; model?: Model; description?: string };
    this._headers.set(name.toLowerCase(), { ...model, description });
    return this;
  }

  pathParam(...args: unknown[]) {
    const {
      name,
      model = MATCH_REQ_STRINGS_MODEL,
      description,
    } = check(
      "endpoint.pathParam",
      args,
      [
        ["name", "string"],
        ["model", validateModel],
        ["description", "string"],
      ],
      [
        ["name", "string"],
        ["description", "string"],
      ],
      [
        ["name", "string"],
        ["model", validateModel],
      ],
      [["name", "string"]]
    ) as { name: string; model?: Model; description?: string };
    this._pathParams.set(name, { ...model, description });
    return this;
  }

  queryParam(...args: unknown[]) {
    const {
      name,
      model = MATCH_OPT_STRINGS_MODEL,
      description,
    } = check(
      "endpoint.queryParam",
      args,
      [
        ["name", "string"],
        ["model", validateModel],
        ["description", "string"],
      ],
      [
        ["name", "string"],
        ["description", "string"],
      ],
      [
        ["name", "string"],
        ["model", validateModel],
      ],
      [["name", "string"]]
    ) as { name: string; model?: Model; description?: string };
    this._queryParams.set(name, { ...model, description });
    return this;
  }

  body(...args: unknown[]) {
    const {
      model = MATCH_ALL_MODEL,
      mimes = [],
      description,
    } = check(
      "endpoint.body",
      args,
      [
        ["model", validateModel],
        ["mimes", validateMimes],
        ["description", "string"],
      ],
      [
        ["mimes", validateMimes],
        ["description", "string"],
      ],
      [
        ["model", validateModel],
        ["mimes", validateMimes],
      ],
      [
        ["model", validateModel],
        ["description", "string"],
      ],
      [["model", validateModel]],
      [["mimes", validateMimes]],
      [["description", "string"]]
    ) as { model?: Model; mimes?: string[]; description?: string };

    if (isNullSchema(model.schema)) {
      this._bodyParam = { model, contentTypes: null, description };
      return this;
    }

    if (!mimes.length && model !== MATCH_ALL_MODEL) {
      mimes.push(JSON_MIME);
    }

    this._bodyParam = { model, contentTypes: mimes, description };
    return this;
  }

  response(...args: unknown[]) {
    const {
      status,
      model = MATCH_ALL_MODEL,
      mimes = [],
      description,
    } = check(
      "endpoint.response",
      args,
      [
        ["status", validateStatus],
        ["model", validateModel],
        ["mimes", validateMimes],
        ["description", "string"],
      ],
      [
        ["status", validateStatus],
        ["model", validateModel],
        ["description", "string"],
      ],
      [
        ["status", validateStatus],
        ["mimes", validateMimes],
        ["description", "string"],
      ],
      [
        ["status", validateStatus],
        ["model", validateModel],
        ["mimes", validateMimes],
      ],
      [
        ["model", validateModel],
        ["mimes", validateMimes],
        ["description", "string"],
      ],
      [
        ["status", validateStatus],
        ["model", validateModel],
      ],
      [
        ["status", validateStatus],
        ["mimes", validateMimes],
      ],
      [
        ["status", validateStatus],
        ["description", "string"],
      ],
      [
        ["model", validateModel],
        ["mimes", validateMimes],
      ],
      [
        ["model", validateModel],
        ["description", "string"],
      ],
      [
        ["mimes", validateMimes],
        ["description", "string"],
      ],
      [["model", validateModel]],
      [["mimes", validateMimes]],
      [["description", "string"]]
    ) as {
      status?: number;
      model?: Model;
      mimes?: string[];
      description?: string;
    };

    if (isNullSchema(model.schema)) {
      this._responses.set(status || 204, {
        model,
        contentTypes: null,
        description,
      });
      return this;
    }

    if (!mimes.length && model.schema) {
      mimes.push(JSON_MIME);
    }

    this._responses.set(status || 200, {
      model,
      contentTypes: mimes,
      description,
    });
    return this;
  }

  error(...args: unknown[]) {
    const { status, description } = check(
      "endpoint.error",
      args,
      [
        ["status", validateStatus],
        ["description", "string"],
      ],
      [["status", validateStatus]]
    ) as { status: number; description?: string };
    this._responses.set(status, {
      model: DEFAULT_ERROR_MODEL,
      contentTypes: [JSON_MIME],
      description,
    });
    return this;
  }

  summary(...args: unknown[]) {
    const [text] = check("endpoint.summary", args, [["text", "string"]]) as [
      string,
    ];
    this._summary = text;
    return this;
  }

  description(...args: unknown[]) {
    const [text] = check("endpoint.description", args, [
      ["text", "string"],
    ]) as [string];
    this._description = text;
    return this;
  }

  tag(...args: unknown[]) {
    const tags = check("endpoint.tag", args, [
      ...repeat(Math.max(1, args.length), ["tag", "string"]),
    ] as ["tag", "string"][]) as string[];
    for (const tag of tags) {
      this._tags.add(tag);
    }
    return this;
  }

  securityScheme(...args: unknown[]) {
    const { type, options, description } = check(
      "endpoint.security",
      args,
      [
        ["type", "string"],
        ["options", "object"],
        ["description", "string"],
      ],
      [
        ["type", "string"],
        ["options", "object"],
      ],
      [
        ["type", "string"],
        ["description", "string"],
      ],
      [["type", "string"]]
    ) as { type: string; options?: Record<string, any>; description?: string };
    const securityScheme = { ...options, type } as Record<string, any>;
    if (description) securityScheme.description = description;
    const id = securityScheme.id || uuidv4();
    delete securityScheme.id;
    this._securitySchemes.set(id, securityScheme);
    this._security.set(id, new Set());
    return this;
  }

  securityScope(...args: unknown[]) {
    const [id, ...scopes] = check("endpoint.securityScope", args, [
      ["id", "string"],
      ...(repeat(Math.max(1, args.length - 1), ["scope", "string"]) as [
        "scope",
        "string",
      ][]),
    ]) as string[];
    const security = this._security.get(id);
    if (security) {
      for (const scope of scopes) {
        security.add(scope);
      }
    } else {
      this._security.set(id, new Set(scopes));
    }
    return this;
  }

  security(...args: unknown[]) {
    const [id, enabled = true] = check(
      "endpoint.security",
      args,
      [
        ["id", "string"],
        ["enabled", "boolean"],
      ],
      [["id", "string"]]
    ) as [string, boolean?];
    if (enabled) {
      this._security.set(id, new Set());
    } else {
      this._security.set(id, false);
    }
    return this;
  }

  deprecated(...args: unknown[]) {
    const [flag] = check(
      "endpoint.summary",
      args,
      [["flag", "boolean"]],
      []
    ) as [boolean?];
    this._deprecated = typeof flag === "boolean" ? flag : true;
    return this;
  }

  _merge(swaggerObj: SwaggerContext, pathOnly = false) {
    if (!pathOnly) {
      for (const header of swaggerObj._headers.entries()) {
        this._headers.set(header[0], header[1]);
      }
      for (const queryParam of swaggerObj._queryParams.entries()) {
        this._queryParams.set(queryParam[0], queryParam[1]);
      }
      for (const response of swaggerObj._responses.entries()) {
        this._responses.set(response[0], response[1]);
      }
      for (const tag of swaggerObj._tags) {
        this._tags.add(tag);
      }
      for (const [
        id,
        securityScheme,
      ] of swaggerObj._securitySchemes.entries()) {
        if (!this._securitySchemes.has(id)) {
          this._securitySchemes.set(id, securityScheme);
        }
      }
      for (const [id, scopes] of swaggerObj._security.entries()) {
        const security = this._security.get(id);
        if (scopes === false) {
          this._security.set(id, false);
        } else if (security) {
          for (const scope of scopes) {
            security.add(scope);
          }
        } else {
          this._security.set(id, new Set(scopes));
        }
      }
      if (!this._bodyParam && swaggerObj._bodyParam) {
        this._bodyParam = swaggerObj._bodyParam;
      }
      this._deprecated = swaggerObj._deprecated || this._deprecated;
      this._description = swaggerObj._description || this._description;
      this._summary = swaggerObj._summary || this._summary;
    }
    if (this.path.charAt(this.path.length - 1) === "*") {
      this.path = this.path.slice(0, this.path.length - 1);
    }
    if (this.path.charAt(this.path.length - 1) === "/") {
      this.path = this.path.slice(0, this.path.length - 1);
    }
    this._pathTokens.pop();
    this._pathTokens = this._pathTokens.concat(swaggerObj._pathTokens);
    for (const pathParam of swaggerObj._pathParams.entries()) {
      let name = pathParam[0];
      const def = pathParam[1];
      if (this._pathParams.has(name)) {
        let baseName = name;
        let i = 2;
        const match = name.match(/(^.+)([0-9]+)$/i);
        if (match) {
          baseName = match[1];
          i = Number(match[2]);
        }
        while (this._pathParams.has(baseName + i)) {
          i++;
        }
        name = baseName + i;
      }
      this._pathParams.set(name, def);
      this._pathParamNames.push(name);
    }
    this.path = reverse(this._pathTokens, this._pathParamNames);
  }

  _buildOperation() {
    const meta = {} as { securitySchemes?: Map<string, Record<string, any>> };
    const operation = {
      produces: [],
      parameters: [],
      responses: {},
    } as SwaggerOperation;
    if (this._deprecated) {
      operation.deprecated = this._deprecated;
    }
    if (this._description) {
      operation.description = this._description;
    }
    if (this._summary) {
      operation.summary = this._summary;
    }
    if (this._tags) {
      operation.tags = Array.from(this._tags);
    }
    if (this._bodyParam) {
      operation.consumes = this._bodyParam.contentTypes
        ? this._bodyParam.contentTypes.slice()
        : [];
    }
    for (const response of this._responses.values()) {
      if (!response.contentTypes) {
        continue;
      }
      for (const contentType of response.contentTypes) {
        if (operation.produces.indexOf(contentType) === -1) {
          operation.produces.push(contentType);
        }
      }
    }
    if (operation.produces.indexOf("application/json") === -1) {
      // ArangoDB errors use 'application/json'
      operation.produces.push("application/json");
    }

    for (const [name, def] of this._pathParams.entries()) {
      const parameter = swaggerifyParam(def.schema, false);
      if (parameter) {
        parameter.name = name;
        parameter.in = "path";
        if (def.description) {
          parameter.description = def.description;
        }
        operation.parameters.push(parameter);
      }
    }

    for (const [name, def] of this._queryParams.entries()) {
      const parameter = swaggerifyParam(def.schema, def.optional);
      if (parameter) {
        parameter.name = name;
        parameter.in = "query";
        if (def.description) {
          parameter.description = def.description;
        }
        operation.parameters.push(parameter);
      }
    }

    for (const [name, def] of this._headers.entries()) {
      const parameter = swaggerifyParam(def.schema, def.optional);
      if (parameter) {
        parameter.name = name;
        parameter.in = "header";
        if (def.description) {
          parameter.description = def.description;
        }
        operation.parameters.push(parameter);
      }
    }

    if (this._bodyParam) {
      if (this._bodyParam.contentTypes) {
        const def = this._bodyParam;
        const parameter = swaggerifyBody(def.model.schema, def.model.optional);
        if (parameter) {
          parameter.name = "body";
          parameter.in = "body";
          if (def.description) {
            parameter.description = def.description;
          }
          operation.parameters.push(parameter);
        }
      }
    } else {
      const parameter = swaggerifyBody(MATCH_ALL_MODEL.schema, true);
      if (parameter) {
        parameter.name = "body";
        parameter.in = "body";
        operation.parameters.push(parameter);
      }
    }

    operation.responses = {
      500: {
        description: "Default error response.",
        schema: joi2schema(DEFAULT_ERROR_MODEL.schema),
      },
    };

    for (const [status, def] of this._responses.entries()) {
      const response = {} as SwaggerResponse;
      if (def.contentTypes && def.contentTypes.length) {
        response.schema = joi2schema(def.model.schema);
      }
      if (joi.isSchema(def.model.schema)) {
        const description = def.model.schema.describe();
        if (description.description) {
          response.description = description.description;
          delete response.schema?.description;
        }
      }
      if (def.description) {
        response.description = def.description;
      }
      if (!response.description) {
        const message = statuses[String(status) as keyof typeof statuses];
        response.description = message
          ? `HTTP ${status} ${message}.`
          : response.schema
            ? `Nondescript ${status} response.`
            : `Nondescript ${status} response without body.`;
      }
      operation.responses[status] = response;
    }

    if (this._securitySchemes.size) {
      meta.securitySchemes = this._securitySchemes;
    }
    operation.security = [];
    for (const [id, scopes] of this._security.entries()) {
      if (scopes !== false) {
        operation.security.push({ [id]: [...scopes] });
      }
    }

    return { operation, meta };
  }
}

function swaggerifyType(schema: joi.Schema) {
  const description = schema.describe();
  switch (description.type) {
    default:
      return [];
    case "binary":
      return ["string", "binary"];
    case "boolean":
      return ["boolean"];
    case "date":
      return ["string", "date-time"];
    case "func":
      return ["string"];
    case "number":
      if (
        description.rules?.some(
          (rule: Record<string, any>) => rule.name === "integer"
        )
      ) {
        return ["integer"];
      }
      return ["number"];
    case "array":
      return ["array"];
    case "object":
      return ["object"];
    case "string":
      if (description.metas?.includes("secret")) {
        return ["string", "password"];
      }
      return ["string"];
  }
}

type SwaggerOperation = {
  operationId?: string;
  produces: string[];
  parameters: SwaggerParam[];
  deprecated?: boolean;
  description?: string;
  summary?: string;
  tags?: string[];
  consumes?: string[];
  responses: Record<number, SwaggerResponse>;
  security?: Record<string, string[]>[];
};

type SwaggerParam = (
  | SomeJSONSchema
  | { type?: string; format?: string; enum?: any[] }
) & {
  name?: string;
  in?: "path" | "query" | "header" | "body";
  required: boolean;
  description?: string;
  default?: any;
  collectionFormat?: string;
};

type SwaggerResponse = {
  schema?: SomeJSONSchema;
  description?: string;
};

function swaggerifyParam(
  schema: Schema,
  optional = false
): SwaggerParam | false {
  if (schema === false) {
    return false;
  }
  if (!schema || typeof schema !== "object") {
    return { required: typeof optional === "boolean" ? !optional : false };
  }
  if (!joi.isSchema(schema)) {
    return { ...schema, required: !optional };
  }
  const description = schema.describe();
  const param = {
    required:
      typeof optional === "boolean"
        ? !optional
        : (description.flags as any)?.presence === "required",
    description: description.description || undefined,
  } as SwaggerParam;
  const type = swaggerifyType(schema);
  if (type.length) {
    param.type = type[0];
  }
  if (type.length > 1) {
    param.format = type[1];
  }
  const valids = description.valids;
  if (valids?.length) {
    param.enum = [...valids];
  }
  if (description.flags?.hasOwnProperty("default")) {
    param.default = (description.flags as any).default;
  }
  return param;
}

function swaggerifyBody(
  schema: Schema,
  optional = false
): SwaggerParam | false {
  if (schema === false) {
    return false;
  }
  if (!schema || typeof schema !== "object") {
    return { required: typeof optional === "boolean" ? !optional : false };
  }
  if (!joi.isSchema(schema)) {
    return { schema, required: !optional };
  }
  const description = schema.describe();
  return {
    required:
      typeof optional === "boolean"
        ? !optional
        : (description.flags as any)?.presence === "required",
    description: description.description || undefined,
    schema: joiToJsonSchema(schema),
  };
}

function joi2schema(schema: Schema) {
  if (!joi.isSchema(schema)) {
    if (typeof schema !== "object") {
      return;
    }
    return schema as SomeJSONSchema;
  }
  return joiToJsonSchema(schema) as SomeJSONSchema;
}
