# Installer

Installs Urdr, Verdandi, Valkyrie, Fylgja and Skuldr in Windows, and keeps them up to date. They're built on
this computer from their folders beside `norns-kit`, which need their packages installed.

**Gjallarhorn** starts with Windows and stays in the background. When something is committed on
an app's `main` branch, pushed or not, it builds the new version while you go on using the one you
have, and puts it in when you close the app. So restarting an app is all there is to do, and a
notification says when there's something to restart for. An app that doesn't build keeps the version
it has. Opening it from the Start menu shows how things stand.

It also keeps going what an app does while it's closed, such as Urdr's sharing with your phone and
tablet. An app that has such a part names it as `background` in [apps.ts](apps.ts).

## Ask

Its window also has a chat that looks things up in Urdr, Verdandi, Valkyrie and Skuldr, open or
not, and links to what it finds: a book, a draft, a task, a post. It only reads. Which apps it can
look in, and which model answers, are chosen in its settings: one on this computer with Ollama, or a
company's, which is then sent what it reads. Fylgja is private, and isn't part of it.

An app that can be asked names a script as `assistant` in [apps.ts](apps.ts). [ask.ts](ask.ts)
starts it for each question, with the system's folders as its argument, and ends it after. The
script offers read-only tools with `serveTools` from `@norn-apps/ai-core`, and may give links such as
`norn://urdr/item/…`. Following one starts the app with `--show=item/…`, and the app checks that
it's a page of its own.

Chats are kept in `Documents\Norns\Chats`, and what was looked up is added to the AI history beside
it. Keys are encrypted, in Gjallarhorn's own settings. `NORN_RECORDS` puts the chats and history
elsewhere, for trying things out.

## Updates

Work that isn't committed is left out, in `norns-kit` too: an app that uses packages from there is
built with what's committed of them, and again when they change. What's installed in each folder's
`node_modules` is used as it is.

To stop it starting with Windows, turn it off in Windows' settings, under Apps and then Startup.

From here:

```bash
node installer/cli.ts                     # update what's installed, as the updater does
node installer/cli.ts urdr verdandi       # install or update these
node installer/cli.ts valkyrie --folder   # from its folder as it stands, with uncommitted work
node installer/cli.ts --updater           # install the updater itself
```

The apps go in `Norn apps` in your user folder, where `NORN_INSTALLED` can put them elsewhere. The
version before the last is kept in `.previous` there, and what each build said in `.logs`. Their
records and settings are where they always are, and aren't touched.

To add the Start menu shortcuts, and start the updater with Windows from then on:

```powershell
& "$HOME\Norn apps\Gjallarhorn\Gjallarhorn.exe" --shortcuts
```

To remove an app, delete its folder and its shortcut. What an app needs is in [apps.ts](apps.ts).
