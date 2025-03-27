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
  ArangoError,
  createArangoError,
  ErrorDescription,
  errors,
  normalizeRelativePath,
} from "@arangodb/arangodb";
import * as actions from "@arangodb/arangodb/actions";
import accepts from "accepts";
import {
  type MultiServiceDependency,
  type ServiceConfiguration,
  type SingleServiceDependency,
} from "arangojs/services";
import dd from "dedent";
import httperr from "http-errors";
import fs from "node:fs/promises";
import path, { join as joinPath } from "node:path";
import { topic } from "./console.js";
import FoxxContext from "./context.js";
import {
  configTypes,
  type ConfigurationDefinition,
  type DependencyDefinition,
  type Manifest,
} from "./manifest.js";
import Router from "./router/router.js";
import Tree from "./router/tree.js";
import { errorToHtml, type RawRequest, type RawResponse } from "./routing.js";
import { type SwaggerDocs } from "./swagger.js";
import defaultTypes, { type TypeHandler } from "./types.js";
import { getReadableName } from "./util.js";

export {
  MultiServiceDependency,
  ServiceConfiguration,
  SingleServiceDependency,
};

async function checkFileExists(servicePath: string, filename: string) {
  const filepath = path.resolve(servicePath, filename);
  if (!(await fs.stat(filepath)).isFile()) {
    throw createArangoError("ERROR_MODULE_NOT_FOUND", {
      message: dd`
        ${errors.ERROR_MODULE_NOT_FOUND.message}
        File: ${filepath}
      `,
    });
  }
}

export type ServiceDefinition = {
  mount: string;
  basePath: string;
  options?: {
    esm?: boolean;
    configuration?: Record<string, any>;
    dependencies?: Record<string, string | string[]>;
  };
};

export default class FoxxService {
  _isESM: boolean;
  _configuration: Record<string, any>;
  _dependencies: Record<string, string | string[]>;
  basePath: string;
  configuration: Record<string, unknown>;
  dependencies: Record<string, unknown>;
  docs?: SwaggerDocs;
  exports?: unknown;
  error?: ArangoError;
  isDevelopment = false;
  legacy = false;
  loaded = false;
  manifest: Manifest;
  mount: string;
  requireCache: unknown;
  router: Router;
  thumbnail = null;
  tree?: Tree;
  types: Map<
    | RegExp
    | string
    | ((value: string, parameters?: Record<string, any>) => boolean),
    TypeHandler
  >;
  context: FoxxContext;

  static async validateServiceFiles(basePath: string, manifest: Manifest) {
    if (manifest.main) {
      await checkFileExists(basePath, manifest.main);
    }
    if (manifest.scripts) {
      for (const name of Object.keys(manifest.scripts)) {
        const scriptFilename = manifest.scripts[name];
        await checkFileExists(basePath, scriptFilename);
      }
    }
  }

  constructor(definition: ServiceDefinition, manifest: Manifest) {
    this.mount = definition.mount;
    this.basePath = definition.basePath;
    this.manifest = manifest;

    const options = definition.options ?? {};
    this._isESM = options.esm ?? false;
    this._configuration = options.configuration ?? {};
    this._dependencies = options.dependencies ?? {};

    this.configuration = createConfiguration(this.manifest.configuration);
    this.dependencies = createDependencies(
      this.manifest.dependencies,
      this._dependencies
    );

    const warnings = this.applyConfiguration(this._configuration, false);
    if (warnings) {
      console.warn(
        `Stored configuration for service "${this.mount}" has errors:\n  ${Object.keys(
          warnings
        )
          .map((key) => `${key} ${warnings[key]}`)
          .join(
            "\n  "
          )}\nValues for unknown options will be discarded if you save the configuration in production mode.`
      );
    }

    this.context = new FoxxContext(this);
    this.router = new Router();
    this.types = new Map(defaultTypes);
  }

