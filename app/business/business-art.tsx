import {
  BarChart3,
  BriefcaseBusiness,
  Building2,
  Database,
  FileText,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  Plus,
  Upload,
  Users,
} from 'lucide-react';
import { UiText } from '@/app/ui-language';

/* Drawings of the site as it really looks: a listing in search results and the
   company workspace. People and companies in them are made up. */

export function ListingArt() {
  return (
    <div className="bl" aria-hidden="true">
      <div className="bl-card">
        <span className="bl-logo">
          <BriefcaseBusiness size={30} />
        </span>
        <div className="bl-body">
          <span className="bl-tier">
            <UiText>SUPER VIP ვაკანსია</UiText>
          </span>
          <strong>
            <UiText>თქვენი ვაკანსია</UiText>
          </strong>
          <span>
            <UiText>თქვენი კომპანია</UiText>
          </span>
          <span className="bl-place">
            <MapPin size={16} />
            <UiText>თბილისი</UiText>
          </span>
        </div>
        <div className="bl-foot">
          <b className="bl-pay">1 500 ₾</b>
          <span className="bl-button">
            <UiText>ვაკანსიის ნახვა</UiText>
          </span>
        </div>
      </div>
      {[0, 1].map((row) => (
        <div key={row} className="bl-next">
          <i />
          <span>
            <b />
            <b />
          </span>
        </div>
      ))}
    </div>
  );
}

const menu = [
  { Icon: BriefcaseBusiness, label: 'ვაკანსიები' },
  { Icon: Users, label: 'კანდიდატები', current: true },
  { Icon: Database, label: 'CV ბაზა' },
  { Icon: BarChart3, label: 'ანალიტიკა' },
  { Icon: Building2, label: 'კომპანიის გვერდი' },
];
const people = [
  { initials: 'ნბ', name: 'ნინო ბერიძე', stage: 'გასაუბრებაზე', current: true },
  { initials: 'გმ', name: 'გიორგი მაისურაძე', stage: 'ახალი' },
  { initials: 'მკ', name: 'მარიამ კაპანაძე', stage: 'ახალი' },
  { initials: 'ლგ', name: 'ლუკა გელაშვილი', stage: 'ახალი' },
  { initials: 'თჯ', name: 'თამარ ჯაფარიძე', stage: 'ახალი' },
];

export function WorkspaceArt() {
  return (
    <div className="bp" aria-hidden="true">
      <div className="bp-side">
        <span className="bp-company">
          <b>
            <UiText>კ</UiText>
          </b>
          <UiText>თქვენი კომპანია</UiText>
        </span>
        {menu.map(({ Icon, label, current }) => (
          <span key={label} data-current={current}>
            <Icon size={17} />
            <UiText>{label}</UiText>
          </span>
        ))}
      </div>
      <div className="bp-main">
        <div className="bp-top">
          <strong>
            <UiText>კანდიდატები</UiText>
          </strong>
          <span className="bp-primary">
            <Upload size={16} />
            <UiText>CV-ის ატვირთვა</UiText>
          </span>
        </div>
        <div className="bp-split">
          <div className="bp-list">
            {people.map(({ initials, name, stage, current }) => (
              <div key={name} data-current={current}>
                <i>
                  <UiText>{initials}</UiText>
                </i>
                <span>
                  <strong>
                    <UiText>{name}</UiText>
                  </strong>
                  <small data-stage={current ? 'interview' : 'new'}>
                    {current ? (
                      <MessageSquareText size={14} />
                    ) : (
                      <Plus size={14} />
                    )}
                    <UiText>{stage}</UiText>
                  </small>
                </span>
              </div>
            ))}
          </div>
          <div className="bp-person">
            <div className="bp-person-head">
              <span>
                <strong>
                  <UiText>ნინო ბერიძე</UiText>
                </strong>
                <small>
                  <UiText>ბარისტა</UiText>
                </small>
              </span>
            </div>
            <div className="bp-contact">
              <span className="bp-call">
                <Phone size={16} />
                <UiText>დარეკვა</UiText>
              </span>
              <span>
                <Mail size={16} />
                <UiText>მეილი</UiText>
              </span>
            </div>
            <div className="bp-cv">
              <span className="bp-cv-title">
                <FileText size={17} />
                CV
              </span>
              <strong>
                <UiText>სამუშაო გამოცდილება</UiText>
              </strong>
              <b style={{ width: '88%' }} />
              <b style={{ width: '72%' }} />
              <b style={{ width: '80%' }} />
              <strong>
                <UiText>განათლება</UiText>
              </strong>
              <b style={{ width: '64%' }} />
              <b style={{ width: '76%' }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
