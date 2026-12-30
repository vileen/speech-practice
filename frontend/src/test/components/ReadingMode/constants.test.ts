import { describe, it, expect } from 'vitest';
import {
  LEVEL_COLORS,
  TYPE_LABELS,
  FURIGANA_STORAGE_KEY,
} from '../../../components/ReadingMode/constants';

describe('ReadingMode constants', () => {
  describe('LEVEL_COLORS', () => {
    it('defines a color for every JLPT level used by the app', () => {
      expect(Object.keys(LEVEL_COLORS).sort()).toEqual(['N3', 'N4', 'N5']);
    });

    it('uses valid hex color values', () => {
      for (const [level, color] of Object.entries(LEVEL_COLORS)) {
        expect(color, `color for ${level}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    });

    it('assigns a distinct color to each level', () => {
      const colors = Object.values(LEVEL_COLORS);
      expect(new Set(colors).size).toBe(colors.length);
    });
  });

  describe('TYPE_LABELS', () => {
    it('covers every question type the backend can return', () => {
      expect(Object.keys(TYPE_LABELS).sort()).toEqual([
        'detail',
        'grammar',
        'inference',
        'main_idea',
        'vocabulary',
      ]);
    });

    it('maps types to human-readable labels', () => {
      expect(TYPE_LABELS.main_idea).toBe('Main Idea');
      expect(TYPE_LABELS.detail).toBe('Detail');
      expect(TYPE_LABELS.inference).toBe('Inference');
      expect(TYPE_LABELS.vocabulary).toBe('Vocabulary');
      expect(TYPE_LABELS.grammar).toBe('Grammar');
    });

    it('has non-empty labels', () => {
      for (const [type, label] of Object.entries(TYPE_LABELS)) {
        expect(label.trim(), `label for ${type}`).not.toBe('');
      }
    });
  });

  describe('FURIGANA_STORAGE_KEY', () => {
    it('is the reading-mode specific furigana key', () => {
      expect(FURIGANA_STORAGE_KEY).toBe('reading_show_furigana');
    });

    it('does not collide with other mode storage keys', () => {
      const otherModeKeys = [
        'listening_show_furigana',
        'grammar_show_furigana',
        'verb_show_furigana',
      ];
      for (const key of otherModeKeys) {
        expect(FURIGANA_STORAGE_KEY).not.toBe(key);
      }
    });

    it('round-trips a furigana preference through storage', () => {
      // setup.ts mocks localStorage with vi.fn()s, so use an in-memory store
      // to verify the key is usable with the standard Storage contract.
      const store = new Map<string, string>();
      const storage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      };

      storage.setItem(FURIGANA_STORAGE_KEY, 'true');
      expect(storage.getItem(FURIGANA_STORAGE_KEY)).toBe('true');

      storage.setItem(FURIGANA_STORAGE_KEY, 'false');
      expect(storage.getItem(FURIGANA_STORAGE_KEY)).toBe('false');
    });
  });
});
