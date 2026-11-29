import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PatternSelection, CATEGORY_GROUPS } from '../../../components/GrammarMode/PatternSelection';
import type { PatternSelectionProps } from '../../../components/GrammarMode/PatternSelection';
import type { GrammarPattern } from '../../../components/GrammarMode/types';

// Mock PatternCard to isolate PatternSelection logic (PatternCard fetches furigana via API)
vi.mock('../../../components/GrammarMode/PatternCard', () => ({
  PatternCard: ({ pattern, onClick, onCompare, hasConfusion }: any) => (
    <div
      data-testid={`pattern-card-${pattern.id}`}
      data-category={pattern.category}
      data-has-confusion={hasConfusion ? 'true' : 'false'}
      onClick={onClick}
    >
      <span>{pattern.pattern}</span>
      {onCompare && (
        <button
          data-testid={`compare-${pattern.id}`}
          onClick={(e) => {
            e.stopPropagation();
            onCompare();
          }}
        >
          Compare
        </button>
      )}
    </div>
  ),
}));

const makePattern = (id: number, category: string, pattern = `Pattern ${id}`): GrammarPattern => ({
  id,
  pattern,
  category,
  jlpt_level: 'N5',
  formation_rules: [],
  examples: [],
  common_mistakes: [],
});

const mockPatterns: GrammarPattern[] = [
  makePattern(1, 'Particles', '〜が'),
  makePattern(2, 'Particles', '〜を'),
  makePattern(3, 'Permission', '〜てもいいです'),
  makePattern(4, 'Prohibition', '〜てはいけません'),
  makePattern(5, 'I-Adjectives', '〜くない'),
];

const defaultProps: PatternSelectionProps = {
  patterns: mockPatterns,
  categories: ['Particles', 'Permission', 'Prohibition', 'I-Adjectives'],
  selectedCategories: [],
  dueCount: 0,
  duePatterns: [],
  confusionStats: [],
  showFurigana: false,
  expandedGroup: null,
  activeGroup: null,
  onToggleCategory: vi.fn(),
  onSelectAll: vi.fn(),
  onDeselectAll: vi.fn(),
  onClearSelection: vi.fn(),
  onSelectGroup: vi.fn(),
  onToggleGroupAccordion: vi.fn(),
  onStartReview: vi.fn(),
  onStartDiscrimination: vi.fn(),
  onShowPatternGraph: vi.fn(),
  onStartPattern: vi.fn(),
  onComparePattern: vi.fn(),
};

const renderComponent = (overrides: Partial<PatternSelectionProps> = {}) =>
  render(<PatternSelection {...defaultProps} {...overrides} />);

