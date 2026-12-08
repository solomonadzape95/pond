import { enrichPins, restoreBoardIdentity, syncStore } from "@pinboard/core";
import { getSettings } from "./settings";
import { store } from "./store";

let active: Promise<void> | null = null;

const run = async (): Promise<void> => {
  const settings = await getSettings();
  if (!settings.syncCode) return;
  const identity = await restoreBoardIdentity(settings.syncCode);
  await enrichPins(store);
  await syncStore(store, identity, settings.webUrl);
};

export const syncExtension = (): Promise<void> => {
  if (active) return active;
  active = run().finally(() => {
    active = null;
  });
  return active;
};
