"use strict";

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const mediaDir = path.join(rootDir, "media");
const katexOutDir = path.join(mediaDir, "katex");

fs.mkdirSync(mediaDir, { recursive: true });
fs.mkdirSync(katexOutDir, { recursive: true });

// Ensure esbuild binary exists (in case npm blocked postinstall script)
try {
  require.resolve("esbuild");
  const esbuild = require("esbuild");
  esbuild.buildSync({
    entryPoints: [path.join(rootDir, "src", "webview", "markdown-viewer.js")],
    bundle: true,
    minify: true,
    sourcemap: false,
    platform: "browser",
    format: "iife",
    outfile: path.join(mediaDir, "markdown-viewer.bundle.js"),
  });
} catch (err) {
  console.log("Running esbuild install script...", err.message);
  execSync("node node_modules/esbuild/install.js", { cwd: rootDir, stdio: "inherit" });
  const esbuild = require("esbuild");
  esbuild.buildSync({
    entryPoints: [path.join(rootDir, "src", "webview", "markdown-viewer.js")],
    bundle: true,
    minify: true,
    sourcemap: false,
    platform: "browser",
    format: "iife",
    outfile: path.join(mediaDir, "markdown-viewer.bundle.js"),
  });
}

// Copy KaTeX CSS and fonts
const katexDist = path.join(rootDir, "node_modules", "katex", "dist");
fs.copyFileSync(
  path.join(katexDist, "katex.min.css"),
  path.join(katexOutDir, "katex.min.css")
);
fs.cpSync(
  path.join(katexDist, "fonts"),
  path.join(katexOutDir, "fonts"),
  { recursive: true }
);

// Copy highlight.js themes
const hljsStyles = path.join(rootDir, "node_modules", "highlight.js", "styles");
fs.copyFileSync(
  path.join(hljsStyles, "github-dark.min.css"),
  path.join(mediaDir, "hljs-dark.min.css")
);
fs.copyFileSync(
  path.join(hljsStyles, "github.min.css"),
  path.join(mediaDir, "hljs-light.min.css")
);

console.log("Webview bundle & assets built successfully!");
