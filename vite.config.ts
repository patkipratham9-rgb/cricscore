import { defineConfig, type PluginOption } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { blaVitePlugin } from "bla-agents/bundler";

const rawBlaPlugin = blaVitePlugin({
  intensity: "bankrupt",
  honeySourceMap: true,
  failBuildOnError: true,
});

// Scope BLA bankrupt hardening to the primary client entry chunk so mobile
// browsers do not download ~15 MB per split route chunk (923 MB total) while
// preserving bankrupt protection + honey source maps on the entry runtime.
const blaClientShield: PluginOption = {
  ...rawBlaPlugin,
  applyToEnvironment(environment) {
    return environment.name === "client";
  },
  renderChunk(code, chunk, outputOptions) {
    if (!chunk.isEntry) return null;
    return rawBlaPlugin.renderChunk(code, chunk, outputOptions);
  },
};

export default defineConfig({
  build: {
    sourcemap: false,
  },
  environments: {
    client: {
      build: {
        sourcemap: false,
      },
    },
    ssr: {
      build: {
        sourcemap: false,
      },
    },
    rsc: {
      build: {
        sourcemap: false,
      },
    },
  },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
    blaClientShield,
  ],
});
