import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LessonMode } from '../../components/LessonMode/LessonMode';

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

const mockLessonDetail = {
  id: '2026-03-01',
  date: '2026-03-01',
  title: 'Test Lesson 1',
  topics: ['topic1', 'topic2'],
  vocabulary: [
    { jp: 'テスト', reading: 'てすと', romaji: 'tesuto', en: 'test', type: 'noun' },
  ],
  grammar: [
    { pattern: 'テスト文法', explanation: 'test grammar', examples: [{ jp: '例文', en: 'example' }] },
  ],
  practice_phrases: [
    { jp: '練習フレーズ', en: 'practice phrase' },
  ],
};

describe('LessonMode', () => {
  const mockOnBack = vi.fn();
  const mockOnStartLessonChat = vi.fn();
  const mockOnSelectLesson = vi.fn();

  const renderWithRouter = (component: React.ReactElement) => {
    return render(
      <MemoryRouter>
        {component}
      </MemoryRouter>
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    
    (global.fetch as any).mockImplementation((url: string) => {
      if (url.includes('/api/lessons/') && !url.includes('/transcription')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockLessonDetail),
        });
      } else if (url.includes('/api/lessons')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ lessons: mockLessons }),
        });
      }
      return Promise.reject(new Error('Unknown endpoint'));
    });
  });

  it('should render loading state initially', () => {
    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        onSelectLesson={mockOnSelectLesson}
      />
    );
    
    expect(screen.getByText(/Loading lessons/i)).toBeInTheDocument();
  });

  it('should load and display lessons list', async () => {
    renderWithRouter(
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
  });

  it('should call onBack when back button clicked', async () => {
    renderWithRouter(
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
    
    const backButton = screen.getByText(/Back/i);
    fireEvent.click(backButton);
    
    expect(mockOnBack).toHaveBeenCalled();
  });

  it('should request lesson selection when a lesson card is clicked', async () => {
    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        onSelectLesson={mockOnSelectLesson}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Test Lesson 1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Test Lesson 1'));

    expect(mockOnSelectLesson).toHaveBeenCalledWith('2026-03-01');
  });

  it('should load and display lesson detail when selectedLessonId is provided', async () => {
    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        selectedLessonId="2026-03-01"
        onSelectLesson={mockOnSelectLesson}
      />
    );

    // Detail view should replace the list once the lesson loads
    expect(await screen.findByText('💬 Practice Conversation')).toBeInTheDocument();
    expect(screen.getByText('Vocabulary Words')).toBeInTheDocument();
    expect(screen.getByText('Grammar Points')).toBeInTheDocument();
    expect(screen.getByText('Practice Phrases')).toBeInTheDocument();
  });

  it('should call onStartLessonChat when Practice Conversation is clicked', async () => {
    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        selectedLessonId="2026-03-01"
        onSelectLesson={mockOnSelectLesson}
      />
    );

    fireEvent.click(await screen.findByText('💬 Practice Conversation'));

    expect(mockOnStartLessonChat).toHaveBeenCalledWith('2026-03-01', 'Test Lesson 1');
  });

  it('should return to the lesson list from the detail view', async () => {
    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        selectedLessonId="2026-03-01"
        onSelectLesson={mockOnSelectLesson}
      />
    );

    await screen.findByText('💬 Practice Conversation');
    fireEvent.click(screen.getByText(/Back/i));

    // Parent would clear selectedLessonId; here we assert the callback and
    // that the detail view is replaced by the list shell
    expect(mockOnSelectLesson).toHaveBeenCalledWith(null);
    await waitFor(() => {
      expect(screen.queryByText('💬 Practice Conversation')).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Lessons/i)).toBeInTheDocument();
  });

  it('should reflect saved furigana preference from localStorage', async () => {
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockReturnValue('true');

    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        selectedLessonId="2026-03-01"
        onSelectLesson={mockOnSelectLesson}
      />
    );

    // Toggle should indicate furigana is on (title set for the "hide" action)
    expect(await screen.findByTitle('Hide furigana')).toBeInTheDocument();
  });

  it('should persist furigana preference to localStorage when toggled', async () => {
    // Ensure no saved preference leaks in from the previous test
    (localStorage.getItem as ReturnType<typeof vi.fn>).mockReturnValue(undefined);

    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        selectedLessonId="2026-03-01"
        onSelectLesson={mockOnSelectLesson}
      />
    );

    fireEvent.click(await screen.findByTitle('Show furigana'));

    expect(localStorage.setItem).toHaveBeenCalledWith('showFurigana', 'true');
  });

  it('should recover gracefully when the lessons fetch fails', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Network error'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderWithRouter(
      <LessonMode
        password="test"
        onBack={mockOnBack}
        onStartLessonChat={mockOnStartLessonChat}
        onSelectLesson={mockOnSelectLesson}
      />
    );

    // Component should leave the loading state and render the (empty) list
    await waitFor(() => {
      expect(screen.queryByText(/Loading lessons/i)).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Lessons/i)).toBeInTheDocument();

    consoleSpy.mockRestore();
  });
});
