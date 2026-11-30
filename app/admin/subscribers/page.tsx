import { desc } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { ActionButton, AdminHeader, PAGE_SIZE, Pagination, queryPage, Table } from "@/components/admin/ui";
import { db } from "@/db";
import { subscribers } from "@/db/schema";
import { removeSubscriber } from "@/features/admin/content-actions";
import { requireAdmin } from "@/lib/session";
import { formatShortDate } from "@/lib/time";

export const metadata = { title: "Subscribers" };

export default async function SubscribersPage({ searchParams }: PageProps<"/admin/subscribers">) {
  await requireAdmin();
  const page = queryPage((await searchParams).page);
  const rows = await db
    .select()
    .from(subscribers)
    .orderBy(desc(subscribers.createdAt))
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);

  return (
    <div className="max-w-3xl">
      <AdminHeader title="Newsletter subscribers">
        <a download href="/api/admin/export/subscribers" className="btn btn-outline btn-sm">
          Download CSV
        </a>
      </AdminHeader>
      <p className="mb-4 text-sm text-muted">
        The website does not send newsletters. Download the CSV for an email marketing service, and give every
        message that service&apos;s unsubscribe link or the one included in the file.
      </p>
      <Table head={["Email", "Joined", "Action"]} empty="No subscribers yet.">
        {rows.slice(0, PAGE_SIZE).map((s) => (
          <tr key={s.id}>
            <td>{s.email}</td>
            <td>{formatShortDate(s.createdAt)}</td>
            <td>
              <ActionButton action={removeSubscriber.bind(null, s.id)} confirm="Remove this subscriber?" danger>
                <Trash2 size={14} aria-hidden="true" />
                Delete
              </ActionButton>
            </td>
          </tr>
        ))}
      </Table>
      <Pagination base="/admin/subscribers" page={page} hasMore={rows.length > PAGE_SIZE} />
    </div>
  );
}
