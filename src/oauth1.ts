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

import { type HttpMethod } from "@arangodb/arangodb/actions";
import { genRandomAlphaNumbers, hmac } from "@arangodb/arangodb/crypto";
import request from "@arangodb/arangodb/request";
import assert from "node:assert";
import { parse as parseQuery } from "node:querystring";
import { format as formatUrl, parse as parseUrl } from "node:url";

function nonceAndTime() {
  const oauth_timestamp = Math.floor(Date.now() / 1000);
  const oauth_nonce = genRandomAlphaNumbers(32);
  return { oauth_timestamp, oauth_nonce };
}

function normalizeUrl(requestUrl: string, parameters: Record<string, string>) {
  const urlParts = parseUrl(requestUrl);
  const urlTokens = [urlParts.protocol, "//", urlParts.hostname];
  if (
    urlParts.port &&
    ((urlParts.protocol === "http:" && urlParts.port !== "80") ||
      (urlParts.protocol === "https:" && urlParts.port !== "443"))
  ) {
    urlTokens.push(":", urlParts.port);
  }
  urlTokens.push(urlParts.pathname);
  const params: string[] = [];
  if (urlParts.query) {
    const qs = parseQuery(urlParts.query);
    parameters = Object.assign(qs, parameters);
  }
  for (const key of Object.keys(parameters)) {
    const value = parameters[key] === undefined ? "" : String(parameters[key]);
    params.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return {
    url: urlTokens.join(""),
    params: params.sort().join("&"),
  };
}

function createSignatureBaseString(
  method: HttpMethod,
  normalizedUrl: string,
  normalizedParams: string
) {
  return [
    method.toUpperCase(),
    encodeURIComponent(normalizedUrl),
    encodeURIComponent(normalizedParams),
  ].join("&");
}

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

export type OAuth1Config = {
  requestTokenEndpoint: string;
  authEndpoint: string;
  accessTokenEndpoint: string;
  clientId: string;
  clientSecret: string;
  signatureMethod?: string;
  realm?: string;
  activeUserEndpoint?: string;
};

export default function oauth1(cfg: OAuth1Config) {
  if (!cfg) {
    cfg = {} as OAuth1Config;
  }
  assert(cfg.requestTokenEndpoint, "No Request Token URL specified");
  assert(cfg.authEndpoint, "No User Authorization URL specified");
  assert(cfg.accessTokenEndpoint, "No Access Token URL specified");
  assert(cfg.clientId, "No Client ID specified");
  assert(cfg.clientSecret, "No Client Secret specified");
  const oauth_consumer_key = cfg.clientId;
  const oauth_signature_method = cfg.signatureMethod || "HMAC-SHA1";
  assert(
    oauth_signature_method === "HMAC-SHA1" ||
      oauth_signature_method === "PLAINTEXT",
    `Unsupported signature method: "${oauth_signature_method}"`
  );

  function createSignature(signatureBaseString: string, token_secret = "") {
    const key = `${cfg.clientSecret}&${token_secret}`;
    if (oauth_signature_method === "PLAINTEXT") {
      return key;
    }
    const hex = hmac(key, signatureBaseString, "sha1");
    return Buffer.from(hex, "hex").toString("base64");
  }

  function createRequest(
    method: HttpMethod,
    url: string,
    opts: Record<string, string>,
    token_secret?: string
  ) {
    const normalized = normalizeUrl(
      url,
      Object.assign(
        nonceAndTime(),
        {
          oauth_consumer_key,
          oauth_signature_method,
          oauth_version: "1.0",
        },
        opts
      )
    );
    const signatureBaseString = createSignatureBaseString(
      method,
      normalized.url,
      normalized.params
    );
    const signature = createSignature(signatureBaseString, token_secret);
    normalized.params += `&oauth_signature=${encodeURIComponent(signature)}`;
    const queryParams: string[] = [];
    const authParams: string[] = [];
    if (cfg.realm) {
      authParams.push(`realm="${encodeURIComponent(cfg.realm)}"`);
    }
    for (const param of normalized.params.split("&")) {
      if (param.startsWith("oauth_")) {
        const [key, value] = param.split("=");
        authParams.push(`${key}="${value}"`);
      } else {
        queryParams.push(param);
      }
    }
    return {
      method,
      url: normalized.url,
      qs: queryParams.join("&"),
      headers: {
        accept: "application/json",
        authorization: `OAuth ${authParams.join(", ")}`,
      },
    };
  }

  return {
    async fetchRequestToken(
      oauth_callback: string,
      opts: Record<string, string>
    ) {
      assert(oauth_callback, "No Callback URL specified");
      const req = createRequest(
        "POST",
        cfg.requestTokenEndpoint,
        Object.assign({ oauth_callback }, opts)
      );
      const res = await request.post(req);
      if (!res.body) {
        throw new Error(
          `OAuth provider returned empty response with HTTP status ${res.status}`
        );
      }
      return parse(res.body as string);
    },
    getAuthUrl(oauth_token: string, opts?: Record<string, string>) {
      assert(oauth_token, "No Request Token specified");
      const endpoint = parseUrl(cfg.authEndpoint, true);
      endpoint.search = null;
      endpoint.query = Object.assign(endpoint.query || {}, opts, {
        oauth_token,
      });
      return formatUrl(endpoint);
    },
    async exchangeRequestToken(
      oauth_token: string,
      oauth_verifier: string,
      opts: Record<string, string>
    ) {
      assert(oauth_token, "No Request Token specified");
      assert(oauth_verifier, "No Verification Code specified");
      const req = createRequest(
        "POST",
        cfg.accessTokenEndpoint,
        Object.assign({ oauth_token, oauth_verifier }, opts)
      );
      const res = await request.post(req);
      if (!res.body) {
        throw new Error(
          `OAuth provider returned empty response with HTTP status ${res.status}`
        );
      }
      return parse(res.body as string);
    },

    async fetchActiveUser(
      oauth_token: string,
      oauth_token_secret: string,
      opts: Record<string, string>
    ) {
      assert(oauth_token, "No Access Token specified");
      assert(oauth_token_secret, "No Token Secret specified");
      if (!cfg.activeUserEndpoint) {
        return null;
      }
      const req = createRequest(
        "GET",
        cfg.activeUserEndpoint,
        Object.assign({ oauth_token }, opts),
        oauth_token_secret
      );
      const res = await request.get(req);
      if (!res.body) {
        throw new Error(
          `OAuth provider returned empty response with HTTP status ${res.status}`
        );
      }
      return parse(res.body as string);
    },

    createSignedRequest(
      method: HttpMethod,
      url: string,
      parameters: Record<string, string> = {},
      oauth_token: string,
      oauth_token_secret: string
    ) {
      assert(oauth_token, "No Access Token specified");
      assert(oauth_token_secret, "No Token Secret specified");
      return createRequest(
        method,
        url,
        { oauth_token, ...parameters },
        oauth_token_secret
      );
    },
  };
}
