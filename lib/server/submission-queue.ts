/** What waits for the admin among the employers' own submissions: a vacancy not yet
    published, and a live one its employer edited or ordered a paid place for. The list,
    the menu's count and the overview all read it here, so no change waits unseen. */
export const submissionWaits = (job: string) =>
  `(${job}.status='pending' OR (${job}.status='published' AND ${job}.needs_review))`;
