import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { listReferrals, View } from "./api";
import { ReferralRow } from "./ReferralRow";

const TITLES: Record<View, string> = { waiting: "Waiting", closed: "Closed" };

/** Every open ("waiting") or closed referral, with a search by patient name. */
export function ReferralList({ view, onNotice }: { view: View; onNotice: (message: string | null) => void }) {
  const [openId, setOpenId] = useState<number | null>(null);
  const [typed, setTyped] = useState(""); // what is in the box right now
  const [search, setSearch] = useState(""); // what we actually search for

  // useEffect runs after React has drawn the screen, whenever something in the
  // list at the end ([typed]) has changed. The function it returns is the
  // clean-up, which runs before the next one. So each letter cancels the
  // previous timer, and the search only happens after a pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  // Like useQuery, but collects pages. Because `search` is part of the
  // queryKey, a new search is a new query and starts again from the first page.
  const list = useInfiniteQuery({
    queryKey: ["referrals", view, search],
    queryFn: ({ pageParam }) => listReferrals(view, search, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor, // null means no more pages
    placeholderData: keepPreviousData, // keep showing the old results until the new ones arrive
  });

  const referrals = list.data?.pages.flatMap((page) => page.referrals) ?? [];
  return (
    <>
      <h1>{TITLES[view]}</h1>
      <label className="search">
        Search by patient name{" "}
        <input type="search" maxLength={200} value={typed} onChange={(e) => setTyped(e.target.value)} />
      </label>

      {list.isPending && <p>Loading…</p>}
      {list.isError && (
        <div role="alert" className="error">
          <p>{list.error.message}</p>
          <button onClick={() => list.refetch()}>Try again</button>
        </div>
      )}
      {list.data && referrals.length === 0 && (
        <p>{search ? `No ${view} referrals match “${search}”.` : `No ${view} referrals.`}</p>
      )}

      <ul className="referrals" aria-label={`${TITLES[view]} referrals`}>
        {referrals.map((r) => (
          <ReferralRow
            key={r.id}
            referral={r}
            isOpen={openId === r.id}
            onToggle={() => setOpenId(openId === r.id ? null : r.id)}
            onNotice={onNotice}
          />
        ))}
      </ul>
      {list.hasNextPage && (
        <button disabled={list.isFetching} onClick={() => list.fetchNextPage()}>Load more</button>
      )}
    </>
  );
}
