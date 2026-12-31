import { describe, expect, it } from 'vitest';
import {
  buildGuidePrompt,
  generateStudyGuideHeuristic,
  generateStudyPlanHeuristic,
  parseStudyGuideAI,
  parseStudyPlanAI,
  parseTopics,
  studyGuideToMarkdown,
  studyPlanToMarkdown,
} from '../../src/features/coach/guide';
import { markdownFilename, renderMarkdownLite } from '../../src/features/coach/markdown';

const NOTES = `Photosynthesis
Photosynthesis is the process by which plants convert light energy into chemical energy stored in glucose. It takes place in the chloroplasts of plant cells. Chlorophyll absorbs mostly red and blue light.

Light reactions
The light reactions occur in the thylakoid membranes and produce ATP and NADPH. Water is split during this stage and oxygen is released as a by-product.

Calvin cycle
Calvin cycle: the set of reactions in the stroma that uses ATP and NADPH to fix carbon dioxide into sugar. The cycle does not need light directly but depends on the products of the light reactions.`;

describe('generateStudyGuideHeuristic', () => {
  it('builds an outline, key terms and questions from notes', () => {
    const g = generateStudyGuideHeuristic({ topic: 'Photosynthesis', subject: 'Biology', notes: NOTES });
    expect(g.topic).toBe('Photosynthesis');
    expect(g.overview.length).toBeGreaterThan(20);
    expect(g.outline.map(s => s.heading)).toEqual(expect.arrayContaining(['Light reactions', 'Calvin cycle']));
    expect(g.outline.every(s => s.points.length > 0)).toBe(true);
    expect(g.keyTerms.some(t => /calvin cycle/i.test(t.term))).toBe(true);
    expect(g.practiceQuestions.length).toBeGreaterThanOrEqual(3);
    expect(g.practiceQuestions.every(q => q.question && q.answer)).toBe(true);
  });

  it('is deterministic', () => {
    const a = generateStudyGuideHeuristic({ topic: 'x', notes: NOTES });
    const b = generateStudyGuideHeuristic({ topic: 'x', notes: NOTES });
    expect(a).toEqual(b);
  });

  it('depth controls how much is generated', () => {
    const quick = generateStudyGuideHeuristic({ topic: 't', notes: NOTES, depth: 'quick' });
    const deep = generateStudyGuideHeuristic({ topic: 't', notes: NOTES, depth: 'deep' });
    expect(quick.practiceQuestions.length).toBeLessThanOrEqual(3);
    expect(quick.outline.length).toBeLessThanOrEqual(3);
    expect(deep.keyTerms.length).toBeGreaterThanOrEqual(quick.keyTerms.length);
  });

  it('falls back to a topic template when there are no notes', () => {
    const g = generateStudyGuideHeuristic({ topic: 'The French Revolution', subject: 'History' });
    expect(g.overview).toMatch(/framework/i);
    expect(g.outline.length).toBeGreaterThanOrEqual(3);
    expect(g.practiceQuestions[0].question).toContain('The French Revolution');
    expect(g.keyTerms).toEqual([]);
  });

  it('groups headingless notes by paragraph', () => {
    const notes =
      'Volcanoes form where magma rises through the crust and erupts at the surface, building cones of ash and lava over time.\n\n' +
      'Earthquakes happen when tectonic plates suddenly slip along faults, releasing stored energy as seismic waves that shake the ground.';
    const g = generateStudyGuideHeuristic({ topic: '', notes });
    expect(g.outline.length).toBe(2);
    expect(g.topic.length).toBeGreaterThan(0);
  });
});

