import { describe, expect, it } from 'vitest';
import { developmentIdentity } from '../lib/signing-identities.mts';

const line = (index: number, digit: string, name: string) =>
  `  ${index}) ${digit.repeat(40)} "${name}"`;
const DEVELOPER_ID = 'Developer ID Application: Jane Doe (TEAM123456)';
const DEVELOPMENT = 'Apple Development: Jane Doe (ABCDE12345)';

describe('developmentIdentity', () => {
  it('prefers Apple Development, wherever it is listed', () => {
    const output = [
      line(1, 'A', DEVELOPER_ID),
      line(2, 'B', DEVELOPMENT),
      '     2 valid identities found',
    ].join('\n');
    expect(developmentIdentity(output)).toEqual({ hash: 'B'.repeat(40), name: DEVELOPMENT });
  });

  it('falls back to Developer ID Application', () => {
    expect(developmentIdentity(line(1, 'A', DEVELOPER_ID))?.name).toBe(DEVELOPER_ID);
  });

  it('finds none in an empty keychain, or with only certificates of another kind', () => {
    expect(developmentIdentity('     0 valid identities found\n')).toBeNull();
    expect(
      developmentIdentity(line(1, 'C', 'Apple Distribution: Jane Doe (TEAM123456)')),
    ).toBeNull();
  });
});
