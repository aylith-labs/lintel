# Path recognition and WSL resolution

The patterns recognize absolute drive paths, UNC paths and POSIX paths in text.
They are bounded by whitespace or surrounding markup, except that a path wrapped in
matching `'` or `"` quotes keeps single spaces (`'/mnt/g/My Drive/a.mp4'`); two spaces
in a row still end it, because hosts join wrapped and padded rows. Hosts should prefer explicit
OSC 8 / Markdown links over detected paths, and run detection with their regex
budget. Paths are data, never shell command text.

`pathResolution.ts` and `PathResolution.h` implement the same pure policy:

1. Keep explicit Windows drive and UNC paths unchanged, even inside WSL.
2. On Windows, `/mnt/<drive>/...` resolves to that drive.
3. A POSIX path belongs to the producing WSL distribution when known.
4. If the source distribution is unknown, probe registered distributions
   asynchronously and accept only a unique existing candidate. Do not guess when
   two distributions contain the path. Show the ambiguity rather than silently
   opening one. Do not start a shell to resolve a hover.
5. Linux/macOS POSIX paths remain local paths. Parse file URI fragments and
   percent escapes before applying this policy; never percent-decode bare paths.
6. `~/...` is part of the path, not text before one: detection keeps the `~`, so
   `~/.claude/x.md` is never read as the absolute `/.claude/x.md`. It expands to the
   home of whoever printed it, which the host supplies: the source distribution's
   home when the source is WSL, otherwise the host's own home (the Windows profile
   directory on Windows). With no known home there is no candidate. Do not probe
   other distributions for a home, and do not guess one.
7. A `file://` host that is not this machine or WSL names a **remote path**. It never
   becomes a UNC path (`file://server/share/x` is not `\\server\share\x`), and nothing
   that runs without a click (a hover, a preview, an existence check, a Markdown image)
   reads it or any `\\server\...` path on another machine. That would be an SMB
   connection to whatever machine a program in the terminal chose to print.
   `fileHostKind` / `ClassifyFileHost` say which kind a host is, and
   `isRemoteUncPath` / `IsRemoteUncPath` say whether a UNC path is on another
   machine. Windows resolves `..` before it opens a path, so `//?/C:/../UNC/server/share`
   is a file on `server`; the check answers "remote" for a `..` that can leave the drive or
   the server, and for the `\??\` prefix. It sees only the text, so a host on Windows asks
   it about the path as printed **and** about what `GetFullPathNameW` makes of it, and takes
   a path that cannot be resolved for remote. A symbolic link to another machine is not
   seen by either. Empty, `localhost`, `127.0.0.1`, `::1` and the names the host supplies
   for itself are local; `wsl$` and `wsl.localhost` are WSL; everything else is
   remote. A remote path is previewed only through a remote reader (SPEC.md, "Host
   file-preview capability"), and only when the pane is known to be on that machine.

## Links over several rows

A terminal knows when it wrapped a row itself. A program that wraps its own text, inside a box
or with an indent, prints separate rows, and a pattern finds a link that stops at the edge:

```text
│ C:\Users\user\AppData\Local\Temp\scratchpad\shefrd-li │
│ ntel-prompt.md as soon as the other one is done      │
```

`linkRows.ts` and `LinkRows.h` find the rest. The host gives them its rows, one character for
each column, and runs its own pattern again on the joined text. A link goes on in the next row
only when all of this is true:

1. It reaches the edge: the side of a box, or the end of the row, at most four blank columns away.
   No row next to it goes on further.
2. The next row has the same sides and the same or a hanging indent.
3. The whole word would not have fitted in one row. A word that fits is moved, not broken.
   Rows without a single blank column are the exception: a terminal inside a terminal breaks those.
4. The next row does not begin like a link, a file of a list, a sentence or a common word.

A host underlines every part, opens the joined text from any of them, and leaves out the blank
columns and the sides of the box between them. `wrappedLinks.json` has the cases. Joining is a
guess from looks, so an OSC 8 link always wins over it.

Hosts provide distribution names and home directories from their registry/session
context (a WSL home comes from the distribution's default user and its
`/etc/passwd`, read over the file system, never by starting a shell) and perform
bounded filesystem checks off the UI thread. The pure module does no filesystem,
process or registry I/O. A `Z:\...` mapped drive stays a Windows path regardless of
what backs the mapping.

Synchronize consumers and verify their committed copies:

```sh
npm run sync:paths -- --terminal /path/to/terminal --torbie /path/to/torbie
npm run sync:paths -- --check --terminal /path/to/terminal --torbie /path/to/torbie
npm test
```

The host caps the number of registered distributions it probes; operating-system filesystem
calls may still take time on an unavailable share. They must not block the UI thread.
