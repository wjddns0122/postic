// Supabase API는 한 번에 최대 1000행만 돌려준다. 짧은 페이지가 올 때까지(최대 max행) 이어서 읽는다
// 페이지가 밀리지 않게 fetchPage 쪽 쿼리에 order를 꼭 붙인다
const PAGE = 1000;

export async function pages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  max: number,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await fetchPage(from, Math.min(from + PAGE, max) - 1);
    if (error) throw new Error("query_failed");
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}
