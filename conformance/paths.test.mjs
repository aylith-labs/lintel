import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { joinLinkRows } from '../paths/linkRows.ts';
import { pathCandidates, selectPathCandidate, fileHostKind, isRemoteUncPath } from '../paths/pathResolution.ts';
const cases = JSON.parse(readFileSync(new URL('../paths/cases.json', import.meta.url), 'utf8'));
for (const c of cases) {
    if ('fileHost' in c) assert.equal(fileHostKind(c.fileHost, c.localNames), c.kind, `host "${c.fileHost}"`);
    else if ('uncPath' in c) assert.equal(isRemoteUncPath(c.uncPath, c.localNames), c.remote, c.uncPath);
    else assert.deepEqual(pathCandidates(c.text,c.windows,c.source,c.distros,c.homes ?? {}).map(p=>p.path), c.paths, c.text);
}
const candidates = pathCandidates('/tmp/a.md', true, null, ['Ubuntu','Debian']);
assert.equal(selectPathCandidate(candidates,[true,true]),null);
assert.equal(selectPathCandidate(candidates,[false,false]),null);
assert.equal(selectPathCandidate(candidates,[false,true]).distro,'Debian');
const patterns = JSON.parse(readFileSync(new URL('../paths/patterns.json', import.meta.url), 'utf8'));
const text = 'read /tmp/shefrd-e05e0c5b-handoff.md and Z:\\home\\user\\x.png';
assert.deepEqual([...text.matchAll(new RegExp(patterns.posix,'g'))].map(m=>m[0]), ['/tmp/shefrd-e05e0c5b-handoff.md']);
assert.deepEqual([...text.matchAll(new RegExp(patterns.windows,'g'))].map(m=>m[0]), ['Z:\\home\\user\\x.png']);
assert.equal([...('https://example.org/tmp/a.md').matchAll(new RegExp(patterns.posix,'g'))].length,0);
// A leading ~ belongs to the path, so the home is not lost and the rest is not read as an absolute path.
const home = 'Read ~/.claude/plans/notes-tui-handoff-prompt.md and do what it says.';
assert.deepEqual([...home.matchAll(new RegExp(patterns.posix,'g'))].map(m=>m[0]), ['~/.claude/plans/notes-tui-handoff-prompt.md']);
assert.equal([...('a~/b c:~/d https://h/~u/x').matchAll(new RegExp(patterns.posix,'g'))].length,0);
// Sentence punctuation never ends a path, though it may appear inside one.
const ends = (re, s) => [...s.matchAll(new RegExp(patterns[re],'g'))].map(m=>m[0]);
assert.deepEqual(ends('posix', 'Prompt ready at ~/.claude/plans/notes-tui-handoff-prompt.md.'), ['~/.claude/plans/notes-tui-handoff-prompt.md']);
assert.deepEqual(ends('posix', 'is it /tmp/a.tar.gz? or /etc/hosts! or /srv/x: yes'), ['/tmp/a.tar.gz', '/etc/hosts', '/srv/x']);
assert.deepEqual(ends('posix', 'keep /tmp/a.b/c and /tmp/x.d'), ['/tmp/a.b/c', '/tmp/x.d']);
assert.deepEqual(ends('windows', String.raw`see C:\Users\user\a.md. and Z:\x\y.png?`), [String.raw`C:\Users\user\a.md`, String.raw`Z:\x\y.png`]);
console.log(`${cases.length} path cases plus ambiguity and detection checks passed.`);

for (const text of ["file:///C:/Users/a.md", "https://host/C:/a.txt"]) assert.equal([...text.matchAll(new RegExp(patterns.windows, "g"))].length, 0);

// A quoted path keeps its spaces; unquoted, a space still ends it. Two spaces in a row
// are row padding (hosts join rows), so a quote never pairs across them.
assert.deepEqual(ends('posix', "ls '/mnt/g/My Drive/ShareX Screenshots/a (1).mp4' also"), ['/mnt/g/My Drive/ShareX Screenshots/a (1).mp4']);
assert.deepEqual(ends('posix', 'open "~/My Notes/x.md" now'), ['~/My Notes/x.md']);
assert.deepEqual(ends('posix', 'see /mnt/g/My Drive/x.mp4'), ['/mnt/g/My']);
assert.deepEqual(ends('posix', "'/tmp/a    next row' x"), ['/tmp/a']);
assert.deepEqual(ends('posix', "'/tmp/a b\" c'"), ['/tmp/a']);
assert.deepEqual(ends('posix', "bash -c 'cd /tmp && make'"), ['/tmp']);
assert.deepEqual(ends('windows', String.raw`run "C:\Program Files\App\a b.exe" --x`), [String.raw`C:\Program Files\App\a b.exe`]);
assert.deepEqual(ends('windows', String.raw`'\\wsl.localhost\Ubuntu\home\a b.md'`), [String.raw`\\wsl.localhost\Ubuntu\home\a b.md`]);
assert.deepEqual(ends('windows', String.raw`see C:\Program Files\x`), [String.raw`C:\Program`]);
console.log('Quoted path checks passed.');

// Links that a program broke over several rows.
const wrapped = JSON.parse(readFileSync(new URL('../paths/wrappedLinks.json', import.meta.url), 'utf8'));
const linkPatterns = { ...patterns, url: String.raw`\b(?:https?|ftp|file)://[-A-Za-z0-9+&@#/%?=~_|$!:,.;]*[A-Za-z0-9+&@#/%=~_|$]` };
for (const c of wrapped) {
    assert.equal(new Set(c.rows.map(r => r.length)).size, 1, `${c.name}: rows of one width`);
    const row = c.rows.findIndex(r => r.includes(c.link));
    const start = c.rows[row].indexOf(c.link);
    const joined = joinLinkRows(c.rows, row, start, start + c.link.length, text => {
        const found = new RegExp(linkPatterns[c.kind], 'g').exec(text);
        return found?.index === 0 ? found[0].length : 0;
    });
    assert.equal(joined?.text ?? null, c.text, c.name);
    // The parts are where the text is, so that a host can underline them.
    if (joined) assert.ok(joined.text.startsWith(c.link.replaceAll('\uffff', '')) && joined.parts.length > 1, c.name);
    if (joined) assert.equal(joined.parts.map(p => c.rows[p.row].slice(p.start, p.end)).join('').replaceAll('\uffff', ''), c.text, c.name);
}
console.log(`${wrapped.length} links over several rows passed.`);
