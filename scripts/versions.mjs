export function nextVersion(previous, message) {
  if (!/^\d+\.\d+\.\d+$/.test(previous)) throw new Error('Invalid baseline version');
  const instructions = [...message.matchAll(/^Release-Bump:[ \t]*(\S+)[ \t]*$/gm)];
  if (instructions.length > 1) throw new Error('Use one Release-Bump trailer');
  const [major, minor, patch] = previous.split('.').map(Number);
  switch (instructions[0]?.[1] ?? 'patch') {
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'major':
      return `${major + 1}.0.0`;
    default:
      throw new Error('Unknown Release-Bump value');
  }
}
