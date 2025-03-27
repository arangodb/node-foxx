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

import { ArangoCollection } from "@arangodb/arangodb/arango-collection";
import assert from "node:assert";
import { type Middleware } from "../router.js";
import type SyntheticRequest from "../router/request.js";
import type SyntheticResponse from "../router/response.js";
import { inline as il } from "../util.js";
import collectionStorage from "./storages/collection.js";
import cookieTransport from "./transports/cookie.js";
import headerTransport from "./transports/header.js";

export type SessionMiddlewareTransport =
  | "cookie"
  | "header"
  | SessionTransport
  | (() => SessionTransport);

export type SessionMiddlewareConfig = {
  autoCreate?: boolean;
  storage: string | ArangoCollection | SessionStorage | (() => SessionStorage);
  transport: SessionMiddlewareTransport | SessionMiddlewareTransport[];
};

export type SessionStorage<T = any> = {
  forClient: (session: T) => Promise<string | null>;
  fromClient: (sid: string) => Promise<T | null>;
  new?: () => T;
  save?: (session: T) => Promise<T | null>;
  clear?: (session: T) => Promise<boolean>;
  prune?: () => Promise<string[]>;
};

export type SessionTransport = {
  get: (req: SyntheticRequest) => string | undefined;
  set: (res: SyntheticResponse, sid: string) => void;
  clear?: (res: SyntheticResponse) => void;
};

export default async function sessionMiddleware(
  cfg?: SessionMiddlewareConfig
): Promise<Middleware> {
  let storage: SessionStorage;

  if (!cfg) {
    cfg = {} as SessionMiddlewareConfig;
  } else if (!cfg.storage && (cfg as any).storages) {
    console.warn(il`
      Found unexpected "storages" option in session middleware.
      Did you mean "storage"?
    `);
  }
  assert(cfg.storage, "No session storage specified");
  if (
    typeof cfg.storage === "string" ||
    cfg.storage instanceof ArangoCollection
  ) {
    storage = await collectionStorage(cfg.storage);
  } else if (typeof cfg.storage === "function") {
    storage = cfg.storage();
  } else {
    storage = cfg.storage;
  }
  if (!storage.forClient && (storage as any).toClient) {
    console.warn(il`
      Found unexpected "toClient" method on session storage.
      Did you mean "forClient"?
    `);
  }
  assert(
    storage.forClient !== undefined && storage.fromClient !== undefined,
    "Session storage must have a forClient and fromClient method"
  );
  if (!cfg.transport && (cfg as any).transports) {
    console.warn(il`
      Found unexpected "transports" option in session middleware.
      Did you mean "transport"?
    `);
  }
  let transports = (
    Array.isArray(cfg.transport) ? cfg.transport : [cfg.transport]
  ).map((transport): SessionTransport => {
    if (transport === "cookie") {
      return cookieTransport();
    }
    if (transport === "header") {
      return headerTransport();
    }
    if (typeof transport === "function") {
      return transport();
    }
    if (typeof transport === "string") {
      throw new Error(`Unknown session transport: ${transport}`);
    }
    assert(
      transport.get || transport.set,
      "Session transport must have a get and/or set method"
    );
    return transport;
  });

  assert(transports.length > 0, "Must specify at least one session transport");
  const autoCreate = cfg.autoCreate !== false;
  return {
    storage,
    transport: transports,
    register() {
      return async (
        req: SyntheticRequest,
        res: SyntheticResponse,
        next: () => void
      ) => {
        let sid: string | null = null;
        for (const transport of transports) {
          if (typeof transport.get === "function") {
            sid = transport.get(req) || null;
          }
          if (sid) {
            break;
          }
        }
        let payload = sid && (await storage.fromClient(sid));
        if (!payload) {
          if (!autoCreate) {
            payload = null;
          } else if (typeof storage.new === "function") {
            payload = storage.new();
          } else {
            payload = {};
          }
        }
        req.sessionStorage = storage;
        req.session = payload;
        next();
        if (req.session) {
          sid = await storage.forClient(req.session);
          if (sid !== null) {
            for (const transport of transports) {
              if (typeof transport.set === "function") {
                transport.set(res, sid);
              }
            }
          }
        } else if (payload) {
          for (const transport of transports) {
            if (typeof transport.clear === "function") {
              transport.clear(res);
            }
          }
        }
      };
    },
  } as Middleware;
}
