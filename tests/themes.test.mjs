import test from "node:test";
import assert from "node:assert/strict";
import { themes, paint } from "../src/themes.mjs";
test("Hermes painted palette drives the dock and overview in both modes", () => {
  for (const t of themes)
    for (const mode of ["light", "dark"]) {
      const colors = mode === "light" ? t.colors : t.darkColors;
      const css = paint({ theme: { colors }, renderedMode: mode });
      assert.equal(css["--paper"], colors.background);
      assert.equal(css["--ink"], colors.foreground);
      assert.equal(css["--gold"], colors.midground);
      assert.equal(css.colorScheme, mode);
      assert.ok(Object.values(colors).every((v) => /^#[a-f0-9]{6}$/i.test(v)));
    }
});
test("the panel also follows a third-party accent", () => {
  const colors = { ...themes[0].colors, midground: "#128496" };
  assert.equal(
    paint({ theme: { colors }, renderedMode: "light" })["--gold"],
    "#128496",
  );
});
