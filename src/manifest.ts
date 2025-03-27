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

import { createArangoError, errors } from "@arangodb/arangodb";
import { type Static, Type } from "@sinclair/typebox";
import dd from "dedent";
import fs from "node:fs/promises";
import { join as joinPath } from "node:path";
import { ajv, createSchemaValidator, unbox } from "./check-args.js";

const CANONICAL_SCHEMA = "http://json.schemastore.org/foxx-manifest";
export const schemaUrl = CANONICAL_SCHEMA;

export const configTypes = {
  integer: unbox(createSchemaValidator(Type.Integer())),
  int: unbox(createSchemaValidator(Type.Integer())),
  boolean: unbox(createSchemaValidator(Type.Boolean())),
  bool: unbox(createSchemaValidator(Type.Boolean())),
  string: unbox(createSchemaValidator(Type.String())),
  password: unbox(createSchemaValidator(Type.String())),
  number: unbox(createSchemaValidator(Type.Number())),
  json: (v: unknown) => (String(v ?? "") ? JSON.parse(String(v)) : undefined),
};

export type ConfigType = keyof typeof configTypes;

type RawManifest = Static<typeof RawManifest>;
const RawManifest = Type.Object(
  {
    $schema: Type.Optional(Type.Literal(CANONICAL_SCHEMA)),
    name: Type.Optional(Type.String()),
    version: Type.Optional(Type.String()),
    description: Type.Optional(Type.String()),
    license: Type.Optional(Type.String()),
    configuration: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Object({
          description: Type.Optional(Type.String()),
          type: Type.String({ enum: Object.keys(configTypes) as ConfigType[] }),
          default: Type.Optional(Type.Any()),
          required: Type.Optional(Type.Boolean({ default: true })),
        })
      )
    ),
    dependencies: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Union([
          Type.String({ default: "*" }),
          Type.Object({
            name: Type.String({ default: "*" }),
            version: Type.String({ default: "*" }),
            description: Type.Optional(Type.String()),
            multiple: Type.Boolean({ default: false }),
            required: Type.Boolean({ default: true }),
          }),
        ])
      )
    ),
    files: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Union([
          Type.String(),
          Type.Object({
            path: Type.String(),
            gzip: Type.Optional(Type.Boolean()),
            type: Type.Optional(Type.String()),
          }),
        ])
      )
    ),
    defaultDocument: Type.Optional(Type.String()),
    lib: Type.Optional(Type.String({ default: "." })),
    main: Type.Optional(Type.String({ default: "index.js" })),
    provides: Type.Optional(
      Type.Union([
        Type.String(),
        Type.Array(Type.String()),
        Type.Record(Type.String(), Type.String({ default: "*" })),
      ])
    ),
    scripts: Type.Optional(Type.Record(Type.String(), Type.String())),
    tests: Type.Optional(
      Type.Union([Type.String(), Type.Array(Type.String())])
    ),
  },
  { additionalProperties: Type.Any() }
);

export type ConfigurationDefinition = {
  type: ConfigType;
  description?: string;
  default?: unknown;
  required: boolean;
};

export type DependencyDefinition = {
  name: string;
  version: string;
  required: boolean;
  multiple: boolean;
};

export type FileDefinition = {
  path: string;
  gzip?: boolean;
  type?: string;
};

export type Manifest = Omit<
  RawManifest,
  | "configuration"
  | "dependencies"
  | "provides"
  | "files"
  | "scripts"
  | "tests"
  | "lib"
> & {
  configuration: Record<string, ConfigurationDefinition>;
  dependencies: Record<string, DependencyDefinition>;
  files: Record<string, FileDefinition>;
  scripts: Record<string, string>;
  tests: string[];
  provides: Record<string, string>;
};

const validate = ajv.compile<RawManifest>(RawManifest);

export function validateManifest(manifest: RawManifest) {
  const valid = validate(manifest);

  if (!valid) {
    throw createArangoError("ERROR_INVALID_SERVICE_MANIFEST", {
      message: dd`
        ${errors.ERROR_INVALID_SERVICE_MANIFEST.message}
        ${ajv.errorsText(validate.errors, { dataVar: `schema` })}
      `,
    });
  }

  if (manifest.configuration) {
    for (const key of Object.keys(manifest.configuration)) {
      manifest.configuration[key].required ??= true;
    }
  } else {
    manifest.configuration = {};
  }

  if (manifest.dependencies) {
    for (const key of Object.keys(manifest.dependencies)) {
      if (typeof manifest.dependencies[key] === "string") {
        const tokens = manifest.dependencies[key].split(":");
        manifest.dependencies[key] = {
          name: tokens[0] || "*",
          version: tokens[1] || "*",
          multiple: false,
          required: true,
        };
      }
    }
  } else {
    manifest.dependencies = {};
  }

  if (manifest.files) {
    for (const key of Object.keys(manifest.files)) {
      if (typeof manifest.files[key] === "string") {
        manifest.files[key] = {
          path: manifest.files[key],
        };
      }
    }
  } else {
    manifest.files = {};
  }

  if (manifest.provides) {
    if (typeof manifest.provides === "string") {
      manifest.provides = [manifest.provides];
    }
    if (Array.isArray(manifest.provides)) {
      const provides = manifest.provides;
      manifest.provides = {};
      for (const provided of provides) {
        const tokens = provided.split(":");
        manifest.provides[tokens[0]] = tokens[1] || "*";
      }
    }
  } else {
    manifest.provides = {};
  }

  if (!manifest.scripts) {
    manifest.scripts = {};
  }

  if (typeof manifest.tests === "string") {
    manifest.tests = [manifest.tests];
  } else if (!manifest.tests) {
    manifest.tests = [];
  }

  if (manifest.lib) {
    const base = manifest.lib;
    delete manifest.lib;
    if (manifest.main) {
      manifest.main = joinPath(base, manifest.main);
    }
    if (manifest.tests) {
      manifest.tests = manifest.tests.map((path) => joinPath(base, path));
    }
    if (manifest.scripts) {
      for (const key of Object.keys(manifest.scripts)) {
        manifest.scripts[key] = joinPath(base, manifest.scripts[key]);
      }
    }
  }

  return manifest as Manifest;
}

export async function loadManifest(filename: string) {
  let manifestData: string;
  try {
    manifestData = await fs.readFile(filename, "utf8");
  } catch (e: any) {
    throw createArangoError("ERROR_SERVICE_MANIFEST_NOT_FOUND", {
      message: dd`
        ${errors.ERROR_SERVICE_MANIFEST_NOT_FOUND.message}
        File: ${filename}
      `,
      cause: e,
    });
  }
  let rawManifest;
  try {
    rawManifest = JSON.parse(manifestData);
  } catch (e: any) {
    throw createArangoError("ERROR_MALFORMED_MANIFEST_FILE", {
      message: dd`
          ${errors.ERROR_MALFORMED_MANIFEST_FILE.message}
          File: ${filename}
        `,
      cause: e,
    });
  }
  return validateManifest(rawManifest);
}
