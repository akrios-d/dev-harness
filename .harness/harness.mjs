#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const install = new URL('./install.json', import.meta.url);
const script = existsSync(install)
  ? pathToFileURL(join(JSON.parse(readFileSync(install, 'utf8')).harness, 'scripts/execution-telemetry.mjs'))
  : new URL('../scripts/execution-telemetry.mjs', import.meta.url);
const { main } = await import(script);
process.exitCode = await main();
