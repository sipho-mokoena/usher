import Gio from "gi://Gio";

export interface RunOptions {
  /** Resolve with stdout even when the command exits non-zero. */
  allowFailure?: boolean;
}

/** Run a command. Resolves with stdout; rejects with an Error carrying stderr. */
export function run(argv: string[], options: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    let proc: Gio.Subprocess;
    try {
      proc = new Gio.Subprocess({
        argv,
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
      });
      proc.init(null);
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    proc.communicate_utf8_async(null, null, (p, res) => {
      try {
        const [, out, err] = p!.communicate_utf8_finish(res);
        if (options.allowFailure || p!.get_successful()) resolve(out ?? "");
        else reject(new Error((err || out || `${argv[0]} failed`).trim()));
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  });
}
