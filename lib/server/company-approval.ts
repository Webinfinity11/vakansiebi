import type { PoolClient } from 'pg';

/* Registration approves a company at once. An owner who signed up while approval was
   still manual is approved the moment their e-mail is confirmed; a refused company stays
   refused. */
export async function approvePendingOwner(c: PoolClient, accountId: string) {
  await c.query(
    `UPDATE company_profiles p SET approval_status='approved' FROM company_accounts a
     WHERE a.id=$1 AND a.role='owner' AND p.company_key=a.company_key AND p.approval_status='pending'`,
    [accountId],
  );
}
