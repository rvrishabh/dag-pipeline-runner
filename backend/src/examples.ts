import type { CreatePipelineDto, CreateTaskDto } from './modules/pipelines/dto';

export interface Example extends CreatePipelineDto {
  /** Run it once when it is created, so the app doesn't start out empty. */
  runAtStart?: boolean;
}

const task = (
  key: string,
  name: string,
  seconds: number,
  dependsOn: string[] = [],
  errorMessage?: string,
): CreateTaskDto => ({
  key,
  name,
  config: {
    durationMs: seconds * 1000,
    outcome: errorMessage ? 'fail' : 'succeed',
    ...(errorMessage ? { errorMessage } : {}),
  },
  dependsOn,
});

/** Makes one item for each number from 1 to `count`. */
const each = <T>(count: number, make: (n: number) => T) =>
  Array.from({ length: count }, (_, i) => make(i + 1));

const rnaSeq = (countGenes: CreateTaskDto): CreateTaskDto[] => [
  task('quality-check', 'Quality check', 3),
  task('trim', 'Trim', 4, ['quality-check']),
  task('align', 'Align', 8, ['trim']),
  countGenes,
  task('align-stats', 'Align stats', 5, ['align']),
  task('report', 'Report', 3, ['count-genes', 'align-stats']),
];

/** One example for each situation worth showing, simplest first. */
export const EXAMPLES: Example[] = [
  {
    name: 'Steps in order',
    description: 'Each task waits for the one before it',
    tasks: [
      task('download', 'Download reads', 2),
      task('check', 'Check quality', 3, ['download']),
      task('archive', 'Archive', 2, ['check']),
    ],
  },
  {
    name: 'Independent tasks',
    description: 'Nothing waits, so all four tasks start together',
    tasks: each(4, (n) => task(`check-${n}`, `Check sample ${n}`, 2 + n)),
  },
  {
    name: 'Variant calling (4 samples)',
    description: 'Four samples run in parallel, then their results are merged',
    runAtStart: true,
    tasks: [
      ...each(4, (n) => task(`trim-${n}`, `Trim sample ${n}`, 2 + n)),
      ...each(4, (n) => task(`align-${n}`, `Align sample ${n}`, 5, [`trim-${n}`])),
      task(
        'merge',
        'Merge variants',
        3,
        each(4, (n) => `align-${n}`),
      ),
      task('plots', 'Draw plots', 4, ['merge']),
      task('report', 'Write report', 3, ['merge']),
    ],
  },
  {
    name: 'RNA-Seq analysis',
    description: 'From raw reads to a report',
    runAtStart: true,
    tasks: rnaSeq(task('count-genes', 'Count genes', 6, ['align'])),
  },
  {
    name: 'Fast and slow branches',
    description: 'The fast branch finishes three tasks while the slow one is still on its first',
    tasks: [
      task('start', 'Load sample', 2),
      task('slow', 'Full alignment', 12, ['start']),
      task('fast-1', 'Quick check', 2, ['start']),
      task('fast-2', 'Quick count', 2, ['fast-1']),
      task('fast-3', 'Quick summary', 2, ['fast-2']),
      task('compare', 'Compare results', 2, ['slow', 'fast-3']),
    ],
  },
  {
    name: 'Complex graph',
    description: 'DNA and RNA are processed side by side, share steps, and end in one report',
    tasks: [
      task('reference', 'Load reference', 2),
      task('dna-trim', 'Trim DNA', 3),
      task('rna-trim', 'Trim RNA', 4),
      task('dna-align', 'Align DNA', 5, ['reference', 'dna-trim']),
      task('rna-align', 'Align RNA', 4, ['reference', 'rna-trim']),
      task('variants', 'Find variants', 4, ['dna-align']),
      task('coverage', 'Measure coverage', 2, ['dna-align']),
      task('expression', 'Measure expression', 3, ['rna-align']),
      task('fusions', 'Find gene fusions', 5, ['dna-align', 'rna-align']),
      task('annotate', 'Annotate', 3, ['variants', 'expression']),
      task('quality', 'Quality summary', 2, ['coverage', 'expression']),
      task('report', 'Final report', 3, ['annotate', 'fusions', 'quality']),
    ],
  },
  {
    name: 'RNA-Seq (bad sample)',
    description: 'Count genes fails, so Report is skipped while Align stats still finishes',
    runAtStart: true,
    tasks: rnaSeq(
      task('count-genes', 'Count genes', 2, ['align'], 'Out of memory: sample needs 64 GB'),
    ),
  },
  {
    name: 'First task fails',
    description: 'Everything depends on the first task, so nothing else runs',
    tasks: [
      task('download', 'Download reads', 3, [], 'File not found: sample-42.fastq'),
      task('align', 'Align', 5, ['download']),
      task('stats', 'Statistics', 3, ['align']),
      task('report', 'Report', 2, ['align', 'stats']),
    ],
  },
  {
    name: 'Two of four samples fail',
    description: 'Good samples finish their own reports, but the merged report needs all four',
    tasks: [
      ...each(4, (n) =>
        task(
          `align-${n}`,
          `Align sample ${n}`,
          2 + n,
          [],
          {
            2: 'Sample 2 is contaminated',
            4: 'Sample 4 has too few reads',
          }[n],
        ),
      ),
      ...each(4, (n) => task(`report-${n}`, `Report sample ${n}`, 3, [`align-${n}`])),
      task(
        'merge',
        'Merged report',
        3,
        each(4, (n) => `report-${n}`),
      ),
    ],
  },
  {
    name: 'Separate groups',
    description: 'Two groups share nothing, so a failure in one never touches the other',
    tasks: [
      task('mouse-align', 'Align mouse', 3, [], 'Wrong reference genome'),
      task('mouse-report', 'Mouse report', 3, ['mouse-align']),
      task('human-align', 'Align human', 5),
      task('human-report', 'Human report', 3, ['human-align']),
    ],
  },
  {
    name: 'More tasks than slots',
    description: 'Only 8 tasks run at once, so 20 tasks take turns',
    tasks: [
      ...each(20, (n) => task(`sample-${n}`, `Process sample ${n}`, 4)),
      task(
        'summary',
        'Summary',
        2,
        each(20, (n) => `sample-${n}`),
      ),
    ],
  },
  {
    name: 'Worker crash test',
    description: 'Five long tasks keep both workers busy. Kill one, and the other takes over.',
    tasks: [
      ...each(5, (n) => task(`long-${n}`, `Long task ${n}`, 30)),
      task(
        'finish',
        'Finish',
        2,
        each(5, (n) => `long-${n}`),
      ),
    ],
  },
];
