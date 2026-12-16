// A strong password, made in the browser: 16 characters from a set without
// look-alikes (no 0/O, 1/l/I), so it can be read out or typed without mistakes.
export function newPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*?"];
  const all = sets.join("");
  const pick = (s: string) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return s[a[0] % s.length];
  };
  const chars = [...sets.map(pick), ...Array.from({ length: 12 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    const j = a[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
