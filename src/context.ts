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

import { db } from "@arangodb/arangodb";
import _ from "lodash";
import mimeTypes from "mime-types";
import assert from "node:assert";
import fs from "node:fs/promises";
import path from "node:path";
import { type Mountable } from "./check-args.js";
import createRouter from "./router.js";
import type FoxxService from "./service.js";
import createSwaggerRouteHandler from "./swagger.js";
import { type TypeHandler } from "./types.js";

export default class FoxxContext {
  service: FoxxService;
  argv: any[];
  trustProxy = false;

  constructor(service: FoxxService) {
    this.service = service;
    this.argv = [];
  }

  apiDocumentation(opts: Record<string, any>) {
    return createSwaggerRouteHandler(this.mount, opts);
  }

  createDocumentationRouter(opts: Record<string, any>) {
    const router = createRouter();
    router.get("/*", createSwaggerRouteHandler(this.mount, opts));
    return router;
  }

  use(path: string, router: Mountable, name: string) {
    return this.service.router.use(path, router, name);
  }

  reverse(routeName: string, params: Record<string, unknown>, suffix: string) {
    return this.service.tree!.reverse(
      this.service.router._routes,
      routeName,
      params,
      suffix
    );
  }

  registerType(
    type: RegExp | string | ((value: string) => boolean),
    def: TypeHandler
  ) {
    assert(
      type instanceof RegExp ||
        typeof type === "string" ||
        typeof type === "function",
      "Type name must be a string, function or RegExp"
    );

    if (typeof type === "string") {
      type = mimeTypes.lookup(type) || type;
    }

    assert(
      typeof def === "object",
      "Type handler definition must be an object"
    );

    def = _.clone(def);

    if (!def.fromClient && typeof (def as any).toClient === "function") {
      console.warn(
        `Found unexpected "toClient" method on type handler for "${type}".` +
          ' Did you mean "forClient"?'
      );
    }

    assert(
      !def.forClient || typeof def.forClient === "function",
      `Type forClient handler must be a function, not ${typeof def.forClient}`
    );

    assert(
      !def.fromClient || typeof def.fromClient === "function",
      `Type fromClient handler must be a function, not ${typeof def.fromClient}`
    );

    this.service.types.set(type, def);
  }

  fileName(filename: string) {
    return path.join(this.basePath, filename);
  }

  async file(filename: string, encoding: BufferEncoding) {
    return fs.readFile(this.fileName(filename), { encoding });
  }

  collectionName(name: string) {
    const fqn =
      this.collectionPrefix +
      name
        .replace(/[^a-z0-9]/gi, "_")
        .replace(/(^_+|_+$)/g, "")
        .slice(0, 64);
    assert(fqn.length > 0, `Cannot derive collection name from "${name}"`);
    return fqn;
  }

  async collection(name: string) {
    return db._collection(this.collectionName(name));
  }

  get basePath() {
    return this.service.basePath;
  }

  get baseUrl(): string {
    return this.service.mount;
  }

  get collectionPrefix() {
    return this.service.collectionPrefix;
  }

  get mount() {
    return this.service.mount;
  }

  get manifest() {
    return this.service.manifest;
  }

  get isDevelopment() {
    return this.service.isDevelopment;
  }

  get isProduction() {
    return !this.isDevelopment;
  }

  get configuration() {
    return this.service.configuration;
  }

  get dependencies() {
    return this.service.dependencies;
  }

  toJSON() {
    return {
      argv: this.argv,
      basePath: this.basePath,
      baseUrl: this.baseUrl,
      collectionPrefix: this.collectionPrefix,
      configuration: this.configuration,
      dependencies: this.dependencies,
      isDevelopment: this.isDevelopment,
      isProduction: this.isProduction,
      manifest: this.manifest,
      mount: this.mount,
    };
  }
}
