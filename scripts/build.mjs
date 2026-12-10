#!/usr/bin/env node
/**
 * Builds the loadable extension directories (see AGENTS.md).
 * Usage: node scripts/build.mjs [firefox|chrome] [--clean]
 */
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = path.join(root, "packages");
const coreScript = path.join(packagesDir, "core", "src", "paste-fix.js");

/** Files copied from packages/<target>/src/ into dist/. */
const TARGETS = {
    firefox: ["background.js"],
    chrome: [],
};

const argv = process.argv.slice(2);
const clean = argv.includes("--clean");
const requested = argv.filter((arg) => !arg.startsWith("--"));

for (const name of requested) {
    if (!Object.hasOwn(TARGETS, name)) {
        console.error(
            `unknown target "${name}" (expected: ${Object.keys(TARGETS).join(", ")})`,
        );
        process.exit(1);
    }
}

const targets = requested.length > 0 ? requested : Object.keys(TARGETS);
const distDir = (name) => path.join(packagesDir, name, "dist");

if (clean) {
    for (const name of Object.keys(TARGETS)) {
        await rm(distDir(name), { recursive: true, force: true });
    }
    console.log(
        `cleaned ${Object.keys(TARGETS)
            .map((n) => path.relative(root, distDir(n)))
            .join(", ")}`,
    );
    process.exit(0);
}

const { version } = JSON.parse(
    await readFile(path.join(root, "package.json"), "utf8"),
);

for (const name of targets) {
    const pkgDir = path.join(packagesDir, name);
    const dist = distDir(name);

    await rm(dist, { recursive: true, force: true });
    await mkdir(dist, { recursive: true });

    // Manifest, with the version stamped from the monorepo root.
    const manifest = JSON.parse(
        await readFile(path.join(pkgDir, "manifest.json"), "utf8"),
    );
    manifest.version = version;
    await writeFile(
        path.join(dist, "manifest.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
    );

    // Browser-specific scripts.
    for (const file of TARGETS[name]) {
        await cp(path.join(pkgDir, "src", file), path.join(dist, file));
    }

    // Shared content-script logic.
    await cp(coreScript, path.join(dist, "paste-fix.js"));

    // Fail loudly if the manifest points at something we did not produce.
    const referenced = [
        ...(manifest.background?.scripts ?? []),
        ...(manifest.background?.service_worker
            ? [manifest.background.service_worker]
            : []),
        ...(manifest.content_scripts ?? []).flatMap((entry) => [
            ...(entry.js ?? []),
            ...(entry.css ?? []),
        ]),
    ];
    const missing = referenced.filter(
        (file) => !existsSync(path.join(dist, file)),
    );
    if (missing.length > 0) {
        console.error(
            `[${name}] manifest references missing files: ${missing.join(", ")}`,
        );
        process.exit(1);
    }

    console.log(`built ${path.relative(root, dist)} (v${version})`);
}