describe('PatternSelection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('CATEGORY_GROUPS', () => {
    it('should export expected group definitions', () => {
      expect(CATEGORY_GROUPS.particles.categories).toEqual(['Particles']);
      expect(CATEGORY_GROUPS.permission.categories).toContain('Permission');
      expect(CATEGORY_GROUPS.permission.categories).toContain('Prohibition');
      expect(CATEGORY_GROUPS.all.categories).toEqual([]);
    });
  });

  describe('review banner', () => {
    it('should not render review banner when dueCount is 0', () => {
      renderComponent({ dueCount: 0 });
      expect(screen.queryByText(/patterns ready for review/)).not.toBeInTheDocument();
    });

    it('should render review banner with due count when dueCount > 0', () => {
      renderComponent({ dueCount: 3, duePatterns: mockPatterns.slice(0, 3) });
      expect(screen.getByText(/3 patterns ready for review/)).toBeInTheDocument();
    });

    it('should show due breakdown pills per category', () => {
      renderComponent({
        dueCount: 3,
        duePatterns: [mockPatterns[0], mockPatterns[1], mockPatterns[2]], // 2 Particles, 1 Permission
      });
      expect(screen.getByText('Particles (2)')).toBeInTheDocument();
      expect(screen.getByText('Permission (1)')).toBeInTheDocument();
    });

    it('should mark due pills as selected when their category is selected', () => {
      renderComponent({
        dueCount: 1,
        duePatterns: [mockPatterns[0]],
        selectedCategories: ['Particles'],
      });
      const pill = screen.getByText('Particles (1)');
      expect(pill.className).toContain('selected');
    });

    it('should call onStartReview(true) when Practice Selected is clicked', () => {
      const onStartReview = vi.fn();
      renderComponent({ dueCount: 2, selectedCategories: ['Particles'], onStartReview });
      fireEvent.click(screen.getByRole('button', { name: /Practice Selected/ }));
      expect(onStartReview).toHaveBeenCalledWith(true);
    });

    it('should disable Practice Selected when no categories are selected', () => {
      renderComponent({ dueCount: 2, selectedCategories: [] });
      expect(screen.getByRole('button', { name: /Practice Selected/ })).toBeDisabled();
    });

    it('should show count of selected patterns on Practice Selected button', () => {
      renderComponent({ dueCount: 2, selectedCategories: ['Particles'] });
      expect(screen.getByRole('button', { name: /Practice Selected \(2 patterns\)/ })).toBeInTheDocument();
    });

    it('should call onStartReview(false) when Practice All is clicked', () => {
      const onStartReview = vi.fn();
      renderComponent({ dueCount: 2, onStartReview });
      fireEvent.click(screen.getByRole('button', { name: 'Practice All' }));
      expect(onStartReview).toHaveBeenCalledWith(false);
    });
  });

  describe('mixed review', () => {
    it('should be disabled and not start review when no categories are selected', () => {
      const onStartReview = vi.fn();
      renderComponent({ selectedCategories: [], onStartReview });

      const btn = screen.getByRole('button', { name: 'Start Mixed Review' });
      expect(btn).toBeDisabled();
      fireEvent.click(btn);
      expect(onStartReview).not.toHaveBeenCalled();
    });

    it('should call onStartReview(true, true) when categories are selected', () => {
      const onStartReview = vi.fn();
      renderComponent({ selectedCategories: ['Particles'], onStartReview });

      fireEvent.click(screen.getByRole('button', { name: 'Start Mixed Review' }));

      expect(onStartReview).toHaveBeenCalledWith(true, true);
    });

    it('should disable mixed review button when selection matches no patterns', () => {
      renderComponent({ selectedCategories: ['Nonexistent Category'] });
      expect(screen.getByRole('button', { name: 'Start Mixed Review' })).toBeDisabled();
    });
  });

  describe('discrimination drill', () => {
    it('should call onStartDiscrimination when clicked', () => {
      const onStartDiscrimination = vi.fn();
      renderComponent({ selectedCategories: ['Particles'], onStartDiscrimination });

      fireEvent.click(screen.getByRole('button', { name: 'Start Discrimination Drill' }));

      expect(onStartDiscrimination).toHaveBeenCalledTimes(1);
    });

    it('should be disabled when no patterns are selected', () => {
      renderComponent({ selectedCategories: [] });
      expect(screen.getByRole('button', { name: 'Start Discrimination Drill' })).toBeDisabled();
    });
  });

  describe('pattern graph', () => {
    it('should call onShowPatternGraph when View Graph is clicked', () => {
      const onShowPatternGraph = vi.fn();
      renderComponent({ onShowPatternGraph });

      fireEvent.click(screen.getByRole('button', { name: 'View Graph' }));

      expect(onShowPatternGraph).toHaveBeenCalledTimes(1);
    });
  });

  describe('quick select groups accordion', () => {
    it('should show collapsed toggle when expandedGroup is not "groups"', () => {
      renderComponent({ expandedGroup: null });
      expect(screen.getByText('▶')).toBeInTheDocument();
      expect(screen.queryByText('Particles', { selector: '.group-name' })).not.toBeInTheDocument();
    });

    it('should show expanded toggle and group list when expandedGroup is "groups"', () => {
      renderComponent({ expandedGroup: 'groups' });
      expect(screen.getByText('▼')).toBeInTheDocument();
      expect(screen.getByText('Permission/Obligation')).toBeInTheDocument();
      expect(screen.getByText('Adjectives')).toBeInTheDocument();
    });

    it('should call onToggleGroupAccordion when accordion header is clicked', () => {
      const onToggleGroupAccordion = vi.fn();
      renderComponent({ onToggleGroupAccordion });

      fireEvent.click(screen.getByText('Quick Select Groups'));

      expect(onToggleGroupAccordion).toHaveBeenCalledTimes(1);
    });

    it('should call onSelectGroup with group key when a group is clicked', () => {
      const onSelectGroup = vi.fn();
      renderComponent({ expandedGroup: 'groups', onSelectGroup });

      fireEvent.click(screen.getByText('Permission/Obligation'));

      expect(onSelectGroup).toHaveBeenCalledWith('permission');
    });

    it('should show checkmark on the active group', () => {
      renderComponent({ expandedGroup: 'groups', activeGroup: 'particles' });
      const activeItem = screen.getByText('Particles', { selector: '.group-name' }).closest('.group-item');
      expect(activeItem?.className).toContain('active');
      expect(activeItem?.textContent).toContain('✓');
    });

    it('should count only categories available in the provided categories list', () => {
      renderComponent({
        expandedGroup: 'groups',
        categories: ['Particles', 'Permission'], // Prohibition etc. unavailable
      });
      const permissionGroup = screen.getByText('Permission/Obligation').closest('.group-item');
      expect(permissionGroup?.textContent).toContain('(1)');
      const allGroup = screen.getByText('All').closest('.group-item');
      expect(allGroup?.textContent).toContain('(2)');
    });
  });

  describe('category filter', () => {
    it('should render a checkbox for each category', () => {
      renderComponent();
      expect(screen.getByText('Particles')).toBeInTheDocument();
      expect(screen.getByText('Permission')).toBeInTheDocument();
      expect(screen.getByText('Prohibition')).toBeInTheDocument();
      expect(screen.getByText('I-Adjectives')).toBeInTheDocument();
    });

    it('should call onToggleCategory when a checkbox changes', () => {
      const onToggleCategory = vi.fn();
      renderComponent({ onToggleCategory });

      fireEvent.click(screen.getByRole('checkbox', { name: 'Particles' }));

      expect(onToggleCategory).toHaveBeenCalledWith('Particles');
    });

    it('should call onSelectAll and onDeselectAll from filter action buttons', () => {
      const onSelectAll = vi.fn();
      const onDeselectAll = vi.fn();
      renderComponent({ onSelectAll, onDeselectAll });

      fireEvent.click(screen.getByRole('button', { name: 'Select All' }));
      expect(onSelectAll).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: 'Deselect All' }));
      expect(onDeselectAll).toHaveBeenCalledTimes(1);
    });

    it('should reflect checked state from selectedCategories', () => {
      renderComponent({ selectedCategories: ['Particles'] });
      expect(screen.getByRole('checkbox', { name: 'Particles' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Permission' })).not.toBeChecked();
    });
  });

  describe('selected categories pills', () => {
    it('should not show pills section when nothing is selected', () => {
      renderComponent({ selectedCategories: [] });
      expect(screen.queryByText(/Selected \(/)).not.toBeInTheDocument();
    });

    it('should show selected pills with total pattern count', () => {
      renderComponent({ selectedCategories: ['Particles', 'Permission'] });
      expect(screen.getByText('Selected (3 patterns):')).toBeInTheDocument();
    });

    it('should call onToggleCategory when pill remove button is clicked', () => {
      const onToggleCategory = vi.fn();
      renderComponent({ selectedCategories: ['Particles'], onToggleCategory });

      fireEvent.click(screen.getByTitle('Remove Particles'));

      expect(onToggleCategory).toHaveBeenCalledWith('Particles');
    });

    it('should call onClearSelection when All Categories button is clicked', () => {
      const onClearSelection = vi.fn();
      renderComponent({ selectedCategories: ['Particles'], onClearSelection });

      fireEvent.click(screen.getByRole('button', { name: 'All Categories' }));

      expect(onClearSelection).toHaveBeenCalledTimes(1);
    });
  });

  describe('pattern grid', () => {
    it('should show empty state when no categories are selected', () => {
      renderComponent({ selectedCategories: [] });
      expect(screen.getByText('Select at least one category to see patterns')).toBeInTheDocument();
      expect(screen.queryByTestId(/pattern-card-/)).not.toBeInTheDocument();
    });

    it('should render only patterns from selected categories', () => {
      renderComponent({ selectedCategories: ['Particles'] });
      expect(screen.getByTestId('pattern-card-1')).toBeInTheDocument();
      expect(screen.getByTestId('pattern-card-2')).toBeInTheDocument();
      expect(screen.queryByTestId('pattern-card-3')).not.toBeInTheDocument();
      expect(screen.queryByTestId('pattern-card-4')).not.toBeInTheDocument();
    });

    it('should call onStartPattern with the pattern when a card is clicked', () => {
      const onStartPattern = vi.fn();
      renderComponent({ selectedCategories: ['Permission'], onStartPattern });

      fireEvent.click(screen.getByTestId('pattern-card-3'));

      expect(onStartPattern).toHaveBeenCalledWith(mockPatterns[2]);
    });

    it('should call onComparePattern when compare is clicked on a card', () => {
      const onComparePattern = vi.fn();
      renderComponent({ selectedCategories: ['Particles'], onComparePattern });

      fireEvent.click(screen.getByTestId('compare-1'));

      expect(onComparePattern).toHaveBeenCalledWith(mockPatterns[0]);
    });

    it('should flag patterns that have confusion stats', () => {
      renderComponent({
        selectedCategories: ['Particles'],
        confusionStats: [{ patternId: 1, count: 3 }],
      });
      expect(screen.getByTestId('pattern-card-1')).toHaveAttribute('data-has-confusion', 'true');
      expect(screen.getByTestId('pattern-card-2')).toHaveAttribute('data-has-confusion', 'false');
    });

    it('should not flag patterns whose confusion count is 0', () => {
      renderComponent({
        selectedCategories: ['Particles'],
        confusionStats: [{ patternId: 1, count: 0 }],
      });
      expect(screen.getByTestId('pattern-card-1')).toHaveAttribute('data-has-confusion', 'false');
    });
  });
});
