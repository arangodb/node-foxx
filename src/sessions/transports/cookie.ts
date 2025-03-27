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

import assert from "node:assert";
import { type CookieOptions } from "../../router/response.js";
import { type SessionTransport } from "../index.js";

export type CookieTransportConfig = {
  name?: string;
} & CookieOptions;

export default function cookieTransport(
  cfg: CookieTransportConfig | string = {}
): SessionTransport {
  if (typeof cfg === "string") {
    cfg = { name: cfg };
  }
  assert(
    !cfg.ttl || typeof cfg.ttl === "number",
    "TTL must be a number or not set"
  );
  assert(
    !cfg.algorithm || cfg.secret,
    "Must specify a secret when specifying an algorithm"
  );
  const { name = "sid", ttl, ...opts } = cfg;
  return {
    get(req) {
      return req.cookie(name, opts);
    },
    set(res, value) {
      res.cookie(name, value, { ...opts, ttl });
    },
    clear(res) {
      res.cookie(name, "", { ...opts, ttl: -1 * 60 * 60 * 24 });
    },
  };
}
