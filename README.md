# Usher

<img src="data/io.github.sipho_mokoena.Usher.svg" alt="" width="96" align="right">

A GNOME app manager. It lists the applications installed on this machine, tells you where each one
came from, and lets you open or uninstall it.

- **Browse and search** everything the desktop would show as a grid, filter by source, and sort by
  name or by installed size to see what takes up the most space.
- **Inspect** an app: source, package or Flatpak ID, version, installed size, command, desktop file.
- **Start at login**: switch autostart on or off per app.
- **Uninstall** it the way it was installed, or tick several apps and uninstall them in one go
  (system packages are then removed together, behind a single password prompt):

  | Source         | How it is removed                                                                                 |
  | -------------- | ------------------------------------------------------------------------------------------------- |
  | Flatpak        | `flatpak uninstall` from the installation (user or system) it lives in, optionally with its data. |
  | System package | `pkexec apt-get remove`, after a dry run so the dialog lists anything else that would go too.     |
  | Snap           | `snap remove`.                                                                                    |
  | AppImage       | The AppImage and its launcher are moved to the trash.                                             |
  | Local launcher | The `.desktop` file is moved to the trash.                                                        |

Usher is written in TypeScript, runs on [GJS](https://gjs.guide/) with GTK 4 and libadwaita, and is
built with [Vite+](https://viteplus.dev/).

Requirements: `gjs`, GTK 4 and libadwaita 1.5 or newer. Package details need `dpkg-query` for system
packages and `flatpak` for Flatpaks; without them the apps are still listed, with less detail.

## Install

**From a release** (needs only `gjs`, GTK 4 and libadwaita, no build tools):

```sh
curl -L https://github.com/sipho-mokoena/usher/releases/latest/download/usher.tar.gz | tar xz
sh usher-*/scripts/install.sh
```

**From source:**

```sh
pnpm install
pnpm app:install     # builds, then installs to ~/.local
```

Usher then shows up in the app grid. `sh scripts/install.sh --uninstall` (or `pnpm app:uninstall`) removes it again; set `PREFIX` to install
somewhere other than `~/.local`.

Shortcuts: <kbd>Ctrl</kbd>+<kbd>F</kbd> search (or just start typing), <kbd>Ctrl</kbd>+<kbd>R</kbd>
refresh, <kbd>Ctrl</kbd>+<kbd>Q</kbd> quit.

## Development

```sh
pnpm install
pnpm start      # bundle to dist/usher.js and run it with gjs
vp test run     # all tests
vp check        # format, lint, type-check
pnpm ready      # all of the above plus a build
```

The pure logic is tested in Node. The parts that touch the system run under `gjs` against a
throwaway home directory, bundled by Vite+ and driven from the same `vp test`.

## Layout

| Path        | What lives there                                                                            |
| ----------- | ------------------------------------------------------------------------------------------- |
| `src/core/` | Pure logic: classifying apps, filtering, parsing package-tool output, planning a removal.   |
| `src/gjs/`  | The parts that touch the system: reading desktop entries, running commands, trashing files. |
| `src/ui/`   | The window, the details page and the uninstall flow.                                        |
| `tests/`    | Tests for `src/core/` in Node, and for `src/gjs/` under gjs (`tests/gjs/`).                 |
| `data/`     | The launcher and icon. `scripts/install.sh` installs them with the built app.               |
