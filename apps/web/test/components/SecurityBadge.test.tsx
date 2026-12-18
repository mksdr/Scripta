import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SecurityBadge } from '../../src/components/SecurityBadge.tsx';
import { en } from '../../src/i18n/en.ts';

describe('SecurityBadge', () => {
  it('marks Key Mode notes as end-to-end encrypted', () => {
    render(<SecurityBadge mode="key" />);
    const badge = screen.getByTestId('security-badge-key');
    expect(badge).toHaveTextContent('E2EE');
    expect(badge).toHaveTextContent(en.modes.key);
  });

  it('marks Password Mode notes as end-to-end encrypted', () => {
    render(<SecurityBadge mode="password" />);
    const badge = screen.getByTestId('security-badge-password');
    expect(badge).toHaveTextContent('E2EE');
    expect(badge).toHaveTextContent(en.modes.password);
  });

  it('does not claim end-to-end encryption for Public Mode notes', () => {
    render(<SecurityBadge mode="public" />);
    const badge = screen.getByTestId('security-badge-public');
    expect(badge).toHaveTextContent(en.modes.public);
    expect(badge).not.toHaveTextContent('E2EE ·');
  });
});
