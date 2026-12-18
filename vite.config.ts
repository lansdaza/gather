// Plain TanStack Start build for Netlify. No Lovable tooling.
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig(({ command }) => ({
  resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-start"] },
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    // our SSR error wrapper is the server entry
    tanstackStart({ server: { entry: "server" } }),
    ...(command === "build" ? [nitro({ preset: "netlify" })] : []),
    viteReact(),
  ],
}));
