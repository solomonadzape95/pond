import { createKeyring, type DekBytes } from "@pinboard/core";

/**
 * Device-local DEK storage for the web app. The implementation lives in
 * `@pinboard/core` so the extension seals pond keys the same way.
 */
const keyring = createKeyring("pinboard-keyring");

export type { DekBytes };
export const sealDek = keyring.sealDek;
export const unsealDek = keyring.unsealDek;
export const forgetDek = keyring.forgetDek;
