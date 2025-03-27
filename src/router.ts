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

import type MiddlewareInstance from "./router/middleware.js";
import type SyntheticRequest from "./router/request.js";
import type SyntheticResponse from "./router/response.js";
import Router from "./router/router.js";

export type RouteHandler = (
  req: SyntheticRequest,
  res: SyntheticResponse
) => Promise<void>;
export type MiddlewareFunction = (
  req: SyntheticRequest,
  res: SyntheticResponse,
  next?: (err?: any) => Promise<void>
) => Promise<void>;
export type Middleware =
  | MiddlewareFunction
  | { register: (instance: MiddlewareInstance) => MiddlewareFunction };

export default function createRouter() {
  return new Router();
}
