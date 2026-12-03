import { useSession } from "../lib/session";
import { PageHeader } from "../layout/AppLayout";
import { t } from "../i18n/pt-BR";

export function HomePage() {
  const { session } = useSession();
  const first = session!.user.personName.split(" ")[0] ?? "";
  return (
    <>
      <PageHeader title={t.home.greeting(first)} />
      <p className="m-0 text-text-muted max-w-[64ch]">{t.home.empty}</p>
    </>
  );
}
