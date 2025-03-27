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

import { ArangoError, errors } from "@arangodb/arangodb";
import httperr from "http-errors";
import fs from "node:fs/promises";
import { join as joinPath, normalize as normalizePath } from "node:path";
import { getSwaggerDocs } from "./locals.js";
import { type RouteHandler } from "./router.js";
import type SyntheticRequest from "./router/request.js";
import type SyntheticResponse from "./router/response.js";

declare const SWAGGER_ROOT: string; // TODO in DE-916

export type BeforeResult = {
  mount?: string;
  indexFile?: string;
  swaggerRoot?: string;
};

export type BeforeFunction = (
  req: SyntheticRequest,
  res: SyntheticResponse
) => Promise<false | BeforeResult>;

export type SwaggerRouterOptions = {
  mount?: string;
  indexFile?: string;
  swaggerRoot?: string;
  before?: BeforeFunction;
};

export type SwaggerDocs = {
  swagger: "2.0";
  basePath: string;
  paths: Record<string, Record<string, unknown>>;
  securitySchemes?: Record<string, Record<string, unknown>>;
  info: {
    title?: string;
    description?: string;
    version?: string;
    license: {
      name?: string;
    };
  };
};

export default function createSwaggerRouteHandler(
  foxxMount: string,
  opts: SwaggerRouterOptions | BeforeFunction | string = {}
): RouteHandler {
  if (!opts) {
    opts = {};
  } else if (typeof opts === "function") {
    opts = { before: opts as BeforeFunction };
  } else if (typeof opts === "string") {
    opts = { swaggerRoot: opts };
  }

  return async (req: SyntheticRequest, res: SyntheticResponse) => {
    let mount = opts.mount ?? foxxMount;
    let indexFile = opts.indexFile ?? "index.html";
    let swaggerRoot = opts.swaggerRoot ?? SWAGGER_ROOT;

    if (typeof opts.before === "function") {
      const result = await opts.before(req, res);

      if (result === false) {
        return;
      }
      if (result.indexFile) {
        indexFile = result.indexFile;
      }
      if (result.mount) {
        mount = result.mount;
      }
      if (result.swaggerRoot) {
        swaggerRoot = result.swaggerRoot;
      }
    }
    let path = req.suffix;
    if (!path) {
      res.redirect(req.makeAbsolute(req.path + "/index.html", req.queryParams));
      return;
    }
    if (path === "swagger.json") {
      try {
        res.json(await getSwaggerDocs(mount));
      } catch (e: any) {
        if (
          e instanceof ArangoError &&
          e.errorNum === errors.ERROR_SERVICE_NOT_FOUND.code
        ) {
          res.throw(404);
        }
        throw e;
      }
      return;
    }
    if (path === "index.html") {
      path = indexFile;
    }
    path = normalizePath("/" + path);
    const filePath = joinPath(swaggerRoot, path);
    try {
      await fs.access(filePath, fs.constants.R_OK);
      const stats = await fs.stat(filePath);
      if (stats.isFile()) {
        res.sendFile(filePath);
        return;
      }
    } catch (e: any) {
      if (e.code !== "ENOENT") {
        throw e;
      }
    }
    throw new httperr.NotFound(`unknown path "${req._raw.url}"`);
  };
}
