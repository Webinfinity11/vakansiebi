import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';
import { gunzipSync } from 'node:zlib';
import { randomUUID, randomInt, createHmac } from 'node:crypto';
import { extractContactsFromJob } from '../lib/sales-leads';
import { employerIdentity } from '../lib/employer-identity';
import {
  leadMatchesTab,
  isLeadNewCallable,
  normalizePhoneKey,
  offsetTbilisiDate,
  tbilisiDateString,
} from '../lib/call-center';

void test(
  'isolated call-center authentication, deduplication, ownership and durable history',
  { skip: process.env.RUN_CALL_CENTER_DB_TESTS !== '1' },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.equal(url.href, 'postgresql://localhost:5432/jobx_calls_local');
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
    const fixtureSource = `test-calls-${suffix}`;
    const phoneDigits = String(randomInt(100000, 1000000));
    const phone = `+995 599 ${phoneDigits.slice(0, 2)} ${phoneDigits.slice(2, 4)} ${phoneDigits.slice(4, 6)}`;
    const operatorIds: string[] = [],
      jobIds: string[] = [],
      keys: string[] = [];
    const usernames = [`${prefix}-op1`, `${prefix}-op2`];
    const suppressionId = randomUUID();
    const emailSuppressionId = randomUUID();
    const cacheSuppressionId = randomUUID();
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
      'უკონტაქტო',
      'უცნობი ერთი',
      'უცნობი ორი',
      'ინდივიდუალური',
      'დუბლიკატი ერთი',
      'დუბლიკატი ორი',
      'ფოსტის აღრიცხვა',
      'სტატისტიკა',
      'კონტაქტების სრული ჩანაწერი',
      'კონტაქტების ნაწილობრივი ჩანაწერი',
      'ქეშის ცვლილება',
      'შედეგის გასწორება',
      'მიტოვებული',
    ].map((x) => `${prefix} ${x}`);
    const identities = names.map((n) => employerIdentity(n, ['jobs'])!);
    const merge = [identities[0], identities[1]].sort();
    const seed = async (
      index: number,
      opts: {
        status?: string;
        deadline?: string;
        missing?: boolean;
        phone?: string;
        company?: string;
        source?: string;
        email?: string;
        datePosted?: string;
      } = {},
    ) => {
      const id = randomUUID();
      jobIds.push(id);
      if (index >= 2 && !keys.includes(identities[index]))
        keys.push(identities[index]);
      const data = {
        id,
        title: `${prefix} მენეჯერი`,
        company: opts.company ?? names[index],
        source: opts.source ?? 'jobs.ge',
        city: 'თბილისი',
        description: `ლოკალური შემოწმება. ტელეფონი: ${opts.phone ?? phone}. ${opts.email ?? ''}`,
        datePosted: opts.datePosted ?? tbilisiDateString(),
        deadline: opts.deadline ?? offsetTbilisiDate(30),
        url: `https://example.invalid/${prefix}/${id}`,
      };
      await db().query(
        'INSERT INTO jobs(id,fingerprint,status,draft,published,published_at) VALUES($1,$2,$3,$4,$4,now())',
        [id, `${prefix}-${id}`, opts.status ?? 'published', data],
      );
      await db().query(
        'INSERT INTO source_items(id,source_id,external_id,url,job_id,missing_since) VALUES($1,$2,$3,$4,$5,$6)',
        [
          randomUUID(),
          fixtureSource,
          `${prefix}-${id}`,
          data.url,
          id,
          opts.missing ? new Date() : null,
        ],
      );
      if (opts.missing)
        await db().query(
          'INSERT INTO source_items(id,source_id,external_id,url,job_id,missing_since) VALUES($1,$2,$3,$4,$5,now())',
          [randomUUID(), 'jobs', `${prefix}-${id}`, data.url, id],
        );
    };
    try {
      await db().query(
        'INSERT INTO sources(id,name,enabled,auto_enabled) VALUES($1,$2,false,false)',
        [fixtureSource, prefix],
      );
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
            if (deleted) {
              await db().query(
                'DELETE FROM source_items WHERE job_id=ANY($1::uuid[])',
                [jobIds.slice(0, 3)],
              );
              await db().query('DELETE FROM jobs WHERE id=ANY($1::uuid[])', [
                jobIds.slice(0, 3),
              ]);
            } else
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
          let lead = await service.claimCallLead(actors[0].actor, key, {
            expectedVersion: 0,
          });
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
          const persisted = await service.getCallLeadDetail(
            actors[0].actor,
            key,
          );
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
          assert.ok(
            !before.duplicatePhoneCompanies.some(
              (d) => d.employerKey === identities[8],
            ),
          );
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
          assert.ok(
            lead.duplicatePhoneCompanies.some(
              (d) =>
                d.employerKey === identities[8] &&
                normalizePhoneKey(d.phone) === extraDigits,
            ),
          );
          const other = await service.getCallLeadDetail(
            actors[0].actor,
            identities[8],
          );
          assert.ok(
            other.duplicatePhoneCompanies.some(
              (d) =>
                d.employerKey === key &&
                normalizePhoneKey(d.phone) === extraDigits,
            ),
          );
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
          assert.ok(
            lead.events.some(
              (e) => e.outcome === 'უარი' && e.rejectionReason === 'ძვირია',
            ),
          );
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
          assert.equal(
            overview.leads.find((l) => l.employerKey === key)?.work?.outcome,
            'შეკვეთა / დათანხმდა',
          );
        },
      );
      await t.test(
        'concurrent claim-next assigns distinct leads, excludes closed/DNC/owned work and returns null when exhausted',
        async () => {
          await seed(9, { phone: `+995 568 ${phoneDigits}` });
          await seed(10);
          const foreign = await service.claimCallLead(
            actors[1].actor,
            identities[10],
            { expectedVersion: 0 },
          );
          // Unassign closed and DNC fixtures so ownership cannot mask exclusion bugs.
          const closed = await service.getCallLeadDetail(
            actors[0].actor,
            identities[2],
          );
          await service.releaseCallLead(
            actors[0].actor,
            identities[2],
            closed.work!.version,
          );
          // Give DNC its own active vacancy and pending status to exercise the DNC guard independently.
          await seed(11);
          let dnc = await service.claimCallLead(
            actors[0].actor,
            identities[11],
            { expectedVersion: 0 },
          );
          dnc = await service.saveCallLeadWork(
            actors[0].actor,
            identities[11],
            {
              expectedVersion: dnc.work!.version,
              doNotContact: true,
            },
          );
          await service.releaseCallLead(
            actors[0].actor,
            identities[11],
            dnc.work!.version,
          );
          await db().query(
            "UPDATE call_leads SET status='in_progress' WHERE employer_key=$1",
            [identities[11]],
          );
          const claimed = await Promise.all(
            actors.map(({ actor }) =>
              service.claimNextCallLead(actor, {
                recentOnly: true,
                phoneOnly: true,
                source: fixtureSource,
              }),
            ),
          );
          assert.ok(claimed[0]);
          assert.ok(claimed[1]);
          assert.notEqual(claimed[0].employerKey, claimed[1].employerKey);
          assert.deepEqual(
            claimed.map((l) => l!.employerKey).sort(),
            [identities[8], identities[9]].sort(),
          );
          for (const [index, lead] of claimed.entries()) {
            assert.equal(
              lead!.work!.assignedOperatorId,
              actors[index].actor.id,
            );
            const persisted = await service.getCallLeadDetail(
              actors[index].actor,
              lead!.employerKey,
            );
            assert.equal(
              persisted.work!.assignedOperatorId,
              actors[index].actor.id,
            );
          }
          for (const { actor } of actors) {
            assert.equal(
              await service.claimNextCallLead(actor, { source: fixtureSource }),
              null,
            );
          }
          const untouched = await service.getCallLeadDetail(
            actors[1].actor,
            identities[10],
          );
          assert.equal(untouched.work!.assignedOperatorId, actors[1].actor.id);
          assert.equal(untouched.work!.version, foreign.work!.version);
          assert.equal(
            (await service.getCallLeadDetail(actors[0].actor, identities[2]))
              .work!.assignedOperatorId,
            null,
          );
          assert.equal(
            (await service.getCallLeadDetail(actors[0].actor, identities[11]))
              .work!.assignedOperatorId,
            null,
          );
        },
      );
      await t.test(
        'contact email validation, persistence and strict deduplicated admin email exports',
        async () => {
          const actor = actors[0].actor;
          for (const index of [12, 13, 14, 15, 16]) await seed(index);
          let lead = await service.claimCallLead(actor, identities[12], {
            expectedVersion: 0,
          });
          const version = lead.work!.version;
          for (const contactEmail of ['bad-email', 'noreply@jobx.ge']) {
            await assert.rejects(
              service.saveCallLeadWork(actor, identities[12], {
                expectedVersion: version,
                contactEmail,
              }),
              status(400),
            );
            const unchanged = await service.getCallLeadDetail(
              actor,
              identities[12],
            );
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
          const persisted = await service.getCallLeadDetail(
            actor,
            identities[12],
          );
          assert.equal(persisted.work!.contactEmail, 'hr.offer@examplecorp.ge');
          assert.equal(persisted.emails[0], 'hr.offer@examplecorp.ge');
          assert.equal(
            (
              await db().query(
                'SELECT contact_email FROM call_leads WHERE employer_key=$1',
                [identities[12]],
              )
            ).rows[0].contact_email,
            'hr.offer@examplecorp.ge',
          );

          for (const index of [13, 14, 15, 16]) {
            const claimed = await service.claimCallLead(
              actor,
              identities[index],
              { expectedVersion: 0 },
            );
            await service.saveCallLeadWork(actor, identities[index], {
              expectedVersion: claimed.work!.version,
              contactEmail:
                index === 13
                  ? 'HR.OFFER@ExampleCorp.ge'
                  : `${prefix}-${index}@examplecorp.ge`,
              outcome: 'პრეზენტაცია უნდა',
            });
          }
          // Establish eligibility before each exclusion; absence alone could hide a broken fixture.
          const before = await service.loadAdminCallEmails('presentation');
          for (const index of [14, 15, 16]) {
            assert.ok(
              before.rows.some((row) => row.employerKey === identities[index]),
            );
          }
          for (const index of [14, 15]) {
            const current = await service.getCallLeadDetail(
              actor,
              identities[index],
            );
            await service.saveCallLeadWork(actor, identities[index], {
              expectedVersion: current.work!.version,
              ...(index === 14
                ? { doNotContact: true }
                : { outcome: 'უარი', rejectionReason: 'ძვირია' }),
            });
          }
          // Suppress after work exists: durable history stays in DB; queues and exports exclude it.
          await db().query(
            'INSERT INTO employer_suppressions(id,company_keys,reason,actor,active) VALUES($1,$2,$3,$4,true)',
            [emailSuppressionId, [identities[16]], prefix, prefix],
          );
          const queue = await service.loadCallQueue(actor);
          assert.ok(
            !queue.leads.some((item) => item.employerKey === identities[16]),
          );
          assert.equal(
            (
              await db().query(
                'SELECT count(*)::int n FROM call_leads WHERE employer_key=$1',
                [identities[16]],
              )
            ).rows[0].n,
            1,
          );
          for (const segment of ['presentation', 'all_eligible'] as const) {
            const result = await service.loadAdminCallEmails(segment);
            assert.equal(result.segment, segment);
            assert.equal(result.counts[segment], result.rows.length);
            const own = result.rows.filter((row) =>
              identities.slice(12, 17).includes(row.employerKey),
            );
            assert.equal(own.length, 1);
            assert.equal(own[0].email, 'hr.offer@examplecorp.ge');
            assert.ok(
              [identities[12], identities[13]].includes(own[0].employerKey),
            );
            assert.equal(
              result.rows.filter(
                (row) => row.email === 'hr.offer@examplecorp.ge',
              ).length,
              1,
            );
            assert.equal(
              new Set(result.rows.map((row) => row.email)).size,
              result.rows.length,
            );
            for (const index of [14, 15, 16]) {
              assert.ok(
                !result.rows.some(
                  (row) => row.employerKey === identities[index],
                ),
              );
              assert.ok(
                !result.rows.some(
                  (row) => row.email === `${prefix}-${index}@examplecorp.ge`,
                ),
              );
            }
          }
          await assert.rejects(service.loadAdminCallEmails('invalid-segment'), {
            name: 'ZodError',
          });
        },
      );
      await t.test(
        'contactless companies remain visible but cannot be claimed',
        async () => {
          const actor = actors[0].actor;
          const before = await service.loadCallQueue(actor);
          await seed(17, { phone: '' });
          const queue = await service.loadCallQueue(actor);
          const item = queue.leads.find(
            (l) => l.employerKey === identities[17],
          );
          assert.ok(item);
          assert.equal(item.contactChannel, 'none');
          assert.equal(item.entityType, 'company');
          assert.equal(isLeadNewCallable(item), false);
          assert.equal(queue.counts.new, before.counts.new);
          assert.equal(queue.counts.all, before.counts.all + 1);
          assert.equal(
            await service.claimNextCallLead(actor, { source: fixtureSource }),
            null,
          );
        },
      );
      await t.test(
        'unnamed joob and gancxadebebi jobs merge by phone; sole proprietors are individuals',
        async () => {
          const actor = actors[0].actor;
          const unknownPhone = `+995 571 ${phoneDigits}`;
          const unknownKey = 'indiv:phone:' + normalizePhoneKey(unknownPhone);
          keys.push(unknownKey);
          const resumesBefore = (
            await db().query('SELECT count(*)::int n FROM resumes')
          ).rows[0].n;
          await seed(18, {
            company: '',
            source: 'joob.ge',
            phone: unknownPhone,
          });
          await seed(19, {
            company: '',
            source: 'gancxadebebi.ge',
            phone: unknownPhone,
          });
          const individualName = `ი/მ ${prefix} ნინო`;
          const individualKey = employerIdentity(individualName, ['jobs'])!;
          keys.push(individualKey);
          await seed(20, {
            company: individualName,
            phone: `+995 574 ${phoneDigits}`,
          });
          const queue = await service.loadCallQueue(actor);
          const unknown = queue.leads.filter(
            (l) => l.employerKey === unknownKey,
          );
          assert.equal(unknown.length, 1);
          assert.equal(unknown[0].entityType, 'unknown');
          assert.equal(unknown[0].totalJobsCount, 2);
          assert.ok(unknown[0].sources.includes('joob'));
          assert.ok(unknown[0].sources.includes('gancxadebebi'));
          assert.ok(unknown[0].vacancies.every((v) => jobIds.includes(v.id)));
          assert.equal(
            queue.leads.find((l) => l.employerKey === individualKey)
              ?.entityType,
            'individual',
          );
          assert.equal(
            (await db().query('SELECT count(*)::int n FROM resumes')).rows[0].n,
            resumesBefore,
          );
          // Claim these fixtures now so subsequent fixture-only exhaustion checks remain meaningful.
          await service.claimCallLead(actor, unknownKey, {
            expectedVersion: 0,
          });
          await service.claimCallLead(actor, individualKey, {
            expectedVersion: 0,
          });
        },
      );
      await t.test(
        'shared phone exposes call history and prevents another DNC claim',
        async () => {
          const actor = actors[0].actor;
          const shared = `+995 579 ${phoneDigits}`;
          await seed(21, { phone: shared });
          await seed(22, { phone: shared });
          let first = await service.claimCallLead(actor, identities[21], {
            expectedVersion: 0,
          });
          first = await service.saveCallLeadWork(actor, identities[21], {
            expectedVersion: first.work!.version,
            outcome: 'აღარ დავუკავშირდეთ',
          });
          const other = await service.getCallLeadDetail(actor, identities[22]);
          assert.equal(other.duplicatePhoneContacted, true);
          const duplicate = other.duplicatePhoneCompanies.find(
            (d) => d.employerKey === identities[21],
          );
          assert.ok(duplicate);
          assert.equal(duplicate.outcome, 'აღარ დავუკავშირდეთ');
          assert.equal(duplicate.doNotContact, true);
          assert.equal(duplicate.assignedActorLabel, actor.displayName);
          assert.equal(duplicate.lastCallAt, first.work!.lastCallAt);
          assert.equal(
            await service.claimNextCallLead(actor, { source: fixtureSource }),
            null,
          );
          assert.equal(
            (await service.getCallLeadDetail(actor, identities[22])).work,
            null,
          );
        },
      );
      await t.test(
        'email outreach writes history without removing callable leads and supports filtered exports',
        async () => {
          const actor = actors[0].actor;
          const key = identities[23];
          await seed(23, {
            phone: `+995 595 ${phoneDigits}`,
            email: `${prefix}-outreach@examplecorp.ge`,
          });
          const rows = async (
            options: Parameters<typeof service.loadCallEmails>[1],
          ) =>
            (
              await service.loadCallEmails(actor, {
                source: fixtureSource,
                ...options,
              })
            ).rows.filter((r) => r.employerKey === key);
          assert.equal(
            isLeadNewCallable(await service.getCallLeadDetail(actor, key)),
            true,
          );
          assert.equal(
            (
              await rows({
                emailStatus: 'unsent',
                dateFilter: 'today',
                entityType: 'company',
              })
            ).length,
            1,
          );
          assert.equal((await rows({ emailStatus: 'sent' })).length, 0);
          const queryResult = await service.loadCallEmails(actor, {
            source: fixtureSource,
            q: `  ${prefix.toUpperCase()}-OUTREACH@EXAMPLECORP.GE  `,
          });
          assert.deepEqual(
            queryResult.rows.map((row) => row.employerKey),
            [key],
          );
          assert.equal(queryResult.counts.all_eligible, 1);
          const noMatch = await service.loadCallEmails(actor, {
            source: fixtureSource,
            q: `${prefix}-არარსებულისიტყვა`,
          });
          assert.deepEqual(noMatch.rows, []);
          assert.ok(
            Object.values(noMatch.counts).every((count) => count === 0),
          );

          assert.equal(
            (await rows({ source: `${fixtureSource}-missing` })).length,
            0,
          );
          assert.equal((await rows({ dateFilter: 'yesterday' })).length, 0);
          assert.equal((await rows({ entityType: 'unknown' })).length, 0);
          for (const [sent, count] of [
            [true, 1],
            [false, 1],
            [true, 2],
          ] as const) {
            await service.markCallEmailOutreach(actor, {
              employerKeys: [key],
              sent,
            });
            const item = await service.getCallLeadDetail(actor, key);
            assert.equal(isLeadNewCallable(item), true);
            assert.equal(leadMatchesTab(item, 'working'), false);
            assert.equal(!!item.work!.emailOutreachSentAt, sent);
            assert.equal(
              item.work!.emailOutreachSentBy,
              sent ? actor.displayName : '',
            );
            assert.equal(item.work!.emailOutreachCount, count);
            const persisted = (
              await db().query(
                'SELECT email_outreach_sent_at,email_outreach_sent_by,email_outreach_count FROM call_leads WHERE employer_key=$1',
                [key],
              )
            ).rows[0];
            assert.equal(!!persisted.email_outreach_sent_at, sent);
            assert.equal(
              persisted.email_outreach_sent_by,
              sent ? actor.displayName : '',
            );
            assert.equal(persisted.email_outreach_count, count);
            assert.equal(
              (await rows({ emailStatus: 'sent' })).length,
              sent ? 1 : 0,
            );
            assert.equal(
              (await rows({ emailStatus: 'unsent' })).length,
              sent ? 0 : 1,
            );
            assert.equal((await rows({ emailStatus: 'all' })).length, 1);
          }
          const events = (
            await service.getCallLeadDetail(actor, key)
          ).events.filter((e) => e.eventType === 'email_outreach_marked');
          assert.equal(events.length, 3);
          assert.equal(events.filter((e) => e.meta.sent === true).length, 2);
          assert.equal(events.filter((e) => e.meta.sent === false).length, 1);
          const claimed = await service.claimNextCallLead(actor, {
            source: fixtureSource,
          });
          assert.equal(claimed?.employerKey, key);
        },
      );
      await t.test(
        'operator daily statistics count calls, answers, interest, wins and due callbacks',
        async () => {
          const actor = actors[0].actor;
          const stats = async () =>
            (await service.loadAdminCallsOverview()).operatorStats.find(
              (r) => r.id === actor.id,
            )!;
          const before = await stats();
          await seed(24, { phone: `+995 597 ${phoneDigits}` });
          let item = await service.claimCallLead(actor, identities[24], {
            expectedVersion: 0,
          });
          for (const outcome of [
            'არ უპასუხა',
            'დაინტერესდა',
            'შეკვეთა / დათანხმდა',
            'გადასარეკია',
          ] as const) {
            item = await service.saveCallLeadWork(actor, identities[24], {
              expectedVersion: item.work!.version,
              outcome,
              ...(outcome === 'გადასარეკია'
                ? { followupAt: new Date(Date.now() - 60000).toISOString() }
                : {}),
            });
          }
          const after = await stats();
          assert.equal(after.callsToday, before.callsToday + 4);
          assert.equal(after.answeredToday, before.answeredToday + 3);
          assert.equal(after.interestedToday, before.interestedToday + 1);
          assert.equal(after.wonToday, before.wonToday + 1);
          assert.equal(after.callbacksDue, before.callbacksDue + 1);
        },
      );
      await t.test(
        'activity counts each person for the chosen days and lists the calls behind a figure',
        async () => {
          const actor = actors[0].actor,
            other = actors[1].actor,
            today = tbilisiDateString();
          const day = { from: today, to: today };
          const load = (filters: object) =>
            service.loadCallActivity({ ...day, operator: actor.id, ...filters });
          const person = async (id: string, days: object = day) =>
            (await service.loadCallActivity({ ...day, ...days })).people.find(
              (item) => item.id === id,
            );
          const before = (await person(actor.id!))!;
          assert.equal(before.name, actor.displayName);
          assert.equal(
            Object.values(before.outcomes).reduce((sum, n) => sum + n, 0),
            (await service.loadAdminCallsOverview()).operatorStats.find(
              (row) => row.id === actor.id,
            )!.callsToday,
          );
          // The daily statistics test above saved one agreement for this company.
          const won = await load({ outcome: 'შეკვეთა / დათანხმდა' });
          assert.equal(won.total, before.outcomes['შეკვეთა / დათანხმდა']);
          assert.equal(won.filters.kind, 'calls');
          assert.ok(
            won.events.every(
              (event) =>
                event.actorOperatorId === actor.id &&
                event.eventType === 'outcome_saved' &&
                event.outcome === 'შეკვეთა / დათანხმდა',
            ),
          );
          assert.ok(won.events.some((event) => event.company === names[24]));
          const answered = await load({ outcome: 'answered' });
          assert.ok(answered.events.every((e) => e.outcome !== 'არ უპასუხა'));
          // A corrected result moves the call to the new result and is not one more call.
          const key = identities[24];
          const item = await service.getCallLeadDetail(actor, key);
          await service.saveCallLeadWork(actor, key, {
            expectedVersion: item.work!.version,
            outcome: 'უარი',
            correction: true,
          });
          const after = (await person(actor.id!))!;
          assert.equal(
            after.outcomes['უარი'] ?? 0,
            (before.outcomes['უარი'] ?? 0) + 1,
          );
          assert.equal(
            after.outcomes['გადასარეკია'] ?? 0,
            before.outcomes['გადასარეკია']! - 1,
          );
          const refused = await load({ outcome: 'უარი' });
          const corrected = refused.events.find((e) => e.employerKey === key)!;
          assert.equal(corrected.firstOutcome, 'გადასარეკია');
          // Days are Tbilisi days: 23:30 and 00:30 fall on different ones.
          await db().query(
            "UPDATE call_lead_events SET created_at=($2::date)::timestamp AT TIME ZONE 'Asia/Tbilisi' - interval '30 minutes' WHERE id=$1",
            [won.events[0].id, today],
          );
          const yesterday = offsetTbilisiDate(-1);
          assert.equal(
            (await load({ outcome: 'შეკვეთა / დათანხმდა' })).total,
            won.total - 1,
          );
          assert.equal(
            (await load({ from: yesterday, to: yesterday, kind: 'calls' })).total,
            1,
          );
          assert.ok(
            (await service.loadCallActivity(day)).events.every(
              (e) => e.actorType !== 'system',
            ),
          );
          assert.ok(
            (await load({ operator: other.id })).events.every(
              (e) => e.actorOperatorId === other.id,
            ),
          );
          await assert.rejects(load({ from: today, to: yesterday }));
          await assert.rejects(load({ operator: "x' OR 1=1" }));
        },
      );
      await t.test(
        'a changed vacancy is read again on its own; the rest comes from the kept rows',
        async (t) => {
          const actor = actors[0].actor;
          await service.clearCallCenterDbSnapshotCache();
          const now = new Date();
          await service.loadCallQueue(actor, { now });
          const id = jobIds.at(-1)!;
          await db().query(
            'UPDATE jobs SET version=version+1,updated_at=now() WHERE id=$1',
            [id],
          );
          const asked: string[][] = [];
          // Reflect.apply below deliberately preserves the pg client receiver.
          // oxlint-disable-next-line typescript/unbound-method
          const original = Client.prototype.query;
          const spy = t.mock.method(
            Client.prototype,
            'query',
            function (this: Client, ...args: unknown[]) {
              const values = args[1] as unknown[];
              if (String(args[0]).includes('regexp_matches'))
                asked.push(values[2] as string[]);
              return Reflect.apply(original, this, args);
            },
          );
          let partial;
          try {
            // Another server instance: only the stored rows are left.
            service.resetCallCenterCatalogCache();
            partial = await service.loadCallQueue(actor, { now });
          } finally {
            spy.mock.restore();
          }
          assert.deepEqual(asked, [[id.slice(0, 2)]]);
          await service.clearCallCenterDbSnapshotCache();
          assert.deepEqual(await service.loadCallQueue(actor, { now }), partial);
        },
      );
      await t.test(
        'projected SQL contacts preserve JS extraction order, including partial draft/published records',
        async () => {
          const actor = actors[0].actor;
          const contactData = {
            description: `ტელეფონი (599) 12 34 56; 032 234 56 78; +995 577 123 456; first@samplecorp.ge; HR@samplecorp.ge`,
            facts: [
              { label: 'ელფოსტა', value: 'facts@samplecorp.ge' },
              { label: 'ტელეფონი', value: '+995 555 23 45 67' },
              { label: 'Email', value: 'second@samplecorp.ge' },
              { label: 'გამოცდილება', value: 'ignored@samplecorp.ge' },
            ],
            applicationLinks: [
              { href: 'mailto:careers@samplecorp.ge?subject=Application' },
              { href: 'TEL:+995558345678' },
              { href: 'https://example.invalid/ignored@samplecorp.ge' },
            ],
          };
          const expected = extractContactsFromJob(contactData);
          assert.ok(
            expected.phones.map(normalizePhoneKey).includes('599123456'),
          );
          assert.ok(
            expected.phones.map(normalizePhoneKey).includes('322345678'),
          );
          for (const index of [25, 26]) {
            await seed(index);
            const id = jobIds.at(-1)!;
            const original = (
              await db().query('SELECT draft FROM jobs WHERE id=$1', [id])
            ).rows[0].draft;
            const draft = { ...original, ...contactData };
            const published =
              index === 25 ? draft : { title: `${prefix} ნაწილობრივი` };
            await db().query(
              'UPDATE jobs SET draft=$2,published=$3,version=version+1 WHERE id=$1',
              [id, draft, published],
            );
            const item = (await service.loadCallQueue(actor)).leads.find(
              (l) => l.employerKey === identities[index],
            );
            assert.ok(item);
            assert.deepEqual(item.phones, expected.phones);
            assert.deepEqual(item.emails, expected.emails);
            assert.equal(item.vacancies[0].title, published.title);
            assert.equal(item.vacancies[0].city, draft.city);
          }
        },
      );
      await t.test(
        'inactive catalog entries preserve live work, history and job IDs across instances',
        async () => {
          const actor = actors[0].actor;
          await seed(27);
          const id = jobIds.at(-1)!,
            key = identities[27];
          await service.claimCallLead(actor, key, { expectedVersion: 0 });
          await db().query("UPDATE jobs SET status='archived' WHERE id=$1", [
            id,
          ]);
          await service.clearCallCenterDbSnapshotCache();
          const before = await service.getCallLeadDetail(actor, key);
          assert.equal(before.activeJobsCount, 0);
          assert.equal(before.totalJobsCount, 1);
          assert.equal(before.vacancies[0].id, id);
          assert.ok(before.work);
          assert.ok(before.events.length > 0);
          const payload = JSON.parse(
            gunzipSync(
              (
                await db().query(
                  "SELECT payload FROM call_center_catalog_cache WHERE cache_key='base_v1'",
                )
              ).rows[0].payload,
            ).toString(),
          );
          assert.deepEqual(payload.inactiveByKey[key].jobIds, [id]);
          service.resetCallCenterCatalogCache();
          assert.deepEqual(await service.getCallLeadDetail(actor, key), before);
          await db().query('DELETE FROM call_leads WHERE employer_key=$1', [
            key,
          ]);
          await db().query('DELETE FROM source_items WHERE job_id=$1', [id]);
          await db().query('DELETE FROM jobs WHERE id=$1', [id]);
        },
      );
      await t.test(
        'DB snapshot survives memory reset without a heavy jobs scan; summary hydrates one employer',
        async (t) => {
          const actor = actors[0].actor,
            now = new Date();
          await service.clearCallCenterDbSnapshotCache();
          const full = await service.loadCallQueue(actor, { now });
          const snapshot = (
            await db().query(
              "SELECT * FROM call_center_catalog_cache WHERE cache_key='base_v1'",
            )
          ).rows[0];
          assert.ok(snapshot);
          assert.equal(snapshot.tbilisi_day, tbilisiDateString(now));
          const payload = JSON.parse(gunzipSync(snapshot.payload).toString());
          assert.ok(payload.activeEmployers.length > 0);
          assert.ok(payload.inactiveByKey);
          const order = [
            'overdue',
            'due_today',
            'urgent_marked',
            'deadline_soon',
            'cv_traction',
            'recent',
            'active',
            'closed_vacancies',
          ];
          assert.deepEqual(
            full.leads.map((l) => l.employerKey),
            [...full.leads]
              .sort(
                (a, b) =>
                  order.indexOf(a.priorityKind) -
                    order.indexOf(b.priorityKind) ||
                  (a.work?.followupAt ?? 'z').localeCompare(
                    b.work?.followupAt ?? 'z',
                  ) ||
                  (b.latestDatePosted ?? '').localeCompare(
                    a.latestDatePosted ?? '',
                  ) ||
                  a.company.localeCompare(b.company, 'ka'),
              )
              .map((l) => l.employerKey),
          );
          const queries: { sql: string; values: unknown[] }[] = [];
          // Reflect.apply below deliberately preserves the pg client receiver.
          // oxlint-disable-next-line typescript/unbound-method
          const original = Client.prototype.query;
          const spy = t.mock.method(
            Client.prototype,
            'query',
            function (this: Client, ...args: unknown[]) {
              queries.push({
                sql: String(args[0]),
                values: Array.isArray(args[1]) ? args[1] : [],
              });
              return Reflect.apply(original, this, args);
            },
          );
          try {
            service.resetCallCenterCatalogCache();
            assert.deepEqual(await service.loadCallQueue(actor, { now }), full);
            assert.ok(
              queries.some((q) =>
                q.sql.startsWith(
                  'SELECT payload FROM call_center_catalog_cache',
                ),
              ),
            );
            assert.ok(
              !queries.some(
                (q) =>
                  q.sql.includes('regexp_matches') ||
                  q.sql.includes('WITH target_jobs'),
              ),
            );
            queries.length = 0;
            const summary = await service.loadCallQueue(actor, {
              now,
              summaryOnly: true,
            });
            assert.deepEqual(
              summary.leads,
              full.leads.map((lead) => ({
                ...lead,
                vacancies: [],
                vacanciesLoaded: false,
              })),
            );
            assert.ok(!queries.some((q) => q.sql.includes('jsonb_to_record')));
            const target = summary.leads.find(
              (l) => l.company.includes(prefix) && l.activeJobsCount > 0,
            )!;
            assert.ok(target.vacancySearchText?.includes('მენეჯერი'));
            queries.length = 0;
            const detail = await service.getCallLeadDetail(
              actor,
              target.employerKey,
            );
            assert.equal(detail.vacanciesLoaded, true);
            assert.deepEqual(
              detail.vacancies,
              full.leads.find((l) => l.employerKey === target.employerKey)!
                .vacancies,
            );
            const hydration = queries.filter((q) =>
              q.sql.includes('WHERE j.id = ANY'),
            );
            assert.equal(hydration.length, 1);
            assert.deepEqual(
              new Set(hydration[0].values[0] as string[]),
              new Set(detail.vacancies.map((v) => v.id)),
            );
            // Broken gzip falls back to rebuilding and repairs the snapshot.
            await db().query(
              "UPDATE call_center_catalog_cache SET payload=$1 WHERE cache_key='base_v1'",
              [Buffer.from('broken')],
            );
            service.resetCallCenterCatalogCache();
            assert.deepEqual(await service.loadCallQueue(actor, { now }), full);
          } finally {
            spy.mock.restore();
          }
        },
      );
      await t.test(
        'missing snapshot table and transient cache writes do not fail the queue',
        async (t) => {
          const actor = actors[0].actor,
            now = new Date();
          const expected = await service.loadCallQueue(actor, {
            now,
            summaryOnly: true,
          });
          // Reflect.apply below deliberately preserves the pg client receiver.
          // oxlint-disable-next-line typescript/unbound-method
          const original = Client.prototype.query;
          const spy = t.mock.method(
            Client.prototype,
            'query',
            function (this: Client, ...args: unknown[]) {
              const sql = String(args[0]);
              if (
                sql.startsWith('SELECT payload FROM call_center_catalog_cache')
              )
                throw Object.assign(new Error('missing table'), {
                  code: '42P01',
                });
              if (sql.startsWith('INSERT INTO call_center_catalog_cache'))
                throw Object.assign(new Error('transient write'), {
                  code: '08006',
                });
              return Reflect.apply(original, this, args);
            },
          );
          try {
            service.resetCallCenterCatalogCache();
            assert.deepEqual(
              await service.loadCallQueue(actor, { now, summaryOnly: true }),
              expected,
            );
          } finally {
            spy.mock.restore();
          }
        },
      );
      await t.test(
        'catalog watermark immediately detects status changes, deletion and suppression',
        async () => {
          const actor = actors[0].actor;
          await seed(27);
          const id = jobIds.at(-1)!;
          const find = async () =>
            (await service.loadCallQueue(actor)).leads.find(
              (l) => l.employerKey === identities[27],
            );
          assert.equal((await find())?.activeJobsCount, 1);
          const oldWatermark = (
            await db().query(
              "SELECT watermark FROM call_center_catalog_cache WHERE cache_key='base_v1'",
            )
          ).rows[0].watermark;
          const before = (
            await db().query('SELECT updated_at FROM jobs WHERE id=$1', [id])
          ).rows[0].updated_at;
          await db().query("UPDATE jobs SET status='archived' WHERE id=$1", [
            id,
          ]);
          service.resetCallCenterCatalogCache();
          assert.equal(await find(), undefined);
          assert.notEqual(
            (
              await db().query(
                "SELECT watermark FROM call_center_catalog_cache WHERE cache_key='base_v1'",
              )
            ).rows[0].watermark,
            oldWatermark,
          );
          assert.deepEqual(
            (await db().query('SELECT updated_at FROM jobs WHERE id=$1', [id]))
              .rows[0].updated_at,
            before,
          );
          await db().query("UPDATE jobs SET status='published' WHERE id=$1", [
            id,
          ]);
          assert.equal((await find())?.activeJobsCount, 1);
          await db().query('DELETE FROM source_items WHERE job_id=$1', [id]);
          assert.ok(await find()); // Warm the cache after removing source rows.
          await db().query('DELETE FROM jobs WHERE id=$1', [id]);
          assert.equal(await find(), undefined);
          await seed(27);
          assert.equal((await find())?.activeJobsCount, 1);
          await db().query(
            'INSERT INTO employer_suppressions(id,company_keys,reason,actor,active) VALUES($1,$2,$3,$4,true)',
            [cacheSuppressionId, [identities[27]], prefix, prefix],
          );
          assert.equal(await find(), undefined);
          assert.ok(
            !(await service.loadCallEmails(actor)).rows.some(
              (row) => row.employerKey === identities[27],
            ),
          );
        },
      );
      await t.test(
        'eight parallel queue, email and overview requests preserve cold/warm results without pool timeouts',
        async () => {
          const actor = actors[0].actor;
          const now = new Date();
          const requests = [
            () => service.loadCallQueue(actor, { now }),
            () => service.loadCallEmails(actor, { now }),
            () => service.loadAdminCallsOverview({ now }),
          ];
          const expected = [];
          for (const request of requests) expected.push(await request());
          service.resetCallCenterCatalogCache();
          for (const temperature of ['cold', 'warm']) {
            const results = await Promise.all(
              Array.from({ length: 8 }, (_, i) =>
                requests[i % requests.length](),
              ),
            );
            for (const [i, result] of results.entries())
              assert.deepEqual(
                result,
                expected[i % requests.length],
                temperature,
              );
            assert.equal(db().waitingCount, 0);
            assert.equal(db().totalCount, db().idleCount);
          }
        },
      );
      await t.test(
        'a corrected result is not another call; today counts only own calls',
        async () => {
          const actor = actors[0].actor;
          const key = identities[28];
          await seed(28, { phone: `+995 593 ${phoneDigits}` });
          const start = (await service.loadCallQueue(actor)).today;
          const before = start.calls;
          const otherBefore = (await service.loadCallQueue(actors[1].actor)).today.calls;
          let lead = await service.claimCallLead(actor, key, { expectedVersion: 0 });
          lead = await service.saveCallLeadWork(actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'უარი',
            rejectionReason: 'ძვირია',
            note: 'შეცდომით',
          });
          const calledAt = lead.work!.lastCallAt;
          assert.equal(lead.work!.attemptCount, 1);
          assert.equal((await service.loadCallQueue(actor)).today.calls, before + 1);
          lead = await service.saveCallLeadWork(actor, key, {
            expectedVersion: lead.work!.version,
            outcome: 'დაინტერესდა',
            correction: true,
            followupAt: new Date(Date.now() + 86400000).toISOString(),
            note: 'დაინტერესდა',
          });
          assert.equal(lead.work!.outcome, 'დაინტერესდა');
          assert.equal(lead.work!.attemptCount, 1);
          assert.equal(lead.work!.lastCallAt, calledAt);
          assert.equal(lead.work!.status, 'in_progress');
          assert.equal(lead.events[0].eventType, 'note_updated');
          assert.equal(lead.events[0].meta.correction, true);
          assert.equal(lead.events[0].meta.previous, 'უარი');
          const today = (await service.loadCallQueue(actor)).today;
          assert.equal(today.calls, before + 1);
          assert.equal(today.interested, start.interested + 1, 'the corrected result is counted');
          const overview = await service.loadAdminCallsOverview();
          assert.equal(overview.operatorStats.find((item) => item.id === actor.id)!.interestedToday, today.interested);
          assert.equal((await service.loadCallQueue(actors[1].actor)).today.calls, otherBefore);
        },
      );
      await t.test('a company left without a result returns to the queue after two hours', async () => {
        const [actor, other] = [actors[0].actor, actors[1].actor];
        const key = identities[29];
        await seed(29, { phone: `+995 591 ${phoneDigits}` });
        const claimed = await service.claimCallLead(actor, key, { expectedVersion: 0 });
        assert.equal((await service.getCallLeadDetail(other, key)).work!.assignedOperatorId, actor.id);
        await db().query("UPDATE call_leads SET claimed_at=now()-interval '3 hours' WHERE employer_key=$1", [key]);
        const freed = await service.getCallLeadDetail(other, key);
        assert.equal(freed.work!.assignedOperatorId, null);
        assert.ok(isLeadNewCallable(freed));
        assert.equal(freed.events[0].eventType, 'released');
        // The slow operator can still save, because nobody took it meanwhile.
        const saved = await service.saveCallLeadWork(actor, key, {
          expectedVersion: claimed.work!.version, outcome: 'შეკვეთა / დათანხმდა', nextStep: 'ინვოისის გაგზავნა', note: 'თანახმაა',
        });
        assert.equal(saved.work!.assignedOperatorId, actor.id);
        await db().query("UPDATE call_leads SET claimed_at=now()-interval '3 hours' WHERE employer_key=$1", [key]);
        const kept = await service.getCallLeadDetail(other, key);
        assert.equal(kept.work!.assignedOperatorId, actor.id, 'a company with a result stays with its operator');
        const done = await service.saveCallLeadWork(actor, key, { expectedVersion: kept.work!.version, nextStep: '', done: true });
        assert.equal(done.events[0].meta.done, 'ინვოისის გაგზავნა');
        assert.equal(done.events[0].note, '', 'the old note is not repeated');
        assert.equal(done.work!.note, 'თანახმაა');
      });
      await t.test(
        'a skipped company is not handed out again by next company',
        async () => {
          const actor = actors[1].actor;
          const first = await service.claimNextCallLead(actor, { source: fixtureSource });
          assert.ok(first);
          await service.releaseCallLead(actor, first.employerKey, first.work!.version);
          const again = await service.claimNextCallLead(actor, { source: fixtureSource });
          assert.equal(again?.employerKey, first.employerKey);
          await service.releaseCallLead(actor, again!.employerKey, again!.work!.version);
          const other = await service.claimNextCallLead(actor, { source: fixtureSource, skip: [first.employerKey] });
          assert.notEqual(other?.employerKey, first.employerKey);
          if (other) await service.releaseCallLead(actor, other.employerKey, other.work!.version);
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
      await db().query('DELETE FROM sources WHERE id=$1', [fixtureSource]);
      await db().query(
        'DELETE FROM employer_decisions WHERE a=$1 AND b=$2',
        merge,
      );
      await db().query(
        'DELETE FROM employer_suppressions WHERE id=ANY($1::uuid[])',
        [[suppressionId, emailSuppressionId, cacheSuppressionId]],
      );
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
      await service.clearCallCenterDbSnapshotCache();
      await db().end();
    }
  },
);
