import { Home, homeMetadata } from './home-page';
type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export function generateMetadata(props: Props) {
  return homeMetadata(props);
}
export default function Page(props: Props) {
  return Home(props);
}
