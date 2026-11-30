# Usher

A GNOME app manager. It lists the applications installed on this machine, tells you where each one
came from, and lets you open or uninstall it.

- **Browse and search** everything the desktop would show, and filter by source.
- **Inspect** an app: source, package or Flatpak ID, version, installed size, command, desktop file.
- **Uninstall** it the way it was installed:

  | Source         | How it is removed                                                                             |
  | -------------- | --------------------------------------------------------------------------------------------- |
  | Flatpak        | `flatpak uninstall` from the installation (user or system) it lives in.                       |
  | System package | `pkexec apt-get remove`, after a dry run so the dialog lists anything else that would go too. |
  | Snap           | `snap remove`.                                                                                |
  | AppImage       | The AppImage and its launcher are moved to the trash.                                         |
  | Local launcher | The `.desktop` file is moved to the trash.                                                    |

Usher is written in TypeScript, runs on [GJS](https://gjs.guide/) with GTK 4 and libadwaita, and is
built with [Vite+](https://viteplus.dev/).

Requirements: `gjs`, GTK 4 and libadwaita 1.5 or newer. Package details need `dpkg-query` for system
packages and `flatpak` for Flatpaks; without them the apps are still listed, with less detail.

## Development

```sh
pnpm install
pnpm start      # bundle to dist/usher.js and run it with gjs
vp test run     # unit tests
vp check        # format, lint, type-check
vp run ready    # all of the above plus a build
```

## Layout

| Path        | What lives there                                                                            |
| ----------- | ------------------------------------------------------------------------------------------- |
| `src/core/` | Pure logic: classifying apps, filtering, parsing package-tool output, planning a removal.   |
| `src/gjs/`  | The parts that touch the system: reading desktop entries, running commands, trashing files. |
| `src/ui/`   | The window and the details page.                                                            |
| `tests/`    | Tests for `src/core/`, which run in Node.                                                   |
