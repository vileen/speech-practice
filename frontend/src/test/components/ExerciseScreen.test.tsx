import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ExerciseScreen } from '../../components/VerbMode/ExerciseScreen';
import { Exercise, FeedbackState } from '../../components/VerbMode/types';

// Mock the useFurigana hook (used by ExerciseDisplay)
vi.mock('../../hooks/useFurigana', () => ({
  useFurigana: vi.fn((text: string, enabled: boolean) => ({
    furigana: enabled ? `<ruby>${text}<rt>reading</rt></ruby>` : null,
    loading: false,
    error: null,
  })),
}));

const mockVerb = {
  id: 1,
  dictionary_form: '食べる',
  reading: 'たべる',
  meaning: 'to eat',
  group: 'II' as const,
  jlpt_level: 'N5',
  conjugations: {
    te_form: '食べて',
    ta_form: '食べた',
    polite: '食べます',
  },
};

const mockExercise: Exercise = {
  verb: mockVerb,
  questionType: 'construction',
  targetForm: 'te_form',
  prompt: 'Conjugate 食べる into TE-form',
  correctAnswer: '食べて',
};

const defaultProps = {
  navigate: vi.fn(),
  currentExercise: mockExercise,
  state: 'input' as const,
  userAnswer: '',
  setUserAnswer: vi.fn(),
  feedback: null as FeedbackState | null,
  selectedPracticeType: 'construction' as const,
  answerMode: 'input' as const,
  showFurigana: false,
  setShowFurigana: vi.fn(),
  streak: 0,
  loadNextExercise: vi.fn(),
  handleSubmit: vi.fn(),
};

const renderScreen = (props = {}) => {
  return render(
    <MemoryRouter>
      <ExerciseScreen {...defaultProps} {...props} />
    </MemoryRouter>
  );
};

