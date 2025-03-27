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

import {
  constantEquals,
  genRandomSalt,
  HASH_METHODS,
  pbkdf2,
  type HashMethod,
} from "@arangodb/arangodb/crypto";

const Y2K = Date.UTC(2000, 0, 1);
const DAYS_PER_YEAR = 365.242199;
const MS_PER_YEAR = DAYS_PER_YEAR * 24 * 60 * 60 * 1000;

export type AuthConfig = {
  method?: HashMethod | "pbkdf2";
  saltLength?: number;
  workFactor?: number;
};

export type AuthData = {
  method?: HashMethod | "pbkdf2";
  iter?: number;
  salt?: string;
  hash?: string;
};

export default function auth(cfg: AuthConfig | HashMethod | "pbkdf2" = {}) {
  if (typeof cfg === "string") {
    cfg = { method: cfg };
  }
  const {
    method: hashMethod = "sha256",
    saltLength = 16,
    workFactor = 1,
  } = cfg;

  return {
    verify(authData: AuthData | string = {}, password = "") {
      if (typeof authData === "string") {
        authData = { hash: authData };
      }
      const {
        method = hashMethod,
        salt = "",
        hash: storedHash = "",
        iter = 1,
      } = authData;

      const generatedHash =
        method === "pbkdf2"
          ? pbkdf2(salt, password, iter, salt.length)
          : HASH_METHODS[method](salt + password);
      return constantEquals(storedHash, generatedHash);
    },

    create(password: string) {
      const salt = genRandomSalt(saltLength);
      const method = hashMethod;
      if (method === "pbkdf2") {
        const years = (Date.now() - Y2K) / MS_PER_YEAR;
        const iter = Math.floor(1000 * Math.pow(2, years / 2) * workFactor);
        return {
          method,
          iter,
          salt,
          hash: pbkdf2(salt, password, iter, saltLength),
        };
      }
      const hash = HASH_METHODS[method](salt + password);
      return { method, salt, hash };
    },
  };
}
