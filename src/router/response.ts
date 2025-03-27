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

import { type ArangoError } from "@arangodb/arangodb";
import * as crypto from "@arangodb/arangodb/crypto";
import contentDisposition from "content-disposition";
import httperr from "http-errors";
import mimeTypes from "mime-types";
import fs from "node:fs/promises";
import statuses from "statuses";
import typeIs from "type-is";
import vary from "vary";
import { type Model } from "../check-args.js";
import type FoxxContext from "../context.js";
import { type RawResponse } from "../routing.js";
import { TypeHandler } from "../types.js";

const MIME_BINARY = "application/octet-stream";
const MIME_JSON = "application/json; charset=utf-8";

export type CookieOptions = {
  ttl?: number;
  path?: string;
  domain?: string;
  algorithm?: string;
  secret?: string;
  secure?: boolean;
  httpOnly?: boolean;
};

export default class SyntheticResponse {
  _raw: RawResponse;
  _responses: Map<
    number,
    { model: Model; contentTypes: string[] | null; description?: string }
  >;
  context: FoxxContext;

  constructor(rawRes: RawResponse, context: FoxxContext) {
    this._raw = rawRes;
    this._responses = new Map();
    this.context = context;
  }

  toString() {
    return "[OutgoingResponse]";
  }

  // Node compat

  get headers() {
    if (!this._raw.headers) {
      this._raw.headers = {};
    }
    return this._raw.headers;
  }

