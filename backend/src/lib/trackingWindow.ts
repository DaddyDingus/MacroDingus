export interface TrackingBreak {
  startedDate: string;
  resumedDate: string | null;
}

// Date-scoped, so historical expenditure remains reproducible after several
// seasons. A pause includes its start day; tracking includes its resume day.
export function trackingWindowForDate(breaks: TrackingBreak[], date: string) {
  let startDate: string | undefined;
  let paused = false;
  for (const period of breaks) {
    if (period.startedDate > date) continue;
    if (period.resumedDate === null || period.resumedDate > date) paused = true;
    else if (!startDate || period.resumedDate > startDate) startDate = period.resumedDate;
  }
  return { paused, startDate };
}
