import { describe, expect, it } from "vitest";
import manifest from "./manifest";

describe("web app manifest", () => {
  it("describes pond as an installable standalone app", () => {
    const result = manifest();

    expect(result.name).toBe("pond");
    expect(result.short_name).toBe("pond");
    expect(result.description).toBeTruthy();
    expect(result.start_url).toBe("/");
    expect(result.display).toBe("standalone");
    expect(result.background_color).toBe("#08090a");
    expect(result.theme_color).toBe("#08090a");
    expect(result.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icon.svg", type: "image/svg+xml" }),
      ]),
    );
  });

  it("registers a GET share target for the native share sheet", () => {
    const result = manifest();

    expect(result.share_target).toEqual({
      action: "/",
      method: "GET",
      params: {
        title: "share_title",
        text: "share_text",
        url: "share_url",
      },
    });
  });
});