  applyConfiguration(config: Record<string, unknown> = {}, replace = false) {
    if (!config) {
      config = {};
    }
    const definitions = this.manifest.configuration;
    const configNames = Object.keys(config);
    const knownNames = Object.keys(definitions);
    const omittedNames = knownNames.filter(
      (name) => !configNames.includes(name)
    );
    const names = replace ? configNames.concat(omittedNames) : configNames;
    const warnings = {} as Record<string, string>;

    for (const name of Object.keys(this._configuration)) {
      if (!knownNames.includes(name) && !configNames.includes(name)) {
        delete this._configuration[name];
      }
    }

    for (const name of names) {
      if (!knownNames.includes(name)) {
        warnings[name] = "is not allowed";
        continue;
      }
      const def = definitions[name];
      const rawValue = config[name];

      if (rawValue === undefined || rawValue === null || rawValue === "") {
        this._configuration[name] = undefined;
        this.configuration[name] = def.default;
        if (def.required !== false) {
          warnings[name] = "is required";
        }
        continue;
      }

      const validate = configTypes[def.type];
      let parsedValue = rawValue;
      let warning;

      try {
        parsedValue = validate(rawValue);
      } catch (e: any) {
        warning = e.message;
      }

      if (warning) {
        warnings[name] = warning;
      } else {
        this._configuration[name] = rawValue;
        this.configuration[name] = parsedValue;
      }
    }

    return Object.keys(warnings).length ? warnings : undefined;
  }

  applyDependencies(deps?: Record<string, unknown>, replace = false) {
    if (!deps) {
      deps = {};
    }
    const definitions = this.manifest.dependencies;
    const depsNames = Object.keys(deps);
    const knownNames = Object.keys(definitions);
    const omittedNames = knownNames.filter((name) => !depsNames.includes(name));
    const names = replace ? depsNames.concat(omittedNames) : depsNames;
    const warnings = {} as Record<string, string>;

    for (const name of names) {
      if (!knownNames.includes(name)) {
        warnings[name] = "is not allowed";
        continue;
      }
      const def = definitions[name];
      const value = deps[name];

      if (def.multiple) {
        this._dependencies[name] = [];
        const values = Array.isArray(value)
          ? value
          : value === undefined || value === null || value === ""
            ? []
            : [value];

        this._dependencies[name] = values.filter((value, i) => {
          if (typeof value !== "string") {
            warnings[name] = `at ${i} must be a string`;
            return false;
          }
          return true;
        });

        if (!values.length && def.required !== false) {
          warnings[name] = "is required";
        }
      } else {
        delete this._dependencies[name];

        if (value === undefined || value === null || value === "") {
          if (def.required !== false) {
            warnings[name] = "is required";
          }
          continue;
        }

        if (typeof value !== "string") {
          warnings[name] = "must be a string";
        } else {
          this._dependencies[name] = value;
        }
      }
    }

    return Object.keys(warnings).length ? warnings : undefined;
  }

