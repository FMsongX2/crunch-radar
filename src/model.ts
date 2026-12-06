export type ItemKind = 'exam' | 'project' | 'assignment' | 'quiz' | 'other';

export interface Term {
  /** ISO date (YYYY-MM-DD) of the Monday-or-first-day of week 1. */
  start: string;
  /** Number of instructional weeks shown in the load view. */
  weeks: number;
}

export interface GradedItem {
  id: string;
  course: string;
  title: string;
  kind: ItemKind;
  /** ISO date (YYYY-MM-DD) or null when no date could be resolved. */
  due: string | null;
  /** Percent of the course grade, 0-100. */
  weight: number;
  /** True when the weight came from the default for its kind, not the syllabus. */
  weightAssumed: boolean;
  /** 0-1 heuristic confidence of the extraction. */
  confidence: number;
  /** Source line text, for the review table. */
  source: string;
}

export interface Course {
  id: string;
  name: string;
  items: GradedItem[];
  enabled: boolean;
}

export const DEFAULT_WEIGHT: Record<ItemKind, number> = {
  exam: 20,
  project: 15,
  assignment: 5,
  quiz: 2,
  other: 3,
};
