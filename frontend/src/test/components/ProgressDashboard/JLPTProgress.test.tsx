import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { JLPTProgress } from '../../../components/ProgressDashboard/JLPTProgress';
import { JLPTLevel } from '../../../hooks/useProgressData.js';

const makeLevel = (overrides: Partial<JLPTLevel> = {}): JLPTLevel => ({
  level: 'N5',
  grammar: { total: 100, mastered: 40, percentage: 40 },
  kanji: { total: 80, mastered: 20, percentage: 25 },
  overall: { total: 180, mastered: 60, percentage: 33 },
  ...overrides,
});

const renderProgress = (levels: JLPTLevel[]) =>
  render(<JLPTProgress levels={levels} />);

describe('JLPTProgress', () => {
  it('renders the JLPT Level Progress section heading', () => {
    renderProgress([makeLevel()]);
    expect(
      screen.getByRole('heading', { name: /jlpt level progress/i })
    ).toBeInTheDocument();
  });

  it('renders one card per level with badge, percentage, and grammar/kanji stats', () => {
    renderProgress([makeLevel()]);

    expect(screen.getByText('N5')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByText('40/100')).toBeInTheDocument();
    expect(screen.getByText('Grammar')).toBeInTheDocument();
    expect(screen.getByText('20/80')).toBeInTheDocument();
    expect(screen.getByText('Kanji')).toBeInTheDocument();
  });

  it('sets the progress-bar fill width to the overall percentage', () => {
    const { container } = renderProgress([
      makeLevel({ overall: { total: 180, mastered: 90, percentage: 50 } }),
    ]);

    const fill = container.querySelector('.jlpt-progress-fill') as HTMLElement;
    expect(fill).not.toBeNull();
    expect(fill.style.width).toBe('50%');
  });

  it('renders no cards when levels is empty', () => {
    const { container } = renderProgress([]);
    expect(container.querySelectorAll('.jlpt-card')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: /jlpt level progress/i })).toBeInTheDocument();
  });

  it('renders multiple levels in order', () => {
    const { container } = renderProgress([
      makeLevel({ level: 'N5' }),
      makeLevel({ level: 'N4' }),
      makeLevel({ level: 'N3' }),
    ]);

    const badges = Array.from(container.querySelectorAll('.jlpt-badge')).map(
      el => el.textContent
    );
    expect(badges).toEqual(['N5', 'N4', 'N3']);
    expect(container.querySelectorAll('.jlpt-card')).toHaveLength(3);
  });
});
