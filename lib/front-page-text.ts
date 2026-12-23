type Part = string | { path: string; label: string };
const link = (path: string, label: string) => ({ path, label });

/** The front page's text, in pieces so that the links sit inside the sentences. */
export const frontPageText: Record<'ka' | 'en', Part[]> = {
  ka: [
    'იპოვე სამსახური ',
    link('/?city=tbilisi', 'თბილისში'),
    ', ',
    link('/?city=batumi', 'ბათუმში'),
    ', ',
    link('/?city=kutaisi', 'ქუთაისში'),
    ', ',
    link('/?city=rustavi', 'რუსთავში'),
    ' ან საქართველოს სხვა ქალაქში. სახლიდან გინდა მუშაობა? ნახე ',
    link('/?remote=true', 'დისტანციური ვაკანსიები'),
    '. სწავლობ? შეარჩიე ',
    link('/?employment=part-time', 'ვაკანსია ნახევარ განაკვეთზე'),
    '. პირველ სამსახურს ეძებ? ნახე ',
    link('/?entryLevel=true', 'ვაკანსიები გამოცდილების გარეშე'),
    '.',
  ],
  en: [
    'Find a job in ',
    link('/?city=tbilisi', 'Tbilisi'),
    ', ',
    link('/?city=batumi', 'Batumi'),
    ', ',
    link('/?city=kutaisi', 'Kutaisi'),
    ', ',
    link('/?city=rustavi', 'Rustavi'),
    ' or another city in Georgia. Want to work from home? See ',
    link('/?remote=true', 'remote jobs'),
    '. Studying? Choose ',
    link('/?employment=part-time', 'part-time work'),
    '. Looking for your first job? See ',
    link('/?entryLevel=true', 'jobs without experience'),
    '.',
  ],
};
