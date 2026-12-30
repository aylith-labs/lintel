#!/usr/bin/env node
/**
 * Try one manifest against the real service, and print what every field finds.
 *
 *     node conformance/live.mjs npm https://www.npmjs.com/package/react
 *
 * Not part of `npm test`: it needs the network, and a service that is down says
 * nothing about a manifest. Run it by hand on two references that exist and one
 * that does not before adding or changing a manifest.
 *
 * It is as strict as the strictest host. It takes no compressed answer and none
 * over 1 MB, and follows a redirect only to a site the manifest itself asks.
 * It sends requests one at a time, at most two a second, and names nobody.
 *
 * A manifest that signs in, runs a program or changes something is refused: a
 * token has no business on a command line.
 */

import { readFileSync } from 'node:fs';
import { request as ask } from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MOST = 1_000_000;
const PAUSE = 600;
const REDIRECTS = 5;

const stop = why => { console.error(why); process.exit(2); };

const [id, reference, ...rest] = process.argv.slice(2);
if (!id || !reference || rest.length) stop('usage: node conformance/live.mjs <integration id> <link or text>');
if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) stop(`${id} is not an integration ID`);

const manifest = JSON.parse(readFileSync(join(root, 'integrations', `${id}.json`), 'utf8'));
const steps = manifest.fetch ?? [];
if (manifest.credentials?.length || steps.some(step => step.auth) || JSON.stringify(manifest).includes('{{credentials.')) {
    stop(`${id} signs in, and this script sends no credentials`);
}
if (steps.some(step => step.type === 'command')) stop(`${id} runs a program, and this script runs none`);
if (steps.some(step => (step.method ?? 'GET').toUpperCase() !== 'GET' || step.body)) stop(`${id} sends more than a question`);
if (steps.some(step => !step.url?.startsWith('https://'))) stop(`${id} asks without encryption`);

const settings = Object.fromEntries((manifest.settings ?? []).map(setting => [setting.key, setting.default ?? '']));
const missing = (manifest.settings ?? []).find(setting => setting.required && !setting.default);
if (missing) stop(`${id} needs the setting "${missing.key}", which has no default`);

// ---- the match -------------------------------------------------------------

const kind = /^[a-z][a-z0-9+.-]*:\/\//i.test(reference) ? 'link' : 'text';
let groups;
for (const matcher of manifest.matchers ?? []) {
    if ((matcher.kind ?? 'link') !== kind) continue;
    const found = new RegExp(matcher.pattern).exec(reference);
    if (!found || (kind === 'text' && found[0] !== reference)) continue;
    groups = { ...found.groups, match: kind === 'link' ? reference : found[0], ...(kind === 'link' ? { uri: reference } : {}) };
    console.log(`match   ${matcher.description ?? matcher.pattern}`);
    if (matcher.link) console.log(`opens   ${expand(matcher.link, true)}`);
    break;
}
if (!groups) stop(`no ${kind} matcher in ${id}.json takes ${reference}`);
for (const [name, value] of Object.entries(groups)) {
    if (value !== undefined && name !== 'match' && name !== 'uri') console.log(`        ${name} = ${value}`);
}

// ---- templates and paths, as SPEC.md section 8 has them ---------------------

const results = {};
let last;

function pointer(value, path) {
    if (path === '' || path === '/') return value;
    for (const part of path.slice(1).split('/')) {
        const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
        if (Array.isArray(value)) value = /^-?\d+$/.test(key) ? value.at(Number(key)) : undefined;
        else if (value !== null && typeof value === 'object') value = Object.hasOwn(value, key) ? value[key] : undefined;
        else return undefined;
    }
    return value;
}
function at(path) {
    if (path.startsWith('/')) return pointer(last, path);
    const colon = path.indexOf(':');
    return pointer(results[path.slice(0, colon)], path.slice(colon + 1));
}
const scalar = value => ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : '';

