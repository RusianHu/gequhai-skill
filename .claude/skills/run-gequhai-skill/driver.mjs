#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, rmSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const repoRoot = process.cwd();
const artifactDir = path.join(repoRoot, '.tmp', 'run-gequhai-skill');
const downloadDir = path.join(artifactDir, 'downloads');
const skipOpencliInstall = process.argv.includes('--skip-opencli-install');
const skipCliSync = process.argv.includes('--skip-cli-sync');
const opencliPackage = '@jackwener/opencli@1.6.1';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function quoteForShell(arg) {
  const text = String(arg);
  if (process.platform === 'win32') return `"${text.replace(/"/g, '\\"')}"`;
  return `'${text.replace(/'/g, `'"'"'`)}'`;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const useShell = options.shell ?? process.platform === 'win32';
    const display = [command, ...args].join(' ');
    console.log(`\n$ ${display}`);

    const child = useShell
      ? spawn([command, ...args.map(quoteForShell)].join(' '), [], {
          cwd: repoRoot,
          shell: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          ...options,
        })
      : spawn(command, args, {
          cwd: repoRoot,
          shell: false,
          stdio: ['ignore', 'pipe', 'pipe'],
          ...options,
        });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      process.stdout.write(text);
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      process.stderr.write(text);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${display} exited with ${code}`));
    });
  });
}

function extractFirstJson(text, label) {
  const start = text.search(/[\[{]/);
  if (start < 0) throw new Error(`${label} did not return JSON`);

  const opener = text[start];
  const closer = opener === '[' ? ']' : '}';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === opener) depth += 1;
    else if (ch === closer) {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error(`${label} returned incomplete JSON`);
}

function parseJson(stdout, label) {
  return JSON.parse(extractFirstJson(stdout, label));
}

async function main() {
  if (!existsSync(path.join(repoRoot, 'opencli', 'clis', 'gequhai'))) {
    throw new Error('Run from the gequhai-skill repository root.');
  }

  rmSync(artifactDir, { recursive: true, force: true });
  mkdirSync(downloadDir, { recursive: true });

  if (!skipOpencliInstall) {
    await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '-g', opencliPackage]);
  }

  const version = (await run('opencli', ['--version'])).stdout.trim().split(/\s+/)[0];
  if (version !== '1.6.1') {
    throw new Error(`This repository uses TypeScript opencli adapters and requires opencli 1.6.1; got ${version}.`);
  }

  if (!skipCliSync) {
    if (process.platform === 'win32') {
      await run('pwsh', ['-File', './scripts/sync-opencli.ps1', '-Clean']);
    } else {
      await run('bash', ['./scripts/sync-opencli.sh', '--clean']);
    }
  }

  const search = parseJson((await run('opencli', ['gequhai', 'search', '晴天 周杰伦', '--limit', '3', '-f', 'json'])).stdout, 'search');
  if (!Array.isArray(search) || !search.some((row) => row.url?.includes('/play/326'))) {
    throw new Error('Search smoke did not find 晴天 / play/326.');
  }

  const detail = parseJson((await run('opencli', ['gequhai', 'detail', '326', '-f', 'json'])).stdout, 'detail');
  if (detail.title !== '晴天' || detail.artist !== '周杰伦' || !detail.lyrics?.includes('晴天 - 周杰伦')) {
    throw new Error('Detail smoke returned unexpected title/artist/lyrics.');
  }

  const quark = parseJson((await run('opencli', ['gequhai', 'quark', '326', '-f', 'json'])).stdout, 'quark');
  if (!quark.quark_url?.startsWith('https://pan.quark.cn/')) {
    throw new Error('Quark smoke did not return a pan.quark.cn link.');
  }

  for (const [name, args] of [
    ['new', ['gequhai', 'new', '--limit', '2', '-f', 'json']],
    ['hot', ['gequhai', 'hot', '--limit', '2', '-f', 'json']],
    ['singers', ['gequhai', 'singers', '--limit', '2', '-f', 'json']],
  ]) {
    const rows = parseJson((await run('opencli', args)).stdout, name);
    if (!Array.isArray(rows) || rows.length < 1) {
      throw new Error(`${name} smoke returned no rows.`);
    }
  }

  console.log('\nWaiting 22s before /api/music download smoke to avoid upstream rate limiting...');
  await sleep(22_000);

  const download = parseJson((await run('opencli', ['gequhai', 'download', '326', '--output', downloadDir, '-f', 'json'])).stdout, 'download');
  if (download.title !== '晴天' || download.artist !== '周杰伦' || download.bitrate !== '128kbps') {
    throw new Error('Download smoke returned unexpected metadata.');
  }

  const files = readdirSync(downloadDir).filter((file) => file.endsWith('.mp3'));
  if (files.length !== 1) throw new Error(`Expected 1 downloaded MP3, found ${files.length}.`);
  const mp3Path = path.join(downloadDir, files[0]);
  const size = statSync(mp3Path).size;
  if (size < 4_000_000) throw new Error(`Downloaded MP3 is too small: ${size} bytes.`);

  console.log(`\nOK: downloaded ${mp3Path} (${size} bytes)`);
  console.log('OK: gequhai CLI launch + upstream smoke passed.');
}

main().catch((error) => {
  console.error(`\nFAILED: ${error.message}`);
  process.exit(1);
});
