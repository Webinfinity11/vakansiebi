import { Home, homeMetadata } from '../home-page';
type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export function generateMetadata(props: Props) {
  return homeMetadata({ ...props, locale: 'en' });
}
export default function EnglishHome(props: Props) {
  return Home({ ...props, locale: 'en' });
}
