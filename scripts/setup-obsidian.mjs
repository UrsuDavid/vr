#!/usr/bin/env node
/**
 * Connects Obsidian to this repository by installing and pre-configuring the
 * official Obsidian Git plugin (`obsidian-git`) inside `.obsidian/plugins/`
 * with safe glob filters so auto-sync only commits docs/notes and never
 * commits in-progress source code in `src/`.
 *
 * Usage:
 *   npm run obsidian:setup
 *   npm run obsidian:setup -- --force     # Re-download obsidian-git assets
 *   npm run obsidian:setup -- --dry-run   # Preview without writing files
 */

import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const obsidianDir = path.join(repoRoot, '.obsidian');
const pluginId = 'obsidian-git';
const pluginDir = path.join(obsidianDir, 'plugins', pluginId);
const communityPluginsPath = path.join(obsidianDir, 'community-plugins.json');
const pluginDataPath = path.join(pluginDir, 'data.json');

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const force = args.has('--force');

const PLUGIN_REPO = 'Vinzent03/obsidian-git';
const RELEASE_ASSETS = ['manifest.json', 'main.js', 'styles.css'];

const DEFAULT_GIT_PLUGIN_DATA = {
  commitMessage: 'docs(obsidian): sync vault {{date}}',
  autoCommitMessage: 'docs(obsidian): auto-sync notes {{date}}',
  autoPullOnBoot: true,
  autoSaveInterval: 10,
  autoBackupAfterFileChange: true,
  pullBeforePush: true,
  autoCommitGlobMode: 'include',
  autoCommitGlobs: [
    'docs/**',
    'README.md',
    '.obsidian/app.json',
    '.obsidian/templates.json',
    '.obsidian/daily-notes.json',
    '.obsidian/graph.json',
  ].join('\n'),
  disablePopupsForNoChanges: true,
  showBranchStatusBar: true,
};

function runGit(cmd) {
  try {
    return execSync(`git ${cmd}`, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function readJsonSafe(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function installObsidianGitPlugin() {
  const alreadyInstalled = RELEASE_ASSETS.every((file) => existsSync(path.join(pluginDir, file)));
  if (alreadyInstalled && !force) {
    console.log('✓ Obsidian Git plugin files already installed (pass --force to re-download).');
    return true;
  }

  if (dryRun) {
    console.log(`[dry-run] Would download latest ${PLUGIN_REPO} release into ${path.relative(repoRoot, pluginDir)}/`);
    return true;
  }

  console.log(`Downloading latest ${PLUGIN_REPO} release from GitHub...`);
  const headers = {
    'User-Agent': 'vr-interior-studio-obsidian-setup',
  };

  try {
    mkdirSync(pluginDir, { recursive: true });

    for (const fileName of RELEASE_ASSETS) {
      const url = `https://github.com/${PLUGIN_REPO}/releases/latest/download/${fileName}`;
      const assetRes = await fetch(url, { headers, redirect: 'follow' });
      if (!assetRes.ok) {
        if (fileName === 'styles.css' && assetRes.status === 404) continue;
        throw new Error(`Failed downloading ${fileName} (HTTP ${assetRes.status})`);
      }
      const content = await assetRes.text();
      writeFileSync(path.join(pluginDir, fileName), content, 'utf8');
    }

    const manifest = readJsonSafe(path.join(pluginDir, 'manifest.json'), {});
    console.log(`✓ Installed ${pluginId}${manifest.version ? ` v${manifest.version}` : ''}`);
    return true;
  } catch (err) {
    console.warn(`! Could not auto-download ${pluginId}: ${err instanceof Error ? err.message : String(err)}`);
    console.warn('  You can install "Git" manually inside Obsidian: Settings → Community plugins → Browse → Git');
    return false;
  }
}

function configurePluginSettings() {
  const existingData = readJsonSafe(pluginDataPath, {});
  const mergedData = { ...DEFAULT_GIT_PLUGIN_DATA, ...existingData };

  const existingPlugins = readJsonSafe(communityPluginsPath, []);
  const pluginList = Array.isArray(existingPlugins) ? [...existingPlugins] : [];
  if (!pluginList.includes(pluginId)) {
    pluginList.push(pluginId);
  }

  if (dryRun) {
    console.log(`[dry-run] Would write ${path.relative(repoRoot, pluginDataPath)}`);
    console.log(`[dry-run] Would enable "${pluginId}" in ${path.relative(repoRoot, communityPluginsPath)}`);
    return;
  }

  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(pluginDataPath, `${JSON.stringify(mergedData, null, 2)}\n`, 'utf8');
  writeFileSync(communityPluginsPath, `${JSON.stringify(pluginList, null, 2)}\n`, 'utf8');
  console.log('✓ Pre-configured Obsidian Git settings (auto-pull on startup; auto-commit scoped to docs/ & README.md).');
}

async function main() {
  console.log('Atelier VR — Obsidian Repository Setup\n');

  const remote = runGit('remote get-url origin');
  const gitName = runGit('config user.name');
  const gitEmail = runGit('config user.email');

  if (remote) {
    console.log(`✓ Git remote detected: ${remote}`);
  } else {
    console.warn('! No Git "origin" remote found in this folder.');
  }

  if (!gitName || !gitEmail) {
    console.warn('! Git user.name or user.email is not configured. Run:');
    console.warn('    git config --global user.name "Your Name"');
    console.warn('    git config --global user.email "you@example.com"');
  }

  await installObsidianGitPlugin();
  configurePluginSettings();

  console.log('\nNext steps in Obsidian Desktop:');
  console.log(`  1. Open Obsidian → Vault Switcher → "Open folder as vault"`);
  console.log(`  2. Select this repository folder:\n       ${repoRoot}`);
  console.log('  3. Click "Trust author and enable plugins" (or enable Community plugins in Settings).');
  console.log('  4. Open docs/Home.md to browse the project knowledge base.\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
