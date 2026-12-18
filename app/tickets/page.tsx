import { requireAdmin } from "@/lib/auth";
import { loadList } from "@/components/data";
import FinanceList from "@/components/FinanceList";


export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAdmin();
  const { q = "" } = await searchParams;
  const { customers, records, vendors } = await loadList("ticket");

  return (
    <FinanceList
      type="ticket"
      title="Ticket"
      customers={customers}
      records={records}
      vendors={vendors}
      q={q}
    />
  );
}