  async load() {
    if (this.loaded) return;

    if (this.manifest.defaultDocument) {
      const destination = this.manifest.defaultDocument;
      this.router.all("/", async (req, res) => {
        let redirectPath = destination;
        if (!redirectPath.match(/^(\w+:)?\/\//)) {
          redirectPath = req.makeAbsolute(destination);
        }
        req.console.debug("Redirecting to default document", redirectPath);
        res.redirect(actions.HTTP_TEMPORARY_REDIRECT, redirectPath);
      });
    }

    if (this.manifest.files) {
      for (const [path, file] of Object.entries(this.manifest.files)) {
        const directory = normalizeRelativePath(file.path);
        this.router.get(
          `${normalizeRelativePath(path)}/*`,
          async (req, res) => {
            const relativePath = joinPath(
              directory,
              normalizeRelativePath(req.suffix)
            );
            try {
              await fs.access(
                this.context.fileName(relativePath),
                fs.constants.R_OK
              );
            } catch (e: any) {
              req.console.warn(
                `File not found "${req.url}": file "${relativePath}" does not exist in "${this.path}".`
              );
              res.throw(404, `cannot find file "${relativePath}"`);
            }
            res.sendFile(relativePath);
          }
        );
      }
    }

    if (this.needsConfiguration()) {
      this.error = createArangoError("ERROR_SERVICE_NEEDS_CONFIGURATION");
    } else if (this.manifest.main) {
      try {
        this.exports = await this.run(this.manifest.main);
      } catch (e) {
        if (e instanceof SyntaxError) {
          e = createArangoError("ERROR_MODULE_SYNTAX_ERROR", { cause: e });
        }
        this.error = createArangoError("ERROR_MODULE_FAILURE", {
          cause: e as Error,
        });
      }
    }

    let paths: Record<string, Record<string, unknown>> = {};
    let securitySchemes: Record<string, Record<string, unknown>> | undefined;

    if (!this.error) {
      this.tree = new Tree(this.context, this.router);
      try {
        ({ paths, securitySchemes } = this.tree.buildSwaggerPaths());
      } catch (e: any) {
        console.error(
          e,
          dd`
            Failed to build API documentation for "${this.mount}"!
            This is likely a bug in your Foxx service.
            Check the route methods you are using to document your API.
          `
        );
      }
    }

    this.docs = {
      swagger: "2.0",
      basePath: this.context.baseUrl,
      paths,
      securitySchemes,
      info: {
        title: this.manifest.name,
        description: this.manifest.description,
        version: this.manifest.version,
        license: {
          name: this.manifest.license,
        },
      },
    };

    this.loaded = true;
  }

  async dispatch(rawReq: RawRequest, rawRes: RawResponse): Promise<boolean> {
    const console = topic("routing", rawReq.id);
    if (!this.loaded) {
      await this.load();
    }

    let handled = true;
    let error: any = this.error;

    if (!error) {
      try {
        handled = await this.tree!.dispatch(rawReq, rawRes);
      } catch (e: any) {
        const logLevel = !e.statusCode
          ? "error" // Unhandled
          : e.statusCode >= 500
            ? "warn" // Internal
            : undefined;

        if (logLevel) {
          console[logLevel](
            `Service "${this.mount}" encountered error ${
              e.statusCode || 500
            } while handling ${rawReq.requestType} ${rawReq.url}`,
            e
          );
        }
        error = e;
      }
    }

    if (handled) {
      // Clean up response after service route handling
      if (error) {
        if (!error.statusCode) {
          const e = error;
          error = new httperr.InternalServerError();
          error.cause = e;
          if (e.errorNum) {
            error.statusCode = actions.arangoErrorToHttpCode(e.errorNum);
          }
        }

        const body = {
          error: true,
          errorNum: error.errorNum || error.statusCode,
          errorMessage: error.message,
          code: error.statusCode,
        } as ErrorDescription;

        if (error.statusCode === 405 && error.methods) {
          if (!rawRes.headers) {
            rawRes.headers = {};
          }
          rawRes.headers.allow = error.methods.join(", ");
        }
        if (error.extra) {
          Object.keys(error.extra).forEach(function (key) {
            body[key] = error.extra[key];
          });
        }

        rawRes.responseCode = error.statusCode || 500;
        if (
          error === this.error &&
          accepts(rawReq as any).type("json", "html") === "html"
        ) {
          rawRes.contentType = "text/html; charset=utf-8";
          rawRes.body = Buffer.from(errorToHtml(error));
        } else {
          rawRes.contentType = "application/json";
          rawRes.body = Buffer.from(JSON.stringify(body));
        }
      }

      if (!rawRes.responseCode) {
        rawRes.responseCode = 200;
      } else if (isNaN(rawRes.responseCode)) {
        console.warn(`Unexpected status code value: ${rawRes.responseCode}`);
        rawRes.responseCode = 500;
      } else {
        rawRes.responseCode = Number(rawRes.responseCode);
      }

      if (!rawRes.contentType) {
        rawRes.contentType = "application/json";
      } else {
        rawRes.contentType = String(rawRes.contentType);
      }

      // provide default CORS headers
      if (rawReq.headers.origin) {
        if (!rawRes.headers) {
          rawRes.headers = {};
        }
        if (!rawRes.headers["access-control-expose-headers"]) {
          rawRes.headers["access-control-expose-headers"] = Object.keys(
            rawRes.headers
          )
            .concat("server", "content-length")
            .sort()
            .join(", ");
        }
      }
    }

    return handled;
  }

  toString() {
    return `[FoxxService at "${this.mount}"]`;
  }

  toJSON() {
    return {
      id: this.mount,
      mount: this.mount,
      options: {
        development: false,
        configuration: this._configuration,
        dependencies: this._dependencies,
      },
    };
  }

  simpleJSON() {
    return {
      name: this.manifest.name,
      version: this.manifest.version,
      mount: this.mount,
    };
  }

  getConfiguration(simple?: false): Record<string, ServiceConfiguration>;
  getConfiguration(simple: true): Record<string, unknown>;
  getConfiguration(simple = false) {
    if (simple) {
      const config = {} as Record<string, unknown>;
      const definitions = this.manifest.configuration;
      const options = this.configuration;
      for (const name of Object.keys(definitions)) {
        const dfn = definitions[name];
        const value = options[name] === undefined ? dfn.default : options[name];
        config[name] = value;
      }
      return config;
    }
    const config = {} as Record<string, ServiceConfiguration>;
    const definitions = this.manifest.configuration;
    const options = this.configuration;
    for (const name of Object.keys(definitions)) {
      const dfn = definitions[name];
      const value = options[name] === undefined ? dfn.default : options[name];
      config[name] = {
        ...dfn,
        title: getReadableName(name),
        currentRaw: this._configuration[name],
        current: value,
      };
    }
    return config;
  }

  getDependencies(
    simple?: false
  ): Record<string, SingleServiceDependency | MultiServiceDependency>;
  getDependencies(simple: true): Record<string, unknown>;
  getDependencies(simple = false) {
    if (simple) {
      const deps = {} as Record<string, unknown>;
      const definitions = this.manifest.dependencies;
      const options = this._dependencies;
      for (const name of Object.keys(definitions)) {
        const value = options[name];
        deps[name] = value;
      }
      return deps;
    }
    const deps = {} as Record<
      string,
      SingleServiceDependency | MultiServiceDependency
    >;
    const definitions = this.manifest.dependencies;
    const options = this._dependencies;
    for (const name of Object.keys(definitions)) {
      const dfn = definitions[name];
      const value = options[name];
      deps[name] = {
        ...dfn,
        title: getReadableName(name),
        current: value as any,
      };
    }
    return deps;
  }

  needsConfiguration() {
    const config = this.getConfiguration();
    const deps = this.getDependencies();
    for (const cfg of Object.values(config)) {
      if (!cfg.required) continue;
      if (cfg.current === undefined) {
        return true;
      }
    }
    for (const dep of Object.values(deps)) {
      if (!dep.required) continue;
      if (!dep.current) return true;
      if (dep.multiple && !dep.current.length) {
        return true;
      }
    }
    return false;
  }

  async run(filename: string, /* TODO in DE-915 */ _argv?: any[]) {
    if (this.needsConfiguration()) {
      throw createArangoError("ERROR_SERVICE_NEEDS_CONFIGURATION");
    }
    const filePath = this.context.fileName(filename);
    if (this._isESM) {
      return await import(filePath);
    } else {
      return require(filePath);
    }
  }

  getScripts() {
    const names = {} as Record<string, string>;
    for (const name of Object.keys(this.manifest.scripts)) {
      names[name] = getReadableName(name);
    }
    return names;
  }

  // TODO in DE-915
  async executeScript(name: string, argv?: any) {
    // Only run setup/teardown scripts if they exist
    if (!this.manifest.scripts[name]) {
      if (name === "setup" || name === "teardown") {
        return undefined;
      }
      throw createArangoError("ERROR_SERVICE_UNKNOWN_SCRIPT", {
        message: dd`
          ${errors.ERROR_SERVICE_UNKNOWN_SCRIPT.message}
          Name: ${name}
        `,
      });
    }
    return this.run(
      this.manifest.scripts[name],
      argv ? (Array.isArray(argv) ? argv : [argv]) : []
    );
  }

  get isSystem() {
    return this.mount.charAt(1) === "_";
  }

  get path() {
    return this.basePath;
  }

  get collectionPrefix() {
    return this.mount.slice(1).replace(/[-.:/]/g, "_");
  }
}

function createConfiguration(
  definitions: Record<string, ConfigurationDefinition>
) {
  const config = {} as Record<string, any>;
  for (const name of Object.keys(definitions)) {
    const def = definitions[name];
    if (def.default !== undefined) {
      config[name] = def.default;
    }
  }
  return config;
}

function createDependencies(
  definitions: Record<string, DependencyDefinition>,
  options: Record<string, string | string[]>
) {
  const deps = {} as Record<string, any>;
  for (const name of Object.keys(definitions)) {
    const dfn = definitions[name];
    Object.defineProperty(deps, name, {
      enumerable: true,
      get() {
        const value = options[name];
        if (!dfn.multiple) {
          if (!value) return null;
          throw new Error("Not implemented"); // TODO in DE-890
        }
        const multi = Array(value?.length ?? 0) as any[];
        if (value) {
          for (let i = 0; i < value.length; i++) {
            const item = value[i];
            Object.defineProperty(multi, String(i), {
              enumerable: true,
              get: () => {
                if (!item) return null;
                throw new Error("Not implemented"); // TODO in DE-890
              },
            });
          }
        }
        return Object.seal(Object.freeze(multi));
      },
    });
  }
  return Object.seal(Object.freeze(deps));
}
