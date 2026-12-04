import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LessonMode } from '../../../components/LessonMode/LessonMode';

// Mock fetch
global.fetch = vi.fn();

const mockLessons = [
  {
    id: '2026-03-01',
    date: '2026-03-01',
    title: 'Test Lesson 1',
    order: 1,
    topics: ['topic1', 'topic2'],
    vocabCount: 1,
    grammarCount: 3,
  },
];

const mockLessonDetail = {
  id: '2026-03-01',
  date: '2026-03-01',
  title: 'Test Lesson 1',
  topics: ['topic1', 'topic2'],
  vocabulary: [
    { jp: 'テスト', reading: 'てすと', romaji: 'tesuto', en: 'test', type: 'noun' },
  ],
  grammar: [
    {
      pattern: '〜テスト',
      explanation:
        'First paragraph\n\n| 日本語 | English |\n|---|---|\n| 犬 | dog |\n| 猫 | cat |\n\nAfter table',
      examples: [{ jp: '例文です', en: 'example sentence' }],
    },
    {
      pattern: '〜HTML',
      explanation: '<table><tr><td>HTML cell</td></tr></table>',
      examples: [],
    },
    {
      pattern: '〜Empty',
      explanation: '',
      examples: [],
    },
  ],
  practice_phrases: [{ jp: '練習フレーズ', en: 'practice phrase' }],
};

describe('LessonMode — detail view', () => {
  const mockOnBack = vi.fn();
  const mockOnStartLessonChat = vi.fn();
  const mockOnSelectLesson = vi.fn();

  const renderWithRouter = (component: React.ReactElement) => {
    return render(<MemoryRouter>{component}</MemoryRouter>);
  };

  const renderDetail = () =>
    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        selectedLessonId="2026-03-01"
        onSelectLesson={mockOnSelectLesson}
      />
    );

  beforeEach(() => {
    vi.clearAllMocks();
    // Default: no stored preferences (setup.ts mocks localStorage with vi.fn()s)
    vi.mocked(localStorage.getItem).mockReturnValue(null);

    (global.fetch as any).mockImplementation((url: string) => {
      if (url.includes('/vocabulary-with-sources')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ vocabulary: [] }),
        });
      }
      if (url.includes('/api/furigana')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ with_furigana: '<ruby>テスト<rt>てすと</rt></ruby>' }),
        });
      }
      if (url.includes('/api/lessons/')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockLessonDetail),
        });
      }
      if (url.includes('/api/lessons')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ lessons: mockLessons }),
        });
      }
      return Promise.reject(new Error('Unknown endpoint'));
    });
  });

  it('should show lesson content loading state while detail loads', async () => {
    // The detail-loading branch only renders once the lessons list is loaded,
    // so start on the list and then navigate into a lesson.
    const { rerender } = renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        onSelectLesson={mockOnSelectLesson}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Lessons/i)).toBeInTheDocument();
    });

    rerender(
      <MemoryRouter>
        <LessonMode
          password="test"
          onBack={mockOnBack}
          onStartLessonChat={mockOnStartLessonChat}
          selectedLessonId="2026-03-01"
          onSelectLesson={mockOnSelectLesson}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/Loading lesson content/i)).toBeInTheDocument();

    // Let the detail request resolve so no state updates dangle past the test
    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });
  });

  it('should render overview tab with lesson info and stats', async () => {
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    expect(screen.getByText('2026-03-01')).toBeInTheDocument();
    expect(screen.getByText(/topic1, topic2/)).toBeInTheDocument();
    expect(screen.getByText('Vocabulary Words')).toBeInTheDocument();
    expect(screen.getByText('Grammar Points')).toBeInTheDocument();
    expect(screen.getByText('Practice Phrases')).toBeInTheDocument();

    // Tab labels reflect content counts
    expect(screen.getByText('Vocabulary (1)')).toBeInTheDocument();
    expect(screen.getByText('Grammar (3)')).toBeInTheDocument();
    expect(screen.getByText('Practice (1)')).toBeInTheDocument();
  });

  it('should call onStartLessonChat when Practice Conversation is clicked', async () => {
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Practice Conversation/i));

    expect(mockOnStartLessonChat).toHaveBeenCalledWith('2026-03-01', 'Test Lesson 1');
  });

  it('should call onSelectLesson(null) when going back from detail to list', async () => {
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Back'));

    expect(mockOnSelectLesson).toHaveBeenCalledWith(null);
  });

  it('should display vocabulary cards on the vocabulary tab', async () => {
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Vocabulary (1)'));

    expect(screen.getByText('テスト')).toBeInTheDocument();
    expect(screen.getByText('tesuto')).toBeInTheDocument();
    expect(screen.getByText('test')).toBeInTheDocument();
    expect(screen.getByText('noun')).toBeInTheDocument();
  });

  it('should render markdown tables in grammar explanations, filtering separator rows', async () => {
    const { container } = renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Grammar (3)'));

    await waitFor(() => {
      expect(container.querySelector('table.grammar-table')).toBeInTheDocument();
    });

    const table = container.querySelector('table.grammar-table')!;
    const rows = table.querySelectorAll('tr');
    // Header row + 2 data rows; the |---|---| separator row must be filtered out
    expect(rows).toHaveLength(3);
    expect(screen.getByText('犬')).toBeInTheDocument();
    expect(screen.getByText('dog')).toBeInTheDocument();
    expect(screen.getByText('猫')).toBeInTheDocument();
    expect(screen.getByText('cat')).toBeInTheDocument();

    // Non-table lines still render as paragraphs around the table
    expect(screen.getByText('First paragraph')).toBeInTheDocument();
    expect(screen.getByText('After table')).toBeInTheDocument();
  });

  it('should render HTML tables in explanations via dangerouslySetInnerHTML', async () => {
    const { container } = renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Grammar (3)'));

    await waitFor(() => {
      expect(screen.getByText('HTML cell')).toBeInTheDocument();
    });

    const htmlExplanation = container.querySelector('.grammar-explanation table');
    expect(htmlExplanation).toBeInTheDocument();
  });

  it('should show fallback message for empty explanations', async () => {
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Grammar (3)'));

    await waitFor(() => {
      expect(screen.getByText('No explanation available')).toBeInTheDocument();
    });
  });

  it('should persist furigana toggle changes to localStorage', async () => {
    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    const toggle = screen.getByTitle(/Show furigana/i);
    expect(toggle).toHaveTextContent('漢');

    fireEvent.click(toggle);

    expect(localStorage.setItem).toHaveBeenCalledWith('showFurigana', 'true');
    expect(screen.getByTitle(/Hide furigana/i)).toHaveTextContent('あ');
  });

  it('should initialize furigana toggle from localStorage', async () => {
    vi.mocked(localStorage.getItem).mockImplementation((key: string) =>
      key === 'showFurigana' ? 'true' : null
    );

    renderDetail();

    await waitFor(() => {
      expect(screen.getByText('Lesson Info')).toBeInTheDocument();
    });

    const toggle = screen.getByTitle(/Hide furigana/i);
    expect(toggle).toHaveTextContent('あ');
  });
});
