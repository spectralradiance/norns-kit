# Installer

Installs Urdr, Verdandi, Valkyrie and Fylgja in Windows, and updates them with a click. They're
built on this computer from their folders beside `norns-kit`, which need their packages installed.

**Update Norn apps**, in the Start menu, brings each installed app up to what is committed on its
`main` branch, pushed or not. Work that isn't committed is left out. An app that's open is changed
once it's closed, and one that doesn't build keeps the version it has.

From here:

```bash
node installer/cli.ts                     # update what's installed, as the window does
node installer/cli.ts urdr verdandi       # install or update these
node installer/cli.ts valkyrie --folder   # from its folder as it stands, with uncommitted work
node installer/cli.ts --updater           # install the window itself
```

The apps go in `Norn apps` in your user folder, where `NORN_INSTALLED` can put them elsewhere. The
version before the last is kept in `.previous` there, and what each build said in `.logs`. Their
records and settings are where they always are, and aren't touched.

To add the Start menu shortcuts:

```powershell
& "$HOME\Norn apps\Update Norn apps\Update Norn apps.exe" --shortcuts
```

To remove an app, delete its folder and its shortcut. What an app needs is in [apps.ts](apps.ts).
