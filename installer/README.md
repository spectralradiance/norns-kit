# Installer

Installs Urdr, Verdandi, Valkyrie and Fylgja in Windows, and keeps them up to date. They're built on
this computer from their folders beside `norns-kit`, which need their packages installed.

**Update Norn apps** starts with Windows and stays in the background. When something is committed on
an app's `main` branch, pushed or not, it builds the new version while you go on using the one you
have, and puts it in when you close the app. So restarting an app is all there is to do, and a
notification says when there's something to restart for. An app that doesn't build keeps the version
it has. Opening it from the Start menu shows how things stand.

It also keeps going what an app does while it's closed, such as Urdr's sharing with your phone and
tablet. An app that has such a part names it as `background` in [apps.ts](apps.ts).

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
& "$HOME\Norn apps\Update Norn apps\Update Norn apps.exe" --shortcuts
```

To remove an app, delete its folder and its shortcut. What an app needs is in [apps.ts](apps.ts).
