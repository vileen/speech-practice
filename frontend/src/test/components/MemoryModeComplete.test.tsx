import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryModeComplete } from '../../components/MemoryMode/MemoryModeComplete';

describe('MemoryModeComplete', () => {
  const mockOnReset = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Rendering', () => {
    it('should render the completion heading and message', () => {
      render(<MemoryModeComplete onReset={mockOnReset} />);

      expect(screen.getByText('Session Complete!')).toBeInTheDocument();
      expect(
        screen.getByText(/Great job\. Come back when more cards are due for review\./i)
      ).toBeInTheDocument();
    });

    it('should render the check icon', () => {
      const { container } = render(<MemoryModeComplete onReset={mockOnReset} />);

      const icon = container.querySelector('.complete-icon');
      expect(icon).toBeInTheDocument();
      expect(icon).toHaveTextContent('✓');
    });

    it('should render the New Session button', () => {
      render(<MemoryModeComplete onReset={mockOnReset} />);

      expect(screen.getByRole('button', { name: /New Session/i })).toBeInTheDocument();
    });
  });

  describe('Interaction', () => {
    it('should call onReset when the New Session button is clicked', () => {
      render(<MemoryModeComplete onReset={mockOnReset} />);

      fireEvent.click(screen.getByRole('button', { name: /New Session/i }));
      expect(mockOnReset).toHaveBeenCalledTimes(1);
    });
  });
});