describe('ExerciseScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('header', () => {
    it('should render header with title and back button', () => {
      renderScreen();

      expect(screen.getByText('Verb Conjugation')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument();
    });

    it('should call navigate with "/" when back button is clicked', () => {
      const navigate = vi.fn();
      renderScreen({ navigate });

      fireEvent.click(screen.getByRole('button', { name: /back/i }));

      expect(navigate).toHaveBeenCalledWith('/');
    });

    it('should show streak badge when streak > 0', () => {
      renderScreen({ streak: 5 });

      expect(screen.getByText('🔥 5')).toBeInTheDocument();
    });

    it('should not show streak badge when streak is 0', () => {
      renderScreen({ streak: 0 });

      expect(screen.queryByText(/🔥/)).not.toBeInTheDocument();
    });

    it('should call setShowFurigana with flipped value when furigana toggle is clicked', () => {
      const setShowFurigana = vi.fn();
      renderScreen({ showFurigana: false, setShowFurigana });

      fireEvent.click(screen.getByTitle('Show furigana'));

      expect(setShowFurigana).toHaveBeenCalledWith(true);
    });

    it('should call setShowFurigana with false when furigana is currently shown', () => {
      const setShowFurigana = vi.fn();
      renderScreen({ showFurigana: true, setShowFurigana });

      fireEvent.click(screen.getByTitle('Hide furigana'));

      expect(setShowFurigana).toHaveBeenCalledWith(false);
    });
  });

  describe('loading state', () => {
    it('should render loading message when state is loading', () => {
      renderScreen({ state: 'loading', currentExercise: null });

      expect(screen.getByText('Loading exercise...')).toBeInTheDocument();
    });

    it('should not render exercise prompt when loading', () => {
      renderScreen({ state: 'loading', currentExercise: null });

      expect(screen.queryByText('Conjugate 食べる into TE-form')).not.toBeInTheDocument();
    });
  });

  describe('exercise display', () => {
    it('should render verb dictionary form, group badge, and meaning', () => {
      renderScreen();

      expect(screen.getByText('食べる')).toBeInTheDocument();
      expect(screen.getByText('Group II')).toBeInTheDocument();
      expect(screen.getByText('to eat')).toBeInTheDocument();
    });

    it('should render the exercise prompt', () => {
      renderScreen();

      expect(screen.getByText('Conjugate 食べる into TE-form')).toBeInTheDocument();
    });

    it('should render practice type badge', () => {
      renderScreen({ selectedPracticeType: 'construction' });

      expect(screen.getByText('🔨 Construction')).toBeInTheDocument();
    });

    it('should render recognition badge for recognition practice type', () => {
      renderScreen({ selectedPracticeType: 'recognition' });

      expect(screen.getByText('🧠 Recognition')).toBeInTheDocument();
    });

    it('should render transformation badge for transformation practice type', () => {
      renderScreen({ selectedPracticeType: 'transformation' });

      expect(screen.getByText('🔄 Transformation')).toBeInTheDocument();
    });

    it('should render target form hint in input mode', () => {
      renderScreen({ answerMode: 'input' });

      expect(screen.getByText('TE-form')).toBeInTheDocument();
    });

    it('should render source form display when sourceForm is present', () => {
      const exercise: Exercise = {
        ...mockExercise,
        sourceForm: 'dictionary_form',
      };
      renderScreen({ currentExercise: exercise });

      expect(screen.getByText('From:')).toBeInTheDocument();
      expect(screen.getByText('(Dictionary Form)')).toBeInTheDocument();
    });

    it('should render conjugated source form value when sourceForm is a conjugation', () => {
      const exercise: Exercise = {
        ...mockExercise,
        sourceForm: 'polite',
      };
      renderScreen({ currentExercise: exercise });

      expect(screen.getByText('食べます')).toBeInTheDocument();
      expect(screen.getByText('(Polite (ます))')).toBeInTheDocument();
    });
  });

  describe('answer input mode', () => {
    it('should render text input and submit button', () => {
      renderScreen();

      expect(screen.getByPlaceholderText('Type your answer in Japanese...')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument();
    });

    it('should call setUserAnswer when typing in the input', () => {
      const setUserAnswer = vi.fn();
      renderScreen({ setUserAnswer });

      fireEvent.change(screen.getByPlaceholderText('Type your answer in Japanese...'), {
        target: { value: '食べて' },
      });

      expect(setUserAnswer).toHaveBeenCalledWith('食べて');
    });

    it('should disable submit button when answer is empty', () => {
      renderScreen({ userAnswer: '' });

      expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    });

    it('should enable submit button when answer is provided', () => {
      renderScreen({ userAnswer: '食べて' });

      expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled();
    });

    it('should call handleSubmit when submit button is clicked', () => {
      const handleSubmit = vi.fn();
      renderScreen({ userAnswer: '食べて', handleSubmit });

      fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

      expect(handleSubmit).toHaveBeenCalledTimes(1);
    });

    it('should call handleSubmit when Enter is pressed in the input', () => {
      const handleSubmit = vi.fn();
      renderScreen({ userAnswer: '食べて', handleSubmit });

      fireEvent.keyDown(screen.getByPlaceholderText('Type your answer in Japanese...'), {
        key: 'Enter',
      });

      expect(handleSubmit).toHaveBeenCalledTimes(1);
    });

    it('should disable input and show Checking... when state is processing', () => {
      renderScreen({ state: 'processing', userAnswer: '食べて' });

      expect(screen.getByPlaceholderText('Type your answer in Japanese...')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Checking...' })).toBeDisabled();
    });
  });

  describe('multiple choice mode', () => {
    const mcExercise: Exercise = {
      ...mockExercise,
      options: ['食べて', '食べた', '食べない', '食べます'],
    };

    it('should render option buttons instead of text input', () => {
      renderScreen({ answerMode: 'multiple-choice', currentExercise: mcExercise });

      expect(screen.queryByPlaceholderText('Type your answer in Japanese...')).not.toBeInTheDocument();
      expect(screen.getByText('食べて')).toBeInTheDocument();
      expect(screen.getByText('食べた')).toBeInTheDocument();
      expect(screen.getByText('食べない')).toBeInTheDocument();
      expect(screen.getByText('食べます')).toBeInTheDocument();
    });

    it('should render choice letters A-D', () => {
      renderScreen({ answerMode: 'multiple-choice', currentExercise: mcExercise });

      expect(screen.getByText('A')).toBeInTheDocument();
      expect(screen.getByText('B')).toBeInTheDocument();
      expect(screen.getByText('C')).toBeInTheDocument();
      expect(screen.getByText('D')).toBeInTheDocument();
    });

    it('should call setUserAnswer and handleSubmit when an option is clicked', () => {
      const setUserAnswer = vi.fn();
      const handleSubmit = vi.fn();
      renderScreen({
        answerMode: 'multiple-choice',
        currentExercise: mcExercise,
        setUserAnswer,
        handleSubmit,
      });

      fireEvent.click(screen.getByText('食べた'));

      expect(setUserAnswer).toHaveBeenCalledWith('食べた');
      expect(handleSubmit).toHaveBeenCalledTimes(1);
    });
  });

  describe('feedback state', () => {
    const correctFeedback: FeedbackState = {
      correct: true,
      userAnswer: '食べて',
      correctAnswer: '食べて',
      streak: 3,
    };

    const incorrectFeedback: FeedbackState = {
      correct: false,
      userAnswer: '食べた',
      correctAnswer: '食べて',
      explanation: 'TE-form of Group II verbs: drop る and add て.',
      streak: 0,
    };

    it('should render correct feedback with styling', () => {
      const { container } = renderScreen({ state: 'feedback', feedback: correctFeedback });

      expect(screen.getByText('✅ Correct!')).toBeInTheDocument();
      expect(container.querySelector('.feedback.correct')).toBeInTheDocument();
    });

    it('should render incorrect feedback with styling', () => {
      const { container } = renderScreen({ state: 'feedback', feedback: incorrectFeedback });

      expect(screen.getByText('❌ Not quite')).toBeInTheDocument();
      expect(container.querySelector('.feedback.incorrect')).toBeInTheDocument();
    });

    it('should show correct answer only when the answer was wrong', () => {
      renderScreen({ state: 'feedback', feedback: incorrectFeedback });

      expect(screen.getByText('Correct answer:')).toBeInTheDocument();
      expect(screen.getByText('食べて')).toBeInTheDocument();
    });

    it('should not show correct answer section when answer was correct', () => {
      renderScreen({ state: 'feedback', feedback: correctFeedback });

      expect(screen.queryByText('Correct answer:')).not.toBeInTheDocument();
    });

    it('should render explanation when provided', () => {
      renderScreen({ state: 'feedback', feedback: incorrectFeedback });

      expect(screen.getByText('💡 Explanation')).toBeInTheDocument();
      expect(screen.getByText(/drop る and add て/)).toBeInTheDocument();
    });

    it('should render streak update when feedback streak > 0', () => {
      renderScreen({ state: 'feedback', feedback: correctFeedback });

      expect(screen.getByText('🔥 Streak: 3')).toBeInTheDocument();
    });

    it('should not render streak update when feedback streak is 0', () => {
      renderScreen({ state: 'feedback', feedback: incorrectFeedback });

      expect(screen.queryByText(/🔥 Streak:/)).not.toBeInTheDocument();
    });

    it('should call loadNextExercise when Next Exercise button is clicked', () => {
      const loadNextExercise = vi.fn();
      renderScreen({ state: 'feedback', feedback: correctFeedback, loadNextExercise });

      fireEvent.click(screen.getByRole('button', { name: /next exercise/i }));

      expect(loadNextExercise).toHaveBeenCalledTimes(1);
    });
  });
});
