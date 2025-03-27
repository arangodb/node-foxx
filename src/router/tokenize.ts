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

import { type Model, unbox, validateSchema } from "../check-args.js";
import { type ChildRouter } from "./router.js";
import type SwaggerContext from "./swagger-context.js";

const MATCH_STRINGS_MODEL = unbox(validateSchema({ type: "string" })) as Model;
export const WILDCARD = Symbol.for("@@wildcard"); // catch-all suffix
export const TERMINAL = Symbol.for("@@terminal"); // terminal -- routes be here
export const PARAM = Symbol.for("@@parameter"); // named parameter (no routes here, like static part)
export type PathToken =
  | string
  | typeof WILDCARD
  | typeof TERMINAL
  | typeof PARAM;

export function reverse(pathTokens: PathToken[], pathParamNames: string[]) {
  const path: string[] = [];
  let i = 0;
  for (const token of pathTokens) {
    if (token === PARAM) {
      path.push(":" + pathParamNames[i]);
      i++;
    } else if (token === WILDCARD) {
      path.push("*");
    } else if (token !== TERMINAL) {
      path.push(token);
    }
  }
  return "/" + path.join("/");
}

export type RoutingContext = SwaggerContext | ChildRouter;

export default function tokenize(
  path: string,
  ctx: RoutingContext
): PathToken[] {
  if (path === "/") {
    return [TERMINAL];
  }
  const tokens: PathToken[] = path
    .slice(1)
    .split("/")
    .map((name) => {
      if (name === "*") {
        return WILDCARD;
      }
      if (name.charAt(0) !== ":") {
        return name;
      }
      name = name.slice(1);
      ctx._pathParamNames.push(name);
      ctx._pathParams.set(name, MATCH_STRINGS_MODEL);
      return PARAM;
    });
  if (tokens[tokens.length - 1] !== WILDCARD) {
    tokens.push(TERMINAL);
  }
  return tokens;
}
