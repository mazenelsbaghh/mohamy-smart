import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import { CitedSources } from './CitedSources';

vi.mock('../../APIs/api', () => ({ default: { post: vi.fn() } }));
const post = vi.mocked(api.post);
const show = (output: unknown) => render(<MemoryRouter><CitedSources output={output} name="cited" /></MemoryRouter>);
const article = {
  label: 'القانون المدني رقم 131 لسنة 1948، المادة 466', link: 'https://example.org/466', text: 'إذا باع شخص شيئا معينا بالذات',
  basis: 'نص المادة', place: 'laws/civil?item=466', note: null,
};

describe('sources cited in a workflow stage', () => {
  beforeEach(() => post.mockReset());

  it('shows the link of every cited source without opening it', async () => {
    post.mockResolvedValue({ data: { data: { on: true, items: [article] } } });
    show({ legalTexts: [{ lawName: 'القانون المدني رقم 131 لسنة 1948', articleNumber: '466' }] });
    const link = await screen.findByRole('link', { name: /فتح المصدر/ });
    expect(link).toHaveAttribute('href', article.link);
    expect(link.closest('details')).toBeNull();
    expect(post).toHaveBeenCalledWith('/office/library/cited', { text: expect.stringContaining('466') }, expect.anything());
  });

  it('asks for nothing when the stage cites nothing', () => {
    const page = show({ facts: 'أقر الشاهد بالتسليم' });
    expect(post).not.toHaveBeenCalled();
    expect(page.container).toBeEmptyDOMElement();
  });

  it('says that the links could not be loaded and tries again', async () => {
    post.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: { data: { on: true, items: [article] } } });
    show('المادة 466 من القانون المدني');
    await userEvent.click(await screen.findByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(screen.getByText(article.label)).toBeVisible());
  });
});