function expand(template, inUrl) {
    return template.replace(/\{\{([^{}]*)\}\}/g, (_, written) => {
        const name = written.trim();
        if (name.startsWith('settings.')) return settings[name.slice(9)] ?? '';
        const value = name.includes(':') || name.startsWith('/') ? scalar(at(name)) : groups[name] ?? '';
        return inUrl ? encodeURIComponent(value) : value;
    });
}

// ---- the requests ----------------------------------------------------------

const sleep = ms => new Promise(done => setTimeout(done, ms));

function send(url, headers, timeout) {
    return new Promise(done => {
        const options = { headers: { Accept: 'application/json', 'User-Agent': 'shefrd', ...headers }, signal: AbortSignal.timeout(timeout) };
        const failed = error => done({ failure: error.name === 'TimeoutError' ? `nothing within ${timeout} ms` : error.message });
        ask(url, options, response => {
            const parts = [];
            let size = 0;
            response.on('data', part => {
                size += part.length;
                if (size > MOST) { done({ failure: `the answer is over ${MOST} bytes` }); response.destroy(); }
                else parts.push(part);
            });
            response.on('error', failed);
            response.on('end', () => done({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) }));
        }).on('error', failed).end();
    });
}

let asked = 0;
async function follow(step) {
    let url = expand(step.url, true);
    const headers = Object.fromEntries(Object.entries(step.headers ?? {}).map(([name, value]) => [name, expand(value, false)]));
    const mayAsk = new Set(steps.map(other => new URL(expand(other.url, true)).host));
    for (let hop = 0; hop <= REDIRECTS; hop++) {
        if (asked++) await sleep(PAUSE);
        const since = Date.now();
        const answer = await send(url, headers, step.timeoutMs ?? 8000);
        console.log(`ask     ${url}`);
        if (answer.failure) return { failure: answer.failure };
        console.log(`        ${answer.status}, ${answer.body.length} bytes, ${Date.now() - since} ms`);
        if ([301, 302, 303, 307, 308].includes(answer.status) && answer.headers.location) {
            url = new URL(answer.headers.location, url).href;
            if (new URL(url).protocol !== 'https:' || !mayAsk.has(new URL(url).host)) return { failure: `it leads to ${url}, which the manifest does not name` };
            continue;
        }
        const encoding = answer.headers['content-encoding'];
        if (encoding && encoding !== 'identity') return { failure: `the answer is compressed (${encoding}) though nobody asked for that` };
        let value;
        try { value = JSON.parse(answer.body.toString('utf8')); } catch { /* told below */ }
        if (value === null || typeof value !== 'object') value = undefined;
        if (answer.status < 200 || answer.status > 299) return { value, failure: `answered ${answer.status}` };
        return value === undefined ? { failure: 'the answer is no JSON object or list' } : { value };
    }
    return { failure: 'it was sent on too many times' };
}

let failure;
for (const step of steps) {
    if (step.when !== undefined && !expand(step.when, false)) continue;
    if (step.unless !== undefined && expand(step.unless, false)) continue;
    const answer = await follow(step);
    if (answer.value !== undefined) results[step.id] = last = answer.value;
    if (!answer.failure) continue;
    console.log(`        ${step.optional ? 'went on without it' : 'stopped'}: ${answer.failure}`);
    if (!step.optional) { failure = answer.failure; break; }
}

// ---- what the card would say -----------------------------------------------

const shown = value => {
    const text = scalar(value).replace(/\s+/g, ' ').trim();
    if (!text) return value === undefined || value === null || value === '' ? '(nothing)' : '(nothing: a list or an object)';
    return text.length > 160 ? `${text.slice(0, 160)}… (${text.length} characters)` : text;
};
console.log();
for (const part of [...(manifest.fields ?? []), ...(manifest.tabs ?? [])]) {
    const mark = part.default === false ? '-' : '+';
    console.log(`  ${mark} ${(part.label ?? part.key).padEnd(24)} ${part.path.padEnd(52)} ${shown(at(part.path))}`);
}
console.log('\n+ is on the card from the start, - is off until it is turned on');
if (failure) process.exit(1);
