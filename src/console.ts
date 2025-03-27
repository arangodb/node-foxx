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

declare global {
  interface Console {
    fatal: typeof console.error;
  }
}

const DEFAULT_LOG_LEVEL =
  process.env.NODE_ENV === "production" ? "INFO" : "DEBUG";
const LOG_LEVELS = ["FATAL", "ERROR", "WARN", "INFO", "DEBUG"] as const;
type LOG_LEVEL = (typeof LOG_LEVELS)[number];
const CONSOLE = Object.fromEntries(
  (["debug", "info", "warn", "error"] as const).map((name) => [
    name,
    console[name].bind(console),
  ])
) as Record<
  Lowercase<Exclude<LOG_LEVEL, "FATAL">>,
  (message: any, ...args: any[]) => void
>;

function getMinLogLevel(minLogLevel?: string) {
  if (minLogLevel) {
    let numMinLogLevel = Number(minLogLevel);
    if (!isNaN(numMinLogLevel)) {
      return Math.max(0, Math.min(numMinLogLevel, LOG_LEVELS.length)) - 1;
    }
    const index = LOG_LEVELS.indexOf(minLogLevel.toUpperCase() as LOG_LEVEL);
    if (index !== -1) return index;
  }
  return LOG_LEVELS.indexOf(DEFAULT_LOG_LEVEL);
}
const MIN_LOG_LEVEL = getMinLogLevel(process.env.FOXX_LOG_LEVEL);

function writeToConsole(level: LOG_LEVEL, message: any, ...args: any[]) {
  if (LOG_LEVELS.indexOf(level) > MIN_LOG_LEVEL) return;
  const locals = require("./locals");
  const prefix = `${new Date().toISOString()} ${level}${
    locals.logScope ? ` ${locals.logScope}` : ""
  }`;
  if (typeof message === "string") {
    message = `${prefix} ${message}`;
  } else {
    args = [message, ...args];
    message = prefix;
  }
  const methodName = level.toLowerCase() as Lowercase<LOG_LEVEL>;
  CONSOLE[methodName === "fatal" ? "error" : methodName](message, ...args);
}

export function topic(topic: string, ref?: string): FoxxConsole {
  const prefix = `{${topic}}${ref ? ` [${ref}]` : ""}`;
  return Object.fromEntries(
    Object.entries(FoxxConsole).map(([name, method]) => [
      name,
      (message: any, ...args: any[]) => {
        if (typeof message === "string") {
          message = `${prefix} ${message}`;
        } else {
          args = [message, ...args];
          message = prefix;
        }
        method(message, ...args);
      },
    ])
  ) as FoxxConsole;
}

export const FoxxConsole = {
  log(message: any, ...args: any[]) {
    writeToConsole("INFO", message, ...args);
  },
  info(message: any, ...args: any[]) {
    writeToConsole("INFO", message, ...args);
  },
  debug(message: any, ...args: any[]) {
    writeToConsole("DEBUG", message, ...args);
  },
  warn(message: any, ...args: any[]) {
    writeToConsole("WARN", message, ...args);
  },
  error(message: any, ...args: any[]) {
    writeToConsole("ERROR", message, ...args);
  },
  fatal(message: any, ...args: any[]) {
    writeToConsole("FATAL", message, ...args);
  },
};
export type FoxxConsole = typeof FoxxConsole;
