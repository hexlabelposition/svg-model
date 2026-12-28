// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [
    starlight({
      title: "svg-model",
      description:
        "Zero-dependency, tree-shakeable ESM toolkit for working with SVG as plain objects.",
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
