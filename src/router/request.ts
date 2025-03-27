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

import * as crypto from "@arangodb/arangodb/crypto";
import accepts from "accepts";
import { Netmask } from "netmask";
import { join as joinPath } from "node:path/posix";
import querystring from "node:querystring";
import { parse as parseUrl, type UrlWithStringQuery } from "node:url";
import parseRange from "range-parser";
import { is as typeIs } from "type-is";
import { type FoxxConsole, topic } from "../console.js";
import FoxxContext from "../context.js";
import { getTrustedProxies, type RawRequest } from "../routing.js";
import { type SessionStorage } from "../sessions/index.js";
let trustedProxyBlocks: Netmask[] | false;

function generateTrustedProxyBlocks() {
  const trustedProxies = getTrustedProxies();
  if (!Array.isArray(trustedProxies)) {
    return false;
  }
  const blocks: Netmask[] = [];
  for (const trustedProxy of trustedProxies) {
    try {
      blocks.push(new Netmask(trustedProxy));
    } catch (e: any) {
      console.warn(
        `Error parsing trusted proxy "${trustedProxy}":\n${e.stack}`
      );
    }
  }
  return blocks;
}

function shouldTrustProxy(address?: string) {
  if (trustedProxyBlocks === undefined) {
    trustedProxyBlocks = generateTrustedProxyBlocks();
  }
  if (!trustedProxyBlocks) {
    return true;
  }
  if (!address) {
    return false;
  }
  return trustedProxyBlocks.some((block) => block.contains(address));
}

export default class SyntheticRequest {
  public _url: UrlWithStringQuery;
  public _raw: RawRequest;
  public context: FoxxContext;
  public suffix: string;
  // public baseUrl: string;
  public path: string;
  public pathParams: Record<string, unknown>;
  public queryParams: Record<string, string | string[] | undefined>;
  public body: unknown;
  public rawBody: Buffer | null;
  public trustProxy: boolean;
  public protocol: string;
  public hostname: string;
  public port: number;
  public remoteAddress: string | null;
  public remotePort: number | null;
  public remoteAddresses: string[];
  public session?: any;
  public sessionStorage?: SessionStorage;
  public console: FoxxConsole;

  constructor(rawReq: RawRequest, context: FoxxContext) {
    this.console = topic("request", rawReq.id);
    this._url = parseUrl(rawReq.url);
    this._raw = rawReq;
    this.context = context;
    this.suffix = rawReq.suffix.join("/");
    // this.baseUrl = joinPath("/_db", encodeURIComponent(rawReq.database));
    this.path = this._url.pathname ?? "";
    this.pathParams = {};
    this.queryParams = querystring.parse(this._url.query ?? "");
    this.rawBody = rawReq.body;

    this.trustProxy =
      typeof context.trustProxy === "boolean"
        ? context.trustProxy
        : shouldTrustProxy(rawReq.client.address);

    const server = extractServer(rawReq, this.trustProxy);
    this.protocol = server.protocol;
    this.hostname = server.hostname;
    this.port = server.port;

    const client = extractClient(rawReq, this.trustProxy);
    this.remoteAddress = client.ip;
    this.remoteAddresses = client.ips;
    this.remotePort = client.port;
  }

  reverse(
    routeName: string,
    params?: Record<string, any>,
    suffix?: string
  ): string | null;
  reverse() {
    // Stub implementation - see Tree for real implementation
    return null;
  }

  toString() {
    return "[IncomingRequest]";
  }

  // Node compat

  get headers() {
    return this._raw.headers;
  }

  set headers(headers) {
    this._raw.headers = headers;
  }

  get method() {
    return this._raw.requestType;
  }

  // Express compat

  get originalUrl() {
    return (
      joinPath(
        // "/_db",
        // encodeURIComponent(this._raw.database),
        this._url.pathname ?? ""
      ) + (this._url.search || "")
    );
  }

  get secure() {
    return this.protocol === "https";
  }

  get url() {
    return this.path + (this._url.search || "");
  }

  get xhr() {
    const header = this.headers["x-requested-with"];
    return Boolean(header && header.toLowerCase() === "xmlhttprequest");
  }

  get _accepts() {
    const accept = accepts(this as any);
    Object.defineProperty(this, "_accepts", {
      value: accept,
      enumerable: true,
      configurable: true,
    });
    return accept;
  }

  accepts(mediaType: string | string[]): string | false;
  accepts(...mediaTypes: string[]): string | false;
  accepts(mediaType: string | string[], ...extraTypes: string[]) {
    const mediaTypes = Array.isArray(mediaType)
      ? mediaType
      : [mediaType, ...extraTypes];
    return this._accepts.types(...mediaTypes);
  }

  acceptsCharsets(charset: string | string[]): string | false;
  acceptsCharsets(...charsets: string[]): string | false;
  acceptsCharsets(charset: string | string[], ...extraCharsets: string[]) {
    const charsets = Array.isArray(charset)
      ? charset
      : [charset, ...extraCharsets];
    return this._accepts.charsets(...charsets);
  }

  acceptsEncodings(encoding: string | string[]): string | false;
  acceptsEncodings(...encodings: string[]): string | false;
  acceptsEncodings(encoding: string | string[], ...extraEncodings: string[]) {
    const encodings = Array.isArray(encoding)
      ? encoding
      : [encoding, ...extraEncodings];
    return this._accepts.encodings(...encodings);
  }

