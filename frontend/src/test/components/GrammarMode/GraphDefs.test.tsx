import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { GraphDefs } from '../../../components/GrammarMode/GraphDefs';

describe('GraphDefs', () => {
  it('renders a grid <pattern> with the exact id consumed via url(#grid)', () => {
    const { container } = render(<GraphDefs />);
    const grid = container.querySelector('pattern#grid');
    expect(grid).not.toBeNull();
    expect(grid!.getAttribute('patternUnits')).toBe('userSpaceOnUse');
  });

  it('renders exactly the four status gradients used by the dynamic gradient-${status} lookup in GraphNodes', () => {
    const { container } = render(<GraphDefs />);
    const gradients = Array.from(container.querySelectorAll('radialGradient'));
    const ids = gradients.map(g => g.id).sort();
    expect(ids).toEqual([
      'gradient-confused',
      'gradient-learning',
      'gradient-mastered',
      'gradient-unknown',
    ]);
  });

  it('renders both filters: node-shadow and glow', () => {
    const { container } = render(<GraphDefs />);
    expect(container.querySelector('filter#node-shadow')).not.toBeNull();
    expect(container.querySelector('filter#glow')).not.toBeNull();
  });

  it('gives every gradient exactly 2 <stop> children so color interpolation does not break', () => {
    const { container } = render(<GraphDefs />);
    const gradients = Array.from(container.querySelectorAll('radialGradient'));
    expect(gradients.length).toBeGreaterThan(0);
    for (const gradient of gradients) {
      expect(gradient.querySelectorAll('stop')).toHaveLength(2);
    }
  });

  it('wraps all definitions in a single <defs> element', () => {
    const { container } = render(<GraphDefs />);
    const defs = container.querySelectorAll('defs');
    expect(defs).toHaveLength(1);
    expect(defs[0].querySelector('pattern#grid')).not.toBeNull();
    expect(defs[0].querySelector('filter#glow')).not.toBeNull();
  });
});
