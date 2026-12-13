import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ExerciseDisplay } from '../../../components/VerbMode/ExerciseDisplay';
import { useFurigana } from '../../../hooks/useFurigana';

vi.mock('../../../hooks/useFurigana', () => ({
  useFurigana: vi.fn(),
}));

const mockUseFurigana = vi.mocked(useFurigana);

const mockFuriganaResult = (furigana: string | null) => {
  mockUseFurigana.mockReturnValue({
    furigana,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  });
};

describe('VerbMode ExerciseDisplay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFuriganaResult(null);
  });

  it('renders plain text when showFurigana is false', () => {
    mockFuriganaResult('<ruby>食<rt>た</rt></ruby>べる');
    const { container } = render(<ExerciseDisplay text="食べる" showFurigana={false} />);

    expect(container.textContent).toBe('食べる');
    expect(container.querySelector('ruby')).not.toBeInTheDocument();
    expect(useFurigana).toHaveBeenCalledWith('食べる', false);
  });

  it('renders furigana HTML when showFurigana is true and furigana is available', () => {
    mockFuriganaResult('<ruby>食<rt>た</rt></ruby><ruby>べ<rt>べ</rt></ruby>る');
    const { container } = render(<ExerciseDisplay text="食べる" showFurigana={true} />);

    expect(container.querySelectorAll('ruby')).toHaveLength(2);
    expect(container.querySelectorAll('rt')).toHaveLength(2);
    expect(container.textContent).toBe('食たべべる');
    expect(useFurigana).toHaveBeenCalledWith('食べる', true);
  });

  it('falls back to plain text when showFurigana is true but furigana is null', () => {
    mockFuriganaResult(null);
    const { container } = render(<ExerciseDisplay text="食べる" showFurigana={true} />);

    expect(container.textContent).toBe('食べる');
    expect(container.querySelector('ruby')).not.toBeInTheDocument();
  });

  it('falls back to plain text when furigana is an empty string', () => {
    mockFuriganaResult('');
    const { container } = render(<ExerciseDisplay text="ひらがな" showFurigana={true} />);

    expect(container.textContent).toBe('ひらがな');
    expect(container.querySelector('ruby')).not.toBeInTheDocument();
  });

  it('renders plain text as escaped text rather than raw HTML', () => {
    mockFuriganaResult(null);
    const { container } = render(
      <ExerciseDisplay text="<strong>食べる</strong>" showFurigana={false} />
    );

    expect(container.textContent).toBe('<strong>食べる</strong>');
    expect(container.querySelector('strong')).not.toBeInTheDocument();
  });

  it('applies a custom className to the outer span', () => {
    const { container } = render(
      <ExerciseDisplay text="食べる" showFurigana={false} className="verb-dictionary-form" />
    );

    const outerSpan = container.firstElementChild;
    expect(outerSpan?.tagName).toBe('SPAN');
    expect(outerSpan).toHaveClass('verb-dictionary-form');
  });

  it('keeps the outer className when rendering furigana HTML', () => {
    mockFuriganaResult('<ruby>食<rt>た</rt></ruby>べる');
    const { container } = render(
      <ExerciseDisplay text="食べる" showFurigana={true} className="choice-text" />
    );

    const outerSpan = container.firstElementChild;
    expect(outerSpan).toHaveClass('choice-text');
    expect(outerSpan?.querySelector('ruby')).toBeInTheDocument();
  });

  it('renders without extra classes when className is omitted', () => {
    const { container } = render(<ExerciseDisplay text="食べる" showFurigana={false} />);

    const outerSpan = container.firstElementChild;
    expect(outerSpan?.tagName).toBe('SPAN');
    expect(outerSpan?.className).toBe('');
  });

  it('handles empty text without crashing', () => {
    const { container } = render(<ExerciseDisplay text="" showFurigana={false} />);

    expect(container.firstElementChild?.tagName).toBe('SPAN');
    expect(container.textContent).toBe('');
  });

  it('switches between plain text and furigana when props change', () => {
    mockUseFurigana.mockImplementation((text: string, enabled = true) => ({
      furigana: enabled && text === '漢字' ? '<ruby>漢字<rt>かんじ</rt></ruby>' : null,
      isLoading: false,
      error: null,
      refresh: vi.fn(),
    }));

    const { container, rerender } = render(
      <ExerciseDisplay text="漢字" showFurigana={false} />
    );
    expect(container.querySelector('ruby')).not.toBeInTheDocument();
    expect(container.textContent).toBe('漢字');

    rerender(<ExerciseDisplay text="漢字" showFurigana={true} />);
    expect(container.querySelector('ruby')).toBeInTheDocument();
    expect(screen.getByText('かんじ')).toBeInTheDocument();

    rerender(<ExerciseDisplay text="仮名" showFurigana={true} />);
    expect(container.textContent).toContain('仮名');
  });
});
