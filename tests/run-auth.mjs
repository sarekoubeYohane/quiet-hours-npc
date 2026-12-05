import { mkdtemp, readFile, writeFile, rm, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const directory = await mkdtemp(join(tmpdir(), 'quiet-hours-auth-'));
try {
  const sources = [
    ...(await readdir('lib')).filter(file => file.endsWith('.ts')).map(file => `lib/${file}`),
    'app/api/world/route.ts', 'app/api/auth/github/route.ts', 'app/api/auth/github/callback/route.ts', 'app/api/auth/logout/route.ts',
  ];
  for (const source of sources) {
    const output = join(directory, source.replace(/\.ts$/, '.cjs'));
    await mkdir(dirname(output), { recursive: true });
    const result = ts.transpileModule(await readFile(source, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.CommonJS } });
    const code = result.outputText.replace(/require\("([^\"]+)"\)/g, (match, name) => {
      if (name === 'zod') return `require(${JSON.stringify(require.resolve(name))})`;
      if (name === 'cloudflare:workers') return `require(${JSON.stringify(join(directory, 'bindings.cjs'))})`;
      if (name === 'next/headers') return `require(${JSON.stringify(join(directory, 'headers.cjs'))})`;
      if (name === 'next/navigation') return '({redirect: () => { throw Error("Unexpected redirect"); }})';
      if (name.startsWith('@/public/') && name.endsWith('.json')) return `({ default: require(${JSON.stringify(resolve(name.slice(2)))}) })`;
      if (name.startsWith('@/')) return `require(${JSON.stringify(join(directory, name.slice(2) + '.cjs'))})`;
      if (name.startsWith('.')) return `require(${JSON.stringify(resolve(dirname(output), name + '.cjs'))})`;
      return match;
    });
    await writeFile(output, code);
  }
  await writeFile(join(directory, 'headers.cjs'), 'let current = new Headers(); exports.set = value => { current = value; }; exports.headers = async () => current;');
  await writeFile(join(directory, 'bindings.cjs'), 'exports.env = {};');
  await writeFile(join(directory, 'fixture.cjs'), `
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(':memory:');
    const env = require('./bindings.cjs').env;
    // Each bind returns independent values, just like a D1 prepared statement.
    function prepare(sql,values=[]) { return {
      bind(...args) { return prepare(sql,args); },
      async first() { return db.prepare(sql).get(...values) ?? null; },
      async all() { return { results: db.prepare(sql).all(...values) }; },
      execute() { return { meta: { changes: Number(db.prepare(sql).run(...values).changes) } }; },
      async run() { return this.execute(); },
    }; }
    env.DB = { prepare, async batch(statements) {
      // No await between BEGIN and COMMIT: other ordinary reads/writes cannot
      // observe or join a partially executed transaction on this connection.
      db.exec('BEGIN IMMEDIATE');
      try { const results=statements.map(statement=>statement.execute());db.exec('COMMIT');return results; }
      catch(error) { db.exec('ROLLBACK');throw error; }
    } };
    exports.reset = () => { for (const row of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) db.exec('DROP TABLE ' + row.name); };
    exports.migrate = sql => db.exec(sql);
    exports.installLegacyWorlds = owners => { for(const owner of owners) db.prepare('INSERT INTO worlds (owner,state,version,locked_until) VALUES (?,?,0,0)').run(owner,JSON.stringify(require('./lib/world.cjs').seedWorld())); };
    exports.env = env;
  `);
  const sql = (await Promise.all((await readdir('drizzle')).filter(f => f.endsWith('.sql')).sort().map(f => readFile(join('drizzle', f), 'utf8')))).join('\n');
  await writeFile(join(directory, 'migrations.sql'), sql);
  const selected = process.argv.slice(2);
  const result = spawnSync(process.execPath, ['--test', ...(selected.length ? selected : ['tests/auth-d1-fixture.test.cjs', 'tests/auth-api.test.cjs', 'tests/model-keys-api.test.cjs', 'tests/reset-api.test.cjs'])], { stdio: 'inherit', env: { ...process.env, QUIET_HOURS_AUTH_BUILD: directory } });
  process.exitCode = result.status ?? 1;
} finally { await rm(directory, { recursive: true, force: true }); }

