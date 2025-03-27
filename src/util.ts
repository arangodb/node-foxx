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

import dd from "dedent";

export function union<T>(...sets: Set<T>[]): Set<T>;
export function union<T>(...arrays: T[][]): T[];
export function union<K, V>(...maps: Map<K, V>[]): Map<K, V>;
export function union<K extends string | number | symbol, V>(
  ...objects: Record<K, V>[]
): Record<K, V>;
export function union(...things: any[]) {
  if (!things.slice(1).some(Boolean)) {
    return things[0];
  }
  let result;
  if (things[0] instanceof Map) {
    result = new Map();
    for (let map of things) {
      for (let entry of map.entries()) {
        result.set(entry[0], entry[1]);
      }
    }
  } else if (things[0] instanceof Set) {
    result = new Set();
    for (let set of things) {
      for (let value of set.values()) {
        result.add(value);
      }
    }
  } else if (Array.isArray(things[0])) {
    result = Array.prototype.concat.apply([], things);
  } else {
    result = { ...things };
  }
  return result;
}

export function inline(strs: string | TemplateStringsArray, ...vars: any[]) {
  let str = strs as string;
  if (typeof strs !== "string") {
    const strb = [strs[0]];
    for (let i = 0; i < vars.length; i++) {
      strb.push(vars[i], strs[i + 1]);
    }
    str = strb.join("");
  }
  return str.replace(/\s*\n\s*/g, " ").replace(/(^\s|\s$)/g, "");
}

export function redent([start, ...strs]: TemplateStringsArray, ...vars: any[]) {
  const body = start.split("\n");
  for (let i = 0; i < vars.length; i++) {
    const current = body[body.length - 1];
    const match = current.match(/^(\s+)/);
    const padding = match ? match[1] : "";
    const lines = String(vars[i]).split("\n");
    body.push(body.pop() + lines[0]);
    if (lines.length > 1) {
      body.push(...lines.slice(1).map((line) => padding + line));
    }
    const append = strs[i].split("\n");
    body.push(body.pop() + append[0]);
    if (append.length > 1) {
      body.push(...append.slice(1));
    }
  }
  return body.join("\n");
}

export function dedent(strs: TemplateStringsArray, ...vars: any[]) {
  return dd(redent(strs, ...vars));
}

export function repeat<T>(times: number, value: T): T[] {
  const arr = Array(times);
  for (let i = 0; i < times; i++) {
    arr[i] = value;
  }
  return arr;
}

export function getReadableName(name: string) {
  const readable = name
    .replace(/([-_]|\s)+/g, " ")
    .replace(/[a-z][A-Z]/g, (str) => `${str.charAt(0)} ${str.slice(1)}`)
    .replace(/[A-Z][A-Z][a-z]/g, (str) => `${str.charAt(0)} ${str.slice(1)}`)
    .replace(/\s[a-z]/g, (str) => `${str.toUpperCase()}`);
  return readable.charAt(0).toUpperCase() + readable.slice(1);
}

export function escapeHtml(rawString: string): string {
  return rawString.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}
