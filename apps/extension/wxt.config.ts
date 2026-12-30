import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: ({ browser }) => ({
    name: "pond",
    description:
      "A quiet pond for the drops you want to keep. Save once, tag automatically, and find it again by meaning.",
    permissions: [
      "activeTab",
      "scripting",
      "storage",
      "unlimitedStorage",
      "contextMenus",
      "alarms",
    ],
    ...(browser !== "firefox" ? { minimum_chrome_version: "116" } : {}),
    action: {
      default_title: "drop into the pond",
    },
    omnibox: {
      keyword: "pd",
    },
    commands: {
      "save-page": {
        suggested_key: {
          default: "Ctrl+Shift+S",
          mac: "Command+Shift+S",
        },
        description: "Drop the current page into your pond",
      },
    },
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "pinboard@thesolenoid.space",
              data_collection_permissions: {
                required: ["browsingActivity"],
              },
            },
          },
        }
      : {}),
  }),
});
