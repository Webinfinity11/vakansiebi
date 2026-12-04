/**
 * Read-only generator for the prioritized JOBX B2B sales lead database.
 * Writes a formatted multi-sheet Excel workbook (JOBX-გაყიდვების-ბაზა.xlsx)
 * and UTF-8 BOM CSV files into outputs/sales-leads/ (and optionally Desktop with --desktop).
 *
 * Usage:
 *   npx tsx scripts/export-sales-leads.ts
 *   npx tsx scripts/export-sales-leads.ts --desktop
 */
import 'dotenv/config';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { salesLeadsToCsv } from '../lib/sales-leads';
import { buildSalesLeadsWorkbook } from '../lib/sales-leads-xlsx';
import { databaseConnection } from '../lib/server/database-connection';
import { generateSalesLeads } from '../lib/server/sales-leads';

async function main() {
  const copyToDesktop = process.argv.includes('--desktop');

  const client = new Client({
    ...databaseConnection(),
    application_name: 'jobx-sales-leads-export',
    connectionTimeoutMillis: 10_000,
  });

  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '60s'");
    const report = await generateSalesLeads(client);
    await client.query('COMMIT');

    const outDir = resolve(process.cwd(), 'outputs', 'sales-leads');
    await mkdir(outDir, { recursive: true });

    const warmAndCvSent = report.leads.filter(
      (l) =>
        (l.segment === 'არსებული კლიენტი' ||
          l.segment === 'თბილი ლიდი (JOBX)' ||
          l.segment === 'CV გაგზავნილი (JOBX)') &&
        (l.phones.length > 0 || l.emails.length > 0),
    );

    const hotCallList = report.leads.filter(
      (l) => l.phones.length > 0 && l.score >= 50,
    );

    const quickSmeMobile = hotCallList.filter(
      (l) =>
        l.phones.some((p) => p.startsWith('5')) &&
        l.activeJobs >= 2 &&
        l.activeJobs <= 15 &&
        l.score >= 55,
    );

    const hotEmailList = report.leads.filter(
      (l) => l.emails.length > 0 && l.score >= 50,
    );

    const allWithContact = report.leads.filter(
      (l) => l.phones.length > 0 || l.emails.length > 0,
    );

    const xlsxBuffer = buildSalesLeadsWorkbook(report);
    const xlsxName = 'JOBX-გაყიდვების-ბაზა.xlsx';

    const fileWrites: [string, string | Buffer][] = [
      [xlsxName, xlsxBuffer],
      ['0-swrafi-gayidva-SME-mobilurit.csv', salesLeadsToCsv(quickSmeMobile)],
      ['1-warm-and-cv-sent.csv', salesLeadsToCsv(warmAndCvSent)],
      ['2-hot-call-list.csv', salesLeadsToCsv(hotCallList)],
      ['3-hot-email-list.csv', salesLeadsToCsv(hotEmailList)],
      ['4-all-commercial-with-contacts.csv', salesLeadsToCsv(allWithContact)],
      ['5-all-commercial-leads.csv', salesLeadsToCsv(report.leads)],
      [
        'summary.json',
        JSON.stringify(
          {
            generatedAt: report.generatedAt,
            stats: report.stats,
            files: {
              [xlsxName]: xlsxBuffer.length,
              quickSmeMobile: quickSmeMobile.length,
              warmAndCvSent: warmAndCvSent.length,
              hotCallList: hotCallList.length,
              hotEmailList: hotEmailList.length,
              allWithContact: allWithContact.length,
              allCommercial: report.leads.length,
            },
            top25: report.leads.slice(0, 25).map((l, i) => ({
              rank: i + 1,
              score: l.score,
              tier: l.tier,
              segment: l.segment,
              company: l.company,
              phone: l.phones[0] || '',
              email: l.emails[0] || '',
              activeJobs: l.activeJobs,
              paidBoards: l.paidBoardNames,
              views30d: l.views30d,
              avgViewsPerJob: l.projection.avgViewsPerJob,
              actions30d: l.actions30d,
              sentCvs: l.sentCvs,
              recommendedOffer: l.projection.recommendedOffer,
              vipViewsForecast: l.projection.vipViewsForecast,
              superVipViewsForecast: l.projection.superVipViewsForecast,
              expectedResponsesForecast: l.projection.expectedResponsesForecast,
              upliftLabel: l.projection.upliftLabel,
              pitchHook: l.pitchHook,
            })),
          },
          null,
          2,
        ),
      ],
    ];

    await Promise.all(
      fileWrites.map(([name, data]) =>
        writeFile(resolve(outDir, name), data, typeof data === 'string' ? 'utf8' : undefined),
      ),
    );

    let desktopFile: string | null = null;
    if (copyToDesktop) {
      const macUserDesktop = process.env.USER
        ? resolve('/Users', process.env.USER, 'Desktop')
        : '';
      const baseDesktop =
        macUserDesktop && existsSync(macUserDesktop)
          ? macUserDesktop
          : resolve(homedir(), 'Desktop');
      desktopFile = resolve(baseDesktop, xlsxName);
      await copyFile(resolve(outDir, xlsxName), desktopFile);
    }

    console.log(
      JSON.stringify(
        {
          outDir,
          desktopFile,
          stats: report.stats,
          files: {
            [xlsxName]: `${Math.round(xlsxBuffer.length / 1024)} KB`,
            '0-swrafi-gayidva-SME-mobilurit.csv': quickSmeMobile.length,
            '1-warm-and-cv-sent.csv': warmAndCvSent.length,
            '2-hot-call-list.csv': hotCallList.length,
            '3-hot-email-list.csv': hotEmailList.length,
            '4-all-commercial-with-contacts.csv': allWithContact.length,
            '5-all-commercial-leads.csv': report.leads.length,
          },
        },
        null,
        2,
      ),
    );
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
