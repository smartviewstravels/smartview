import { requireAdmin } from "@/lib/auth";
import { loadList } from "@/components/data";
import FinanceList from "@/components/FinanceList";


export default async function ToursPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAdmin();
  const { q = "" } = await searchParams;
  const { customers, records, vendors } = await loadList("tour");

  return (
    <FinanceList
      type="tour"
      title="Tours"
      customers={customers}
      records={records}
      vendors={vendors}
      q={q}
    />
  );
}