describe('studyGuideToMarkdown', () => {
  const guide = generateStudyGuideHeuristic({ topic: 'Photosynthesis', subject: 'Biology', notes: NOTES });
  const md = studyGuideToMarkdown(guide);

  it('exports headings, terms, numbered questions and answers', () => {
    expect(md.startsWith('# Photosynthesis\n')).toBe(true);
    expect(md).toContain('## Outline');
    expect(md).toContain('## Key terms');
    expect(md).toMatch(/## Practice questions\n\n1\. /);
    expect(md).toContain('### Answers');
    expect(md.endsWith('\n')).toBe(true);
    expect(md).not.toMatch(/\n{3,}/);
  });

  it('keeps multi-line text on one line so the structure stays intact', () => {
    const odd = { ...guide, overview: 'line one\nline two', topic: 'A\nB' };
    const out = studyGuideToMarkdown(odd);
    expect(out).toContain('# A B');
    expect(out).toContain('line one line two');
  });

  it('builds safe filenames', () => {
    expect(markdownFilename('My Topic: Cells!')).toBe('my-topic-cells.md');
    expect(markdownFilename('???')).toBe('study-notes.md');
    expect(markdownFilename('Café Étude')).toBe('cafe-etude.md');
  });
});

describe('parseStudyGuideAI', () => {
  const input = { topic: 'Cells', depth: 'standard' as const };
  it('accepts a well-formed reply, including wrapped and alternate keys', () => {
    const g = parseStudyGuideAI(
      {
        guide: {
          title: 'Cells',
          summary: 'Cells are the unit of life.',
          sections: [{ title: 'Organelles', items: ['Nucleus holds DNA', '- Mitochondria make ATP'] }],
          glossary: { Nucleus: 'Holds the DNA' },
          questions: ['What is a cell?', { q: 'Role of mitochondria?', a: 'Make ATP' }],
          tips: 'Draw a diagram\nQuiz yourself',
        },
      },
      input,
    );
    expect(g).not.toBeNull();
    expect(g!.outline[0].points).toEqual(['Nucleus holds DNA', 'Mitochondria make ATP']);
    expect(g!.keyTerms).toEqual([{ term: 'Nucleus', definition: 'Holds the DNA' }]);
    expect(g!.practiceQuestions).toHaveLength(2);
    expect(g!.tips).toEqual(['Draw a diagram', 'Quiz yourself']);
  });

  it('rejects garbage, empty and partial replies', () => {
    expect(parseStudyGuideAI(null, input)).toBeNull();
    expect(parseStudyGuideAI('just text', input)).toBeNull();
    expect(parseStudyGuideAI({}, input)).toBeNull();
    expect(parseStudyGuideAI({ outline: [{ heading: 'H', points: ['p'] }] }, input)).toBeNull();
    expect(parseStudyGuideAI({ outline: [{ heading: '', points: [] }], keyTerms: [{ term: 'a', definition: 'b' }] }, input)).toBeNull();
  });

  it('prompt mentions the notes only when given', () => {
    expect(buildGuidePrompt({ topic: 'Cells' })).toContain('No notes were provided');
    expect(buildGuidePrompt({ topic: 'Cells', notes: 'Cells divide.' })).toContain('NOTES:');
  });
});

describe('generateStudyPlanHeuristic', () => {
  const input = { subject: 'Chemistry', topics: ['Acids', 'Rates', 'Organic'], days: 10, hoursPerDay: 1.5, startDate: '2026-03-30' };

  it('produces one entry per day with dates, phases and consistent totals', () => {
    const p = generateStudyPlanHeuristic(input);
    expect(p.days).toHaveLength(10);
    expect(p.days[0].date).toBe('2026-03-30');
    expect(p.days[2].date).toBe('2026-04-01'); // crosses the month boundary
    expect(p.days.map(d => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const d of p.days) {
      expect(d.minutes).toBe(d.activities.reduce((s, a) => s + a.minutes, 0));
      expect(d.activities.length).toBeGreaterThan(0);
    }
    expect(p.days[0].phase).toBe('learn');
    expect(p.days[p.days.length - 1].title).toMatch(/final recap/i);
    expect(p.totalHours).toBe(Math.round((p.days.reduce((s, d) => s + d.minutes, 0) / 60) * 10) / 10);
  });

  it('covers every topic in the learn phase', () => {
    const p = generateStudyPlanHeuristic({ ...input, days: 12 });
    const learn = p.days.filter(d => d.phase === 'learn').map(d => d.title).join(' ');
    for (const t of input.topics) expect(learn).toContain(t);
  });

  it('intensity scales daily minutes', () => {
    const light = generateStudyPlanHeuristic({ ...input, intensity: 'light' });
    const intense = generateStudyPlanHeuristic({ ...input, intensity: 'intense' });
    expect(intense.totalHours).toBeGreaterThan(light.totalHours);
  });

  it('handles tiny and oversized ranges', () => {
    expect(generateStudyPlanHeuristic({ ...input, days: 1 }).days).toHaveLength(1);
    expect(generateStudyPlanHeuristic({ ...input, days: 2 }).days).toHaveLength(2);
    expect(generateStudyPlanHeuristic({ ...input, days: 500 }).days).toHaveLength(90);
    expect(generateStudyPlanHeuristic({ ...input, days: 0 }).days).toHaveLength(1);
    expect(generateStudyPlanHeuristic({ ...input, topics: [] }).days[0].title).toContain('Chemistry');
  });

  it('parses topic lists', () => {
    expect(parseTopics('Acids, Rates\n- Organic; acids')).toEqual(['Acids', 'Rates', 'Organic']);
  });

  it('exports markdown with checkboxes and dates', () => {
    const md = studyPlanToMarkdown(generateStudyPlanHeuristic(input));
    expect(md.startsWith('# Study plan: Chemistry')).toBe(true);
    expect(md).toContain('## Day 1 (2026-03-30):');
    expect(md).toMatch(/- \[ \] .+ \(\d+ min\)/);
    expect(md).toContain('## Tips');
  });
});

describe('parseStudyPlanAI', () => {
  const input = { subject: 'Maths', topics: ['Algebra'], days: 5, hoursPerDay: 1 };
  const day = (n: number) => ({ day: n, title: `Day ${n} work`, phase: 'learn', focus: 'f', activities: [{ label: 'Do things', minutes: 30 }] });

  it('accepts a full reply and clamps/normalises fields', () => {
    const p = parseStudyPlanAI({ plan: { days: [1, 2, 3, 4, 5].map(day), tips: ['Sleep'] } }, input);
    expect(p).not.toBeNull();
    expect(p!.days).toHaveLength(5);
    expect(p!.tips).toEqual(['Sleep']);
    expect(p!.days[0].minutes).toBe(30);
  });

  it('fills missing days from the heuristic when enough are valid', () => {
    const p = parseStudyPlanAI({ days: [1, 2, 3, 5].map(day) }, input);
    expect(p!.days).toHaveLength(5);
    expect(p!.days[3].title).not.toBe('Day 4 work');
  });

  it('rejects replies that cover too few days or are malformed', () => {
    expect(parseStudyPlanAI({ days: [day(1)] }, input)).toBeNull();
    expect(parseStudyPlanAI({ days: [{ day: 1, title: 'x' }] }, input)).toBeNull();
    expect(parseStudyPlanAI('nope', input)).toBeNull();
    expect(parseStudyPlanAI(null, input)).toBeNull();
  });
});

describe('renderMarkdownLite', () => {
  it('escapes HTML before formatting', () => {
    const html = renderMarkdownLite('# <img src=x onerror=alert(1)>\n- **bold** <script>alert(1)</script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<li>');
  });
});
