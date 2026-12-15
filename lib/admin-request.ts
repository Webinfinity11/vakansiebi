/** Reads an admin API answer. A dropped connection or a gateway's HTML page becomes a
    Georgian sentence instead of "Failed to fetch" or "Unexpected token '<'". */
export async function adminFetch<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('სერვერთან კავშირი ვერ მოხერხდა. შეამოწმე ინტერნეტი და სცადე ხელახლა.');
  }
  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    window.location.assign('/admin');
    throw new Error('სესია დასრულდა');
  }
  if (!response.ok || body === null)
    throw new Error(
      body?.error ||
        `სერვერმა პასუხი ვერ დააბრუნა (${response.status}). სცადე ცოტა ხანში.`,
    );
  return body;
}
