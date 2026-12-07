import { TablePager } from "@/fog-ui/fog/table-toolbar";

/**
 * A server-paged table's footer for TableFrame: "51–100 of 812 plays" with
 * previous and next, or nothing when everything fits on one page. `page`
 * counts from 1, as the API and the URL do.
 */
export function pageFooter({ page, per, total, noun, plural, onPage }: { page: number; per: number; total: number | undefined; noun: string; plural?: string; onPage: (page: number) => void }) {
  if (total === undefined) return undefined;
  const pageCount = Math.ceil(total / per);
  if (pageCount <= 1) return undefined;
  return (
    <TablePager
      page={page - 1}
      pageCount={pageCount}
      onPageChange={(next) => onPage(next + 1)}
      start={(page - 1) * per}
      end={Math.min(total, page * per)}
      total={total}
      noun={noun}
      plural={plural}
    />
  );
}
