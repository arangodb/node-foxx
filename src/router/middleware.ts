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

import { type Middleware as MiddlewareFn } from "../router.js";
import SwaggerContext from "./swagger-context.js";

export default class Middleware extends SwaggerContext {
  public _middleware: MiddlewareFn;
  public _handler: Function;

  constructor(path: string | undefined, fn: MiddlewareFn) {
    if (!path) {
      path = "/*";
    } else if (path.charAt(path.length - 1) !== "*") {
      if (path.charAt(path.length - 1) !== "/") {
        path += "/";
      }
      path += "*";
    }
    super(path);
    this._middleware = fn;
    if (typeof fn === "function") {
      this._handler = fn;
    } else {
      this._handler = fn.register(this);
    }
  }

  toString() {
    return `[FoxxMiddleware: "${this.path}"]`;
  }
}
