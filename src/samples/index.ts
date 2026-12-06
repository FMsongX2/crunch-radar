// Fictional syllabi written for the demo. Each uses a different layout that the extractor handles:
// a week table with weekday phrases, an explicit date list, week rows with date ranges, and a dated schedule.
// Term: Spring 2027, week 1 starts Monday 2027-01-11.

export const SAMPLE_TERM_START = '2027-01-11';

export const SAMPLE_SYLLABI: { name: string; text: string }[] = [
  {
    name: 'CS 220 Data Structures',
    text: `CS 220 Data Structures - Spring 2027
Grading
Programming assignments | 40%
Midterm exam | 25%
Final project | 35%
Programming assignments are due Fridays at 11:59 pm.
Week | Topic | Deliverables
Week 1 | Arrays and complexity | none
Week 2 | Linked lists | Assignment 1 due Friday
Week 3 | Stacks and queues | Assignment 2 due Friday
Week 5 | Hash tables | Assignment 3 due Friday
Week 7 | Trees | Project proposal due Thursday
Week 8 | Review | Midterm exam on Wednesday
Week 9 | Heaps | Assignment 4 due Friday
Week 11 | Graphs | Assignment 5 due Friday
Week 13 | Shortest paths | Project milestone due Friday
Week 15 | Wrap-up | Final project due Friday`,
  },
  {
    name: 'PSYC 150 Research Methods',
    text: `PSYC 150 Research Methods
Assessment weights: Quizzes 20%, Lab reports 30%, Midterm 20%, Final paper 30%.
Important dates
Quiz 1: January 22
Lab report 1 due February 12
Quiz 2: February 19
Midterm: March 3
Lab report 2 due March 5
Quiz 3: March 26
Lab report 3 due April 9
Final paper due April 23`,
  },
  {
    name: 'ECON 101 Principles of Microeconomics',
    text: `ECON 101 Principles of Microeconomics
Problem sets | 30%
Exam 1 | 20%
Exam 2 | 20%
Final exam | 30%
Week | Dates | Topics | Due
Week 1 | 1/11 to 1/15 | Supply and demand | -
Week 3 | 1/25 to 1/29 | Elasticity | Problem Set 1 due 1/29
Week 5 | 2/8 to 2/12 | Consumer choice | Problem Set 2 due 2/12
Week 8 | 3/1 to 3/5 | Exam 1 on Thursday 3/4
Week 10 | 3/15 to 3/19 | Costs | Problem Set 3 due 3/19
Week 12 | 3/29 to 4/2 | Market structure | Exam 2 on 4/1
Week 14 | 4/12 to 4/16 | Externalities | Problem Set 4 due 4/16
Final exam: Tuesday, April 27`,
  },
  {
    name: 'WRIT 210 Writing in the Sciences',
    text: `WRIT 210 Writing in the Sciences
Grade breakdown: Essay 1 15%, Essay 2 20%, Peer reviews 10%, Presentation 15%, Portfolio 40%.
Schedule
Jan 20 - Peer review assignment 1 due
Feb 5 - Essay 1 due
Mar 2 - Peer review assignment 2 due
Mar 5 - Essay 2 due
Apr 13 - Final presentation
Apr 30 - Portfolio project due`,
  },
];
