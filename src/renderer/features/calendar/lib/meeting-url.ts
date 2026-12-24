import { safeExternalUrl } from '@common/safe-url';

/** A typed meeting link as a URL core can open: `meet.example.com/x` gets https. */
export function meetingUrlOf(text: string): string | undefined | null {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  return safeExternalUrl(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
}
