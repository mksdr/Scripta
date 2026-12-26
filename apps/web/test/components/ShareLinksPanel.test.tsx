import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShareLinksPanel } from '../../src/components/ShareLinksPanel.tsx';
import { en } from '../../src/i18n/en.ts';

const baseUrl = window.location.origin + '/example';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ShareLinksPanel', () => {
  it('shows only the plain read URL without a key or management token', () => {
    render(<ShareLinksPanel slug="example" />);
    expect(screen.getByLabelText(en.share.readLinkLabel)).toHaveValue(baseUrl);
    expect(screen.queryByLabelText(en.share.manageLinkLabel)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: en.share.copyManageBtn })).not.toBeInTheDocument();
  });

  it('masks the management link and copies each link with only its intended credentials', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<ShareLinksPanel slug="example" readKey="read-key" managementToken="private-token" />);
    const readUrl = baseUrl + '#key=read-key';
    const manageUrl = readUrl + '&manage=private-token';
    const management = screen.getByLabelText(en.share.manageLinkLabel);
    expect(screen.getByLabelText(en.share.readLinkLabel)).toHaveValue(readUrl);
    expect(management).toHaveValue(manageUrl);
    expect(management).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: en.share.revealManageBtn }));
    expect(management).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: en.share.hideManageBtn }));
    expect(management).toHaveAttribute('type', 'password');

    const copyRead = screen.getByRole('button', { name: en.share.copyReadBtn });
    const copyManage = screen.getByRole('button', { name: en.share.copyManageBtn });
    await act(async () => {
      fireEvent.click(copyRead);
    });
    expect(writeText).toHaveBeenCalledExactlyOnceWith(readUrl);
    expect(copyRead).toHaveTextContent(en.share.copied);
    expect(copyManage).toHaveTextContent(en.share.copyManageBtn);
    await act(async () => {
      fireEvent.click(copyManage);
    });
    expect(writeText).toHaveBeenLastCalledWith(manageUrl);
    expect(copyManage).toHaveTextContent(en.share.copied);
    expect(copyRead).toHaveTextContent(en.share.copyReadBtn);
    act(() => vi.runOnlyPendingTimers());
    expect(copyManage).toHaveTextContent(en.share.copyManageBtn);
  });

  it('keeps the link selectable without claiming success when clipboard access fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<ShareLinksPanel slug="example" />);
    const input = screen.getByLabelText<HTMLInputElement>(en.share.readLinkLabel);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en.share.copyReadBtn }));
    });
    expect(writeText).toHaveBeenCalledWith(baseUrl);
    expect(screen.queryByText(en.share.copied)).not.toBeInTheDocument();
    fireEvent.focus(input);
    expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe(baseUrl);
  });
});
