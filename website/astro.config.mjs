// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import starlightThemeNext from "starlight-theme-next";

export default defineConfig({
  integrations: [
    starlight({
      title: "svg-model",
      description:
        "Zero-dependency, tree-shakeable ESM toolkit for working with SVG as plain objects.",
      plugins: [starlightThemeNext()],
      customCss: ["./src/styles/custom.css"],
      components: { SiteTitle: "./src/components/SiteTitle.astro" },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/hexlabelposition/svg-model",
        },
      ],
      sidebar: [
        { label: "Getting started", slug: "getting-started" },
        { label: "Guides", items: [{ autogenerate: { directory: "guides" } }] },
      ],
    }),
  ],
});
