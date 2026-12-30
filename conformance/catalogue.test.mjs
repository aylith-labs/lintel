import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(join(tmpdir(), 'lintel-catalogue-'));
const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const read = path => JSON.parse(readFileSync(join(temp, path), 'utf8'));
const write = (path, value) => writeFileSync(join(temp, path), JSON.stringify(value));
const script = join(temp, 'conformance/sync-catalogue.mjs');

/** Change one thing, see it refused for that reason, and put it back. */
function refused(path, change, why, ...flags) {
    const before = readFileSync(join(temp, path));
    change();
    const { status, stderr } = run(script, ...flags);
    assert.notEqual(status, 0, `accepted: ${why}`);
    assert.match(stderr, why);
    writeFileSync(join(temp, path), before);
}
const about = change => () => { const all = read('catalogue/about.json'); change(all); write('catalogue/about.json', all); };

try {
    mkdirSync(join(temp, 'conformance'));
    cpSync(join(root, 'conformance/sync-catalogue.mjs'), script);
    for (const item of ['catalogue', 'integrations', 'icons/services']) cpSync(join(root, item), join(temp, item), { recursive: true });
    assert.equal(run(script).status, 0);
    assert.equal(run(script, '--check').status, 0);

    const { integrations } = read('catalogue.json');
    const entry = id => integrations.find(one => one.id === id);
    assert.deepEqual(entry('jira').links, ['atlassian.net'], 'a host the person sets comes from about.json');
    assert.deepEqual(entry('slack').links, ['slack.com'], 'a workspace is no part of the host');
    assert.deepEqual(entry('youtube').links, ['youtu.be', 'youtube.com']);
    assert.ok(!('logo' in entry('cve')), 'no logo is left out, not empty');

    refused('catalogue.json', () => { const list = read('catalogue.json'); list.integrations[0].sha256 = '0'.repeat(64); writeFileSync(join(temp, 'catalogue.json'), JSON.stringify(list, null, 4) + '\n'); }, /catalogue\.json is stale/, '--check');
    refused('integrations/npm.json', () => appendFileSync(join(temp, 'integrations/npm.json'), '\n'), /catalogue\.json is stale/, '--check');
    refused('icons/services/npm.svg', () => appendFileSync(join(temp, 'icons/services/npm.svg'), '\n'), /catalogue\.json is stale/, '--check');
    refused('integrations/npm.json', () => appendFileSync(join(temp, 'integrations/npm.json'), '\r\n'), /CRLF/);
    refused('catalogue/about.json', about(all => { delete all.npm; }), /says nothing about: npm/);
    refused('catalogue/about.json', about(all => { all.acme = all.npm; }), /names no integration here: acme/);
    refused('catalogue/about.json', about(all => { all.npm.kind = 'things'; }), /kind "things"/);
    refused('catalogue/about.json', about(all => { all.npm.opens = 'x'.repeat(40); }), /longer than 39/);
    refused('catalogue/about.json', about(all => { delete all.jira.links; }), /jira: its patterns name no host/);
    assert.equal(run(script, '--check').status, 0, 'everything was put back');

    // The script that asks real services must never be handed a sign-in.
    const live = run(join(root, 'conformance/live.mjs'), 'jira', 'https://acme.atlassian.net/browse/ACME-142');
    assert.equal(live.status, 2);
    assert.match(live.stderr, /sends no credentials/);
    console.log('Catalogue hashes, host names and invalid-entry regression tests passed.');
} finally {
    rmSync(temp, { recursive: true, force: true });
}
