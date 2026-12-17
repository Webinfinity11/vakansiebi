import type { Metadata } from 'next';
import Link from 'next/link';
import { adminHref, adminSections } from '@/lib/admin-navigation';
import { actors, checkedOn, flows, letters, problems } from '@/lib/how-it-works';
import { isAdmin } from '@/lib/server/auth';
import Login from '../login';
import { AdminWorkspace } from '../navigation';
import '../admin.css';
import './how.css';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'როგორ მუშაობს საიტი – JOBX',
  robots: { index: false, follow: false },
};
const overview = [
  ['import', 'auto', '1. შემოსვლა', 'სხვა საიტიდან ან თავად კომპანიისგან'],
  ['submit', 'admin', '2. შემოწმება', 'კომპანიის გამოგზავნილს ადმინი ამოწმებს'],
  ['end', 'auto', '3. საიტზე ყოფნა', 'ბოლო ვადამდე ან დახურვამდე'],
  ['apply', 'candidate', '4. განაცხადი', 'კანდიდატი CV-ს აგზავნის'],
  ['account', 'company', '5. მართვა', 'კომპანია ანგარიშიდან მუშაობს'],
];
function Sections({ ids }: { ids: string[] }) {
  return ids.map((id) => {
    const item = adminSections.find((section) => section.id === id);
    return (
      item && (
        <Link key={id} prefetch={false} href={'href' in item ? item.href : adminHref(id)}>
          {item.label}
        </Link>
      )
    );
  });
}
function Rules({ title, items, weak }: { title: string; items?: [string, string][]; weak?: boolean }) {
  if (!items?.length) return null;
  return (
    <>
      <h3>{title}</h3>
      <dl className={weak ? 'how-rules how-rules--weak' : 'how-rules'}>
        {items.map(([when, then]) => (
          <div key={when}>
            <dt>{when}</dt>
            <dd>{then}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
export default async function HowItWorks() {
  if (!(await isAdmin())) return <Login />;
  const weak = flows.filter((flow) => flow.bad?.length);
  return (
    <AdminWorkspace
      active="how"
      title="როგორ მუშაობს საიტი"
      description={`ვინ რას აკეთებს, რა მოჰყვება ამას და სად ვნახოთ, თუ რამე არასწორადაა. ბოლოს შემოწმდა ${checkedOn}.`}
    >
      <div className="how">
        <nav className="how-index" aria-label="სარჩევი">
          {flows.map((flow) => (
            <a key={flow.id} href={'#' + flow.id}>{flow.title}</a>
          ))}
          <a href="#letters">ყველა წერილი</a>
          <a href="#problems">რამე არასწორადაა?</a>
        </nav>
        <section>
          <h2>მთავარი სურათი</h2>
          <div className="how-overview">
            {overview.map(([id, who, title, detail]) => (
              <a key={id} href={'#' + id} data-who={who}>
                <strong>{title}</strong>
                <span>{detail}</span>
              </a>
            ))}
          </div>
        </section>
        <section id="weak">
          <h2>მოსაგვარებელი</h2>
          <ul className="how-weak">
            {weak.flatMap((flow) =>
              flow.bad!.map(([what]) => (
                <li key={flow.id + what}>
                  <a href={'#' + flow.id}>{what}</a> <span>{flow.title}</span>
                </li>
              )),
            )}
          </ul>
        </section>
        {flows.map((flow) => (
          <section key={flow.id} id={flow.id}>
            <h2>{flow.title}</h2>
            <p className="how-lead">{flow.lead}</p>
            <ol className="how-steps" data-count={flow.steps.length}>
              {flow.steps.map(([who, what, detail]) => (
                <li key={what} data-who={who}>
                  <span>{actors[who]}</span>
                  <strong>{what}</strong>
                  <p>{detail}</p>
                </li>
              ))}
            </ol>
            <Rules title="თუ სხვანაირადაა" items={flow.rules} />
            <Rules title="მოსაგვარებელი" items={flow.bad} weak />
            {!!flow.where.length && (
              <p className="how-where">სად ვნახო: <Sections ids={flow.where} /></p>
            )}
            <details>
              <summary>კოდი</summary>
              <code>{flow.code.join(', ')}</code>
            </details>
          </section>
        ))}
        <section id="letters">
          <h2>ყველა ავტომატური წერილი</h2>
          <div className="how-table">
            <table>
              <thead>
                <tr>
                  {['წერილი', 'ვის', 'როდის', 'საიდან'].map((head) => <th key={head} scope="col">{head}</th>)}
                </tr>
              </thead>
              <tbody>
                {letters.map((row) => (
                  <tr key={row[0]}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section id="problems">
          <h2>რამე არასწორადაა?</h2>
          <dl className="how-rules">
            {problems.map(([what, look, where]) => (
              <div key={what}>
                <dt>{what}</dt>
                <dd>{look} <span className="how-where"><Sections ids={where} /></span></dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </AdminWorkspace>
  );
}
