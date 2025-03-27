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
import { type MiddlewareFunction, type RouteHandler } from "../router.js";
import type SyntheticRequest from "./request.js";
import type SyntheticResponse from "./response.js";
import SwaggerContext from "./swagger-context.js";

const BODYLESS_METHODS = ["DELETE", "GET", "HEAD", "OPTIONS"];

export type Handler = RouteHandler | MiddlewareFunction;

export default class Route extends SwaggerContext {
  public name: string;
  public _handler: Handler;

  constructor(
    methods: readonly HttpMethod[],
    path: string,
    handler: Handler | Handler[],
    name: string
  ) {
    if (!path) {
      path = "/";
    }
    super(path);
    this._methods = methods;
    if (Array.isArray(handler)) {
      this._handler = async (req: SyntheticRequest, res: SyntheticResponse) => {
        let i = 0;
        let result,
          hasResult = false;
        const next = async (err?: any) => {
          if (err) {
            res.throw(err);
          }
          const fn = handler[i];
          i += 1;
          if (i < handler.length) {
            const temp = await fn(req, res, next);
            if (!hasResult) {
              hasResult = true;
              result = temp;
            }
          } else {
            result = await fn(req, res);
            hasResult = true;
          }
        };
        await next();
        return result;
      };
    } else {
      this._handler = handler;
    }
    this.name = name;
    if (methods.every((method) => BODYLESS_METHODS.includes(method))) {
      this.body(null);
    }
  }

  toString() {
    return `[FoxxRoute: "${this.path}"]`;
  }
}
