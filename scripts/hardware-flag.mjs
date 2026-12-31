/**
 * `--hardware=cpu=6,gpu=off` (or `--hardware cpu=6,gpu=off`) on a run command: one flag for what the AI may use of
 * this computer. `--hardware=amd` is the AMD processor and AMD graphics in one. It becomes NEUROCLAW_HARDWARE, which everything the command starts inherits; what the switches mean
 * is in `models && skills/core/hardware-flags.ts`. The flag wins over a NEUROCLAW_HARDWARE already set.
 *
 * `npm run app --hardware=...` without the extra `--` works too: npm keeps the flag and leaves it in the environment.
 */

/** Takes the flag out of `argv` (changed in place) and puts it in `env`. Returns the value, or null when not given. */
export function takeHardwareFlag(argv = process.argv, env = process.env) {
  let value = env.npm_lifecycle_event && env.npm_config_hardware && env.npm_config_hardware !== 'true' ? env.npm_config_hardware : null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--hardware=')) value = argv.splice(i--, 1)[0].slice('--hardware='.length);
    else if (argv[i] === '--hardware') {
      const [, next] = argv.splice(i--, 2);
      if (!next || next.startsWith('--')) throw new Error('--hardware needs a value, for example --hardware=cpu=6,gpu=off');
      value = next;
    }
  }
  if (value !== null) env.NEUROCLAW_HARDWARE = value;
  return value;
}
