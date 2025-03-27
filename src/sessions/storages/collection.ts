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

import { aql, ArangoCollection, db, errors } from "@arangodb/arangodb";
import * as crypto from "@arangodb/arangodb/crypto";
import assert from "node:assert";
import { type SessionStorage } from "../index.js";

const NOT_FOUND = errors.ERROR_ARANGO_DOCUMENT_NOT_FOUND.code;
const UNIQUE_CONSTRAINT = errors.ERROR_ARANGO_UNIQUE_CONSTRAINT_VIOLATED.code;

export type CollectionStorageConfig = {
  collection?: string | ArangoCollection<Session>;
  autoUpdate?: boolean;
  pruneExpired?: boolean;
  ttl?: number;
};

export type Session = {
  _key?: string;
  uid: string | null;
  created: number;
  expires?: number;
  data: Record<string, unknown> | null;
};

export default async function collectionStorage(
  cfg: CollectionStorageConfig | string | ArangoCollection<Session> = {}
): Promise<SessionStorage<Session>> {
  if (typeof cfg === "string" || cfg instanceof ArangoCollection) {
    cfg = { collection: cfg };
  }
  const autoUpdate = cfg.autoUpdate !== false;
  const pruneExpired = cfg.pruneExpired === true;
  const ttl = (cfg.ttl ?? 60 * 60) * 1000;
  const collection =
    typeof cfg.collection === "string"
      ? await db._collection(cfg.collection)
      : cfg.collection;
  assert(collection, "Must pass a collection to store sessions");
  return {
    async prune(): Promise<string[]> {
      const cursor = await db._query(aql`
        FOR session IN ${collection}
        FILTER session.expires < DATE_NOW()
        REMOVE session IN ${collection}
        RETURN OLD._key
      `);
      return await cursor.toArray();
    },
    async fromClient(sid: string) {
      try {
        const now = Date.now();
        const session = await collection.document(sid);
        if (session.expires < now) {
          if (pruneExpired) {
            await collection.remove(session);
          }
          return null;
        }
        if (autoUpdate) {
          await collection.update(sid, { expires: now + ttl });
        }
        return {
          _key: session._key,
          uid: session.uid,
          created: session.created,
          data: session.data,
        };
      } catch (e: any) {
        if (e.isArangoError && e.errorNum === NOT_FOUND) {
          return null;
        }
        throw e;
      }
    },
    async forClient(session: Session) {
      return (session && session._key) || null;
    },
    async save(session: Session) {
      if (!session) {
        return null;
      }
      const payload = {
        uid: session.uid,
        created: session.created,
        expires: Date.now() + ttl,
        data: session.data,
      } as Session;
      if (!session._key) {
        // generate a new key
        while (true) {
          payload._key = crypto.sha256(crypto.rand() + "-frontend");
          try {
            // test if key is already present in collection
            const meta = await collection.save(payload);
            session._key = meta._key;
            break;
          } catch (e: any) {
            if (!e.isArangoError || e.errorNum !== UNIQUE_CONSTRAINT) {
              throw e;
            }
          }
        }
      } else {
        await collection.replace(session._key, payload);
      }
      return session;
    },
    async clear(session: Session) {
      if (!session || !session._key) {
        return false;
      }
      const sid = session._key;
      try {
        await collection.remove(sid);
      } catch (e: any) {
        if (e.isArangoError && e.errorNum === NOT_FOUND) {
          return false;
        }
        throw e;
      }
      return true;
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
