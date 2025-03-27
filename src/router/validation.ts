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

import ct from "content-type";
import assert from "node:assert";
import typeIs from "type-is";
import { requestParts } from "../routing.js";
import type SyntheticRequest from "./request.js";
import { type BodyParam, type Param } from "./swagger-context.js";

export function validateParams(
  typeDefs: Map<string, Param>,
  rawParams: Record<string, unknown>,
  type?: string
) {
  if (!type) {
    type = "parameter";
  }
  const params: Record<string, unknown> = {};
  for (const [name, def] of typeDefs) {
    let value = rawParams[name];
    if (def.fromClient) {
      value = def.fromClient(value);
    }
    const result = def.validate(value);
    if (result.error) {
      const e = result.error;
      e.message = e.message.replace(/^"value"/, `${type} "${name}"`);
      throw e;
    }
    params[name] = result.value;
  }
  return params;
}

export function parseRequestBody(
  def: BodyParam,
  req: SyntheticRequest
): unknown {
  let body = req.body as any;

  if (!def.contentTypes) {
    assert(!body || !body.length, "Unexpected request body");
    return null;
  }

  const indicatedType = req.get("content-type");
  let actualType;

  if (indicatedType) {
    for (const candidate of def.contentTypes) {
      if (typeIs.is(indicatedType, candidate)) {
        actualType = candidate;
        break;
      }
    }
  }

  if (!actualType) {
    actualType = def.contentTypes[0] || indicatedType;
  }

  actualType = ct.parse(actualType);

  if (actualType.type.startsWith("multipart/")) {
    body = requestParts(req._raw);
  }

  for (const [key, value] of req.context.service.types.entries()) {
    let match;
    if (key instanceof RegExp) {
      match = key.test(actualType.type);
    } else if (typeof key === "function") {
      match = key(actualType.type, actualType.parameters);
    } else {
      match = typeIs.is(key, actualType.type);
    }
    if (match && value.fromClient) {
      return value.fromClient(body, req, actualType.parameters);
    }
  }

  return body;
}

export function validateRequestBody(def: BodyParam, req: SyntheticRequest) {
  let body = req.body;

  const result = def.model.validate!(body);
  if (result.error) {
    result.error.message = result.error.message.replace(
      /^"value"/,
      "request body"
    );
    throw result.error;
  }
  body = result.value;

  if (def.model.fromClient) {
    body = def.model.fromClient(body);
  }

  return body;
}
