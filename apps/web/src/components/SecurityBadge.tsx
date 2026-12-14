import type { EncryptionMode } from '@scripta/protocol';
import { en } from '../i18n/en.ts';

export interface SecurityBadgeProps {
  readonly mode: EncryptionMode;
}

export function SecurityBadge({ mode }: SecurityBadgeProps) {
  if (mode === 'key') {
    return (
      <span className="badge text-bg-success" data-testid="security-badge-key">
        E2EE · {en.modes.key}
      </span>
    );
  }
  if (mode === 'password') {
    return (
      <span className="badge text-bg-info" data-testid="security-badge-password">
        E2EE · {en.modes.password}
      </span>
    );
  }
  return (
    <span className="badge text-bg-warning" data-testid="security-badge-public">
      {en.modes.public}
    </span>
  );
}
