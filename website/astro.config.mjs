// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import starlightThemeNext from "starlight-theme-next";

// Where GitHub Pages serves the site. With a domain of its own, `base` is "/".
const site = "https://hexlabelposition.github.io";
const base = "/svg-model/";

export default defineConfig({
  site,
  base,
  integrations: [
    starlight({
      title: "svg-model",
      description:
        "Zero-dependency, tree-shakeable ESM toolkit for working with SVG as plain objects.",
      // The favicon is the logo too. The title stays for screen readers.
      logo: { src: "./public/favicon.svg", replacesTitle: true },
      head: [
        {
          tag: "link",
          attrs: {
            rel: "apple-touch-icon",
            href: `${base}apple-touch-icon.png`,
          },
        },
        {
          tag: "link",
          attrs: { rel: "icon", href: `${base}favicon.ico`, sizes: "32x32" },
        },
      ],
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
        { label: "Benchmarks", slug: "benchmarks" },
      ],
    }),
  ],
});
