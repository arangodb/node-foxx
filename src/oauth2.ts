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

import request from "@arangodb/arangodb/request";
import assert from "node:assert";
import { parse as parseQuery } from "node:querystring";
import { format as formatUrl, parse as parseUrl } from "node:url";

function parse(str: string) {
  try {
    return JSON.parse(str);
  } catch (e: any) {
    if (e instanceof SyntaxError) {
      return parseQuery(str);
    }
    throw e;
  }
}

export type OAuth2Config = {
  tokenEndpoint: string;
  authEndpoint: string;
  clientId: string;
  clientSecret: string;
  activeUserEndpoint?: string;
};

export default function oauth2(cfg: OAuth2Config) {
  if (!cfg) {
    cfg = {} as OAuth2Config;
  }
  assert(cfg.tokenEndpoint, "No Token Request URL specified");
  assert(cfg.authEndpoint, "No User Authorization URL specified");
  assert(cfg.clientId, "No Client ID specified");
  assert(cfg.clientSecret, "No Client Secret specified");

  function getTokenRequest(code: string, redirect_uri?: string) {
    const endpoint = parseUrl(cfg.tokenEndpoint);
    const body = Object.assign(
      { grant_type: "authorization_code" },
      parseQuery(endpoint.query ?? ""),
      {
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code,
      }
    );
    if (redirect_uri) {
      body.redirect_uri = redirect_uri;
    }
    endpoint.search = null;
    endpoint.query = null;
    return { url: formatUrl(endpoint), body };
  }

  function getActiveUserUrl(access_token: string) {
    const endpoint = parseUrl(cfg.activeUserEndpoint!, true);
    endpoint.search = null;
    endpoint.query = Object.assign(endpoint.query ?? {}, { access_token });
    return formatUrl(endpoint);
  }

  return {
    getAuthUrl(redirect_uri?: string, opts?: Record<string, string>) {
      if (typeof redirect_uri !== "string") {
        opts = redirect_uri;
        redirect_uri = undefined;
      }
      const endpoint = parseUrl(cfg.authEndpoint, true);
      endpoint.search = null;
      endpoint.query = Object.assign(
        { response_type: "code" },
        endpoint.query ?? {},
        opts,
        { client_id: cfg.clientId }
      );
      if (redirect_uri) {
        endpoint.query.redirect_uri = redirect_uri;
      }
      return formatUrl(endpoint);
    },
    async exchangeGrantToken(code: string, redirect_uri?: string) {
      assert(code, "No Grant Token specified");
      const req = getTokenRequest(code, redirect_uri);
      const res = await request.post(req.url, {
        headers: { accept: "application/json" },
        form: req.body,
      });
      if (!res.body) {
        throw new Error(
          `OAuth2 provider returned empty response with HTTP status ${res.status}`
        );
      }
      return parse(res.body as string);
    },
    async fetchActiveUser(access_token: string) {
      assert(access_token, "No Access Token specified");
      if (!cfg.activeUserEndpoint) {
        return null;
      }
      const url = getActiveUserUrl(access_token);
      const res = await request.get(url);
      if (!res.body) {
        throw new Error(
          `OAuth2 provider returned empty response with HTTP status ${res.status}`
        );
      }
      return parse(res.body as string);
    },
  };
}
