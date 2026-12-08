export const outcomes = [
  'არ უპასუხა',
  'გადასარეკია',
  'დაინტერესდა',
  'პრეზენტაცია უნდა',
  'უარი',
  'აღარ დავუკავშირდეთ',
] as const;
export type Outcome = (typeof outcomes)[number];
export type Lead = {
  id: string;
  company: string;
  phone: string;
  jobs: {
    title: string;
    published: string;
    deadline: string;
    active: boolean;
  }[];
};
export type Work = {
  assigned: string;
  outcome?: Outcome;
  followup: string;
  note: string;
  history: { at: string; text: string }[];
};
export type State = {
  version: 1;
  leads: Lead[];
  work: Record<string, Work>;
  refreshed: boolean;
};
export function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function offsetDate(days: number, now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return localDate(d);
}
export function fixture(now = new Date()): State {
  const names = [
    'ალფა სტუდიო',
    'მწვანე სივრცე',
    'ორიონ ჯგუფი',
    'დელტა სერვისი',
    'ახალი ხედვა',
  ];
  return {
    version: 1,
    refreshed: false,
    work: {},
    leads: names.map((company, i) => ({
      id: `demo-${i}`,
      company,
      phone: i === 3 ? '' : `+995 000 00 00 0${i === 2 ? 0 : i}`,
      jobs: [
        {
          title: [
            'გაყიდვების კონსულტანტი',
            'ოფისის მენეჯერი',
            'ბუღალტერი',
            'ოპერატორი',
            'დიზაინერი',
          ][i],
          published: offsetDate(-i * 3, now),
          deadline: offsetDate(14 - i, now),
          active: true,
        },
        ...(i === 0
          ? [
              {
                title: 'მარკეტინგის სპეციალისტი',
                published: offsetDate(-2, now),
                deadline: offsetDate(18, now),
                active: true,
              },
            ]
          : []),
      ],
    })),
  };
}
export function startWork(state: State, id: string, now = new Date()): State {
  if (state.work[id]) return state;
  return {
    ...state,
    work: {
      ...state.work,
      [id]: {
        assigned: 'მე',
        followup: '',
        note: '',
        history: [{ at: now.toISOString(), text: 'დაიწყო მუშაობა · მე' }],
      },
    },
  };
}
export function saveWork(
  state: State,
  id: string,
  values: Pick<Work, 'outcome' | 'followup' | 'note'>,
  now = new Date(),
): State {
  const started = startWork(state, id, now);
  const old = started.work[id];
  const followup =
    values.outcome === 'უარი' || values.outcome === 'აღარ დავუკავშირდეთ'
      ? ''
      : values.followup;
  return {
    ...started,
    work: {
      ...started.work,
      [id]: {
        ...old,
        ...values,
        followup,
        history: [
          {
            at: now.toISOString(),
            text: [
              values.outcome,
              followup && `გადასარეკი: ${followup.replace('T', ' ')}`,
              values.note,
            ]
              .filter(Boolean)
              .join(' · '),
          },
          ...old.history,
        ],
      },
    },
  };
}
// Source refresh touches lead facts only; operator-owned work is independent.
export function simulateRefresh(state: State, now = new Date()): State {
  if (state.refreshed) return state;
  return {
    ...state,
    refreshed: true,
    leads: [
      ...state.leads.map((l) =>
        l.id === 'demo-0'
          ? { ...l, jobs: l.jobs.map((j) => ({ ...j, active: false })) }
          : l,
      ),
      {
        id: 'demo-new',
        company: 'ახალი კომპანია',
        phone: '+995 000 00 00 09',
        jobs: [
          {
            title: 'ადმინისტრატორი',
            published: offsetDate(0, now),
            deadline: offsetDate(20, now),
            active: true,
          },
        ],
      },
    ],
  };
}
export function pending(work?: Work) {
  return (
    !!work && work.outcome !== 'უარი' && work.outcome !== 'აღარ დავუკავშირდეთ'
  );
}
export function dueToday(work?: Work, now = new Date()) {
  return (
    pending(work) &&
    !!work?.followup &&
    work.followup.slice(0, 10) <= localDate(now)
  );
}
