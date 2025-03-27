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

import querystring, {
  type ParsedUrlQuery,
  type ParsedUrlQueryInput,
} from "node:querystring";
import type SyntheticRequest from "./router/request.js";
import type SyntheticResponse from "./router/response.js";
// import assert from 'node:assert'
// import contentDisposition from 'content-disposition'

const DEFAULT_CHARSET = "utf-8";

export type TypeParameters = {
  charset?: BufferEncoding;
};

export type TypeHandler<T = unknown> = {
  fromClient?: (
    body: string | Buffer,
    req: SyntheticRequest,
    typeParameters: TypeParameters
  ) => T;
  forClient?: (
    body: T,
    res: SyntheticResponse,
    contentType: any
  ) =>
    | { data: string | Buffer; headers: Record<string, string> }
    | string
    | Buffer;
};

export default new Map<string, TypeHandler>([
  [
    "text/plain",
    {
      fromClient(body, _req, typeParameters = {}): string {
        return stringifyBuffer(body, typeParameters.charset);
      },
      forClient(body: unknown) {
        return {
          data: String(body),
          headers: {
            "content-type": "text/plain",
          },
        };
      },
    },
  ],
  [
    "application/json",
    {
      fromClient(body, _req, typeParameters = {}): any {
        if (!body || !body.length) return undefined;
        body = stringifyBuffer(body, typeParameters.charset);
        return JSON.parse(body);
      },
      forClient(body: unknown) {
        return {
          data: JSON.stringify(body),
          headers: {
            "content-type": "application/json",
          },
        };
      },
    },
  ],
  [
    "application/x-www-form-urlencoded",
    {
      fromClient(body, _req, typeParameters = {}): ParsedUrlQuery {
        body = stringifyBuffer(body, typeParameters.charset);
        return querystring.parse(body);
      },
      forClient(body: ParsedUrlQueryInput) {
        return {
          data: querystring.stringify(body),
          headers: {
            "content-type": "application/x-www-form-urlencoded",
          },
        };
      },
    },
  ] /* ,
  ['multipart/form-data', {
    fromClient(body) {
      assert(
        Array.isArray(body) && body.every(function (part) {
          return (
            part && typeof part === 'object'
            && part.headers && typeof part.headers === 'object'
            && part.data instanceof Buffer
          )
        }),
        `Expecting a multipart array, not ${body ? typeof body : String(body)}`
      )
      const form = new Map()
      for (const part of body) {
        const dispositionHeader = part.headers && part.headers['content-disposition']
        if (!dispositionHeader) {
          continue
        }
        const disposition = contentDisposition.parse(dispositionHeader)
        const name = disposition.parameters.name
        if (disposition.type !== 'form-data' || !name) {
          continue
        }
        let value = part.data
        // TODO parse value according to headers?
        if (!form.has(name)) {
          form.set(name, value)
        } else if (!Array.isArray(form.get(name))) {
          form.set(name, [form.get(name), value])
        } else {
          form.get(name).push(value)
        }
      }
      return form
    }
  }]*/,
]);

function stringifyBuffer(
  buf: Buffer | string,
  charset: BufferEncoding = DEFAULT_CHARSET
): string {
  if (!Buffer.isBuffer(buf)) {
    return buf;
  }
  try {
    return buf.toString(charset);
  } catch (e: any) {
    if (charset === DEFAULT_CHARSET) {
      throw e;
    }
    console.warn(
      `Unable to parse buffer with charset "${charset}", falling back to default "${DEFAULT_CHARSET}"`
    );
    return buf.toString(DEFAULT_CHARSET);
  }
}
