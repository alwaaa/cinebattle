// Descending minimum normalized title length, excluding spaces and optional year.
export const typoLimits = [
  { minLength: 20, errors: 3 },
  { minLength: 10, errors: 2 },
  { minLength: 5, errors: 1 },
  { minLength: 0, errors: 0 }
];
