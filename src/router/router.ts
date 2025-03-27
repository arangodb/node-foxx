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

import { ALL_METHODS, type HttpMethod } from "@arangodb/arangodb/actions";
import check, {
  type Model,
  type Mountable,
  validateMountable,
} from "../check-args.js";
import { type Middleware, type RouteHandler } from "../router.js";
import { repeat } from "../util.js";
import MiddlewareInstance from "./middleware.js";
import Route from "./route.js";
import SwaggerContext from "./swagger-context.js";
import tokenize, { PathToken } from "./tokenize.js";
import type Tree from "./tree.js";

export type ChildRouter = {
  name?: string;
  path: string;
  router: Router;
  tree?: Tree;
  _pathParams: Map<string, Model>;
  _pathParamNames: string[];
  _pathTokens: PathToken[];
};

export default class Router extends SwaggerContext {
  get isArangoRouter(): true {
    return true;
  }

  _routes: (ChildRouter | Route)[];
  _middleware: MiddlewareInstance[];
  _namedRoutes: Map<string, ChildRouter | Route>;

  constructor() {
    super();
    this._routes = [];
    this._middleware = [];
    this._namedRoutes = new Map();
  }

  toString() {
    return "[Router]";
  }

  use(path: string, fn: Middleware, name: string): MiddlewareInstance;
  use(path: string, fn: Middleware): MiddlewareInstance;
  use(fn: Middleware, name: string): MiddlewareInstance;
  use(fn: Middleware): MiddlewareInstance;
  use(path: string, fn: Mountable, name: string): Mountable;
  use(path: string, fn: Mountable): Mountable;
  use(fn: Mountable, name: string): Mountable;
  use(fn: Mountable): Mountable;
  use(...args: unknown[]): Mountable | MiddlewareInstance {
    const argv = check(
      "router.use",
      args,
      [
        ["path", "string"],
        ["fn", validateMountable],
        ["name", "string"],
      ],
      [
        ["path", "string"],
        ["fn", validateMountable],
      ],
      [
        ["fn", validateMountable],
        ["name", "string"],
      ],
      [["fn", validateMountable]]
    );
    let path = argv.path as string | undefined;
    let name = argv.name as string | undefined;
    let fn = argv.fn as Mountable;
    if (fn instanceof Router) {
      if (!path) {
        path = "/*";
      } else {
        if (!path.endsWith("*")) {
          if (!path.endsWith("/")) {
            path += "/";
          }
          path += "*";
        }
        if (!path.startsWith("/")) {
          path = "/" + path;
        }
      }
      const child: ChildRouter = {
        name,
        path,
        _pathParams: new Map(),
        _pathParamNames: [],
        router: fn,
        _pathTokens: [],
      };
      child._pathTokens = tokenize(path, child);
      this._routes.push(child);
      if (name) {
        this._namedRoutes.set(name, child);
      }
      return fn;
    }
    const middleware = new MiddlewareInstance(path, fn);
    this._middleware.push(middleware);
    return middleware;
  }

  private _addRoute(method: HttpMethod | "all", ...args: unknown[]): Route {
    const argv = check(
      `router.${method.toLowerCase()}`,
      args,
      [
        ["path", "string"],
        ...(repeat(Math.max(1, args.length - 2), [
          "handler",
          "function",
        ]) as any),
        ["name", "string"],
      ],
      [
        ["path", "string"],
        ...(repeat(Math.max(1, args.length - 1), [
          "handler",
          "function",
        ]) as any),
      ],
      [
        ...(repeat(Math.max(1, args.length - 1), [
          "handler",
          "function",
        ]) as any),
        ["name", "string"],
      ],
      repeat(Math.max(1, args.length), ["handler", "function"])
    );
    const path = argv.path;
    const handler = argv.handler;
    const name = argv.name;
    const methods = method === "all" ? ALL_METHODS : [method];
    const route = new Route(methods, path, handler, name);
    this._routes.push(route);
    if (route.name) {
      this._namedRoutes.set(route.name, route);
    }
    return route;
  }

  all(path: string, handler: RouteHandler, name?: string): Route;
  all(path: string, handler: RouteHandler): Route;
  all(handler: RouteHandler, name?: string): Route;
  all(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  all(path: string, middleware: Middleware, handler: RouteHandler): Route;
  all(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  all(...args: (string | Middleware | RouteHandler)[]): Route;
  all(...args: unknown[]): Route {
    return this._addRoute("all", ...args);
  }

  delete(path: string, handler: RouteHandler, name?: string): Route;
  delete(path: string, handler: RouteHandler): Route;
  delete(handler: RouteHandler, name?: string): Route;
  delete(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  delete(path: string, middleware: Middleware, handler: RouteHandler): Route;
  delete(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  delete(...args: (string | Middleware | RouteHandler)[]): Route;
  delete(...args: unknown[]): Route {
    return this._addRoute("DELETE", ...args);
  }

  get(path: string, handler: RouteHandler, name?: string): Route;
  get(path: string, handler: RouteHandler): Route;
  get(handler: RouteHandler, name?: string): Route;
  get(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  get(path: string, middleware: Middleware, handler: RouteHandler): Route;
  get(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  get(...args: (string | Middleware | RouteHandler)[]): Route;
  get(...args: unknown[]): Route {
    return this._addRoute("GET", ...args);
  }

  head(path: string, handler: RouteHandler, name?: string): Route;
  head(path: string, handler: RouteHandler): Route;
  head(handler: RouteHandler, name?: string): Route;
  head(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  head(path: string, middleware: Middleware, handler: RouteHandler): Route;
  head(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  head(...args: (string | Middleware | RouteHandler)[]): Route;
  head(...args: unknown[]): Route {
    return this._addRoute("HEAD", ...args);
  }

  options(path: string, handler: RouteHandler, name?: string): Route;
  options(path: string, handler: RouteHandler): Route;
  options(handler: RouteHandler, name?: string): Route;
  options(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  options(path: string, middleware: Middleware, handler: RouteHandler): Route;
  options(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  options(...args: (string | Middleware | RouteHandler)[]): Route;
  options(...args: unknown[]): Route {
    return this._addRoute("OPTIONS", ...args);
  }

  patch(path: string, handler: RouteHandler, name?: string): Route;
  patch(path: string, handler: RouteHandler): Route;
  patch(handler: RouteHandler, name?: string): Route;
  patch(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  patch(path: string, middleware: Middleware, handler: RouteHandler): Route;
  patch(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  patch(...args: (string | Middleware | RouteHandler)[]): Route;
  patch(...args: unknown[]): Route {
    return this._addRoute("PATCH", ...args);
  }

  post(path: string, handler: RouteHandler, name?: string): Route;
  post(path: string, handler: RouteHandler): Route;
  post(handler: RouteHandler, name?: string): Route;
  post(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  post(path: string, middleware: Middleware, handler: RouteHandler): Route;
  post(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  post(...args: (string | Middleware | RouteHandler)[]): Route;
  post(...args: unknown[]): Route {
    return this._addRoute("POST", ...args);
  }

  put(path: string, handler: RouteHandler, name?: string): Route;
  put(path: string, handler: RouteHandler): Route;
  put(handler: RouteHandler, name?: string): Route;
  put(
    path: string,
    middleware: Middleware,
    handler: RouteHandler,
    name?: string
  ): Route;
  put(path: string, middleware: Middleware, handler: RouteHandler): Route;
  put(middleware: Middleware, handler: RouteHandler, name?: string): Route;
  put(...args: (string | Middleware | RouteHandler)[]): Route;
  put(...args: unknown[]): Route {
    return this._addRoute("PUT", ...args);
  }
}
