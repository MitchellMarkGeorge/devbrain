/** A code signing certificate in the keychain, with its private key. */
export interface SigningIdentity {
  // the certificate's SHA-1, which names it to codesign even when two share a name
  hash: string;
  name: string;
}

// The kinds that will do for a development build, the one made for it first
const KINDS = ['Apple Development:', 'Developer ID Application:'];

/**
 * The certificate to sign a development build with, from what
 * `security find-identity -v -p codesigning` prints; null when none will do.
 */
export function developmentIdentity(output: string): SigningIdentity | null {
  const identities = [...output.matchAll(/^\s*\d+\) ([0-9A-F]{40}) "(.+)"/gm)].map(
    ([, hash, name]) => ({ hash, name }),
  );
  for (const kind of KINDS) {
    const found = identities.find(({ name }) => name.startsWith(kind));
    if (found) return found;
  }
  return null;
}
