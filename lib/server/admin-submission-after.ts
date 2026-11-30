import { after } from 'next/server';
import { deliverNotifications, notificationEmailEnabled } from './notification-email';

/** After a response that may have queued the owner's "new vacancy" message, send it
    at once; the hourly cron (runNotificationJobs) stays the retry. With nothing due it
    is one indexed query. Kept apart so the worker never loads next/server. */
export function deliverAdminSubmissionAfterResponse() {
  if (!process.env.ADMIN_NOTIFY_EMAIL || !notificationEmailEnabled()) return;
  after(() =>
    deliverNotifications(3)
      .then(() => {})
      .catch(() => {
        console.error('Admin notification delivery deferred');
      }),
  );
}