  set headers(headers) {
    this._raw.headers = headers;
    if (!headers) {
      return;
    }
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === "content-type") {
        this._raw.contentType = headers[name];
      }
    }
  }

  get statusCode(): number {
    return this._raw.responseCode;
  }

  set statusCode(value: string | number) {
    if (typeof value === "string") {
      value = statuses(value) as number;
    }
    this._raw.responseCode = value;
  }

  get body() {
    return this._raw.body;
  }

  set body(data: unknown) {
    if (!data) data = null;
    if (data === null || data instanceof Buffer) {
      this._raw.body = data;
      return;
    }
    let body: string;
    if (typeof data === "string") {
      body = data;
    } else if (typeof data === "object") {
      if (this.context.isDevelopment) {
        body = JSON.stringify(data, null, 2);
      } else {
        body = JSON.stringify(data);
      }
    } else {
      body = String(data);
    }
    this._raw.body = Buffer.from(body);
  }

  transformations(which: string) {
    if (!this._raw.hasOwnProperty("transformations")) {
      this._raw.transformations = [];
    }
    this._raw.transformations.push(which);
  }

  getHeader(name: string) {
    name = name.toLowerCase();
    if (name === "content-type") {
      return this._raw.contentType;
    }
    return this.headers[name];
  }

  removeHeader(name: string) {
    name = name.toLowerCase();
    if (name === "content-type") {
      delete this._raw.contentType;
    }
    delete this.headers[name];
    return this;
  }

  setHeader(name: string, value: string): this {
    if (!name) {
      return this;
    }
    name = name.toLowerCase();
    if (name === "content-type") {
      this._raw.contentType = value;
    } else {
      this.headers[name] = value;
    }
    return this;
  }

  write(data: unknown): this {
    if (data === null || data === undefined) {
      return this;
    }
    let body: Buffer;
    if (data instanceof Buffer) {
      body = data;
    } else if (typeof data === "object") {
      if (this.context.isDevelopment) {
        body = Buffer.from(JSON.stringify(data, null, 2));
      } else {
        body = Buffer.from(JSON.stringify(data));
      }
    } else {
      body = Buffer.from(String(data));
    }
    this._raw.body = this._raw.body
      ? Buffer.concat([this._raw.body, body])
      : body;
    return this;
  }

  // Express compat

  attachment(filename: string): this {
    this.headers["content-disposition"] = contentDisposition(filename);
    if (filename && !this._raw.contentType) {
      this._raw.contentType = mimeTypes.lookup(filename) || MIME_BINARY;
    }
    return this;
  }

  download(path: string, filename: string): this {
    this.attachment(filename || path);
    this.sendFile(path);
    return this;
  }

  json(value: unknown, pretty: boolean = false): this {
    if (!this._raw.contentType) {
      this._raw.contentType = MIME_JSON;
    }
    if (pretty || this.context.isDevelopment) {
      this._raw.body = Buffer.from(JSON.stringify(value, null, 2));
    } else {
      this._raw.body = Buffer.from(JSON.stringify(value));
    }
    return this;
  }

  redirect(path: string): this;
  redirect(status?: number, path?: string): this;
  redirect(status: number | string, path: string): this;
  redirect(status?: number | string, path?: string): this {
    if (!path) {
      path = status as string;
      status = undefined;
    }
    if (status === "permanent") {
      status = 301;
    }
    if (status || !this.statusCode) {
      this.statusCode = status || 302;
    }
    this.setHeader("location", path);
    return this;
  }

  async sendFile(
    filename: string,
    opts: { lastModified?: boolean } | boolean = {}
  ): Promise<this> {
    if (typeof opts === "boolean") {
      opts = { lastModified: opts };
    }
    this._raw.body = await fs.readFile(filename);
    if (
      opts.lastModified ||
      (opts.lastModified !== false && !this.headers["last-modified"])
    ) {
      const stats = await fs.stat(filename);
      const lastModified = new Date(stats.mtime.getTime());
      this.headers["last-modified"] = lastModified.toUTCString();
    }
    if (!this._raw.contentType) {
      this._raw.contentType = mimeTypes.lookup(filename) || MIME_BINARY;
    }
    return this;
  }

  sendStatus(status: number | string): this {
    if (typeof status === "string") {
      status = statuses(status) as number;
    }
    const message = String(
      statuses[String(status) as keyof typeof statuses] || status
    );
    this.statusCode = status;
    this.body = message;
    return this;
  }

  set(name: string, value: string): this;
  set(values: Record<string, string>): this;
  set(nameOrHeaders: string | Record<string, string>, value?: string): this {
    if (nameOrHeaders && typeof nameOrHeaders === "object") {
      for (const [k, v] of Object.entries(nameOrHeaders)) {
        this.set(k, v);
      }
    } else if (!value) {
      this.removeHeader(nameOrHeaders);
    } else {
      this.setHeader(nameOrHeaders, String(value));
    }
    return this;
  }

  status(status: number | string): this {
    if (typeof status === "string") {
      status = statuses(status);
    }
    this.statusCode = status;
    return this;
  }

  vary(...values: (string | string[])[]): this {
    let header = this.getHeader("vary") || "";
    values = values.flat();
    for (const value of values) {
      header = vary.append(header, value);
    }
    this.setHeader("vary", header);
    return this;
  }

  // idiosyncratic

  cookie(
    name: string,
    value: string,
    opts: CookieOptions | string | number = {}
  ): this {
    if (typeof opts === "string") {
      opts = { secret: opts };
    } else if (typeof opts === "number") {
      opts = { ttl: opts };
    }
    const ttl =
      typeof opts.ttl === "number" && opts.ttl !== Infinity
        ? opts.ttl
        : undefined;

    if (this._raw.cookies === undefined || this._raw.cookies === null) {
      this._raw.cookies = [];
    }

    this._raw.cookies.push({
      name,
      value,
      lifeTime: ttl,
      path: opts.path,
      domain: opts.domain,
      secure: opts.secure,
      httpOnly: opts.httpOnly,
    });

    if (opts.secret) {
      const signature = crypto.hmac(opts.secret, value, opts.algorithm);
      this._raw.cookies.push({
        name: `${name}.sig`,
        value: signature,
        lifeTime: ttl,
        path: opts.path,
        domain: opts.domain,
        secure: opts.secure,
        httpOnly: opts.httpOnly,
      });
    }
    return this;
  }

  throw(
    status: number | string,
    reason: Error | string,
    options?: Record<string, unknown>
  ): never;
  throw(status: number | string, options?: Record<string, unknown>): never;
  throw(
    status: number | string,
    reason?: unknown,
    options: Record<string, unknown> = {}
  ): never {
    if (typeof status !== "number") {
      status = statuses(status);
    }
    if (reason) {
      if (reason instanceof Error) {
        const err = reason;
        reason = err.message;
        options = {
          cause: err,
          errorNum: (err as ArangoError).errorNum,
          ...options,
        };
      } else if (typeof reason === "object") {
        options = reason as Record<string, unknown>;
        reason = undefined;
      } else if (typeof reason !== "string") {
        reason = String(reason);
      }
    }
    const createError = httperr[status as keyof typeof httperr];
    throw Object.assign(
      createError(reason as string),
      { statusCode: status, status },
      options
    );
  }

  send(body: unknown, type: string = "auto"): this {
    let contentType;
    const status = this.statusCode || 200;
    const response = this._responses.get(status);

    if (response) {
      if (response.model && response.model.forClient) {
        body = response.model.forClient(body);
      }
      if (type === "auto" && response.contentTypes) {
        type = response.contentTypes[0];
        contentType = type;
      }
    }

    if (type === "auto") {
      if (body instanceof Buffer) {
        type = MIME_BINARY;
      } else if (body && typeof body === "object") {
        type = "json";
      } else {
        type = "html";
      }
    }

    type = mimeTypes.lookup(type) || type;

    let handler: TypeHandler | undefined;
    for (const [key, value] of this.context.service.types.entries()) {
      let match: string | boolean;
      if (key instanceof RegExp) {
        match = key.test(type);
      } else if (typeof key === "function") {
        match = key(type);
      } else {
        match = typeIs.is(key, type);
      }
      if (match && value.forClient) {
        contentType = type;
        handler = value;
        break;
      }
    }

    if (handler) {
      const result = handler.forClient!(body, this, contentType);
      if (typeof result === "string" || Buffer.isBuffer(result)) {
        body = result;
      } else {
        contentType = result.headers["content-type"] || contentType;
        this.set(result.headers);
        body = result.data;
      }
    }

    if (body === "" || body === undefined) {
      body = null;
    }
    if (body === null || body instanceof Buffer) {
      this._raw.body = body;
    } else {
      this._raw.body = Buffer.from(String(body));
    }
    if (contentType) {
      this._raw.contentType = contentType;
    }

    return this;
  }

  type(type?: string) {
    if (type) {
      this._raw.contentType = mimeTypes.lookup(type) || type;
    }
    return this._raw.contentType;
  }
}
