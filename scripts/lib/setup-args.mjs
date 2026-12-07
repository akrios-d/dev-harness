// Parses: <project-path> --stack java|angular [--contracts repo|backend]
export function parseSetupArgs(argv) {
  const [target, ...rest] = argv;
  const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
  const stack = opt('--stack');
  const contractsMode = opt('--contracts') ?? 'backend';
  const ok = target && ['java', 'angular'].includes(stack) && ['repo', 'backend'].includes(contractsMode);
  return ok ? { target, stack, contractsMode } : null;
}