  acceptsLanguages(language: string | string[]): string | false;
  acceptsLanguages(...languages: string[]): string | false;
  acceptsLanguages(language: string | string[], ...extraLanguages: string[]) {
    const languages = Array.isArray(language)
      ? language
      : [language, ...extraLanguages];
    return this._accepts.languages(...languages);
  }

  range(size: number) {
    const range = this.headers.range;
    if (!range) {
      return undefined;
    }
    return parseRange(size || size === 0 ? size : Infinity, range);
  }

  get(name: string) {
    const lc = name.toLowerCase();
    if (lc === "referer" || lc === "referrer") {
      return this.headers.referer || this.headers.referrer;
    }
    return this.headers[lc];
  }

  header(name: string) {
    return this.get(name);
  }

  is(mediaType: string | string[]): string | false;
  is(...mediaTypes: string[]): string | false;
  is(mediaType: string | string[], ...extraTypes: string[]) {
    const actualType = this.headers["content-type"];
    if (!actualType) {
      return false;
    }
    const mediaTypes = Array.isArray(mediaType)
      ? mediaType
      : [mediaType, ...extraTypes];
    return typeIs(actualType, mediaTypes);
  }

  // idiosyncratic
  get authorized() {
    return this._raw.authorized;
  }

  get arangoUser() {
    if (this._raw.authorized) {
      return this._raw.user;
    } else {
      return null;
    }
  }

  get arangoVersion() {
    return this._raw.compatibility;
  }

  get auth() {
    const header = this.get("authorization") || "";
    let match = header.match(/^Bearer (.*)$/);
    if (match) {
      return { bearer: match[1] };
    }
    match = header.match(/^Basic (.*)$/);
    if (match) {
      let credentials = "";
      try {
        credentials = new Buffer(match[1], "base64").toString("utf-8");
      } catch (e: any) {}
      if (!credentials) return { basic: {} };
      const i = credentials.indexOf(":");
      if (i === -1) {
        return { basic: { username: credentials } };
      }
      return {
        basic: {
          username: credentials.slice(0, i),
          password: credentials.slice(i + 1),
        },
      };
    }
    return null;
  }

  get database() {
    return this._raw.database;
  }

  json() {
    if (!this.rawBody || !this.rawBody.length) {
      return undefined;
    }
    return JSON.parse(this.rawBody.toString("utf-8"));
  }

  param(name: string) {
    if (Object.hasOwn(this.pathParams, name)) {
      return this.pathParams[name];
    }
    return this.queryParams[name];
  }

  cookie(
    name: string,
    opts: { secret?: string; algorithm?: string } | string = {}
  ) {
    if (typeof opts === "string") {
      opts = { secret: opts };
    }
    const value = this._raw.cookies[name];
    if (value && opts.secret) {
      const signature = this._raw.cookies[`${name}.sig`];
      const valid = crypto.constantEquals(
        signature || "",
        crypto.hmac(opts.secret, value, opts.algorithm)
      );
      if (!valid) {
        return undefined;
      }
    }
    return value;
  }

  makeAbsolute(
    path: string,
    query?: string | Record<string, string | string[] | undefined>
  ) {
    const pathname = joinPath(
      // "/_db",
      // encodeURIComponent(this._raw.database),
      this.context.mount,
      path
    );
    let search = "";
    if (query) {
      if (typeof query === "string") {
        search = query.charAt(0) === "?" ? query : `?${query}`;
      } else {
        search = `?${querystring.stringify(query)}`;
      }
    }
    // if (this._raw.portType === "unix") {
    //   const rawSocketPath = this._raw.server.endpoint.slice("unix://".length);
    //   const socketPath = resolvePath(rawSocketPath);
    //   return `${this.protocol}://unix:${socketPath}:${pathname}${search}`;
    // }
    const port =
      (this.secure ? this.port !== 443 : this.port !== 80) && this.port;
    const host = port ? `${this.hostname}:${this.port}` : this.hostname;
    return `${this.protocol}://${host}${pathname}${search}`;
  }
}

function extractServer(rawReq: RawRequest, trustProxy = false) {
  let hostname: string = rawReq.server.address;
  let port: number = rawReq.server.port;
  const protocol: string =
    (trustProxy && rawReq.headers["x-forwarded-proto"]) || rawReq.protocol;
  const secure = protocol === "https";
  const hostHeader =
    (trustProxy && rawReq.headers["x-forwarded-host"]) || rawReq.headers.host;
  if (hostHeader) {
    const match = hostHeader.match(/^(.*):(\d+)$/) || [hostHeader, hostHeader];
    if (match) {
      hostname = match[1];
      port = match[2] ? Number(match[2]) : secure ? 443 : 80;
    }
  }
  return { protocol, hostname, port };
}

function extractClient(rawReq: RawRequest, trustProxy = false) {
  let ip: string | null = rawReq.client.address ?? null;
  let ips: string[] = ip ? [ip] : [];
  const port = Number(
    (trustProxy && rawReq.headers["x-forwarded-port"]) || rawReq.client.port
  );
  const forwardedFor = rawReq.headers["x-forwarded-for"];
  if (trustProxy && forwardedFor) {
    const tokens = forwardedFor.split(/\s*,\s*/g).filter(Boolean);
    if (tokens.length) {
      ips = tokens;
      ip = tokens[0];
    }
  }
  return { ips, ip, port: isNaN(port) ? null : port };
}
