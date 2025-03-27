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

import { createArangoError, errors, fromCode } from "@arangodb/arangodb";
import { type HttpMethod } from "@arangodb/arangodb/actions";
import { isArangoError } from "arangojs/errors";
import httperr from "http-errors";
import { dedent as dd, escapeHtml, getReadableName } from "./util.js";

export type RawRequest = {
  id: string;
  authorized: boolean;
  user?: string;
  body: Buffer | null;
  client: { address?: string; port?: number };
  compatibility: number;
  cookies: Record<string, string>;
  database: string;
  headers: Record<string, string>;
  portType: "unix" | "tcp/ip" | "unknown";
  protocol: "http" | "https";
  requestType: HttpMethod;
  server: { address: string; port: number };
  suffix: string[];
  rawSuffix: string[];
  url: string;
};

export type RawCookie = {
  name: string;
  value: string;
  lifeTime?: number;
  path?: string;
  domain?: string;
  secure?: boolean;
  httpOnly?: boolean;
};

export type RawResponse = {
  contentType?: string;
  body: Buffer | null;
  cookies: RawCookie[];
  headers: Record<string, string>;
  responseCode: number;
  transformations: string[];
};

export type RequestPart = {
  headers: Record<string, string>;
  data: Buffer;
};

export function errorToHtml(error: any) {
  let title, description, details;
  switch (error?.errorNum) {
    case errors.ERROR_SERVICE_NEEDS_CONFIGURATION.code:
      title = "Service needs to be configured";
      description =
        "This service requires configuration and has either not yet been fully configured or is missing some of its dependencies.";
      break;
    case errors.ERROR_MODULE_FAILURE.code:
      title = "Failed to mount service";
      description =
        "An error occured while mounting the service. Please check the log for errors.";
      break;
    case errors.ERROR_HTTP_NOT_FOUND.code:
      title = "Not Found";
      description = "The requested resource was not found.";
      details = String(error);
      break;
    default:
      if (httperr.isHttpError(error) && error.statusCode === 404) {
        title = "Not Found";
        description = "The requested resource was not found.";
      } else {
        if (error) details = String(error);
        description =
          "An error occured while handling the request. Please check the log for errors.";
        if (isArangoError(error)) {
          title = fromCode(error.errorNum)
            .replace(/^ERROR_/, "")
            .split("_")
            .map(
              (word) =>
                word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
            )
            .join(" ");
        } else {
          title =
            (error?.name && getReadableName(error.name)) ||
            "Service Unavailable";
        }
      }
      break;
  }
  return dd`
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>${escapeHtml(title)}</title>
        <style>
          body {
            box-sizing: border-box;
            margin: 0 auto;
            padding: 0 2em;
            max-width: 1200px;
            font-family: sans-serif;
            font-size: 14pt;
            font-weight: 200;
            line-height: 1.5;
            background-color: #eff0f3;
            color: #333;
          }
          @media (prefers-color-scheme: dark) {
            body {
              background-color: #222;
              color: #eee;
            }
          }
          h1 {
            font-size: 31.5px;
          }
          h2 {
            font-size: 24.5px;
          }
          h1, h2, p, pre {
            margin: 1em 0;
          }
          * + h1, * + h2 {
            margin-top: 2em;
          }
        </style>
      </head>
      <body>
        <h1>${escapeHtml(title)}</h1>
        <p>${escapeHtml(description)}</p>
        ${details ? `<pre>${escapeHtml(details)}</pre>` : ""}
      </body>
    </html>
  `;
}

export async function requestParts(_req: RawRequest): Promise<RequestPart[]> {
  throw createArangoError("ERROR_NOT_IMPLEMENTED"); // TODO in DE-891
}

export function getTrustedProxies(): string[] {
  throw createArangoError("ERROR_NOT_IMPLEMENTED"); // TODO in DE-892
}
