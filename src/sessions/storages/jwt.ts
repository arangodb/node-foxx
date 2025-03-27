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
  jwtDecode,
  jwtEncode,
  type JwtAlgorithm,
} from "@arangodb/arangodb/crypto";
import assert from "node:assert";
import { type SessionStorage } from "../index.js";

export type JwtStorageConfig = {
  secret?: string;
  algorithm?: JwtAlgorithm;
  ttl?: number;
  maxExp?: number;
  verify?: boolean;
};

export type Session = {
  uid: string | null;
  created: number;
  data: any;
};

export default function jwtStorage(
  cfg: JwtStorageConfig | string = {}
): SessionStorage<Session> {
  if (typeof cfg === "string") {
    cfg = { secret: cfg };
  }
  assert(
    cfg.algorithm === "none" || cfg.secret,
    `Must pass a JWT secret for "${cfg.algorithm}" algorithm`
  );
  assert(
    cfg.algorithm !== "none" || !cfg.secret,
    'Must NOT pass a JWT secret for "none" algorithm'
  );
  const algorithm = cfg.algorithm ?? "HS512";
  const ttl = cfg.ttl ?? 60 * 60;
  const maxVal = cfg.maxExp || Infinity;
  return {
    async fromClient(sid) {
      const token = jwtDecode(cfg.secret ?? "", sid, cfg.verify === false);
      if (
        !token ||
        Date.now() > Number(token.exp) * 1000 ||
        Number(token.exp) > maxVal
      ) {
        return null;
      }
      return {
        uid: token.uid as string | null,
        created: Number(token.iat) * 1000,
        data: token.payload,
      };
    },
    async forClient(session) {
      const token = {
        uid: session.uid,
        iat: Math.floor(session.created / 1000),
        payload: session.data,
        exp: Math.floor(Date.now() / 1000) + ttl,
      };
      return jwtEncode(cfg.secret ?? "", token, algorithm);
    },
    new() {
      return {
        uid: null,
        created: Date.now(),
        data: null,
      };
    },
  };
}
