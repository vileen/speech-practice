import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { LessonMode } from '../../../components/LessonMode/LessonMode';
import type { LessonDetail } from '../../../hooks/useLessonMode';

// Mock fetch
global.fetch = vi.fn();

const mockLessons = [
  {
    id: '2026-03-01',
    date: '2026-03-01',
    title: 'Test Lesson 1',
    order: 1,
    topics: ['topic1', 'topic2'],
    vocabCount: 10,
    grammarCount: 5,
  },
];

const makeLessonDetail = (overrides: Partial<LessonDetail> = {}): LessonDetail => ({
  id: '2026-03-01',
  date: '2026-03-01',
  title: 'Test Lesson 1',
  topics: ['topic1', 'topic2'],
  vocabulary: [
    { jp: 'テスト', reading: 'てすと', romaji: 'tesuto', en: 'test', type: 'noun' },
  ],
  grammar: [
    {
      pattern: 'テスト文法',
      explanation: 'test grammar',
      examples: [{ jp: '例文', en: 'example' }],
    },
  ],
  practice_phrases: [
    { jp: '練習フレーズ', en: 'practice phrase' },
  ],
  ...overrides,
});

const defaultFetchMock = (detail: LessonDetail = makeLessonDetail()) =>
  (global.fetch as any).mockImplementation((url: string) => {
    if (url.includes('/api/lessons/') && !url.includes('/transcription')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(detail),
      });
    }
    if (url.includes('/api/lessons')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ lessons: mockLessons }),
      });
    }
    if (url.includes('/api/furigana')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ with_furigana: '<ruby>テスト<rt>てすと</rt></ruby>' }),
      });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('LessonMode container', () => {
  const onBack = vi.fn();
  const onStartLessonChat = vi.fn();
  let onSelectLessonSpy: ReturnType<typeof vi.fn>;

  function Wrapper({ initialLessonId }: { initialLessonId?: string }) {
    const [selectedId, setSelectedId] = useState<string | null>(initialLessonId ?? null);
    return (
      <MemoryRouter>
        <LessonMode
          password="test"
          onBack={onBack}
          onStartLessonChat={onStartLessonChat}
          selectedLessonId={selectedId ?? undefined}
          onSelectLesson={(id) => {
            onSelectLessonSpy(id);
            setSelectedId(id);
          }}
        />
      </MemoryRouter>
    );
  }

  const renderContainer = (opts: { initialLessonId?: string } = {}) =>
    render(<Wrapper {...opts} />);

  const openLesson = async () => {
    fireEvent.click(await screen.findByText('Test Lesson 1'));
    await screen.findByRole('button', { name: /Vocabulary \(1\)/ });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(window.localStorage.getItem).mockReturnValue(null);
    onSelectLessonSpy = vi.fn();
    defaultFetchMock();
  });

  describe('list → detail state machine', () => {
    it('shows "Loading lesson content..." while a clicked lesson loads, then renders the detail', async () => {
      const detailDeferred = deferred<LessonDetail>();
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/api/lessons/') && !url.includes('/transcription')) {
          return detailDeferred.promise.then((detail) => ({
            ok: true,
            json: () => Promise.resolve(detail),
          }));
        }
        if (url.includes('/api/lessons')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ lessons: mockLessons }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      });

      renderContainer();

      // Wait for the list, then click a lesson
      await screen.findByText('Test Lesson 1');
      fireEvent.click(screen.getByText('Test Lesson 1'));

      // Detail is still fetching → intermediate loading state
      expect(await screen.findByText('Loading lesson content...')).toBeInTheDocument();

      // Resolve the detail fetch → detail view with tabs
      detailDeferred.resolve(makeLessonDetail());
      expect(
        await screen.findByRole('button', { name: /Vocabulary \(1\)/ })
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Grammar \(1\)/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Practice \(1\)/ })).toBeInTheDocument();
    });

    it('renders lesson content tabs with vocabulary, grammar and practice data', async () => {
      renderContainer();
      await openLesson();

      fireEvent.click(screen.getByRole('button', { name: /Vocabulary \(1\)/ }));
      expect(screen.getByText('テスト')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Grammar \(1\)/ }));
      expect(screen.getByText('テスト文法')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Practice \(1\)/ }));
      expect(screen.getByText('練習フレーズ')).toBeInTheDocument();
    });

    it('notifies parent when a lesson is selected from the list', async () => {
      renderContainer();
      await openLesson();
      expect(onSelectLessonSpy).toHaveBeenCalledWith('2026-03-01');
    });

    it('returns to the list and clears selection when back is pressed from the detail', async () => {
      renderContainer();
      await openLesson();

      fireEvent.click(screen.getByText(/Back/i));

      await waitFor(() => {
        expect(screen.getByText('Test Lesson 1')).toBeInTheDocument();
      });
      expect(onSelectLessonSpy).toHaveBeenLastCalledWith(null);
    });

    it('loads the detail directly when selectedLessonId is provided upfront', async () => {
      renderContainer({ initialLessonId: '2026-03-01' });

      expect(
        await screen.findByRole('button', { name: /Vocabulary \(1\)/ })
      ).toBeInTheDocument();
      expect(onSelectLessonSpy).not.toHaveBeenCalled();
    });
  });

  describe('furigana preference persistence', () => {
    it('restores the furigana preference from localStorage', async () => {
      vi.mocked(window.localStorage.getItem).mockReturnValue('true');
      renderContainer();
      await openLesson();

      expect(screen.getByTitle('Hide furigana')).toHaveTextContent('あ');
    });

    it('persists the furigana toggle to localStorage', async () => {
      renderContainer();
      await openLesson();

      // Initial preference is saved on mount
      expect(window.localStorage.setItem).toHaveBeenCalledWith('showFurigana', 'false');

      fireEvent.click(screen.getByTitle('Show furigana'));

      expect(window.localStorage.setItem).toHaveBeenCalledWith('showFurigana', 'true');
      expect(screen.getByTitle('Hide furigana')).toHaveTextContent('あ');
    });
  });

  describe('grammar explanation rendering', () => {
    const openGrammarTab = async (detail: LessonDetail) => {
      defaultFetchMock(detail);
      renderContainer();
      await openLesson();
      fireEvent.click(screen.getByRole('button', { name: /Grammar \(1\)/ }));
    };

    it('renders markdown tables inside grammar explanations', async () => {
      await openGrammarTab(
        makeLessonDetail({
          grammar: [
            {
              pattern: 'テスト文法',
              explanation:
                'Conjugation table:\n\n| Dictionary | Te-form |\n|------------|---------|\n| 食べる | 食べて |\n| 書く | 書いて |',
              examples: [],
            },
          ],
        })
      );

      expect(screen.getByText('Dictionary')).toBeInTheDocument();
      expect(screen.getByText('Te-form')).toBeInTheDocument();
      expect(screen.getByText('食べて')).toBeInTheDocument();
      expect(screen.getByText('書いて')).toBeInTheDocument();
    });

    it('renders HTML tables inside grammar explanations', async () => {
      await openGrammarTab(
        makeLessonDetail({
          grammar: [
            {
              pattern: 'テスト文法',
              explanation:
                '<table><tbody><tr><td>Plain form</td><td>Polite form</td></tr></tbody></table>',
              examples: [],
            },
          ],
        })
      );

      expect(screen.getByText('Plain form')).toBeInTheDocument();
      expect(screen.getByText('Polite form')).toBeInTheDocument();
    });

    it('shows a fallback when the grammar explanation is missing', async () => {
      await openGrammarTab(
        makeLessonDetail({
          grammar: [
            {
              pattern: 'テスト文法',
              explanation: '',
              examples: [],
            },
          ],
        })
      );

      expect(screen.getByText('No explanation available')).toBeInTheDocument();
    });
  });
});
