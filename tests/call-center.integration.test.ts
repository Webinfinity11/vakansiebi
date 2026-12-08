import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt, createHmac } from 'node:crypto';
import { employerIdentity } from '../lib/employer-identity';
import {
  leadMatchesTab,
  normalizePhoneKey,
  offsetTbilisiDate,
  tbilisiDateString,
} from '../lib/call-center';

void test(
  'isolated call-center authentication, deduplication, ownership and durable history',
  { skip: process.env.RUN_CALL_CENTER_DB_TESTS !== '1' },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/jobx_calls_local');
    assert.ok(
      process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32,
    );
    const { db } = await import('../lib/server/db');
    const auth = await import('../lib/server/call-auth');
    const service = await import('../lib/server/call-center');
    const { verifySession } = await import('../lib/server/auth');
    const suffix = randomUUID().slice(0, 8),
      prefix = `test-${suffix}`;
    const phoneDigits = String(randomInt(100000, 1000000));
    const phone = `+995 599 ${phoneDigits.slice(0, 2)} ${phoneDigits.slice(2, 4)} ${phoneDigits.slice(4, 6)}`;
    const operatorIds: string[] = [],
      jobIds: string[] = [],
      keys: string[] = [];
    const usernames = [`${prefix}-op1`, `${prefix}-op2`];
    const suppressionId = randomUUID();
    const emailSuppressionId = randomUUID();
    const status = (code: number) => (error: unknown) => {
      assert.equal((error as { status: number }).status, code);
      return true;
    };
    const actors: Awaited<ReturnType<typeof auth.loginCallOperator>>[] = [];
    const names = [
      'ალფა',
      'ბეტა',
      'გამა',
      'არქივი',
      'ვადაგასული',
      'გამქრალი',
      'სამინისტრო',
      'აკრძალული',
      'დელტა',
      'ეფსილონი',
      'ზეტა',
      'ეტა',
      'ფოსტა ერთი',
      'ფოსტა ორი',
      'ფოსტა აკრძალული',
      'ფოსტა უარი',
      'ფოსტა ამოღებული',
    ].map((x) => `${prefix} ${x}`);
    const identities = names.map((n) => employerIdentity(n, ['jobs'])!);
    const merge = [identities[0], identities[1]].sort();
    const seed = async (
      index: number,
      opts: { status?: string; deadline?: string; missing?: boolean; phone?: string } = {},
    ) => {
      const id = randomUUID();
      jobIds.push(id);
      if (index >= 2 && !keys.includes(identities[index])) keys.push(identities[index]);
      const data = {
        id,
        title: `${prefix} მენეჯერი`,
        company: names[index],
        source: 'jobs.ge',
        city: 'თბილისი',
        description: `ლოკალური შემოწმება. ტელეფონი: ${opts.phone ?? phone}`,
        datePosted: tbilisiDateString(),
        deadline: opts.deadline ?? offsetTbilisiDate(30),
        url: `https://example.invalid/${prefix}/${id}`,
      };
      await db().query(
        'INSERT INTO jobs(id,fingerprint,status,draft,published,published_at) VALUES($1,$2,$3,$4,$4,now())',
        [id, `${prefix}-${id}`, opts.status ?? 'published', data],
      );
      if (opts.missing)
        await db().query(
          'INSERT INTO source_items(id,source_id,external_id,url,job_id,missing_since) VALUES($1,$2,$3,$4,$5,now())',
          [randomUUID(), 'jobs', `${prefix}-${id}`, data.url, id],
        );
    };
    try {
      await t.test(
        'temporary password gate, rotation, rate limit accounting and admin isolation',
        async () => {
          assert.equal(await auth.callOperatorIdentity(undefined), null);
          for (const username of usernames) {
            const created = await service.createCallOperator({
              username,
              displayName: username,
            });
            operatorIds.push(created.operator.id);
            assert.ok(created.temporaryPassword);
            assert.equal(created.operator.mustChangePassword, true);
            await assert.rejects(
              auth.loginCallOperator(username, 'x', '127.0.0.41'),
              status(401),
            );
            const hash = createHmac('sha256', process.env.SESSION_SECRET!)
              .update('call-user:' + username)
              .digest('hex');
            assert.equal(
              (
                await db().query(
                  'SELECT count(*)::int n FROM call_login_attempts WHERE username_hash=$1',
                  [hash],
                )
              ).rows[0].n,
              1,
            );
            const login = await auth.loginCallOperator(
              username,
              created.temporaryPassword,
              '127.0.0.41',
            );
            assert.equal(login.actor.mustChangePassword, true);
            await assert.rejects(
              service.loadCallQueue(login.actor),
              status(403),
            );
            const token = await auth.changeCallOperatorPassword(
              login.actor,
              created.temporaryPassword,
              `${prefix}-new-password`,
              '127.0.0.41',
            );
            assert.equal(await auth.callOperatorIdentity(login.token), null);
            const actor = await auth.callOperatorIdentity(token);
            assert.ok(actor);
            assert.equal(actor.mustChangePassword, false);
            assert.equal(verifySession(token), false);
            actors.push({ actor, token });
          }
        },
      );
      await t.test(
        'real job merge and unavailable/public/suppressed filtering',
        async () => {
          await seed(0);
          await seed(0);
          await seed(1);
          await seed(2);
          await seed(3, { status: 'archived' });
          await seed(4, { deadline: offsetTbilisiDate(-1) });
          await seed(5, { missing: true });
          await seed(6);
          await seed(7);
          await db().query(
            "INSERT INTO employer_decisions(a,b,decision) VALUES($1,$2,'merge')",
            merge,
          );
          await db().query(
            'INSERT INTO employer_suppressions(id,company_keys,reason,actor) VALUES($1,$2,$3,$4)',
            [suppressionId, [identities[7]], prefix, prefix],
          );
          const queue = await service.loadCallQueue(actors[0].actor);
          const own = queue.leads.filter((l) => l.company.startsWith(prefix));
          assert.equal(own.length, 2);
          const merged = own.find((l) => l.totalJobsCount === 3);
          assert.ok(merged);
          keys.unshift(merged.employerKey);
          assert.equal(merged.isUrgent, false);
          assert.equal(merged.duplicatePhoneCompanies.length, 1);
          assert.equal(
            merged.duplicatePhoneCompanies[0].employerKey,
            identities[2],
          );
        },
      );
      await t.test(
        'atomic claim, forbidden foreign mutations and optimistic locking',
        async () => {
          const key = keys[0];
          assert.ok(key);
          const claims = await Promise.allSettled(
            actors.map((a) =>
              service.claimCallLead(a.actor, key, { expectedVersion: 0 }),
            ),
          );
          assert.equal(
            claims.filter((x) => x.status === 'fulfilled').length,
            1,
          );
          const failed = claims.find(
            (x) => x.status === 'rejected',
          ) as PromiseRejectedResult;
          status(409)(failed.reason);
          if (claims[0].status === 'rejected') actors.reverse();
          let lead = await service.getCallLeadDetail(actors[0].actor, key);
          const version = lead.work!.version;
          await assert.rejects(
            service.saveCallLeadWork(actors[1].actor, key, {
              expectedVersion: version,
              note: 'test-forbidden',
            }),
            status(403),
          );
          await assert.rejects(
            service.releaseCallLead(actors[1].actor, key, version),
            status(403),
          );
          await assert.rejects(
            service.saveCallLeadWork(actors[0].actor, key, {
              expectedVersion: version,
              outcome: 'გადასარეკია',
            }),
            status(400),
          );
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: version,
            outcome: 'გადასარეკია',
            followupAt: new Date(Date.now() - 60000).toISOString(),
            note: prefix,
            nextStep: 'test-followup',
          });
          assert.equal(lead.work!.version, version + 1);
          await assert.rejects(
            service.saveCallLeadWork(actors[0].actor, key, {
              expectedVersion: version,
              note: 'test-lost-update',
            }),
            status(409),
          );
          assert.equal(
            (await service.getCallLeadDetail(actors[0].actor, key)).work!.note,
            prefix,
          );
        },
      );
      await t.test(
        'archival and deletion retain snapshot/history; reassignment and DNC are audited',
        async () => {
          const key = keys[0];
          assert.ok(key);
          for (const deleted of [false, true]) {
            if (deleted)
              await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [
                jobIds.slice(0, 3),
              ]);
            else
              await db().query(
                "UPDATE jobs SET status='archived' WHERE id=ANY($1::uuid[])",
                [jobIds.slice(0, 3)],
              );
            const lead = await service.getCallLeadDetail(actors[0].actor, key);
            assert.equal(lead.work!.note, prefix);
            assert.equal(lead.work!.outcome, 'გადასარეკია');
            assert.ok(lead.work!.followupAt);
            assert.equal(lead.vacancies.length, 3);
            assert.ok(lead.vacancies.every((v) => !v.active));
            assert.ok(lead.events.some((e) => e.note === prefix));
            for (const tab of ['working', 'today', 'all'] as const)
              assert.equal(leadMatchesTab(lead, tab), true);
          }
          let lead = await service.getCallLeadDetail(actors[0].actor, key);
          lead = await service.adminReassignLead({
            employerKey: key,
            operatorId: actors[1].actor.id,
            expectedVersion: lead.work!.version,
            note: prefix,
          });
          assert.equal(lead.work!.assignedOperatorId, actors[1].actor.id);
          assert.ok(lead.events.some((e) => e.eventType === 'reassigned'));
          assert.equal(
            (
              await db().query(
                "SELECT count(*)::int n FROM audit_log WHERE action='call_lead.reassigned' AND after_data->>'employerKey'=$1",
                [key],
              )
            ).rows[0].n,
            1,
          );
          lead = await service.saveCallLeadWork(actors[1].actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'აღარ დავუკავშირდეთ',
          });
          assert.equal(lead.work!.doNotContact, true);
          assert.equal(lead.work!.status, 'closed');
          assert.equal(lead.work!.followupAt, null);
          assert.equal(lead.work!.note, prefix);
          assert.ok(lead.events.some((e) => e.outcome === 'გადასარეკია'));
        },
      );
      await t.test(
        'note-only saves preserve counters; no-answer streak resets on another outcome',
        async () => {
          const key = identities[2];
          let lead = await service.claimCallLead(actors[0].actor, key, { expectedVersion: 0 });
          assert.equal(lead.work!.attemptCount, 0);
          assert.equal(lead.work!.noAnswerCount, 0);
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: lead.work!.version,
            note: 'მხოლოდ შენიშვნა',
          });
          assert.equal(lead.work!.attemptCount, 0);
          assert.equal(lead.work!.noAnswerCount, 0);
          for (const count of [1, 2]) {
            lead = await service.saveCallLeadWork(actors[0].actor, key, {
              expectedVersion: lead.work!.version,
              outcome: 'არ უპასუხა',
            });
            assert.equal(lead.work!.attemptCount, count);
            assert.equal(lead.work!.noAnswerCount, count);
            lead = await service.saveCallLeadWork(actors[0].actor, key, {
              expectedVersion: lead.work!.version,
              note: `შენიშვნა ${count}`,
            });
            assert.equal(lead.work!.attemptCount, count);
            assert.equal(lead.work!.noAnswerCount, count);
          }
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'დაინტერესდა',
          });
          assert.equal(lead.work!.attemptCount, 3);
          assert.equal(lead.work!.noAnswerCount, 0);
          const persisted = await service.getCallLeadDetail(actors[0].actor, key);
          assert.equal(persisted.work!.attemptCount, 3);
          assert.equal(persisted.work!.noAnswerCount, 0);
        },
      );
      await t.test(
        'contact person and normalized extra phone persist and participate in duplicates',
        async () => {
          const extraDigits = `577${phoneDigits}`;
          const extraPhone = `+995 ${extraDigits}`;
          const normalized = `577 ${phoneDigits.slice(0, 2)} ${phoneDigits.slice(2, 4)} ${phoneDigits.slice(4, 6)}`;
          await seed(8, { phone: extraPhone });
          const key = identities[2];
          const before = await service.getCallLeadDetail(actors[0].actor, key);
          assert.ok(!before.duplicatePhoneCompanies.some((d) => d.employerKey === identities[8]));
          await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: before.work!.version,
            contactName: 'ნინო',
            contactRole: 'მენეჯერი',
            extraPhone,
          });
          const lead = await service.getCallLeadDetail(actors[0].actor, key);
          assert.equal(lead.work!.contactName, 'ნინო');
          assert.equal(lead.work!.contactRole, 'მენეჯერი');
          assert.equal(lead.work!.extraPhone, normalized);
          assert.ok(lead.phones.includes(normalized));
          assert.ok(lead.duplicatePhoneCompanies.some((d) =>
            d.employerKey === identities[8] && normalizePhoneKey(d.phone) === extraDigits,
          ));
          const other = await service.getCallLeadDetail(actors[0].actor, identities[8]);
          assert.ok(other.duplicatePhoneCompanies.some((d) =>
            d.employerKey === key && normalizePhoneKey(d.phone) === extraDigits,
          ));
        },
      );
      await t.test(
        'rejection, wrong number and won outcomes close work and clear followups',
        async () => {
          const key = identities[2];
          let lead = await service.getCallLeadDetail(actors[0].actor, key);
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'გადასარეკია',
            followupAt: `${offsetTbilisiDate(1)}T10:00`,
          });
          assert.ok(lead.work!.followupAt);
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'უარი',
            rejectionReason: 'ძვირია',
          });
          assert.equal(lead.work!.rejectionReason, 'ძვირია');
          assert.equal(lead.work!.status, 'closed');
          assert.equal(lead.work!.followupAt, null);
          assert.ok(lead.events.some((e) => e.outcome === 'უარი' && e.rejectionReason === 'ძვირია'));
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'არასწორი ნომერი',
            followupAt: `${offsetTbilisiDate(1)}T10:00`,
          });
          assert.equal(lead.work!.status, 'closed');
          assert.equal(lead.work!.followupAt, null);
          assert.equal(lead.work!.rejectionReason, '');
          assert.equal(lead.work!.doNotContact, false);
          const wonBefore = (await service.loadAdminCallsOverview()).stats.won;
          lead = await service.saveCallLeadWork(actors[0].actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'შეკვეთა / დათანხმდა',
            followupAt: `${offsetTbilisiDate(1)}T10:00`,
          });
          assert.equal(lead.work!.status, 'closed');
          assert.equal(lead.work!.followupAt, null);
          const overview = await service.loadAdminCallsOverview();
          assert.ok(overview.stats.won >= 1);
          assert.equal(overview.stats.won, wonBefore + 1);
          assert.equal(overview.leads.find((l) => l.employerKey === key)?.work?.outcome, 'შეკვეთა / დათანხმდა');
        },
      );
      await t.test(
        'concurrent claim-next assigns distinct leads, excludes closed/DNC/owned work and returns null when exhausted',
        async () => {
          await seed(9);
          await seed(10);
          const foreign = await service.claimCallLead(actors[1].actor, identities[10], { expectedVersion: 0 });
          // Unassign closed and DNC fixtures so ownership cannot mask exclusion bugs.
          const closed = await service.getCallLeadDetail(actors[0].actor, identities[2]);
          await service.releaseCallLead(actors[0].actor, identities[2], closed.work!.version);
          // Give DNC its own active vacancy and pending status to exercise the DNC guard independently.
          await seed(11);
          let dnc = await service.claimCallLead(actors[0].actor, identities[11], { expectedVersion: 0 });
          dnc = await service.saveCallLeadWork(actors[0].actor, identities[11], {
            expectedVersion: dnc.work!.version,
            doNotContact: true,
          });
          await service.releaseCallLead(actors[0].actor, identities[11], dnc.work!.version);
          await db().query("UPDATE call_leads SET status='in_progress' WHERE employer_key=$1", [identities[11]]);
          const queue = await service.loadCallQueue(actors[0].actor);
          // Never claim unrelated local demo data: this scenario needs a dedicated fixture-only queue.
          const available = queue.leads.filter((l) => l.activeJobsCount > 0 &&
            (!l.work || (!l.work.assignedOperatorId && !l.work.assignedIsAdmin &&
              l.work.status !== 'closed' && !l.work.doNotContact)));
          assert.deepEqual(
            available.map((l) => l.employerKey).sort(),
            [identities[8], identities[9]].sort(),
            'Use an isolated jobx_calls_local queue without unrelated unassigned leads',
          );
          const claimed = await Promise.all(actors.map(({ actor }) =>
            service.claimNextCallLead(actor, { recentOnly: true, phoneOnly: true }),
          ));
          assert.ok(claimed[0]);
          assert.ok(claimed[1]);
          assert.notEqual(claimed[0].employerKey, claimed[1].employerKey);
          assert.deepEqual(claimed.map((l) => l!.employerKey).sort(), [identities[8], identities[9]].sort());
          for (const [index, lead] of claimed.entries()) {
            assert.equal(lead!.work!.assignedOperatorId, actors[index].actor.id);
            const persisted = await service.getCallLeadDetail(actors[index].actor, lead!.employerKey);
            assert.equal(persisted.work!.assignedOperatorId, actors[index].actor.id);
          }
          for (const { actor } of actors) {
            assert.equal(await service.claimNextCallLead(actor), null);
          }
          const untouched = await service.getCallLeadDetail(actors[1].actor, identities[10]);
          assert.equal(untouched.work!.assignedOperatorId, actors[1].actor.id);
          assert.equal(untouched.work!.version, foreign.work!.version);
          assert.equal((await service.getCallLeadDetail(actors[0].actor, identities[2])).work!.assignedOperatorId, null);
          assert.equal((await service.getCallLeadDetail(actors[0].actor, identities[11])).work!.assignedOperatorId, null);
        },
      );
      await t.test(
        'contact email validation, persistence and strict deduplicated admin email exports',
        async () => {
          const actor = actors[0].actor;
          for (const index of [12, 13, 14, 15, 16]) await seed(index);
          let lead = await service.claimCallLead(actor, identities[12], { expectedVersion: 0 });
          const version = lead.work!.version;
          for (const contactEmail of ['bad-email', 'noreply@jobx.ge']) {
            await assert.rejects(service.saveCallLeadWork(actor, identities[12], {
              expectedVersion: version, contactEmail,
            }), status(400));
            const unchanged = await service.getCallLeadDetail(actor, identities[12]);
            assert.equal(unchanged.work!.version, version);
            assert.equal(unchanged.work!.contactEmail, '');
          }
          lead = await service.saveCallLeadWork(actor, identities[12], {
            expectedVersion: version,
            contactEmail: 'HR.Offer@ExampleCorp.ge',
            outcome: 'პრეზენტაცია უნდა',
          });
          assert.equal(lead.work!.contactEmail, 'hr.offer@examplecorp.ge');
          assert.equal(lead.emails[0], 'hr.offer@examplecorp.ge');
          const persisted = await service.getCallLeadDetail(actor, identities[12]);
          assert.equal(persisted.work!.contactEmail, 'hr.offer@examplecorp.ge');
          assert.equal(persisted.emails[0], 'hr.offer@examplecorp.ge');
          assert.equal((await db().query(
            'SELECT contact_email FROM call_leads WHERE employer_key=$1', [identities[12]],
          )).rows[0].contact_email, 'hr.offer@examplecorp.ge');

          for (const index of [13, 14, 15, 16]) {
            const claimed = await service.claimCallLead(actor, identities[index], { expectedVersion: 0 });
            await service.saveCallLeadWork(actor, identities[index], {
              expectedVersion: claimed.work!.version,
              contactEmail: index === 13 ? 'HR.OFFER@ExampleCorp.ge' : `${prefix}-${index}@examplecorp.ge`,
              outcome: 'პრეზენტაცია უნდა',
            });
          }
          // Establish eligibility before each exclusion; absence alone could hide a broken fixture.
          const before = await service.loadAdminCallEmails('presentation');
          for (const index of [14, 15, 16]) {
            assert.ok(before.rows.some((row) => row.employerKey === identities[index]));
          }
          for (const index of [14, 15]) {
            const current = await service.getCallLeadDetail(actor, identities[index]);
            await service.saveCallLeadWork(actor, identities[index], {
              expectedVersion: current.work!.version,
              ...(index === 14 ? { doNotContact: true } : { outcome: 'უარი', rejectionReason: 'ძვირია' }),
            });
          }
          // Suppress only after work exists: the queue retains that history, but exports must not.
          await db().query(
            'INSERT INTO employer_suppressions(id,company_keys,reason,actor,active) VALUES($1,$2,$3,$4,true)',
            [emailSuppressionId, [identities[16]], prefix, prefix],
          );
          const queue = await service.loadCallQueue(actor);
          assert.ok(queue.leads.some((item) => item.employerKey === identities[16] && item.work));
          for (const segment of ['presentation', 'all_eligible'] as const) {
            const result = await service.loadAdminCallEmails(segment);
            assert.equal(result.segment, segment);
            assert.equal(result.counts[segment], result.rows.length);
            const own = result.rows.filter((row) => row.company.startsWith(prefix));
            assert.equal(own.length, 1);
            assert.equal(own[0].email, 'hr.offer@examplecorp.ge');
            assert.ok([identities[12], identities[13]].includes(own[0].employerKey));
            assert.equal(result.rows.filter((row) => row.email === 'hr.offer@examplecorp.ge').length, 1);
            assert.equal(new Set(result.rows.map((row) => row.email)).size, result.rows.length);
            for (const index of [14, 15, 16]) {
              assert.ok(!result.rows.some((row) => row.employerKey === identities[index]));
              assert.ok(!result.rows.some((row) => row.email === `${prefix}-${index}@examplecorp.ge`));
            }
          }
          await assert.rejects(service.loadAdminCallEmails('invalid-segment'), status(400));
        },
      );
      await t.test(
        'disabling operator immediately revokes existing session',
        async () => {
          const actor = actors[0];
          const row = (
            await db().query('SELECT version FROM call_operators WHERE id=$1', [
              actor.actor.id,
            ])
          ).rows[0];
          await service.updateCallOperator({
            id: actor.actor.id,
            displayName: actor.actor.displayName,
            role: 'operator',
            enabled: false,
            expectedVersion: row.version,
          });
          assert.equal(await auth.callOperatorIdentity(actor.token), null);
        },
      );
    } finally {
      await db().query(
        'DELETE FROM call_leads WHERE employer_key=ANY($1::text[])',
        [keys],
      );
      await db().query(
        'DELETE FROM source_items WHERE job_id=ANY($1::uuid[])',
        [jobIds],
      );
      await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [jobIds]);
      await db().query(
        'DELETE FROM employer_decisions WHERE a=$1 AND b=$2',
        merge,
      );
      await db().query('DELETE FROM employer_suppressions WHERE id=ANY($1::uuid[])', [
        [suppressionId, emailSuppressionId],
      ]);
      await db().query('DELETE FROM call_operators WHERE id=ANY($1::uuid[])', [
        operatorIds,
      ]);
      await db().query(
        'DELETE FROM audit_log WHERE after_data::text LIKE $1 OR actor=ANY($2::text[])',
        [`%${prefix}%`, operatorIds.map((id) => 'call:' + id)],
      );
      for (const username of usernames)
        await db().query(
          'DELETE FROM call_login_attempts WHERE username_hash=$1',
          [
            createHmac('sha256', process.env.SESSION_SECRET!)
              .update('call-user:' + username)
              .digest('hex'),
          ],
        );
      await db().end();
    }
  },
);
