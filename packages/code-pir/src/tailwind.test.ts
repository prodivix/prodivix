import { describe, expect, it } from 'vitest';
import { parseTailwindClasses } from './tailwind.js';

describe('parseTailwindClasses', () => {
  it('categorizes standard Tailwind layout, spacing, sizing, typography, colors, effects, and other utilities', () => {
    const tokens = parseTailwindClasses(
      'flex items-center justify-between gap-4 px-6 py-3 w-full max-w-5xl text-lg font-semibold text-slate-900 bg-white border border-slate-200 rounded-xl shadow-md transition-colors cursor-pointer group'
    );

    expect(tokens.layout).toEqual(['flex', 'items-center', 'justify-between']);
    expect(tokens.spacing).toEqual(['gap-4', 'px-6', 'py-3']);
    expect(tokens.sizing).toEqual(['w-full', 'max-w-5xl']);
    expect(tokens.typography).toEqual(['text-lg', 'font-semibold']);
    expect(tokens.colors).toEqual([
      'text-slate-900',
      'bg-white',
      'border-slate-200',
    ]);
    expect(tokens.effects).toEqual([
      'border',
      'rounded-xl',
      'shadow-md',
      'transition-colors',
    ]);
    expect(tokens.other).toEqual(['cursor-pointer', 'group']);
  });

  it('handles responsive/state variants, negative values, arbitrary values, and Tailwind 4 CSS variables', () => {
    const tokens = parseTailwindClasses(
      'md:grid-cols-[1fr_2fr] sm:-mt-4 hover:!bg-blue-600/90 dark:focus-visible:ring-2 text-[14px] text-[#ff00aa] text-(--text-primary) bg-gradient-to-r from-indigo-500 to-cyan-500'
    );

    expect(tokens.layout).toEqual(['md:grid-cols-[1fr_2fr]']);
    expect(tokens.spacing).toEqual(['sm:-mt-4']);
    expect(tokens.typography).toEqual(['text-[14px]']);
    expect(tokens.colors).toEqual([
      'hover:!bg-blue-600/90',
      'text-[#ff00aa]',
      'text-(--text-primary)',
      'bg-gradient-to-r',
      'from-indigo-500',
      'to-cyan-500',
    ]);
    expect(tokens.effects).toEqual(['dark:focus-visible:ring-2']);
  });

  it('returns empty buckets for blank input', () => {
    const tokens = parseTailwindClasses('   \n\t  ');
    expect(tokens).toEqual({
      layout: [],
      spacing: [],
      sizing: [],
      typography: [],
      colors: [],
      effects: [],
      other: [],
    });
  });
});
