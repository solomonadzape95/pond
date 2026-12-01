import { captureActiveTab } from "@/src/capture";
import { syncExtension } from "@/src/sync";

export default defineBackground(() => {
  const createMenu = () => {
    void browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({
        id: "pinboard-save",
        title: "Drop into the pond",
        contexts: ["page", "link"],
      });
    });
  };

  const startSyncLoop = () => {
    void browser.alarms.create("pinboard-sync", { periodInMinutes: 5 });
    void syncExtension().catch(() => undefined);
  };

  browser.runtime.onInstalled.addListener(() => {
    createMenu();
    startSyncLoop();
  });
  browser.runtime.onStartup.addListener(startSyncLoop);
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "pinboard-sync") void syncExtension().catch(() => undefined);
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes["pinboard.settings"]) {
      void syncExtension().catch(() => undefined);
    }
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== "pinboard-save" || !tab?.id) return;
    void captureActiveTab(undefined, tab.id);
  });

  browser.commands.onCommand.addListener((command) => {
    if (command === "save-page") void captureActiveTab();
  });

  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (typeof message !== "object" || message === null) return false;
    const typed = message as { type?: string; note?: string };
    if (typed.type !== "pinboard:capture") return false;
    captureActiveTab(typed.note)
      .then((result) => sendResponse(result))
      .catch((cause) =>
        sendResponse({
          ok: false,
          error: cause instanceof Error ? cause.message : "Could not save this page.",
        }),
      );
    return true;
  });
});
