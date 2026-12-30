// Writes catalogue.json: every integration, what it opens, and the hash of its file.
// A host shows the list and downloads the one a person adds. See SPEC.md, "The catalogue".
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KINDS = ['issues', 'code', 'packages', 'docs', 'chat', 'design', 'monitoring', 'data', 'media', 'reference', 'agents'];
const LONGEST_OPENS = 39;

const about = JSON.parse(readFileSync(join(root, 'catalogue/about.json'), 'utf8'));
const files = (folder, end) => readdirSync(join(root, folder)).filter(file => file.endsWith(end)).map(file => file.slice(0, -end.length));
const ids = files('integrations', '.json');
const unlisted = ids.filter(id => !Object.hasOwn(about, id));
assert.deepEqual(unlisted, [], `catalogue/about.json says nothing about: ${unlisted.join(', ')}`);
const unknown = Object.keys(about).filter(id => !ids.includes(id));
assert.deepEqual(unknown, [], `catalogue/about.json names no integration here: ${unknown.join(', ')}`);
const strays = files('icons/services', '.svg').filter(id => !ids.includes(id));
assert.deepEqual(strays, [], `icons/services has a logo of no integration: ${strays.join(', ')}`);

// The hash is of the file as it is committed, which is what a host downloads.
function hashed(path) {
    const bytes = readFileSync(join(root, path));
    assert.ok(!bytes.includes('\r'), `${path}: has CRLF line ends; commit it with LF`);
    return createHash('sha256').update(bytes).digest('hex');
}

// ---- the hosts a link pattern accepts --------------------------------------

/** Every host `pattern` can start with, `*` where it takes more than one text. */
function hosts(pattern) {
    const start = /^\^https\??:\/\//.exec(pattern);
    if (!start) return [];
    let at = start[0].length;
    const join2 = (left, right) => left.flatMap(a => right.map(b => a + b));
    const group = () => {
        const ways = [];
        let way = [''];
        while (at < pattern.length && pattern[at] !== ')' && pattern[at] !== '/') {
            if (pattern[at] === '|') { ways.push(way); way = ['']; at++; continue; }
            let part;
            if (pattern[at] === '(') {
                const opened = /^\((?:\?(?::|<[A-Za-z_]\w*>|(<?[=!])))?/.exec(pattern.slice(at));
                at += opened[0].length;
                part = group();
                assert.equal(pattern[at], ')', `cannot tell the host of ${pattern}`);
                at++;
                if (opened[1]) part = [''];
            } else if (pattern[at] === '[') {
                at += /^\[(?:\\.|[^\]\\])*\]/.exec(pattern.slice(at))[0].length;
                part = ['*'];
            } else if (pattern[at] === '\\') {
                part = [/[a-z]/i.test(pattern[at + 1]) ? '*' : pattern[at + 1]];
                at += 2;
            } else part = [pattern[at] === '.' ? '*' : pattern[at]], at++;
            const times = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(pattern.slice(at));
            if (times) {
                at += times[0].length;
                part = times[0][0] === '?' ? ['', ...part] : ['*'];
            }
            way = join2(way, part);
        }
        ways.push(way);
        return ways.flat();
    };
    return group();
}

/** The part of a host that is always there: `acme.slack.com` is `slack.com`. */
function fixed(host) {
    const known = host.slice(host.lastIndexOf('*') + 1);
    if (known !== host && !known.startsWith('.')) return null;
    const name = known.replace(/^\./, '');
    return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(name) ? name : null;
}

function links(id, manifest) {
    const said = about[id].links ?? [];
    assert.ok(Array.isArray(said) && said.every(host => typeof host === 'string' && fixed(host) === host), `${id}: links in catalogue/about.json are host names, like example.com`);
    const read = (manifest.matchers ?? []).filter(matcher => (matcher.kind ?? 'link') === 'link').flatMap(matcher => hosts(matcher.pattern)).map(fixed);
    const all = [...new Set([...said, ...read.filter(Boolean)])].sort();
    assert.ok(all.length || about[id].links, `${id}: its patterns name no host, so say in catalogue/about.json which "links" it takes`);
    // A host stands for the ones under it, so www.example.com says no more than example.com.
    return all.filter(host => !all.some(other => host.endsWith(`.${other}`)));
}

// ---- the list --------------------------------------------------------------

const integrations = ids.map(id => {
    const { kind, opens } = about[id];
    assert.ok(KINDS.includes(kind), `${id}: kind "${kind}" is none of ${KINDS.join(', ')}`);
    assert.ok(typeof opens === 'string' && opens.trim() === opens && opens, `${id}: say what it opens`);
    assert.ok(opens.length <= LONGEST_OPENS, `${id}: "${opens}" is longer than ${LONGEST_OPENS} characters`);
    const file = `integrations/${id}.json`;
    const manifest = JSON.parse(readFileSync(join(root, file), 'utf8'));
    assert.equal(manifest.id, id, `${file}: its id is ${manifest.id}`);
    const logo = `icons/services/${id}.svg`;
    return {
        id, name: manifest.name ?? id, kind, opens, links: links(id, manifest), file, sha256: hashed(file),
        ...(existsSync(join(root, logo)) ? { logo, logoSha256: hashed(logo) } : {}),
    };
});
const order = entry => entry.name.toLowerCase();
integrations.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : a.id < b.id ? -1 : 1));

const content = JSON.stringify({ lintel: 1, integrations }, null, 4) + '\n';
const path = join(root, 'catalogue.json');
if (process.argv.includes('--check')) {
    const there = existsSync(path) ? readFileSync(path, 'utf8') : '';
    assert.ok(there === content, 'catalogue.json is stale: run npm run sync:catalogue and commit it');
} else writeFileSync(path, content);
console.log(`${process.argv.includes('--check') ? 'Checked' : 'Listed'} ${integrations.length} integrations, ${integrations.filter(entry => entry.logo).length} with a logo.`);
