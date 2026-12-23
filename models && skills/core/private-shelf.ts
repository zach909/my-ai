/**
 * Where the private library is kept, and what it can hold.
 *
 * Separate from private-library.ts so store-install.ts and mod-apply.ts can
 * read from it without importing the publishing side.
 */

import path from "node:path";
import { STORE_KINDS, type Shelf } from "./store.js";
import { dataFile } from "./user-context.js";

/** Everything the public store holds, plus the skill packages of the Uploads tab. */
export const LIBRARY_KINDS = [...STORE_KINDS, "packages"] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/**
 * The person's own data folder (~/.neuroclaw/private-library), never the
 * checkout. A folder inside the repository is one `git add -A` away from being
 * public, whatever .gitignore says today.
 */
export function privateLibraryRoot(): string {
  return process.env.NEUROCLAW_PRIVATE_LIBRARY_DIR
    ? path.resolve(process.env.NEUROCLAW_PRIVATE_LIBRARY_DIR)
    : dataFile("private-library");
}

export const privateShelf = (): Shelf => ({ root: privateLibraryRoot(), kinds: LIBRARY_KINDS });
